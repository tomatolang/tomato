# Live Git reader checks

## Published seed verification — 2026-12-12 23:03 UTC

On Biggie, Node 22.23.5 ran `readVersion` from `e4b28f61a3175e2ee928c33d647c4d578c6b8fe9`, which matched GitHub `main` at 23:12 UTC that day. The standalone reader used the origin’s [`publicGitHttp()`](origin/git-http.ts), production URL policy, default reader settings and `tomato-seed-registry/1 (+https://seeds.tomatolang.com/about)`.

The reader listed the annotated `v1.0.0` tag of [`tomatolang/hello-seed`](https://github.com/tomatolang/hello-seed/tree/v1.0.0) as `87fab85d167af142f428b05b9cf377fe95d51019` and returned a `record` with a filtered SHA-1 fetch. Its commit, tree and seed hash matched the [registry version record](https://seeds.tomatolang.com/seeds/davis/hello-seed/versions/1.0.0).

| Field | Verified value |
| --- | --- |
| Commit | `af04829a0b3014e63b3908b86ebe8ac61aa2dd31` |
| Tree | `git-sha1:09ff78e05546cd59f7d9a4ae04ae630a15e5a6bb` |
| Seed content hash | `sha256:b9446f95a72cd9bc868f4d142fde9839568c9b4ef491d3bb01b0ed2d46070be0` |

Tag listing used two HTTP requests. The five `readVersion` requests reported 5,582 fetch response bytes, 10 Git objects and 13,091 inflated bytes. All seven requests returned HTTP 200. Live redirects and `Retry-After` remain unobserved. The unit tests cover both with simulated responses.

## Node origin verifier CPU on Biggie — 2026-12-12 23:10 UTC

The same source and Node version ran the real SQLite origin with a scratch database and Unix socket. `LocalJobs.runOne` claimed a pending verification, fetched filtered packs from the loopback `git http-backend` fixture, parsed and hashed the seed, wrote its version and transparency leaf to scratch SQLite, and queued index generation in that database. The harness used the test HTTP adapter for the loopback fixture and checked the default registry User-Agent. It ran only verification jobs and supplied neither signing credentials nor production state.

The origin ran on logical CPU 16 and the fixture server and its Git children on CPU 17, on separate physical cores of Biggie’s Threadripper 3990X. The run was between the coordinated LTO attempts and ahead of release work. Biggie’s one-minute load was 6.24 before and 6.50 after. The two CPUs and their SMT siblings were at least 97% idle in the one-second spot check before the run.

Each workload had 5 warmups and 20 measured jobs, interleaved with one job at a time and fresh SQLite state for each. CPU is the origin process’s user plus system time measured around `runOne` with `process.cpuUsage()`. Wall time covers the same interval, including waiting for the loopback Git process and SQLite. The timer starts after origin and database setup. P95 uses the nearest rank.

| Fixture | Files and uncompressed file bytes | Reported fetch bytes | CPU median / p95 | Wall median / p95 |
| --- | ---: | ---: | ---: | ---: |
| Small manifest, source and README | 3 files, 164 B | 794–799 B | 8.29 / 14.15 ms | 37.74 / 43.54 ms |
| Same layout plus eight partly compressible 512 KiB binary files | 11 files, 4,194,468 B | 2,126,219–2,126,489 B | 293.81 / 316.93 ms | 524.61 / 546.68 ms |

Every job recorded the expected Git tree and a stable content hash, made five Git HTTP requests and left index generation pending. The first harness attempt rejected its own invalid module declaration during warmup. It produced no samples. These figures describe serial, warm-process jobs on local fixtures. Public network and TLS latency, production traffic and Worker CPU were outside the measurement.

## Sourcehut retry — 2026-12-12 02:18 UTC

The unchanged reader succeeded on Biggie with Node 22.22.1 against the same public [scdoc repository](https://git.sr.ht/~sircmpwn/scdoc) and the same limits. [Sourcehut reported disruption to Git](https://status.sr.ht/issues/2026-11-29-bots/) starting November 29 at 09:00 UTC and still marked it unresolved at check time. Intermittent availability is the likely explanation for the November timeouts. The earlier logs cannot distinguish a network failure from a slow server or establish an access restriction. No timeout increase or special host handling was needed.

- Curl GET of `/info/refs?service=git-upload-pack` with `Git-Protocol: version=2` returned HTTP 200 with TLS 1.3 on both families. Elapsed times to DNS, TCP and TLS completion were 26, 207 and 401 ms over IPv4 and 6, 180 and 377 ms over IPv6. Git's `ls-remote` returned HEAD `3187b438ca5432bf7c97f68a53875409e374c5bd`.
- All six reader requests returned HTTP 200 without redirects or `Retry-After`. Protocol v2 advertised `ls-refs=unborn` and `fetch=shallow wait-for-done`. The reader listed 39 tags and selected `1.0.0` (object `5375ff4902b816ad0cb0754541eb0c78134aff89`, commit `64f623387b83414c307ae3cfd14a05f71abfb42e`).
- With no `filter` capability, the reader correctly skipped `filter blob:none`. Its depth-one fetch included 3 trees and 17 blobs (8,739 response bytes). Larger snapshots can therefore hit the existing byte limits sooner. A separate diagnostic request for blob `50860f7ecd68cb96a0b8a4f6d7c83b312a244686` returned one blob (21 inflated bytes), none missing.
- The local integration command below passed all 16 tests again, including `readVersion` with filtering disabled and verification of lightweight and annotated tags. The scdoc run exercised Git transport only.

### Origin transport cross-check — 02:21 UTC

The 02:18 run used the harness's Node fetch adapter and test User-Agent. On Biggie, a standalone in-memory copy of the harness repeated the same scdoc checks with [`publicGitHttp()`](origin/git-http.ts) and the [registry default](src/settings.ts) `tomato-seed-registry/1 (+https://seeds.tomatolang.com/about)`. This exercised the origin's pinned public IPv4 connection with the same diagnostic limits, outside the running service.

All three GETs and three POSTs returned HTTP 200 with no `Retry-After`. The reader again listed 39 tags, selected the same tag and commit, and reported `partialFetch: false`. The shallow response contained 3 trees and 17 blobs (8,734 response bytes). The separate request returned the same 21-byte blob by ID with none missing.

## Original checks — 2026-11-30

Read-only checks on Biggie with Node 22.11's fetch and the actual `src/git` reader. This is not a hosted Worker or a workerd live-network run. Discovery, tag listing, opening a session, fetching a skeleton and fetching one regular-file blob are separate reader calls; the harness logs status and results. Limits: 15 seconds and 5 MB per response, 10,000 objects and 10 MB inflated. No credentials were used.

| Public repository | Discovery and tags | Skeleton and blob |
| --- | --- | --- |
| `https://github.com/octocat/Hello-World.git` | v2; shallow and filter advertised; 0 tags | Advertised HEAD `7fd1a60b01f91b314f59955a4e4d4e80d8edf11d`: 1 tree, 0 blobs, 400 response bytes; blob `980a0d5f19a64b4b30a87d4206aade58726b60e3` returned (13 inflated bytes). |
| `https://gitlab.com/gitlab-org/gitlab-test.git` | v2; shallow and filter advertised; 3 tags; annotated `v1.0.0` peeled to `6f6d7e7ed97bb5f0054f2b1df789b39ca89b6ff9` | Tag object `f4e6814c3e4e7a0de82a9e7cd20c626cc963a2f8`: 8 trees, 0 blobs, 2,222 response bytes; blob `dfaa3f97ca337e20154a98ac9d0be76ddd1fcc82` returned (241 inflated bytes). |
| `https://codeberg.org/Codeberg/Community.git` | v2; shallow and filter advertised; 0 tags | Advertised HEAD `7d55578694c587995e8ac43b7e7e236ecda4e00a`: 2 trees, 0 blobs, 428 response bytes; blob `08ec82aed143bc7f33e9ef617abf211b4ace6174` returned (520 inflated bytes). |
| `https://git.sr.ht/~sircmpwn/scdoc` | Reader discovery and tag listing each timed out after 15 seconds on Biggie. A separate ordinary curl discovery timed out after 12,005 ms on Davis's Mac (exit 28, zero bytes, no HTTP status). | Not reached. This is an access/transport failure, not evidence that sourcehut lacks a capability. |

The HEAD IDs were independently obtained with `git ls-remote URL HEAD` immediately before the checks. The GitLab test used the first tag returned by the reader. These public repositories were not established to contain a conforming tagged seed; a successful live `readVersion` is therefore unverified. The existing local git-http integration fixture successfully reads both lightweight and annotated seed tags and validates the resulting tree and content hash. `test/unit/git-http.test.ts` covers redirects and Retry-After with fakes; no natural live redirect or Retry-After was observed. No forced rate limiting was attempted. No reader defect was observed in the completed checks, and no host capability conclusion can be drawn from the sourcehut timeout.

## Reproduction

Reproduce from the repository root after `cd service && npm ci && cd ..` (requires Node 22.11 or later):

```sh
./service/node_modules/.bin/esbuild service/tools/live-git-reader.ts --bundle --platform=node --format=esm --outfile=/tmp/tomato-live-git-reader.mjs
node /tmp/tomato-live-git-reader.mjs https://github.com/octocat/Hello-World.git 7fd1a60b01f91b314f59955a4e4d4e80d8edf11d
node /tmp/tomato-live-git-reader.mjs https://gitlab.com/gitlab-org/gitlab-test.git
node /tmp/tomato-live-git-reader.mjs https://codeberg.org/Codeberg/Community.git 7d55578694c587995e8ac43b7e7e236ecda4e00a
node /tmp/tomato-live-git-reader.mjs https://git.sr.ht/~sircmpwn/scdoc
```

A supplied ID must be advertised by the host; obtain the current HEAD with `git ls-remote URL HEAD` if it has moved. Without an ID the harness uses the first listed tag. The harness only fetches public Git data and does not run repository content.

Verification in `service/`:

```text
npx vitest run --project unit test/unit/git-http.test.ts test/unit/seed-read.test.ts test/unit/git-pack.test.ts test/unit/git-url.test.ts
  4 files, 67 tests passed (workerd)
NODE_OPTIONS=--experimental-sqlite npx vitest run --project integration test/node/integration/git-http.test.ts
  1 file, 16 tests passed (Node, local git http-backend)
```
