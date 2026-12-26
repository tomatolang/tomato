# service/: the seed registry service

This is the code of Tomato Seeds, live at `https://seeds.tomatolang.com`. Production runs it in Node with SQLite, in rootless Podman on Biggie behind a
Cloudflare Tunnel: `origin/README.md` is its runbook. The same code also runs as a Cloudflare Worker (TypeScript, D1, R2, one Queue, three Cron Triggers),
which the unit tests use and which is not deployed. **Read `docs/seed-registry-architecture.md` first**; this folder is built in the
stages of its section 20, each from its brief in section 21. `NOTES.md` records each stage. Nothing in this folder is part of `dev/test.tom` or of any release.

## Rules of this folder

- **No Worker deploy.** There is no `deploy` script, no `account_id`, no real resource id, no route. `test/node/static/no-deploy.test.ts` fails if one appears.
- **No network in any test.** `npm ci` from the public npm registry is the only networked step; after it everything runs offline.
- **No secret in the repository.** Secrets are named in `src/env.ts` and never given a value. Never run `wrangler login`; never set `CLOUDFLARE_API_TOKEN`.
- **Every number is a setting** (`src/settings.ts`). **Every outside call goes through an interface** (`src/seams/`) **with a fake** (`test/fakes/`).

## Use

```sh
export PATH=$HOME/tools/node-v22.11.0-linux-x64/bin:$PATH   # Node 22 on the build machines
export WRANGLER_SEND_METRICS=false                          # no telemetry
cd service
npm ci                    # the one networked step (public npm registry only)
npm test                  # unit tests in workerd (simulated D1, R2, Queues) + static checks; offline
npm run typecheck         # tsc, strict
npm run lint              # tools/lint.mjs: the rules the type checker cannot see
npm run test:integration  # real git on 127.0.0.1 (grows in stage 2)
npm run test:interop      # the repository's own `tomato` client against the service (grows in stage 4)
npm run dev               # wrangler dev --local on 127.0.0.1:8787, state in .wrangler/state; GET /healthz
```

`API.md` is the contract of the write API (section 7). `NOTES.md` records what each stage decided and could not verify.

### Local author CLI fixture

Run `npm run local-registry -- 32` from this directory with a current Node 22 release. The optional number sets the proof-of-work maximum. The command prints the path to `ready.json` with the loopback API, the exported index directory and public key, and a Git work tree and three repository URLs. Use the `api`, `index` and `publicKeyLine` values to configure a registry in a temporary `TOMATO_HOME`.

Send JSON POST requests with `Content-Type: application/json` to the `control` URL in `ready.json`:

| Action | Fields and effect |
| --- | --- |
| `device` | `account` is `dave` or `erin`, `code` is the user code from the CLI, and `decision` is optionally `deny`. The default approves the code. |
| `jobs` | Runs due jobs and exports the signed index. |
| `tag` | `version` is a numeric release such as `1.1.0`. Set `repo` to `moved` to add it at the alternate location. |
| `cap` | `limit` sets the seed cap for an unverified account. |
| `tokens` | Lists token metadata, optionally filtered by `account`. |
| `shutdown` | Stops the fixture and removes its temporary directory. Ctrl-C does the same. |

## Layout

| Path | What |
| --- | --- |
| `src/index.ts` | the Worker: `fetch`, `queue`, `scheduled` entry points that only wire real dependencies |
| `src/app.ts`, `src/router.ts`, `src/routes/` | the `fetch` logic, a small router, one module per route group |
| `src/cron.ts`, `src/jobs/` | the `scheduled` and `queue` logic (no-ops in stage 0) |
| `src/seams/` | the interfaces: `Clock`, `Random`, `Mailer`, `Human`, `TagSource`, `GitFetcher`, `TurnstileApi` |
| `src/adapters/` | the real implementations that exist so far (system clock and random, Turnstile) |
| `src/settings.ts` | every setting with its default in code; the reader |
| `src/log.ts` | structured logging that keeps personal data out |
| `migrations/` | the D1 schema of section 5: `0001` to `0004` the tables (every text column bounded), `0005` the triggers that make facts final, `0006` the limits of section 29 and the read-only switch |
| `src/rules/` | the pure rules: usernames, skeleton, reserved words, seed names, tag grammar, SemVer (`reserved-std.ts` is generated from `std/reserved.txt`) |
| `src/translog/`, `src/notices/`, `src/mail/` | the log's leaves and `appendLog`; `decideNotice()`; the notice templates |
| `src/db/` | enums, the registry of limits (`limits.ts`), the storage rule, the audit writer |
| `src/error-codes.ts` | the error code table |
| `src/auth/` | accounts, sessions and CSRF, email links, API tokens, device login, the provider flow (`provider-flow.ts`), the outcomes of a callback (`outcome.ts`), the last-method rule (`methods.ts`), housekeeping |
| `src/auth/providers/` | the `IdentityProvider` interface, the OpenID Connect base adapter, GitLab, Google, Microsoft, Apple and GitHub, the key cache, the one function that calls a provider |
| `src/crypto/` | encodings, hashes and constant-time comparison, sealing (AES-GCM under a subkey of `SEAL_KEY`), JWS verification and signing |
| `src/routes/` | the route table and its guard (`guard.ts`), the website routes of sign-in (`auth.ts`), tokens and device login (`api-account.ts`) |
| `src/mail/`, `src/notices/notify.ts`, `src/adapters/cloudflare-email.ts` | the outbox and its sender, bounces, the Notifier, the Cloudflare Email Service adapter |
| `src/abuse/rate.ts`, `src/web/` | exact counters in D1 and the keyed IP hash; cookies and the small HTML pages with their CSP |

| `test/vectors/` | cases made from the repository's own Tomato code by `tools/make-vectors.mjs` (needs a compiling `tomato`) |
| `test/unit/` | tests that run in workerd; `test/fakes/` the fakes; `test/node/` the Node-side tests (static checks, integration, interop) |
| `tools/` | `no-deploy.mjs`, `no-secrets.mjs` (the guards), `lint.mjs`, `sync-reserved.mjs`, `make-vectors.mjs` and `make_vectors.tom` |
