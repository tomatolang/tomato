import { LINK_BROWSER_COOKIE_PREFIX, setCookie } from '../web/cookies';
import { credentialHash, randomCredential } from './credentials';
import type { Svc } from './svc';

const PROOF_TTL_S = 30 * 86_400;
export type LinkBrowserCookies = ReadonlySet<string>;

export function readLinkBrowsers(request: Request): LinkBrowserCookies {
  const cookies = new Set<string>();
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [name, raw] = part.trim().split('=', 2);
    if (!name?.startsWith(LINK_BROWSER_COOKIE_PREFIX) || raw === undefined) continue;
    const hash = name.slice(LINK_BROWSER_COOKIE_PREFIX.length);
    if (/^[a-f0-9]{64}$/.test(hash) && /^[A-Za-z0-9_-]{43}$/.test(raw)) cookies.add(raw);
  }
  return cookies;
}

export async function browserMailbox(svc: Svc, cookies: LinkBrowserCookies, emailHash: string): Promise<{ accountId: number; verifiedAt: number } | undefined> {
  const hashes = await Promise.all([...cookies].map(credentialHash));
  const proof = await svc.db.prepare(`SELECT a.id AS accountId, a.email_verified_at AS verifiedAt
    FROM accounts a JOIN link_browser_proofs p ON p.account_id = a.id
    WHERE a.email_hash = ? AND a.status = 'active' AND a.email_verified_at IS NOT NULL AND p.expires_at > ?
      AND p.browser_hash IN (SELECT value FROM json_each(?))`)
    .bind(emailHash, svc.now(), JSON.stringify(hashes)).first<{ accountId: number; verifiedAt: number }>();
  return proof ?? undefined;
}

/** Each browser ID has its own cookie name so even first use in concurrent tabs preserves both confirmations. */
export async function linkBrowserProof(svc: Svc, cookies: LinkBrowserCookies, account: { id: number } | { username: string }): Promise<{ cookie: string; statement: D1PreparedStatement }> {
  const raw = cookies.values().next().value ?? randomCredential(svc.deps.random);
  const hash = await credentialHash(raw);
  const expires = svc.now() + PROOF_TTL_S;
  const statement = 'id' in account
    ? svc.db.prepare(`INSERT INTO link_browser_proofs (account_id, browser_hash, expires_at) VALUES (?, ?, ?)
        ON CONFLICT (account_id, browser_hash) DO UPDATE SET expires_at = MAX(expires_at, excluded.expires_at)`).bind(account.id, hash, expires)
    : svc.db.prepare(`INSERT INTO link_browser_proofs (account_id, browser_hash, expires_at)
        SELECT id, ?, ? FROM accounts WHERE username = ?`).bind(hash, expires, account.username);
  return { cookie: setCookie(`${LINK_BROWSER_COOKIE_PREFIX}${hash}`, raw, { maxAgeS: PROOF_TTL_S }), statement };
}
