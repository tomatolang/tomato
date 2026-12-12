import { expect, it } from 'vitest';
import { housekeepAccounts } from '../../src/auth/housekeeping';
import { prepare } from '../../src/auth/links';
import { outboxStatement } from '../../src/mail/outbox';
import { COOKIE, LINK_BROWSER_COOKIE_PREFIX } from '../../src/web/cookies';
import { Browser, ORIGIN, harness, nextIp, one, signUp, uniqueEmail, uniqueName, type Harness } from './auth-helpers';

const HOUR = 3_600;
const DAY = 86_400;

async function fillMailboxLimit(h: Harness, email: string, bucket: 'hour' | 'day'): Promise<string> {
  const svc = await h.svc();
  const { hash } = await prepare(svc, email);
  const now = svc.now();
  const window = bucket === 'hour' ? HOUR : DAY;
  await svc.db.prepare(`INSERT INTO rate_counters (key, window_start, count) VALUES (?, ?, ?)
    ON CONFLICT (key, window_start) DO UPDATE SET count = excluded.count`)
    .bind(`mailbox:${hash}:${bucket}`, now - now % window, svc.settings.get(`rate.link_per_mailbox_per_${bucket}`)).run();
  return hash;
}

async function requestLink(b: Browser, email: string): Promise<Response> {
  return b.postForm('/signin', { email, csrf: await b.csrf('/signin') });
}

function browserCookieNames(b: Browser): string[] {
  return [...b.jar.keys()].filter((name) => name.startsWith(LINK_BROWSER_COOKIE_PREFIX));
}

it('sends a distinct, single-use reserve link after sign-out and a network change', async () => {
  const h = harness();
  const { b, email, username } = await signUp(h);
  const signout = await b.postForm('/signout', { csrf: b.cookie(COOKIE.csrf)! });
  expect(signout.status).toBe(303);
  expect(b.cookie(COOKIE.session)).toBeUndefined();

  const ordinary = await requestLink(b, email);
  expect(ordinary.status).toBe(200);
  await h.drainMail();
  const ordinaryUrl = h.f.mailer.lastLink(email);
  h.f.clock.advanceSeconds(901);

  const hash = await fillMailboxLimit(h, email, 'hour');
  b.ip = nextIp();
  const stranger = new Browser(h, b.ip);
  expect((await requestLink(stranger, email)).status).toBe(429);
  h.f.human.mode = 'invalid';
  expect((await requestLink(b, email)).status).toBe(403);
  h.f.human.mode = 'pass';
  const reserve = await requestLink(b, email);
  expect(reserve.status).toBe(ordinary.status);
  expect(await reserve.text()).toContain('Check your mail');
  expect(b.cookie(COOKIE.session)).toBeUndefined();
  expect(await one('SELECT COUNT(*) AS n FROM login_links WHERE email_hash = ? AND browser_reserve = 1', hash)).toEqual({ n: 1 });
  await h.drainMail();
  const reservedUrl = new URL(h.f.mailer.lastLink(email));
  expect(reservedUrl.href).not.toBe(ordinaryUrl);
  const latest = h.f.mailer.to(email).slice(-2);
  expect(latest.map((mail) => mail.subject)).toEqual(['Your sign-in link', 'Your sign-in link']);
  expect(latest.every((mail) => /Request [0-9a-f]{16}/.test(mail.text))).toBe(true);
  expect(new Set(latest.map((mail) => /Request [0-9a-f]{16}/.exec(mail.text)?.[0])).size).toBe(2);

  const preview = await stranger.get(reservedUrl.href.replace(ORIGIN, ''));
  expect(await preview.text()).toContain(`Sign in to the existing account <strong>${username}</strong>`);
  expect(browserCookieNames(stranger)).toEqual([]);
  const fields = { t: reservedUrl.searchParams.get('t')!, p: reservedUrl.searchParams.get('p')!, csrf: stranger.cookie(COOKIE.csrf)! };
  const redeemed = await stranger.postForm('/auth/link', fields);
  expect(redeemed.status).toBe(303);
  expect(redeemed.headers.getSetCookie()).toContainEqual(expect.stringMatching(/^__Host-linkbrowser-[a-f0-9]{64}=[A-Za-z0-9_-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000$/));
  expect(stranger.cookie(COOKIE.session)).toBeDefined();
  expect((await b.postForm('/auth/link', { ...fields, csrf: b.cookie(COOKIE.csrf)! })).status).toBe(410);
  expect(b.cookie(COOKIE.session)).toBeUndefined();
});

it('shares one rolling reserve across verified browsers and retains it beyond link cleanup', async () => {
  const h = harness({ settings: { rate_counter_keep_s: HOUR } });
  const { b, email } = await signUp(h);
  const other = new Browser(h);
  expect((await requestLink(other, email)).status).toBe(200);
  await h.drainMail();
  const signInLink = new URL(h.f.mailer.lastLink(email));
  const csrf = await other.csrf(signInLink.pathname + signInLink.search);
  expect((await other.postForm('/auth/link', { csrf, t: signInLink.searchParams.get('t')!, p: signInLink.searchParams.get('p')! })).status).toBe(303);
  expect(browserCookieNames(other)).toHaveLength(1);

  const hash = await fillMailboxLimit(h, email, 'day');
  const requests = await Promise.all([requestLink(b, email), requestLink(other, email)]);
  expect(requests.map((response) => response.status).sort()).toEqual([200, 429]);
  h.f.clock.advanceSeconds(DAY - 1);
  await housekeepAccounts(await h.svc());
  expect(await one('SELECT id FROM login_links WHERE email_hash = ?', hash)).toBeNull();
  await fillMailboxLimit(h, email, 'day');
  expect((await requestLink(other, email)).status).toBe(429);
  h.f.clock.advanceSeconds(1);
  await fillMailboxLimit(h, email, 'day');
  expect((await requestLink(other, email)).status).toBe(200);
});

it('requires a fresh proof for the current mailbox and limits the reserve to sign-in', async () => {
  const h = harness();
  const { b, email } = await signUp(h);
  const svc = await h.svc();
  const hash = await fillMailboxLimit(h, email, 'hour');
  const signup = await b.postForm('/signup', { email, username: uniqueName(), csrf: await b.csrf('/signup') });
  expect(signup.status).toBe(429);
  const otherEmail = uniqueEmail();
  await fillMailboxLimit(h, otherEmail, 'hour');
  expect((await requestLink(b, otherEmail)).status).toBe(429);
  const cookieName = browserCookieNames(b)[0]!;
  const proof = b.cookie(cookieName)!;
  b.jar.set(cookieName, (proof[0] === 'A' ? 'B' : 'A') + proof.slice(1));
  expect((await requestLink(b, email)).status).toBe(429);
  b.jar.set(cookieName, proof);

  for (const bucket of ['hour', 'day']) {
    h.settings[`rate.link_per_mailbox_per_${bucket}`] = 0;
    expect((await requestLink(b, email)).status).toBe(429);
    delete h.settings[`rate.link_per_mailbox_per_${bucket}`];
  }
  // Reverification invalidates the proof, even if the browser still holds its cookie.
  await svc.db.prepare('UPDATE accounts SET email_verified_at = ? WHERE email_hash = ?').bind(svc.now() + 1, hash).run();
  expect((await requestLink(b, email)).status).toBe(429);
  expect(await one('SELECT id FROM link_browser_proofs WHERE browser_hash = ?', cookieName.slice(LINK_BROWSER_COOKIE_PREFIX.length))).toBeNull();
  h.f.clock.advanceSeconds(30 * DAY);
  await fillMailboxLimit(h, email, 'hour');
  expect((await requestLink(b, email)).status).toBe(429);
  expect(await one('SELECT id FROM rate_counters WHERE key = ?', `browser-link-reserve:${hash}`)).toBeNull();
});

it('remembers independent proofs through concurrent first confirmations and later sign-ins', async () => {
  const h = harness();
  const b = new Browser(h);
  const emails: string[] = [];
  for (let i = 0; i < 10; i++) emails.push((await signUp(h)).email);
  async function linkFor(email: string): Promise<URL> {
    expect((await requestLink(b, email)).status).toBe(200);
    await h.drainMail();
    return new URL(h.f.mailer.lastLink(email));
  }
  async function redeem(url: URL, csrf: string): Promise<number> {
    const response = await b.postForm('/auth/link', { csrf, t: url.searchParams.get('t')!, p: url.searchParams.get('p')! });
    return response.status;
  }

  const first = await linkFor(emails[0]!);
  const second = await linkFor(emails[1]!);
  const csrf = await b.csrf('/signin');
  expect(await Promise.all([redeem(first, csrf), redeem(second, csrf)])).toEqual([303, 303]);
  expect(browserCookieNames(b)).toHaveLength(2);

  h.f.clock.advanceSeconds(DAY);
  for (const email of emails.slice(2)) {
    const link = await linkFor(email);
    expect(await redeem(link, await b.csrf(link.pathname + link.search))).toBe(303);
  }
  expect(browserCookieNames(b)).toHaveLength(2);

  h.f.clock.advanceSeconds(29 * DAY - 1);
  for (const email of emails.slice(0, 2)) {
    await fillMailboxLimit(h, email, 'hour');
    expect((await requestLink(b, email)).status).toBe(200);
  }
  h.f.clock.advanceSeconds(1);
  // The browser fixture retains the cookies. The server must still expire each proof on time.
  const deniedEmail = emails[0]!;
  const hash = await fillMailboxLimit(h, deniedEmail, 'hour');
  await (await h.svc()).db.prepare('DELETE FROM rate_counters WHERE key = ?').bind(`browser-link-reserve:${hash}`).run();
  expect((await requestLink(b, deniedEmail)).status).toBe(429);
  await housekeepAccounts(await h.svc());
  expect(await one('SELECT COUNT(*) AS n FROM link_browser_proofs WHERE expires_at <= ?', h.f.clock.nowSeconds())).toEqual({ n: 0 });
});

it('can use the reserve at the rolling SQL limit and rolls it back when the outbox refuses the mail', async () => {
  const h = harness();
  const { b, email } = await signUp(h);
  const svc = await h.svc();
  const { hash } = await prepare(svc, email);
  const account = await one<{ id: number }>('SELECT id FROM accounts WHERE email_hash = ?', hash);
  await svc.db.batch([await outboxStatement(svc, { accountId: account!.id, to: email, template: 'link_no_account', data: {} })]);
  const set = svc.db.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value');
  // The signup link already fills the rolling SQL allowance in this fixture.
  await set.bind('rate.link_per_mailbox_per_day', '1', svc.now()).run();
  await set.bind('outbox_per_account_max', '1', svc.now()).run();
  const refused = await requestLink(b, email);
  expect(refused.status).toBe(429);
  expect(await refused.text()).toContain('mails waiting for one account');
  expect(await one('SELECT id FROM rate_counters WHERE key = ?', `browser-link-reserve:${hash}`)).toBeNull();
  expect(await one('SELECT id FROM login_links WHERE email_hash = ? AND browser_reserve = 1', hash)).toBeNull();
  await set.bind('outbox_per_account_max', '50', svc.now()).run();
  expect((await requestLink(b, email)).status).toBe(200);
  expect(await one('SELECT id FROM rate_counters WHERE key = ?', `browser-link-reserve:${hash}`)).not.toBeNull();
});
