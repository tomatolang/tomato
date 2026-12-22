# Independent Seeds launch audit

The December 2026 stage 14 audit covered the Node and SQLite origin on Biggie, deployed in rootless Podman behind a Cloudflare Tunnel. An independent auditor reviewed the service. The launch task implemented the fixes and landed the launch source at `4b04f348b`. The final candidate had no open High or Critical finding.

## Candidate and verification

| | Verified value |
| --- | --- |
| Audited source | `73ad6a4da6b0b2cccd9511951f2651b6d69c6c37` |
| Exact Podman image ID | `3754e4d2e9a340b301b4668d552c3e7f96d585f6e831935d18c1f711c0ad7f09` |
| Image Node version | `v22.23.5` |
| Origin bundle SHA-256 | `b160acd32e55b80755a92e5217d0cfb6dfb312011e0eb4865de30d66089164ae` |
| Source checkpoint for the standard test suite | `fe616c3f` |

The December 21 recheck exported the audited revision and rebuilt `dist/origin.mjs` with the image's Node binary. Following `service/origin/Containerfile`, it copied `package.json`, `package-lock.json`, `.npmrc`, `src/`, and `origin/` into the build directory. The result matched `/app/dist/origin.mjs` inside the image byte for byte. A build from the full service directory picked up its TypeScript configuration and emitted different JavaScript for the shutdown handler. Use the Containerfile's inputs when comparing the bundle.

Typecheck, lint, and the working-tree secret scan passed. The standard suites passed **3,426 tests across 69 files**. The checkpoint `fe616c3f` differs from the audited revision only in the corrected expectation in `service/test/unit/seed-pure.test.ts`. The first static run used an archive without a Git index. All 109 static tests passed after rerunning with an index for the test checkpoint. The unit and integration suites passed 3,278 and 39 tests respectively.

The [Full Seeds launch task](byre-app://task/tskPFeWfWKJb4q) links the delivery record under **Audit acceptance and live controls**. The record's **Reviewed written audit and decision status** reports 440 passing audit checks, two expected residual failures for R-1 and R-2, and zero unexpected failures for candidate `73ad6a4d` before cutover. **Findings with remediation** records each A-number outcome. **Independent final exact-runtime result** records the A-12 retest on the final image. The December 21 recheck covers the bundle and standard suites.

## Findings and remediation

Paths are relative to `service/`. The A-numbers identify the entries in **Findings with remediation** in the launch delivery record. The original auditor recorded the first passing remediation on `9dd2e8c9` for A-01 through A-05, A-07 and A-08, on `81761852` for A-09, on `27560b28` for A-10, and on `73ad6a4d` for A-12. The final audit reran the checks on `73ad6a4d`.

| Finding | Severity | Source | Impact | Fixed behavior and retest | Original audit group |
| --- | --- | --- | --- | --- | --- |
| A-01 | High | `src/web/seeds/markdown.ts` | Markdown page rendering could stall the origin. The original end-to-end measurement recorded a health response waiting 6.9 seconds behind a page render on `774cb818`. | **Bounded Markdown rendering and origin responsiveness** passed on `9dd2e8c9`. The retest recorded linear rendering work for the formerly slow lines. | `dos` |
| A-02 | Medium | `src/routes/auth.ts` | Device sign-in approval omitted the recent-sign-in check. | Approval requires a recent sign-in. `test/unit/tokens.test.ts` covers fresh sign-in for device approval, including refusal of stale approval. | `auth` |
| A-03 | Medium | `origin/mail.ts`, `src/mail/outbox.ts` | Mail pressure could exhaust the shared allowance and cause safety notices to be lost. | The budget protects mail classes and defers safety notices. The mail checks covered exhausted budgets and later delivery from the outbox. | `limits` |
| A-04 | Low | `src/routes/registry-seeds.ts`, `src/seed/pagetext.ts` | Address redaction could take quadratic time. | The redaction path avoids repeated scans of the same input. The bounded-work check passed with redaction still applied. | `dos` |
| A-05 | Medium | `origin/server.ts` | Slow request bodies could tie up origin request slots. | The origin caps concurrency and enforces a body-read deadline. The retest checked slot refusal, release and the reserved local health slot. | `dos` |
| A-07 | Low | `src/auth/device.ts` | Overlapping device polls could discard a user's approval. | **Device approval under overlapping polls** passed on `9dd2e8c9`, with exactly one successful delivery and no lost approval. The ordinary device flow in `test/unit/tokens.test.ts` verifies approval and one-time delivery. | `auth` |
| A-08 | Low | `src/routes/registry-seeds.ts` | SSH pointer validation allowed usernames that could be interpreted as command options. | The pointer validator rejects option-like usernames. The check covered ordinary pointers and rejected usernames. | `ssrf` |
| A-09 | Medium | `origin/server.ts` | IPv6 clients could evade the intended per-visitor concurrency limit. | The limiter groups visitors within an IPv6 /64. The retest checked same-prefix accounting. | `dos` |
| A-10 | Low | `src/git/tree.ts` | Distinct Git names could alias after Unicode normalization. | The walker rejects portable-name collisions. The tree checks covered case folding, Unicode normalization and nested paths. | `gitcontent` |
| A-12 | Low | `src/git/tree.ts` | Collision checking missed some sibling directory names. | Sibling names are checked even when an entry is excluded from the published tree. The retest covered sibling collisions and omission of excluded descendants. The landed `test/unit/seed-pure.test.ts` also checks sibling directory collisions. | `gitcontent` |

## Coverage under architecture §25.3

| Check | Status and original evidence | Original results record |
| --- | --- | --- |
| Email links | Pass. Checked session and browser binding, one-time use and expiry. Reviewed uniform responses and timing behavior for existing and absent accounts. `test/unit/sessions.test.ts` covers the ordinary email sign-in and session flow. | `auth` |
| Device and recovery codes | Pass after A-02 and A-07. Checked freshness, one-time consumption under concurrency, rejected invalid codes and preserved approved device state. The standard suite includes `test/unit/tokens.test.ts` and `test/unit/recovery-codes.test.ts`. | `auth` |
| Human checks | Pass. Checked single-use proof of work and Turnstile response handling in fixtures. The service's declared schemes are also covered by `test/node/static/human-schemes.test.ts`. | `limits` |
| Passkeys | Pass. The original **Passkeys** check group covered 15 refusal cases, including challenge use, origin and relying-party binding, credential ownership and session creation. The standard suite includes `test/unit/passkeys.test.ts` and `test/unit/passkey-verify.test.ts`. | `passkey` |
| Provider availability | Pass. The original production configuration left optional providers disabled. Controlled protocol checks used five simulated providers, described below. | `auth`, `providers` |
| Session management | Pass. Checked fixation, idle expiry, revocation, sign-out and recent sign-in for sensitive changes. The accepted sliding lifetime is documented below. | `auth` |
| CSRF | Pass. The original runtime check exercised 42 method/path entries, including anonymous forms. See the separate declaration census, provider checks and reviewer controls in the route inventory. | `access`, `providers`, `reviewer` |
| Access control | Pass. Checked session and token scope, account and seed ownership, and session-only token creation. The separate **Access JWT and reviewer roles** check group recorded 18 JWT refusals and verified the reviewer and administrator boundary. The standard suite includes `test/unit/registry-api.test.ts` and `test/node/integration/review.test.ts`. | `access`, `reviewer` |
| SQL injection | Pass. Reviewed bound parameters and validation of values used to select queries. | Source and migration review |
| HTML and headers | Pass. Inspected rendering and escaping, CSP on 24 pages, and response headers. Separately checked mail header and link handling. | `web` |
| TOML and archive paths | Pass. Checked serialization, parsing and path validation. The related SSH pointer issue A-08 was fixed. | `gitcontent`, `ssrf` |
| Git fetch targets | Pass. The `ssrf` checks covered 84 address and name spellings and redirect admission in the shared Git HTTP wrapper. The `transport` checks separately covered DNS admission and pinning with 25 private and 22 public boundary addresses. The disposable-container run checked refusal of unsafe production settings. The standard suite includes `test/unit/git-url.test.ts` and `test/node/integration/git-http.test.ts`. | `ssrf`, `transport`, Container controls |
| Tar and Git packs | Pass. Checked decompression bounds, malformed and truncated content, object-size validation, delta-chain limits, paths and links. Portable-name failures A-10 and A-12 were fixed. The standard suite includes `test/unit/git-pack.test.ts` and `test/unit/seed-pure.test.ts`. | `gitcontent`, Standard pack and host checks |
| Business-logic races | Pass in targeted concurrent checks. Covered caps, rate limits, one-time link and device state, single-use proof of work and idempotency. A-03 and A-07 were fixed. | `limits`, `auth` |
| Randomness, comparisons and seals | Pass. Reviewed the source of random values, comparisons of secrets, and the use of authenticated sealing. | Cryptographic source review |
| Signatures | Pass. Verified SSH and Ed25519 signatures with independent implementations and checked token validation in the applicable auth paths. | `translog` |
| Transparency log | Pass. The original small HTTP fixture checked proof rate enforcement. A separate 70,000-leaf generator fixture measured tile reads and verified sampled inclusion and consistency proofs independently. The audit also checked rewritten history detection. The standard `test/unit/translog.test.ts` covers canonical leaves and transactional append behavior. | `translog` |
| Data at rest and in logs | Pass within the test fixtures. Checked persisted tables and collected logs for email addresses, tokens and codes where the design excludes them. | `privacy` |
| Secrets in the repository and the image | Pass within the scan scope. Checked the current tree, built bundle and image. History scanning covered private-key patterns repository-wide and broader patterns on service-related paths. R-4 tracks the historical runtime boundary. | Secret scans |
| Dependencies and licensing | Pass with R-7. The lockfile and installed npm license results are below. The audit did not consult advisory databases. | Dependency inventory |
| Configuration | Pass. Checked live headers, cookie settings, the deploy guard, startup refusals and alignment of service secrets with the runbook. See `test/node/static/no-deploy.test.ts` and the 34-check container record below. | `web`, Container controls, Static guards |
| Availability | A-01, A-04, A-05 and A-09 fixed and retested. R-2, R-5 and R-6 cover the remaining distributed-demand and capacity risks. | `dos`, `gitcontent`, `translog` |

The table records the original check groups and observed results on the audited candidate. The launch delivery record supplies the image-level outcome for that run. Its **Production witness** companion in the launch task independently verifies the signature, checkpoint, inclusion proof and bytes of the first production publication.

The provider checks distinguished shared state and provider-specific validation. All five simulated providers exercised request construction, redirect URI and sealed callback state. Google, GitLab, GitHub and Microsoft each exercised callback replay refusal and PKCE binding. Google and GitLab ran individual ID-token validation cases. GitLab also exercised issuer and key isolation, self-managed issuer configuration and its address-linking rules. GitHub checked primary verified addresses. Microsoft checked tenant and verified-address claims. Apple checked its POST callback, sealed hand-over, first-sign-in data and relay-address handling. Signed-in linking was checked for session binding and recent sign-in in the shared flow.

## Original audit results appendix

The original group names below identify the audit evidence summarized in the findings and coverage tables. The outcomes are historical observations, distinct from the December 21 run of the standard suites. Fixture code and reproduction payloads are outside this report. Unless a row gives an earlier checkpoint, the recorded outcome refers to the final candidate `73ad6a4d`. The launch delivery record's **Reviewed written audit and decision status** gives the overall result.

| Original group or record | Recorded observations and checkpoints |
| --- | --- |
| `dos` | A-01 page rendering and origin responsiveness, A-04 address-redaction work, and A-05 request-slot release passed after fixes in `9dd2e8c9`. The A-09 same-prefix visitor accounting check passed in `81761852`. The final candidate retained those results. |
| `auth` | A-02 fresh device approval and A-07 one-time approval under overlapping polls passed in `9dd2e8c9`. The final pass also checked account-link binding and expiry, recovery and device code use, provider-disabled behavior, enumeration, and session revocation. |
| `limits` | A-03 preserved safety notices for later delivery when mail was deferred in `9dd2e8c9`. The final pass checked proof-of-work and human-check reuse, idempotency, and concurrent budgets. The shared mail allowance was still exhaustible as documented in R-1. |
| `ssrf` | A-08 pointer validation passed in `9dd2e8c9`. At `73ad6a4d`, the URL-policy and API checks covered 84 address and name spellings. The separate redirect cases in this group exercised the shared Git HTTP wrapper's validation of redirect targets. |
| `transport` | At `73ad6a4d`, the Node transport checks verified DNS admission before connecting and connection pinning after admission, with 25 private and 22 public boundary addresses. |
| `gitcontent` | A-10 portable tree-name validation passed in `27560b28`. A-12 sibling checks passed in `73ad6a4d`, including ambiguity beside the omitted root builds directory and exclusion of that directory's descendants. The final audit also checked TOML and tar handling and malformed Git objects. |
| `passkey` | Fifteen refusal cases passed alongside successful enrollment and sign-in controls. The original checks covered origin, challenge, user binding and credential ownership. |
| `providers` | The simulated-provider checks passed. They covered the five provider request and callback flows and the provider-specific cases listed above, including per-provider PKCE and callback replay for the four PKCE providers. |
| `access` | The non-GET/HEAD router snapshot recorded 46 entries and the CSRF loops exercised 42. Invalid form binding was refused in that check, alongside the route ownership and token-scope checks. |
| `reviewer` | The Access JWT validation checks recorded 18 refusals and passed the reviewer and administrator role-boundary checks. |
| `web` | Rendering, HTML escaping, CSP and headers passed across 24 pages. The mail checks covered safe headers and links. |
| `translog` | Verified the head signature with OpenSSH and the checkpoint signature with Ed25519. History rewrite checks passed. **HTTP rate enforcement** used the small endpoint fixture and checked that computed proofs count against the requesting address. **Proof generator correctness and tile reads** used a 70,000-leaf log backed by an in-memory tile map. The sampled inclusion proofs matched an independent RFC 6962 implementation, consistency proofs passed an independently written RFC 9162 verifier, and the sampled proofs read at most 24 tiles each. Both checks ran against `73ad6a4d`. |
| `privacy` | The test-table and collected-log scans found no raw addresses, tokens or codes in the locations where the design forbids them. |
| Source and migration review | Reviewed SQL parameters and migration lint results. The candidate lint passed. |
| Cryptographic source review | Reviewed randomness, secret comparisons and authenticated sealing. The independent signature and proof outcomes are recorded under `translog`. |
| Container controls | The 34 disposable-container checks passed on `27560b28`. See **Biggie and Tunnel evidence** for the separate final-image and live observations. |
| Standard pack and host checks | `test/unit/git-pack.test.ts` and `test/node/integration/hostile-hosts.test.ts` passed in the standard suites. They are separate from the `gitcontent` audit checks. |
| Secret scans | The working-tree guard passed and the scans found no production credentials in the bundle or image. History scope is recorded in the checklist above. R-4 concerns the historical file-access boundary. |
| Dependency inventory | The candidate lockfile and npm package manifests yielded the counts and license classifications presented below. |
| Static guards | Typecheck, lint, the secret scan and the standard deploy guard passed. |

## Route inventory

A declaration census at the audited revision `73ad6a4d` found **83 guarded method/path entries**, of which **48** are marked state-changing. This includes two provider GETs. The census covers the account, registry and site form declarations. The asset, health, signed-index and reviewer dispatchers sit outside those declarations. The declaration checks in `test/unit/sessions.test.ts` and `test/unit/registry-api.test.ts` check the account and registry tables for CSRF and rate-limit rules or explicit rationale. The inventory below also includes the site form table.

The original runtime route snapshot counted **46 non-GET/HEAD entries**. The CSRF loops exercised **42**, including anonymous browser forms. Four cookie-independent API entries were omitted from those loops and covered by the abuse and admission checks. The state-changing GET callback and continuation were checked in the provider protocol fixtures. The reviewer dispatcher and its origin role checks were exercised separately. These counts describe different checks.

The table gives declaration-level controls and identifies the effective handler or delegated API controls where they add admission requirements. Session CSRF checks apply to session callers. When `src/routes/guard.ts` authenticates a bearer caller, it also applies `rate.token_per_minute` and `rate.token_burst` per token, with audited defaults of 60 per minute and 10 per second. These limits are in addition to route-specific rules. Registry token scopes are `publish` for seed submission, refresh, source change and withdrawal, `yank` for yank and undo, and `names` for short names. The API restricts seed-scoped tokens to their named seed. Verification and `/api/v1/me` require a whole-account `read-account` token if called with a token. Private seed responses allow appropriately scoped `read-account` or `publish` access. The rate column uses the setting keys from the audited source. GET routes use the same handler and policy for HEAD.

### Account and sign-in

| Method and path | Admission | CSRF or binding | Route rate rule or rationale |
| --- | --- | --- | --- |
| `GET /signup` | Anonymous | None | A read of a static form |
| `POST /signup` | Anonymous | Anonymous form | `rate.signup_per_ip_per_day`, `rate.signin_link_per_ip_per_hour` |
| `GET /signin` | Anonymous | None | A read of a static form |
| `POST /signin` | Anonymous | Anonymous form | `rate.signin_link_per_ip_per_hour` |
| `GET /auth/link` | Anonymous | None | `rate.link_confirm_per_ip_per_hour` |
| `POST /auth/link` | Anonymous | Anonymous form | `rate.link_confirm_per_ip_per_hour` |
| `GET /account` | Session | None | One indexed read of the signed-in account |
| `POST /signout` | Session | Session CSRF | `rate.account_change_per_account_per_hour` |
| `POST /signout/all` | Session | Session CSRF | `rate.account_change_per_account_per_hour` |
| `POST /account/delete` | Session, recent sign-in | Session CSRF | `rate.account_change_per_account_per_hour` |
| `POST /account/notices` | Session | Session CSRF | `rate.account_change_per_account_per_hour` |
| `POST /account/methods/unlink` | Session, recent sign-in | Session CSRF | `rate.account_change_per_account_per_hour` |
| `GET /auth/signup/provider` | Anonymous | None | A read of a form from the sealed pending cookie |
| `POST /auth/signup/provider` | Anonymous | Anonymous form | `rate.signup_per_ip_per_day`, `rate.provider_signup_per_ip_per_hour` |
| `GET /auth/:provider/start` | Anonymous | None | `rate.provider_start_per_ip_per_hour` |
| `POST /auth/:provider/start` | Session, recent sign-in | Session CSRF | `rate.provider_start_per_ip_per_hour` |
| `GET /auth/:provider/callback` | Sealed provider state | Sealed callback state | `rate.provider_callback_per_ip_per_hour` |
| `POST /auth/:provider/callback` | Sealed provider state | Sealed callback state | `rate.provider_callback_per_ip_per_hour` |
| `GET /auth/:provider/continue` | Sealed provider state | Sealed one-time hand-over | `rate.provider_callback_per_ip_per_hour` |
| `GET /device` | Session | None | `rate.device_approve_per_account_per_hour` |
| `POST /device` | Session, recent sign-in | Session CSRF | `rate.device_approve_per_account_per_hour` |
| `GET /.well-known/apple-developer-domain-association.txt` | Anonymous | None | A static text read from a setting |
| `POST /account/passkeys/new` | Session, recent sign-in | Session CSRF | `rate.account_change_per_account_per_hour` |
| `POST /account/passkeys` | Session | Session CSRF | `rate.account_change_per_account_per_hour` |
| `POST /account/passkeys/remove` | Session, recent sign-in | Session CSRF | `rate.account_change_per_account_per_hour` |
| `POST /auth/passkey/options` | Anonymous | Anonymous form | `rate.passkey_options_per_ip_per_hour` |
| `POST /auth/passkey` | Anonymous | Anonymous form | `rate.passkey_signin_per_ip_per_hour` |
| `GET /signin/recovery` | Anonymous | None | A read of a static form |
| `POST /signin/recovery` | Anonymous | Anonymous form | `rate.recovery_code_per_ip_per_hour` |
| `POST /account/recovery-codes` | Session, recent sign-in | Session CSRF | `rate.account_change_per_account_per_hour` |
| `POST /account/email` | Session, recent sign-in | Session CSRF | `rate.account_change_per_account_per_hour`, `rate.email_change_per_account_per_day` |
| `GET /account/email/confirm` | Session | None | Reads one row of the signed-in account; the POST that confirms is limited |
| `POST /account/email/confirm` | Session | Session CSRF | `rate.account_change_per_account_per_hour` |
| `POST /account/email/cancel` | Session | Session CSRF | `rate.account_change_per_account_per_hour` |
| `GET /account/recovery/confirm` | Anonymous | None | Renders a static confirmation form; the POST consumes the token and is limited |
| `POST /account/recovery/confirm` | Anonymous | Anonymous form | `rate.recovery_confirm_per_ip_per_hour` |
| `POST /account/recovery/cancel` | Session | Session CSRF | `rate.account_change_per_account_per_hour` |
| `GET /api/v1/tokens` | Session | None | One indexed read of the signed-in account |
| `POST /api/v1/tokens` | Session, recent sign-in | Session CSRF | `rate.account_change_per_account_per_hour` |
| `DELETE /api/v1/tokens` | Session | Session CSRF | `rate.account_change_per_account_per_hour` |
| `POST /api/v1/device` | Anonymous | None, independent of session cookies | `rate.device_per_ip_per_hour` |
| `POST /api/v1/device/token` | Device credential | None, independent of session cookies | `rate.device_token_per_ip_per_hour` |

### Registry API

| Method and path | Admission | CSRF or binding | Route rate rule or rationale |
| --- | --- | --- | --- |
| `GET /api/v1/seeds` | Public | None | No declaration-level rate limit |
| `POST /api/v1/seeds` | Session or `publish` token | Session CSRF and `list_seed` human check | `rate.list_seed_per_ip_per_day`, `rate.list_seed_per_account_per_day`, plus the shared seed poll controls when it queues an initial poll |
| `GET /api/v1/seeds/:owner/:name` | Public or authenticated | None | No declaration-level rate limit |
| `GET /api/v1/seeds/:owner/:name/versions/:version` | Public or authenticated | None | No declaration-level rate limit |
| `GET /api/v1/seeds/:owner/:name/dependents` | Public | None | No declaration-level rate limit |
| `POST /api/v1/seeds/:owner/:name/refresh` | Owner session or `publish` token for the seed | Session CSRF | `rate.refresh_per_account_per_hour` plus the seed poll controls below |
| `PUT /api/v1/seeds/:owner/:name/source` | Owner session or `publish` token for the seed | Session CSRF | `rate.registry_change_per_account_per_hour`, `rate.source_change_per_seed_per_day` (default two per seed per day), and destination-host budget and backoff |
| `DELETE /api/v1/seeds/:owner/:name` | Session or `publish` token | Session CSRF | `rate.registry_change_per_account_per_hour` |
| `POST /api/v1/seeds/:owner/:name/versions/:version/yank` | Session or `yank` token | Session CSRF | `rate.yank_per_account_per_day` |
| `DELETE /api/v1/seeds/:owner/:name/versions/:version/yank` | Session or `yank` token | Session CSRF | `rate.yank_per_account_per_day` |
| `POST /api/v1/ask` | Public | None, independent of session cookies | `rate.ask_per_ip_per_hour`. Queuing verification requires a tag lease. Queuing a fresh poll uses the shared seed poll controls. |
| `GET /api/v1/names` | Session or `names` token | None | No declaration-level rate limit |
| `POST /api/v1/names` | Session or `names` token | Session CSRF | `rate.registry_change_per_account_per_hour` |
| `DELETE /api/v1/names` | Session or `names` token | Session CSRF | `rate.registry_change_per_account_per_hour` |
| `POST /api/v1/verification` | Session or `read-account` token for the whole account | Session CSRF and `verify_request` human check | `rate.registry_change_per_account_per_hour` |
| `POST /api/v1/reports` | Public | No session CSRF. Requires the `report` human check. | `rate.report_per_ip_per_day` |
| `GET /api/v1/challenge` | Public | None | `rate.challenge_per_ip_per_hour` |
| `GET /api/v1/me` | Session or `read-account` token for the whole account | None | No declaration-level rate limit |

### Site and account forms

| Method and path | Admission | CSRF or binding | Route rate rule or rationale |
| --- | --- | --- | --- |
| `GET /` | Anonymous | None | No declaration-level rate limit |
| `GET /seeds` | Anonymous | None | No declaration-level rate limit |
| `GET /seeds/:owner/:name` | Anonymous | None | No declaration-level rate limit |
| `GET /seeds/:owner/:name/versions/:version` | Anonymous | None | No declaration-level rate limit |
| `GET /seeds/:owner/:name/dependents` | Anonymous | None | No declaration-level rate limit |
| `GET /submit` | Anonymous | None | No declaration-level rate limit |
| `GET /account/seeds` | Session | None | No declaration-level rate limit |
| `GET /account/seeds/:owner/:name` | Session | None | No declaration-level rate limit |
| `POST /account/seeds/:owner/:name/refresh` | Owner session | Session CSRF | API account limit plus the seed poll controls below |
| `GET /privacy` | Anonymous | None | No declaration-level rate limit |
| `GET /policy` | Anonymous | None | No declaration-level rate limit |
| `GET /account/notices` | Session | None | No declaration-level rate limit |
| `GET /account/verification` | Session | None | No declaration-level rate limit |
| `GET /account/verification/reply/:id` | Owner session with verification followups enabled | Read-only | No declaration-level rate limit |
| `POST /account/verification/reply/:id` | Writable owner session with verification followups enabled, request awaiting more evidence and current revision | Session CSRF and `verify_request` human check | `rate.registry_change_per_account_per_hour` |
| `POST /account/verification` | Session | Session CSRF and human check | `rate.registry_change_per_account_per_hour` in the API |
| `GET /report` | Anonymous | None | No declaration-level rate limit |
| `POST /report` | Anonymous | Anonymous form and human check | `rate.report_per_ip_per_day` in the API |
| `GET /account/names` | Session | None | No declaration-level rate limit |
| `POST /account/names` | Session with seed ownership enforced by the API | Session CSRF | `rate.registry_change_per_account_per_hour` in the API |
| `GET /account/tokens` | Session | None | No declaration-level rate limit |
| `POST /account/tokens` | Session, recent sign-in enforced by `POST /api/v1/tokens` | Session CSRF | `rate.account_change_per_account_per_hour` in the API |
| `POST /account/tokens/revoke` | Session | Session CSRF | `rate.account_change_per_account_per_hour` in the API |

The shared seed poll controls in `src/poll/triggers.ts` apply to both refresh routes and to initial publication and public asks when those handlers queue a poll. Before enqueueing a poll the handler requires a pending or active seed, no active poll lease, and a lapse of `refresh_cooldown_s` since its last poll. The audited default is 60 seconds per seed across callers. Host budget and backoff checks also apply. The verification reply handler in `src/routes/seed-forms.ts` checks account ownership on both methods. The write rechecks ownership, request state and revision when it commits the update.

### Separate dispatchers

| Method and path | Admission | CSRF or binding | Rate rule or rationale |
| --- | --- | --- | --- |
| `GET/HEAD /healthz` | Origin health handler, kept private at the public edge | Read-only | Origin admission limits with a reserved local health slot |
| `GET/HEAD /assets/fonts/quicksand-bold.woff2` | Public | Read-only | Static asset |

#### Signed index

All routes below accept GET and HEAD, are public and read-only, and need no form token. `src/registry/serve.ts` constrains requests to published objects and valid proof ranges. Stored objects have no separate route-level rate rule. The shared **proof-generation limit** counts by visitor address using `rate.log_proof_per_ip_per_hour` and `log_proof_window_s`, with audited defaults of 600 per hour. Each valid proof request reaching Biggie counts against that limit and generates the proof again, subject to `log_proof_max_tiles` (24 by default). The cache adapter installed by `origin/server.ts` always misses and discards writes. The launch task observed a Cloudflare cache hit for an immutable archived head. The launch rule also made eligible pieces cacheable and excluded proof URLs.

| Method and path | Object or rate rule |
| --- | --- |
| `GET/HEAD /index/head.toml` | Current signed-registry head metadata |
| `GET/HEAD /index/head.toml.sig` | Current head signature |
| `GET/HEAD /index/heads/:serial.toml` | Immutable archived head |
| `GET/HEAD /index/heads/:serial.toml.sig` | Immutable archived head signature |
| `GET/HEAD /index/heads/:serial.checkpoint` | Archived transparency checkpoint |
| `GET/HEAD /index/pieces/:sha256.tar` | Content-addressed index piece |
| `GET/HEAD /index/log/checkpoint` | Current transparency checkpoint |
| `GET/HEAD /index/log/tile/:level/:tilePath` | Stored hash or entry tile. `:tilePath` includes its hierarchical segments and optional partial-width suffix. |
| `GET/HEAD /index/log/proof/inclusion/:treeSize/:leafIndex` | Shared proof-generation limit |
| `GET/HEAD /index/log/proof/consistency/:firstSize/:secondSize` | Shared proof-generation limit |

#### Reviewer and administrator

Each row requires a Cloudflare Access assertion and the listed local role. GET and HEAD are read-only with no form CSRF or separate reviewer rate limit. Every POST requires the canonical Origin and a form token bound to the Access assertion and exact path. POST routes share **60 submissions per minute per reviewer identity**, including the account search form. Action handlers check the relevant target and state before writes. Account recovery also checks that the acting reviewer remains authorized. `src/review/routes.ts` defines the dispatcher, and `src/review/actions.ts`, `src/review/queues.ts` and `src/review/operations.ts` define the action checks.

| Method and path | Local role or action |
| --- | --- |
| `GET/HEAD /admin`, `/admin/` | Reviewer or admin, queue home |
| `GET/HEAD /admin/reports`, `/admin/reports/:id` | Reviewer or admin, report queue and detail |
| `GET/HEAD /admin/tags`, `/admin/tags/:id` | Reviewer or admin, tag queue and detail |
| `GET/HEAD /admin/versions`, `/admin/versions/:id` | Reviewer or admin, version search and detail |
| `GET/HEAD /admin/verification`, `/admin/verification/:id` | Reviewer or admin, verification queue and detail |
| `GET/HEAD /admin/names`, `/admin/names/:id` | Reviewer or admin, short-name queue and detail |
| `GET/HEAD /admin/accounts`, `/admin/accounts/:id` | Reviewer or admin, account queue and detail |
| `GET/HEAD /admin/lookalikes` | Reviewer or admin, flagged signup queue |
| `GET/HEAD /admin/health` | Reviewer or admin, poll status |
| `GET/HEAD /admin/audit` | Reviewer or admin, audit log |
| `GET/HEAD /admin/lists` | Reviewer or admin, read-only for reviewers |
| `GET/HEAD /admin/settings` | Admin only |
| `GET/HEAD /admin/releases/:id` | Reviewer or admin, release review |
| `POST /admin/reports/:id/{close,ask-owner,suspend,yank}` | Reviewer or admin, report decisions |
| `POST /admin/releases/:id/check` | Reviewer or admin. Also limited to four advice checks per minute per reviewer and one running advice check per origin process. |
| `POST /admin/releases/:id/rearm` | Reviewer or admin. Requires the current revision of a rejected, still-present tag with no moved commit. The shared form limit applies. |
| `POST /admin/advice/:id/{uphold,override,independent}` | Reviewer or admin, disposition of release advice |
| `POST /admin/verification/:id/{approve,ask,decline}` | Reviewer or admin, verification decisions |
| `POST /admin/names/:id/{approve,ask,refuse}` | Reviewer or admin, short-name decisions |
| `POST /admin/tags/:id/{keep,note,yank}` | Reviewer or admin, tag decisions |
| `POST /admin/accounts/search` | Reviewer or admin, protected account search |
| `POST /admin/accounts/:id/reveal` | Reviewer or admin, audited email disclosure |
| `POST /admin/accounts/:id/{recovery,cancel-recovery,complete-recovery}` | Reviewer or admin, begin, cancel or complete recovery |
| `POST /admin/accounts/:id/{cap,allow-lookalike,suspend,suspend-lookalike,reinstate}` | Reviewer or admin, account moderation |
| `POST /admin/versions/:id/{yank,unyank}` | Reviewer or admin, version moderation |
| `POST /admin/settings/change` | Admin only, operational setting change |
| `POST /admin/settings/storage` | Admin only, storage settings |
| `POST /admin/lists/{add-word,remove-word,add-domain,remove-domain}` | Admin only, reserved-word and disposable-domain controls |

## Dependency and license evidence

The inventory at `73ad6a4d` covered `service/package-lock.json` and the installed npm package manifests. The lockfile has 274 package entries excluding the root package. All 274 are integrity-locked and resolve to the npm registry. The two direct runtime dependencies are `@simplewebauthn/server` 14.1.0 and `smol-toml` 1.9.1. The complete npm runtime set has 26 entries under MIT, BSD-3-Clause, Apache-2.0 or 0BSD. Install scripts occur only in development entries for `esbuild`, `workerd` and `fsevents`, including nested copies.

Twenty-eight development-only lockfile entries report LGPL expressions. They are optional image libraries for the local Cloudflare emulator. The original image review found none of those development entries in the runtime image. This inventory does not cover the licenses of every system package in the base image or any vulnerability advisory database.

## Initial-launch risk acceptance

Davis McDowell recorded written acceptance on **December 9, 2026, at 5:45 p.m. PST**. The signed-in launch readback in **Audit acceptance and live controls** links the answer under **Davis’s written answer**. The decision covers the exact audited image for the initial free launch, after live operational controls and the dedicated service account were verified. [Full Seeds launch task](byre-app://task/tskPFeWfWKJb4q)

| ID | Severity | Accepted residual and launch controls |
| --- | --- | --- |
| R-1 | Low | The shared email allowance can still delay legitimate link mail. Safety notices defer, and enrolled passkeys and recovery codes remain available. |
| R-2 | Low | Distributed traffic can still exhaust shared origin slots. Live edge rate controls complement per-visitor and body-read limits. The launch procedures include refusal monitoring and a browse-only or maintenance fallback. |
| R-3 | Informational | Delayed no-account notices may use part of that notice class's allowance on subsequent days within retention. |
| R-4 | Medium, historical | The original runtime shared a Unix account with task agents. The live origin, credentials and Tunnel connector moved to a dedicated locked service account. The launch task verified the live boundary and retained the existing pinned signer. The acceptance covers possible exposure before isolation. |
| R-5 | Low | Distributed demand can still reach global limits for pending authentication state, new accounts and idempotency storage. The launch task recorded edge controls and monitoring. |
| R-6 | Low | Uncached pages and search consume origin capacity. Large index objects are read whole. The launch task verified caching for eligible immutable objects while the current head remained dynamic. |
| R-7 | Low | Future image rebuilds can pick up different base and system packages. Acceptance applies to the exact audited image. Dependency and image advisory databases were outside this audit. |

The written decision also covers the CLI proof-of-work alternative, sliding sessions with fresh authentication for sensitive actions, loopback-only unauthenticated metrics, and permissions on the empty origin lock file. The second-human sign-in review in §25.4 had a separate waiver.

## Biggie and Tunnel evidence

| Stage | Evidence |
| --- | --- |
| Original production, browse-only | Read-only Podman inspection recorded a rootless, nonprivileged container running as `10001:10001` in a private user namespace with `pasta` networking. Its filesystem and secret mounts were read-only, with capabilities dropped and `no-new-privileges` set. It had a 768 MiB memory limit, a matching memory-plus-swap limit and a 96-process limit. There was no operations-directory mount. |
| Original production, filesystem and ingress | The auditor observed mode `0700` directories and mode `0600` credential files, database and origin socket owned by the service account in use at the time. The origin used a Unix socket for ingress and published no TCP origin port. Tunnel metrics were on loopback. The named Tunnel used a credential file. Its original canonical route was browse-only, the rehearsal hostname required Access, and a public HTTP request redirected to HTTPS. |
| Disposable audit containers | All **34** container configuration checks passed on `27560b28` (`43b5d70f…`). They covered refusal of development and rehearsal settings in production, unsuitable human-check and mail settings, missing or improperly protected credentials, unsafe socket and database permissions, database initialization and profile mismatches, and a second writer. The only production source change between that revision and `73ad6a4d` was in `src/git/tree.ts`. Separate observations on the final image confirmed the read-only filesystem, dropped capabilities and `no-new-privileges`. |
| Launch handoff and cutover | The launch delivery record verifies the dedicated locked Unix account and checks that the old account could no longer read the live credential files or known retired plaintext files held in root custody. The origin kept its independently verified signer. The launch task recorded the exact image ID, boot service and named Tunnel, the dedicated Access application and origin role, the enabled edge rate rule and method filter, and cache behavior for an immutable archived head and the mutable current head. The edge rate rule was verified through configuration readback without generating a traffic burst. |

The launch task's **Audit acceptance and live controls** and **Production witness** records contain the operational evidence. The original independent audit observed the browse-only boundary. The signed-in Access, edge rule and post-publication cache checks above come from the launch task's readback.

## Live checks and limits

The launch task recorded live browser, mail, passkey, Access, publishing, clean-install, and encrypted-backup checks. Its independent witness verified the first production publication, `davis/hello-seed@1.0.0`, against the pinned signature, checkpoints and archived bytes. On December 21 both the public registry and that seed's page returned HTTP 200.

The independent audit used simulated providers for protocol checks. The separate launch evidence covers the specific live flows it exercised. The audit did not review Cloudflare's administrative configuration directly, off-host backup restore, the Tomato CLI or toolchain, dependency internals, the host kernel, or sustained capacity. It used targeted concurrency checks and did not systematically enumerate interleavings. The source history scan limits are recorded in the coverage table.
