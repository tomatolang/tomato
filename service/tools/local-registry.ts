// Disposable author CLI fixture. From service/: npm run local-registry -- 32
// The optional argument sets pow.maxnumber. Read the printed ready.json path.
// The control URL accepts JSON POSTs with an action. It is local to this run.
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import { checkSchema, openDatabase } from '../origin/database';
import { LocalObjects } from '../origin/objects';
import { startOrigin } from '../origin/server';
import { fetchHttp } from '../src/adapters/fetch-http';
import { buildRepo, git, startGitHost } from '../test/node/tools/githttp';

function listen(server: Server): Promise<string> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    });
  });
}

function field(html: string, name: string): string {
  const value = new RegExp(`name="${name}" value="([^"]+)"`).exec(html)?.[1];
  if (!value) throw new Error(`Account form is missing ${name}.`);
  return value.replaceAll('&amp;', '&');
}

function browser(site: string, browserOrigin: string) {
  const cookies = new Map<string, string>();
  return async (path: string, form?: Record<string, string>) => {
    const headers = { origin: browserOrigin, cookie: [...cookies].map(([k, v]) => k + '=' + v).join('; ') };
    const init: RequestInit = { headers, redirect: 'manual' };
    if (form) {
      init.method = 'POST';
      init.body = new URLSearchParams(form);
    }
    const res = await fetch(site + path, init);
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0]!;
      const i = pair.indexOf('=');
      cookies.set(pair.slice(0, i), pair.slice(i + 1));
    }
    const body = await res.text();
    if (res.status >= 400) throw new Error(`Browser request to ${path.split('?')[0]} returned ${res.status}: ${body.slice(0, 500)}`);
    return body;
  };
}

async function main() {
  const maxnumber = Number(process.argv[2] ?? '32');
  if (!Number.isSafeInteger(maxnumber) || maxnumber < 1 || maxnumber > 1_000_000_000) {
    throw new Error('Expected a positive integer proof-of-work maximum (up to 1000000000).');
  }
  const root = mkdtempSync(join(tmpdir(), 'seeds-author-'));
  const socketPath = join(root, 'origin.sock');
  const gitRoot = join(root, 'git');
  const index = join(root, 'index');
  mkdirSync(gitRoot);
  mkdirSync(index);
  const db = openDatabase(join(root, 'registry.sqlite'));
  const controlPath = '/fixture/' + randomBytes(24).toString('base64url');
  let app: Awaited<ReturnType<typeof startOrigin>> | undefined;
  let host: Awaited<ReturnType<typeof startGitHost>> | undefined;
  let site = '';
  const origin = new URL('https://seeds.test');
  let control = async (_data: Record<string, unknown>): Promise<unknown> => { throw new Error('Fixture is starting.'); };
  let controlPending = Promise.resolve();
  const server = createServer((req, res) => {
    if (req.headers.host !== new URL(site).host) {
      res.writeHead(400).end();
      return;
    }
    if (req.url === controlPath) {
      if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json' || req.headers.origin) {
        res.writeHead(400).end();
        return;
      }
      const run = async () => {
        try {
          const body = await new Response(Readable.toWeb(req) as ReadableStream).json() as Record<string, unknown>;
          const result = await control(body);
          res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(result));
          if (body.action === 'shutdown') stop();
        } catch (error) {
          res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: String(error) }));
        }
      };
      controlPending = controlPending.then(run);
      return;
    }
    const headers = { ...req.headers, host: origin.host, 'cf-connecting-ip': '198.51.100.24', 'x-forwarded-proto': 'https', connection: 'close' };
    const upstream = request({ socketPath, path: req.url ?? '/', method: req.method ?? 'GET', headers }, reply => {
      res.writeHead(reply.statusCode ?? 502, reply.headers);
      reply.pipe(res);
    });
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  });
  let closing: Promise<void> | undefined;
  function stop() {
    closing ??= (async () => {
      const closed = new Promise<void>(resolve => server.close(() => resolve()));
      await controlPending;
      await Promise.all([closed, app?.close(), host?.close()]);
      db.close();
      rmSync(root, { recursive: true, force: true });
    })();
  }

  try {
    site = await listen(server);
    const built = buildRepo(gitRoot, 'thing', { tags: [{ name: 'v1.0.0', annotated: true }], files: [
      { path: 'tomato.toml', content: '[seed]\nname = "dave/thing"\nversion = "1.0.0"\ntomato = "0.51"\nmodules = ["thing"]\n' },
      { path: 'src/thing.tom', content: 'export def count() -> int:\n    return 42\n' },
      { path: 'SEED.md', content: '# Thing\n\nDisposable author CLI fixture.\n' },
    ] });
    const work = join(root, 'work');
    renameSync(built.work, work);
    cpSync(join(gitRoot, 'thing.git'), join(gitRoot, 'moved.git'), { recursive: true });
    const unrelated = buildRepo(gitRoot, 'unrelated', { tags: [{ name: 'v1.0.0' }], files: [
      { path: 'README.md', content: 'Unrelated history.\n' },
    ] });
    rmSync(unrelated.work, { recursive: true });
    host = await startGitHost(gitRoot);
    const gitBase = new URL(host.url('thing')).origin;
    checkSchema(db, new URL('../', import.meta.url), true);
    const set = db.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, 0) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    for (const [key, value] of Object.entries({
      site_origin: origin.origin, 'human_check.cli': 'pow', 'human_check.web': 'off', 'mail.provider': 'resend',
      'mail.domain': 'example.invalid', 'mail.from': 'seeds@example.invalid', 'pow.maxnumber': maxnumber, device_interval_s: 1,
      generate_debounce_s: 0, generate_min_gap_s: 0, refresh_cooldown_s: 0,
    })) set.run(key, JSON.stringify(value));

    const key = generateKeyPairSync('ed25519');
    const publicBlob = Buffer.concat([Buffer.from('0000000b7373682d6564323535313900000020', 'hex'),
      Buffer.from(key.publicKey.export({ format: 'jwk' }).x!, 'base64url')]);
    const publicKey = join(root, 'signing.pub');
    const publicKeyLine = `ssh-ed25519 ${publicBlob.toString('base64')}`;
    writeFileSync(publicKey, publicKeyLine + '\n');
    const secrets = Array.from({ length: 4 }, () => randomBytes(32).toString('base64url'));
    let link: URL | undefined;
    app = await startOrigin(db, {
      origin, socket: socketPath, jobs: false,
      bindings: {
        ENVIRONMENT: 'test', MAIL_API_KEY: 'fixture',
        SEAL_KEY: secrets[0]!, EMAIL_HMAC_KEY: secrets[1]!, IP_HMAC_KEY: secrets[2]!, POW_HMAC_SECRET: secrets[3]!,
        INDEX_SIGNING_KEY: key.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
      },
      gitHttp: fetchHttp((url, input) => {
        if (new URL(url).origin !== gitBase) throw new Error('Unexpected fixture Git host.');
        return fetch(url, { ...input, redirect: 'manual' });
      }),
      providerHttp: async (url, input) => {
        if (url === 'https://api.resend.com/emails') {
          const mail = JSON.parse(String(input.body)) as { text: string };
          const match = /https:\/\/seeds\.test\/auth\/link[^\s]+/.exec(mail.text);
          if (match) link = new URL(match[0]);
          return Response.json({ id: 'local-mail' });
        }
        throw new Error('Unexpected fixture provider call.');
      },
    });
    const { deps, env, jobs } = app;
    const pending = db.prepare("SELECT 1 FROM origin_jobs WHERE state = 'pending' AND due <= ?");
    async function runJobs() {
      let count = 0;
      while (pending.get(deps.clock.nowSeconds())) {
        if (++count > 100) throw new Error('Fixture queue did not drain.');
        await jobs.runOne(env, deps);
      }
      return count;
    }
    const people = new Map<string, ReturnType<typeof browser>>();
    for (const username of ['dave', 'erin']) {
      const visit = browser(site, origin.origin);
      link = undefined;
      const signup = await visit('/signup');
      await visit('/signup', { username, email: `${username}@example.invalid`,
        csrf: field(signup, 'csrf'), 'cf-turnstile-response': 'signup' });
      await runJobs();
      const signIn = link as URL | undefined;
      if (signIn?.origin !== origin.origin) throw new Error('Fixture signup mail was not delivered.');
      const preview = await visit(signIn.pathname + signIn.search);
      await visit('/auth/link', Object.fromEntries(['csrf', 't', 'p'].map(name => [name, field(preview, name)])));
      await visit('/account');
      people.set(username, visit);
    }
    const objects = new LocalObjects(db);
    async function exportIndex() {
      const entries = db.prepare('SELECT key FROM origin_objects ORDER BY key').all();
      for (const row of entries) {
        const key = String(row.key);
        const file = join(index, key);
        mkdirSync(dirname(file), { recursive: true });
        const object = await objects.get(key);
        if (!object) throw new Error(`Index object disappeared: ${key}.`);
        writeFileSync(file, Buffer.from(await object.arrayBuffer()));
        const { signature, checkpoint } = object.customMetadata;
        if (signature) writeFileSync(file + '.sig', signature);
        if (checkpoint && key.startsWith('heads/')) writeFileSync(file.replace(/\.toml$/, '.checkpoint'), checkpoint);
      }
      for (const key of ['log/checkpoint']) {
        const res = await fetch(site + '/index/' + key);
        if (res.status === 404) continue;
        if (!res.ok) throw new Error(`Index GET ${key} returned ${res.status}.`);
        const file = join(index, key);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, Buffer.from(await res.arrayBuffer()));
      }
    }

    control = async ({ action, account, code, decision, repo, version, limit }) => {
      switch (action) {
        case 'device': {
          const visit = people.get(String(account));
          if (!visit || typeof code !== 'string' || (decision !== undefined && decision !== 'approve' && decision !== 'deny')) {
            throw new Error('Expected dave or erin, a user code, and an approval decision.');
          }
          const page = await visit('/device?code=' + encodeURIComponent(code));
          await visit('/device', { csrf: field(page, 'csrf'), code: field(page, 'code'), decision: String(decision ?? 'approve') });
          return { ok: true };
        }
        case 'jobs': {
          const ran = await runJobs();
          await exportIndex();
          return { ran, jobs: db.prepare('SELECT kind, state, attempts, error FROM origin_jobs ORDER BY id').all() };
        }
        case 'tag': {
          if (typeof version !== 'string' || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(version) || (repo !== undefined && repo !== 'moved')) {
            throw new Error('Expected a numeric version and optionally the moved repository.');
          }
          const manifest = `[seed]\nname = "dave/thing"\nversion = "${version}"\ntomato = "0.51"\nmodules = ["thing"]\n`;
          writeFileSync(join(work, 'tomato.toml'), manifest);
          git(work, ['add', 'tomato.toml']);
          git(work, ['-c', 'commit.gpgsign=false', 'commit', '-qm', `Release ${version}`]);
          git(work, ['-c', 'tag.gpgsign=false', 'tag', '-a', 'v' + version, '-m', `Release ${version}`]);
          git(work, ['push', '-q', join(gitRoot, (repo ?? 'thing') + '.git'), 'refs/tags/v' + version]);
          return { ok: true };
        }
        case 'cap':
          if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 0 || limit > 100_000) throw new Error('Expected a seed cap from 0 to 100000.');
          set.run('package_cap', JSON.stringify(limit));
          return { ok: true };
        case 'tokens':
          return db.prepare(`SELECT a.username, t.prefix, t.scopes, t.revoked_at FROM api_tokens t
            JOIN accounts a ON a.id = t.account_id WHERE (? IS NULL OR a.username = ?) ORDER BY t.id`).all(String(account ?? '') || null, String(account ?? ''));
        case 'shutdown':
          return { ok: true };
        default:
          throw new Error('Unknown fixture action.');
      }
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    const ready = join(root, 'ready.json');
    writeFileSync(ready, JSON.stringify({
      api: site, control: site + controlPath, index, publicKey, publicKeyLine,
      git: host.url('thing'), movedGit: host.url('moved'), unrelatedGit: host.url('unrelated'), work,
    }, null, 2) + '\n', { mode: 0o600 });
    process.stdout.write(ready + '\n');
  } catch (error) {
    stop();
    await closing;
    throw error;
  }
}

await main();
