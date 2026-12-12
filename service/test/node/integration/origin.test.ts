import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { copyVerified } from '../../../origin/backup';
import { checkSchema, openDatabase } from '../../../origin/database';
import { LocalObjects } from '../../../origin/objects';
import { startOrigin } from '../../../origin/server';
import { fetchHttp } from '../../../src/adapters/fetch-http';
import { decodeHead } from '../../../src/registry/publication';
import { budgetedMail } from '../../../origin/mail';
import { buildRepo, startGitHost } from '../tools/githttp';

const site = new URL('https://seeds.test');
const root = new URL('../../../', import.meta.url);

function client(socketPath: string) {
  const cookies = new Map<string, string>();
  return async (path: string, { form, json, csrf, visitor = true, scheme = 'https' }: {
    form?: Record<string, string>; json?: unknown; csrf?: string; visitor?: boolean; scheme?: string | string[] | null;
  } = {}) => {
    const headers: Record<string, string | string[]> = { host: site.host, origin: site.origin };
    if (visitor) headers['cf-connecting-ip'] = '198.51.100.24';
    if (visitor && scheme !== null) headers['x-forwarded-proto'] = scheme;
    if (cookies.size) headers.cookie = [...cookies].map(([k, v]) => k + '=' + v).join('; ');
    if (csrf) headers['x-csrf-token'] = csrf;
    const body = form ? new URLSearchParams(form).toString() : json ? JSON.stringify(json) : undefined;
    if (body !== undefined) {
      headers['content-type'] = form ? 'application/x-www-form-urlencoded' : 'application/json';
      headers['content-length'] = String(Buffer.byteLength(body));
    }
    return new Promise<{ status: number; body: string; headers: Record<string, unknown> }>((resolve, reject) => {
      const stream = request({ socketPath, path, headers, agent: false, method: body === undefined ? 'GET' : 'POST' }, response => {
        const chunks: Buffer[] = [];
        response.on('data', chunk => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => {
          for (const cookie of response.headers['set-cookie'] ?? []) {
            const pair = cookie.split(';')[0]!;
            const equal = pair.indexOf('=');
            const name = pair.slice(0, equal);
            const value = pair.slice(equal + 1);
            if (value) cookies.set(name, value);
            else cookies.delete(name);
          }
          resolve({ status: response.statusCode!, body: Buffer.concat(chunks).toString('utf8'), headers: response.headers });
        });
      });
      stream.on('error', error => reject(new Error(`Fixture socket request failed at ${path.split('?')[0]}.`, { cause: error })));
      stream.end(body);
    });
  };
}

function field(html: string, name: string): string {
  const value = new RegExp(`name="${name}" value="([^"]+)"`).exec(html)?.[1];
  if (!value) throw new Error('Expected a hidden field in the account form.');
  return value.replaceAll('&amp;', '&');
}

it('appends the browser reserve migration to the launched origin schema without changing existing links', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'seeds-origin-upgrade-'));
  const previousRoot = pathToFileURL(scratch + '/');
  const db = openDatabase(':memory:');
  try {
    for (const dir of ['migrations/', 'origin/migrations/']) {
      cpSync(new URL(dir, root), new URL(dir, previousRoot), { recursive: true, filter: path => !path.endsWith('0015_browser_link_reserve.sql') });
    }
    checkSchema(db, previousRoot, true);
    const applied = db.prepare('SELECT * FROM origin_migrations ORDER BY position');
    const previous = applied.all();
    expect(previous.slice(-2).map(row => row.name)).toEqual(['origin/migrations/0001_storage.sql', 'origin/migrations/0002_review.sql']);
    db.exec("INSERT INTO login_links (token_hash, email_hash, purpose, expires_at, created_at) VALUES ('fixture-link', 'fixture-mailbox', 'login', 910, 10)");
    expect(() => checkSchema(db, root)).toThrow('Run the origin migration command before starting.');
    checkSchema(db, root, true);
    checkSchema(db, root);
    expect(applied.all().slice(0, -1)).toEqual(previous);
    expect(applied.all().at(-1)?.name).toBe('migrations/0015_browser_link_reserve.sql');
    expect(db.prepare("SELECT expires_at, browser_reserve FROM login_links WHERE token_hash = 'fixture-link'").get()).toEqual({ expires_at: 910, browser_reserve: 0 });
  } finally {
    db.close();
    rmSync(scratch, { recursive: true, force: true });
  }
});

it('uses the visitor scheme from Cloudflare and redirects plain HTTP before routing', async () => {
  const scratch = mkdtempSync(join(tmpdir(), 'seeds-origin-scheme-'));
  const socket = join(scratch, 'origin.sock');
  const db = openDatabase(join(scratch, 'registry.sqlite'));
  let app: Awaited<ReturnType<typeof startOrigin>> | undefined;
  try {
    checkSchema(db, root, true);
    app = await startOrigin(db, { origin: site, socket, jobs: false, bindings: { ENVIRONMENT: 'production' } });
    const guest = client(socket);
    expect(await guest('/signup?next=/account', { scheme: 'http' })).toMatchObject({
      status: 308, body: '', headers: { location: 'https://seeds.test/signup?next=/account' },
    });
    for (const scheme of [null, 'ftp', ['https', 'http']]) {
      expect((await guest('/signup', { scheme })).status).toBe(400);
    }
    expect((await guest('/healthz')).status).toBe(200);
    expect((await guest('/healthz', { visitor: false })).status).toBe(200);
  } finally {
    await app?.close();
    db.close();
    rmSync(scratch, { recursive: true, force: true });
  }
});

it('bounds body reads and visitor admission while keeping the local health probe available', async () => {
  const scratch = mkdtempSync(join(tmpdir(), 'seeds-origin-admission-'));
  const socket = join(scratch, 'origin.sock');
  const db = openDatabase(':memory:');
  let app: Awaited<ReturnType<typeof startOrigin>> | undefined;
  const streams: ReturnType<typeof request>[] = [];
  try {
    checkSchema(db, root, true);
    app = await startOrigin(db, { origin: site, socket, jobs: false, bindings: { ENVIRONMENT: 'production' } });
    const reading = Array.from({ length: 9 }, (_, index) => new Promise<number>((resolve, reject) => {
      const stream = request({
        socketPath: socket, path: '/signin', method: 'POST', agent: false,
        headers: { host: site.host, 'content-length': 4, 'x-forwarded-proto': 'https',
          'cf-connecting-ip': index % 2 ? `2001:db8::${index + 1}` : `2001:0db8:0000:0000:0000:0000:0000:${index + 1}` },
      }, response => {
        response.resume();
        resolve(response.statusCode!);
      });
      streams.push(stream);
      stream.on('error', reject);
      stream.flushHeaders();
    }));
    const statuses = Promise.all(reading);
    // Attach handling before waiting on the rejection from the ninth request.
    void statuses.catch(() => {});
    expect(await Promise.race(reading)).toBe(429);
    const guest = client(socket);
    expect((await guest('/healthz', { visitor: false })).status).toBe(200);
    expect((await guest('/signup')).status).toBe(200);
    const results = await statuses;
    expect(results.filter(status => status === 408)).toHaveLength(8);
    const local = await new Promise<number>((resolve, reject) => {
      const stream = request({
        socketPath: socket, path: '/signup', agent: false,
        headers: { host: site.host, 'x-forwarded-proto': 'https', 'cf-connecting-ip': '2001:db8::24' },
      }, response => {
        response.resume();
        resolve(response.statusCode!);
      });
      stream.on('error', reject);
      stream.end();
    });
    expect(local).toBe(200);
  } finally {
    for (const stream of streams) stream.destroy();
    await app?.close();
    db.close();
    rmSync(scratch, { recursive: true, force: true });
  }
});

it('serves a real account and Git submission, recovers claimed work, and restores the witnessed publication', async () => {
  const scratch = mkdtempSync(join(tmpdir(), 'seeds-origin-'));
  const socket = join(scratch, 'origin.sock');
  const dbPath = join(scratch, 'registry.sqlite');
  mkdirSync(join(scratch, 'git'));
  const host = await startGitHost(join(scratch, 'git'));
  let db = openDatabase(dbPath);
  let app: Awaited<ReturnType<typeof startOrigin>> | undefined;
  try {
    checkSchema(db, root, true);
    checkSchema(db, root, true);
    const keys = generateKeyPairSync('ed25519');
    const publicKey = join(scratch, 'signing.pub');
    const publicBlob = Buffer.concat([Buffer.from('0000000b7373682d6564323535313900000020', 'hex'),
      Buffer.from(keys.publicKey.export({ format: 'jwk' }).x!, 'base64url')]);
    writeFileSync(publicKey, `ssh-ed25519 ${publicBlob.toString('base64')}\n`);
    let link: URL | undefined;
    const setup = () => startOrigin(db, {
      origin: site, socket, jobs: false,
      bindings: {
        ENVIRONMENT: 'test', TURNSTILE_SECRET: 'fixture', MAIL_API_KEY: 'fixture',
        SEAL_KEY: randoms[0]!, EMAIL_HMAC_KEY: randoms[1]!, IP_HMAC_KEY: randoms[2]!, POW_HMAC_SECRET: randoms[3]!,
        INDEX_SIGNING_KEY: keys.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
      },
      providerHttp: async (url, input) => {
        if (url === 'https://api.resend.com/emails') {
          const mail = JSON.parse(String(input.body)) as { text: string };
          const match = /https:\/\/seeds\.test\/auth\/link[^\s]+/.exec(mail.text);
          if (match) link = new URL(match[0]);
          return Response.json({ id: 'local-mail' });
        }
        if (url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
          return Response.json({ success: true, hostname: site.host, action: (input.body as FormData).get('response') });
        }
        throw new Error('Unexpected provider call.');
      },
      gitHttp: fetchHttp((url, input) => {
        if (new URL(url).origin !== new URL(host.url('plant')).origin) throw new Error('Unexpected Git host.');
        return fetch(url, input);
      }),
    });
    const randoms = Array.from({ length: 4 }, () => randomBytes(32).toString('base64url'));
    const set = db.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, 0)');
    for (const [key, value] of Object.entries({
      site_origin: site.origin, 'turnstile.site_key': 'fixture', 'mail.provider': 'resend',
      // Advance the queued generate explicitly below, even on slower test runners.
      'mail.domain': 'tomatolang.com', generate_debounce_s: 300, generate_min_gap_s: 1,
    })) set.run(key, JSON.stringify(value));

    app = await setup();
    const browser = client(socket);
    const guest = client(socket);
    expect(statSync(socket).mode & 0o777).toBe(0o600);
    expect((await guest('/healthz', { visitor: false })).status).toBe(200);
    expect((await guest('/', { visitor: false })).status).toBe(400);
    const signup = await browser('/signup');
    expect(signup.status).toBe(200);
    expect(signup.body).toContain('<title>Sign up · Tomato Seeds Registry</title>');
    expect((await browser('/signup', { form: { username: 'marigold', email: 'fixture@example.invalid',
      csrf: field(signup.body, 'csrf'), 'cf-turnstile-response': 'signup' } })).status).toBe(200);
    await app.jobs.runOne(app.env, app.deps);
    expect(link?.origin).toBe(site.origin);
    const preview = await browser(link!.pathname + link!.search);
    const complete = await browser('/auth/link', { form: Object.fromEntries(['csrf', 't', 'p'].map(name => [name, field(preview.body, name)])) });
    expect(complete.status).toBe(200);
    expect(complete.body.includes('These codes are shown only now.')).toBe(true);
    const account = await browser('/account');
    expect(account.status).toBe(200);
    expect((await browser('/signout', { form: { csrf: field(account.body, 'csrf') } })).status).toBe(303);

    // The signup link has already filled this fixture's ordinary mailbox allowance.
    set.run('rate.link_per_mailbox_per_day', '1');
    const signin = await browser('/signin');
    const firstLink = link!.href;
    expect((await browser('/signin', { form: { email: 'fixture@example.invalid',
      csrf: field(signin.body, 'csrf'), 'cf-turnstile-response': 'login_link' } })).status).toBe(200);
    expect(db.prepare('SELECT COUNT(*) AS count FROM login_links WHERE browser_reserve = 1').get()).toMatchObject({ count: 1 });
    await app.jobs.runOne(app.env, app.deps);
    expect(link!.href).not.toBe(firstLink);
    const signinPreview = await browser(link!.pathname + link!.search);
    expect(signinPreview.body).toContain('Sign in to the existing account <strong>marigold</strong>');
    const confirmSignin = Object.fromEntries(['csrf', 't', 'p'].map(name => [name, field(signinPreview.body, name)]));
    expect((await browser('/auth/link', { form: confirmSignin })).status).toBe(303);

    const repo = buildRepo(host.root, 'plant', { tags: [{ name: 'v1.0.0', annotated: true }], files: [
      { path: 'tomato.toml', content: '[seed]\nname = "marigold/plant"\nversion = "1.0.0"\ntomato = "0.51"\nmodules = ["plant"]\n' },
      { path: 'src/plant.tom', content: 'export def count() -> int:\n    return 42\n' },
      { path: 'SEED.md', content: '# A new seed\n\nVerified from a real Git tag.\n' },
    ] });
    rmSync(repo.work, { recursive: true });
    const submit = await browser('/submit');
    expect(submit.status).toBe(200);
    const response = await browser('/api/v1/seeds', { csrf: field(submit.body, 'csrf'),
      json: { name: 'plant', git: host.url('plant'), 'cf-turnstile-response': 'list_seed' } });
    expect(response.status, response.body).toBe(202);
    expect((await guest('/seeds?q=plant')).body).not.toContain('marigold/plant');
    const backupPath = join(scratch, 'snapshot.sqlite');
    const oldPath = join(scratch, 'before-publication.sqlite');
    expect(await copyVerified(dbPath, oldPath, root, publicKey)).toBe('0 -');

    expect(db.prepare("SELECT state FROM origin_jobs WHERE kind = 'poll'").get()).toMatchObject({ state: 'pending' });
    db.exec("UPDATE origin_jobs SET state = 'running' WHERE kind = 'poll'");
    await app.close();
    app = undefined;
    db.close();
    db = openDatabase(dbPath);
    app = await setup();
    app.jobs.resume();
    for (let i = 0; i < 8; i++) await app.jobs.runOne(app.env, app.deps);
    expect(host.served.some(entry => entry.method === 'POST' && entry.bytesSent > 0)).toBe(true);
    expect((await browser('/account/seeds/marigold/plant')).body).toContain('Awaiting index publication');
    expect((await guest('/index/head.toml')).status).toBe(404);
    db.exec("UPDATE origin_jobs SET due = 0 WHERE kind = 'generate'; UPDATE index_state SET last_generate_queued_at = 0 WHERE id = 1;");
    await app.jobs.runOne(app.env, app.deps);
    const head = await guest('/index/head.toml');
    expect(head.status, head.body).toBe(200);
    const snapshot = decodeHead(head.body);
    expect(snapshot.serial).toBe(1);
    expect((await guest('/seeds?q=plant')).body).toContain('marigold/plant');
    expect((await guest('/seeds/marigold/plant/versions/1.0.0')).body).toContain('Verified from a real Git tag');
    expect((await guest('/index/log/checkpoint')).status).toBe(200);
    expect((await guest('/index/log/proof/inclusion/1/0')).status).toBe(200);
    const signature = await guest('/index/head.toml.sig');
    expect(signature.body).toContain('-----BEGIN SSH SIGNATURE-----');

    const local = new LocalObjects(db, 1);
    await expect(local.put('pieces/cap-test', 'over capacity')).rejects.toThrow('capacity');
    const prior = await local.head('head.toml');
    expect(await local.put('head.toml', head.body, { onlyIf: { etagMatches: 'a different generation' } })).toBeNull();
    expect(await local.head('head.toml')).toEqual(prior);
    const witness = join(scratch, 'witness');
    const identity = `1 ${createHash('sha256').update(head.body).digest('hex')}`;
    writeFileSync(witness, identity + '\n');
    expect(await copyVerified(dbPath, backupPath, root, publicKey)).toBe(identity);
    const restored = join(scratch, 'restored.sqlite');
    await expect(copyVerified(oldPath, restored, root, publicKey, witness)).rejects.toThrow('independently recorded');
    expect(await copyVerified(backupPath, restored, root, publicKey, witness)).toBe(identity);
    await app.close();
    app = undefined;
    db.close();
    db = openDatabase(restored);
    app = await setup();
    expect((await guest('/index/head.toml')).body).toBe(head.body);
    expect((await guest('/index/head.toml.sig')).body).toBe(signature.body);
    expect((await guest('/seeds?q=plant')).body).toContain('marigold/plant');

    const signout = await browser('/account');
    expect((await browser('/signout', { form: { csrf: field(signout.body, 'csrf') } })).status).toBe(303);
  } finally {
    await app?.close();
    db.close();
    await host.close();
    rmSync(scratch, { recursive: true, force: true });
  }
});

it('shares a durable daily mail-attempt budget across sender instances', async () => {
  const db = openDatabase(':memory:');
  try {
    checkSchema(db, root, true);
    const now = Date.UTC(2026, 9, 15);
    let sent = 0;
    const inner = { async send() { sent++; return { ok: true } as const; } };
    const message = { to: 'test@example.invalid', from: 'test@example.invalid', subject: '', text: '', html: '' };
    const first = budgetedMail(db, inner, () => now);
    await Promise.all(Array.from({ length: 90 }, () => first.send(message)));
    expect(await budgetedMail(db, inner, () => now).send(message)).toMatchObject({
      ok: false, reason: 'local_mail_budget', deferredUntil: now / 1000 + 86_400,
    });
    expect(await budgetedMail(db, inner, () => now + 86_400_000).send(message)).toMatchObject({ ok: true });
    expect(sent).toBe(91);
  } finally {
    db.close();
  }
});

it('protects the account-mail allocation and waits until the applicable UTC period resets', async () => {
  const db = openDatabase(':memory:');
  try {
    checkSchema(db, root, true);
    let now = Date.UTC(2026, 9, 15);
    const inner = { async send() { return { ok: true } as const; } };
    const message = { to: 'test@example.invalid', from: 'test@example.invalid', subject: '', text: '', html: '' };
    const mailer = budgetedMail(db, inner, () => now);
    for (let i = 0; i < 10; i++) expect((await mailer.send(message, 'no_account')).ok).toBe(true);
    expect(await mailer.send(message, 'no_account')).toMatchObject({ deferredUntil: now / 1000 + 86_400 });
    for (let i = 0; i < 35; i++) expect((await mailer.send(message, 'signup')).ok).toBe(true);
    expect(await mailer.send(message, 'signup')).toMatchObject({ deferredUntil: now / 1000 + 86_400 });
    expect((await mailer.send(message, 'account')).ok).toBe(true);
    db.prepare("UPDATE origin_mail_budget SET attempts = 2700 WHERE period = '2026-10'").run();
    expect(await mailer.send(message, 'account')).toMatchObject({ deferredUntil: Date.UTC(2026, 10, 1) / 1000 });
    now = Date.UTC(2026, 10, 1);
    expect((await mailer.send(message, 'no_account')).ok).toBe(true);
  } finally {
    db.close();
  }
});
