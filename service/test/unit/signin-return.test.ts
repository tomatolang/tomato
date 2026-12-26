import { expect, it } from 'vitest';
import { returnTo } from '../../src/auth/return-to';
import { TURNSTILE_TEST_SITEKEY_PASS } from '../fakes/fake-turnstile';
import { SoftwareAuthenticator, type RequestOptions } from '../fakes/software-authenticator';
import { Browser, harness, ORIGIN, signUp } from './auth-helpers';
import { providerHarness } from './provider-helpers';
import { addPasskey, optionsOn } from './passkey-helpers';

function fields(page: string, action: string): Record<string, string> {
  const form = page.split('action="' + action + '">')[1]!.split('</form>')[0]!;
  return Object.fromEntries([...form.matchAll(/type="hidden" name="(\w+)" value="([^"]*)"/g)]
    .map((m) => [m[1], m[2]!.replaceAll('&amp;', '&')]));
}

async function signin(b: Browser, path: string): Promise<string> {
  const res = await b.get(path);
  expect(res.status).toBe(303);
  expect(res.headers.get('location')).toBe('/signin?returnTo=' + encodeURIComponent(path));
  return (await b.get(res.headers.get('location')!)).text();
}

it('opens the verification form even when the mail link is opened in another browser', async () => {
  const h = harness({ settings: { 'turnstile.site_key': TURNSTILE_TEST_SITEKEY_PASS } });
  const { email } = await signUp(h);
  const b = new Browser(h);
  const path = '/account/verification?from=cli&value=a%2Bb';
  const page = await signin(b, path);
  expect((await b.postForm('/signin', { ...fields(page, '/signin'), email })).status).toBe(200);
  await h.drainMail();
  const other = new Browser(h);
  const preview = await other.get(h.f.mailer.lastLink(email).replace(ORIGIN, ''));
  const done = await other.postForm('/auth/link', fields(await preview.text(), '/auth/link'));
  expect(done.headers.get('location')).toBe(path);
  const form = await other.get(path);
  expect(form.status).toBe(200);
  expect(await form.text()).toContain('Send verification request');
});

it('carries the page through both passkey forms', async () => {
  const h = harness();
  const auth = new SoftwareAuthenticator();
  await addPasskey((await signUp(h)).b, auth);
  const b = new Browser(h);
  const page = await signin(b, '/account/tokens');
  const action = '/auth/passkey/options';
  const ceremony = await (await b.postForm(action, fields(page, action))).text();
  const response = await auth.get(optionsOn<RequestOptions>(ceremony), {});
  const done = await b.postForm('/auth/passkey', { ...fields(ceremony, '/auth/passkey'), response });
  expect(done.headers.get('location')).toBe('/account/tokens');
});

it('resumes recovery and ignores a forged destination at submission', async () => {
  const h = harness();
  const { codes } = await signUp(h);
  for (const tamper of [false, true]) {
    const b = new Browser(h);
    const page = await signin(b, '/account/verification');
    const link = page.match(/href="(\/signin\/recovery[^"]*)"/)![1]!;
    const form = fields(await (await b.get(link)).text(), '/signin/recovery');
    if (tamper) form.returnTo = '//outside.test';
    const done = await b.postForm('/signin/recovery', { ...form, code: codes[tamper ? 1 : 0]! });
    expect(done.headers.get('location')).toBe(tamper ? '/account' : '/account/verification');
  }
});

it('keeps one trailing slash and the device code through sign-in', async () => {
  const h = harness();
  const { codes } = await signUp(h);
  for (const [i, path] of ['/account/verification/', '/device/?code=ABCD'].entries()) {
    const b = new Browser(h);
    const page = await signin(b, path);
    const link = page.match(/href="(\/signin\/recovery[^"]*)"/)![1]!;
    const form = fields(await (await b.get(link)).text(), '/signin/recovery');
    const done = await b.postForm('/signin/recovery', { ...form, code: codes[i]! });
    expect(done.headers.get('location')).toBe(path);
  }
});

it('only accepts bounded local account and device paths', () => {
  expect(returnTo('/device?code=ABCD')).toBe('/device?code=ABCD');
  for (const value of [undefined, 1, 'https://outside.test/', '//outside.test', '/\\outside.test', '/%2foutside.test',
    '/account/..//outside.test', '/account/%2e%2e/else', '/auth/github/start', '/account\n', '/account?x=%0d%0a',
    '/account//', '/device//?code=ABCD', '/account#fragment', '/account?' + 'x'.repeat(513)]) expect(returnTo(value)).toBeNull();
});

it('returns after GitHub links by verified email and ignores callback overrides', async () => {
  const h = await providerHarness();
  const { email } = await signUp(h);
  const b = new Browser(h);
  const page = await signin(b, '/account/verification');
  const link = page.match(/href="(\/auth\/github\/start[^"]*)"/)![1]!.replaceAll('&amp;', '&');
  const start = await b.get(link);
  const url = start.headers.get('location')!;
  expect(url).not.toContain('verification');
  const callback = new URL(h.github.consent(url, { id: 123, emails: [{ email, primary: true, verified: true }] }));
  callback.searchParams.set('returnTo', '/account/tokens');
  const done = await b.get(callback.pathname + callback.search);
  expect(done.headers.get('location')).toBe('/account/verification');
});
