# The registry client: what is built

The sheet of the index client of `docs/package-registry-design.md` (stage 4; decisions D141a and D158a in `docs/decisions.md`). The design says what the
registry is for and why; this sheet says what the code does today, and gives the **formats** that the registry service (`service/`, live at `https://seeds.tomatolang.com`) writes.
Where the two differ this sheet is the code. Nothing here is promised stable in 1.x unless a decision says so (D126a): the index format has a version
(`format = 1` in the head and in the index's `config.toml`) so that a later one can change it, and a client that reads another format stops.

**D158a reworked this client.** The git design (D141a to D148a: the index a git repository, owners that were domains or handles, owner and maintainer keys, a
signature on every statement, the owner's own server, `request-handle` and `maintain`) was replaced when Davis decided the registry is a Cloudflare Worker with its
own accounts (D157a). What the client reads now is a **signed head and pieces of files over https** (or from a folder). Nothing was ever deployed in the old format.

The client is `compiler/src/index.tom` (the head, its signature and the files of the tree), `compiler/src/regclient.tom` (settings, the local copy, names, minimal
version selection) and the lock and store half in `compiler/src/seeds.tom`. It needs `curl` (to fetch over https), `ssh-keygen` (OpenSSH 8.0 or newer, to check the
head's signature) and `git` (to fetch a seed, as the git seeds do). **`tomato run`, `build`, `compile` and `test` never read an index or use the network** to resolve seeds (D117a).
The seed commands that fetch packages or the index, and the author commands below, can use the network.

## Registry features and client coverage

Authors create an account and submit a public Git repository through [Tomato Seeds Registry](https://seeds.tomatolang.com/submit). The registry checks version tags and publishes accepted versions in the signed index.

| Built into the client | Outside this client coverage |
| --- | --- |
| the signed head and pieces: `registry add`, `update`, `list`; the signature check through `ssh-keygen -Y verify`; the pieces checked against the head's hashes; a serial that does not go back | the registry website, account management, verification jobs and reviewer console |
| the files of the tree: owners with their pins, seeds, versions, owner yanks, short names, reviewer yanks, the policy level | `endorse` and `score` |
| author commands: `login`, `logout`, `publish`, `refresh`, `yank`, `unyank`, `request-name`, `verify-request` | |
| `tomato seed add NAME[@VERSION]` for a **listed** seed (an alias, a short name, `owner/name`), `--registry`, `--allow-yanked`, `--test` | the snapshot tar for mirrors, the offline key, a warning for a head much older than the clock (design section 9.4) |
| `--unlisted --git URL` for a seed the registry does not list; a bare unlisted `owner/name` refused with one line; a host shortcut names a listed seed by its repository | an explicit form of an unlisted seed in a `# seeds:` header (design section 19, question 15) |
| the `# seeds:` header of a single file: listed seeds only | `[git-hosts]` (the user's own shortcuts) |
| minimal version selection, over the index or over the lock alone; `source = "registry"` entries in `tomato.lock` with the owner's pin | |
| `install` (with `--locked` and `--offline`), `verify`, `vendor` and every build for registry seeds | |
| owner yanks and the reviewers' emergency yanks: `add` skips a yanked version, a named one warns, `honor_reviewer_yanks` | |
| `update` (`--dry-run`, `--offline`, `--registry`, `--accept-owner-change`), `outdated`, `tree`, `why`, `search`, `info`, the yank warnings for a seed already locked | |
| the built-in Tomato Seeds Registry `tomato` (`https://seeds.tomatolang.com/index`) with its pinned Ed25519 key (`SHA256:U6wMepeRg5HDo8DI0amfGtIqh/4Y2r5AoIGcTg05Dq0`) | |
| transparency-log consistency in `registry update` and inclusion in `seed verify OWNER/NAME@VERSION` (D172a); `[unreachable]` warnings; `info --online`; asking for an unseen version in `add` | |

## The user's settings (`${TOMATO_HOME:-$HOME/.tomato}/config.toml`)

```toml
[registry]
default = "tomato"                 # the registry `tomato seed add NAME` asks; the built-in `tomato` is the default until a registry of your own is added

[registries.tomato]                # one of your own with this name replaces the built-in one
index = "https://seeds.tomatolang.com/index"   # an https address, a file:// URL or an absolute folder: where head.toml, head.toml.sig and pieces/ are
api = "https://seeds.tomatolang.com"           # optional; where author commands send their requests
keys = ["ssh-ed25519 AAAA... the registry's key"]   # the heads must verify against one of these; taken from here, never from the index
honor_reviewer_yanks = true        # false: a reviewer's yank is treated as absent (the owner's own yank always counts)

[aliases]
json5 = "acme/json5"               # your own short names: `tomato seed alias NAME OWNER/NAME`
```

These are the user's: a project's `tomato.toml` cannot set any of them (a seed cannot make a user's tool pick another seed). Other tables of the file (`[build]`) are read by other code and left alone; an unknown key *inside* these three tables is an error (E679). A registry needs at least one key, or it is not
fetched (E679): an index is used only when its head verifies against a key you set. The first `registry add` makes your registry the default.

The API address defaults to the HTTPS index address with a trailing `/index` removed. Set `api` explicitly for a registry whose index comes from a folder or `file://` mirror. Plain HTTP is available for loopback test services.

## Commands for authors

Sign up on the registry website. Run `tomato seed login` and approve the CLI's code in a browser. For a token you made on the website, pipe or redirect the token into `tomato seed login --token`. All author commands accept `--registry NAME` and otherwise use your default registry.

| Command | What it does |
| --- | --- |
| `tomato seed publish GIT_URL [--dry-run] [--subdir DIR] [--read HTTPS_URL]` | Uses `[seed].name` from the local `tomato.toml`. A dry run checks the local seed and explains what the registry will fetch. A new listing uses proof of work and queues a tag read. For an existing listing, use the same command with the new URL. The destination must preserve every recorded tag and commit. Use `--read` with a public SSH source to supply an HTTPS read URL. |
| `tomato seed refresh NAME` | Queues a tag read for a listed seed. Later versions are published by pushing tags. |
| `tomato seed yank NAME VERSION --kind KIND --reason TEXT` | Hides a version from new resolutions. Kinds are `bug`, `security` and `malware`. The reason is public. |
| `tomato seed unyank NAME VERSION` | Removes the owner's yank. |
| `tomato seed request-name NAME` | Asks reviewers to grant the seed's short name. |
| `tomato seed verify-request --kind KIND [--text TEXT] [--link URL]` | Asks reviewers to verify the account. Repeat `--kind` and `--link` as needed. Kinds are `profile`, `domain`, `email`, `call` and `id_offered`. Submit sensitive evidence through the reviewer and never put ID images or numbers in the request. |
| `tomato seed logout` | Revokes the token and removes the matching local credential. If an older service lacks the revocation route, the CLI tells you to revoke the token on the website. |

Use `OWNER/NAME` with a seed-scoped token. A token with `read-account` can also use `NAME` for a seed under its own account. The registry publishes accepted changes in its signed index. Run `tomato seed registry update` to fetch them.

The client stores one token per registry name in `${TOMATO_HOME:-$HOME/.tomato}/credentials.toml`, with mode `0600`. A saved token is tied to the API address where it was stored. `TOMATO_REGISTRY_TOKEN` takes precedence for authenticated commands. After logging out with an environment token, unset the variable in your shell or CI configuration.

## Commands

```
tomato seed registry add NAME URL --key KEY... [--default]   write the settings, fetch the index, check it; a failed fetch or an index that is not an index
                                                             leaves the settings file exactly as it was
tomato seed registry update [NAME] [--allow-older] [--forget-log]  fetch and check the head, log and changed pieces
tomato seed registry list                the registries, the serial each local copy is at, and how many keys
tomato seed alias [--list]               the aliases;  tomato seed alias NAME OWNER/NAME sets one;  tomato seed unalias NAME removes it
tomato seed add WORD [--registry NAME] [--allow-yanked] [--wait SECONDS] [--offline] [--test] [--yes]
tomato seed add --unlisted --git URL (--rev COMMIT | --tag TAG | --branch BRANCH) [--subdir DIR] [--test] [--yes]
tomato seed update [NAME...] [--dry-run] [--yes] [--offline] [--registry NAME] [--accept-owner-change OWNER]
tomato seed outdated | tree | why NAME     what the lock holds: newer versions, the graph, who needs a seed
tomato seed search TEXT [--registry NAME]
tomato seed info NAME[@VERSION] [--registry NAME] [--online]
tomato seed verify OWNER/NAME@VERSION [--registry NAME] [--offline]
```

**`registry update`** fetches `head.toml` and `head.toml.sig` and checks the signature against your keys. If the HTTPS pair fails verification, Tomato waits two seconds and fetches both once more.
A lower serial requires `--allow-older`, and a changed head at the same serial is refused. Tomato checks the log against its stored head, reuses any piece of the previous index whose hash still matches,
and downloads and checks the remaining pieces. It unpacks the pieces with `std/tarfile` and validates the tree before replacing the old copy. The output reports the serial, log check and any piece reuse.

**`add WORD`** takes a **listed** seed. `WORD` is `NAME` or `NAME@VERSION` (`@1.2.0`: that exact version, yanked or not). A word with a slash is a full name: the owner (a registry username,
no dot) and a seed. A word without one is, in this order: **your alias**, **the registry's short name** (an entry of `names.toml`), else a lookup error (exit status 1) that lists the seeds of that name
in the index so you can pick one by its full name. `add` prints what it is about to do before it writes anything, never asks except about foreign symbols (as for git seeds), writes the **full name** and
the chosen version as the minimum into `[seeds]` (`[test-seeds]` with `--test`; a lower version never lowers a higher minimum on the same line), and locks. The summary is:

```
acme/json5 1.2.0  owner acme (account made 2026-11-01), 5 versions, similar to: none
repository: https://git.example.net/acme/json5.git at 9f2c1d..., first listed 2026-11-02
imported as: from json5 import ...
status: listed (policy level 0: structural checks only), no endorsements or test results collected by this client
short name: json5 (granted 2026-12-03 by a reviewer of fixture)
```

An owner the index marks `similar = "other"` gets a warning line, and one that has a `recovered` date a note.

**Asking for a version.** If the local index lacks an explicitly named `NAME@VERSION`, `add` can ask the registry to read its Git tag. Tomato allows 180 seconds by default for the listing and index refresh. Use `--wait SECONDS` to set the wait. Use `--wait 0` or `--offline` for local lookup only. Once the registry reports a published serial, Tomato waits for a signed head at or beyond that serial and retries the lookup once.
This uses the API at the HTTPS index address with a trailing `/index` removed. A folder or `file://` registry only supports local lookup.

**Unlisted seeds (design section 1.7).** A seed the index does not have is refused with one line, `NAME is not listed in the registry REG; to use an unlisted seed: tomato seed add --unlisted
--git URL --rev COMMIT`. `--git` without `--unlisted` is E621. A **host shortcut** (`gh:USER/REPO`, `gitlab:USER/REPO`, `codeberg:USER/REPO`, `srht:~USER/REPO`) is expanded to its https URL and
names the **listed** seed whose source (the URL that applies, compared without `.git`, a closing slash or the case of the host) is that repository; with none it is refused with the same hint,
and `--rev`, `--tag`, `--branch` and `--subdir` with a shortcut are E621 (the version comes from the registry). The lock and the manifest hold the owner's `owner/name`, never the shortcut. The
`# seeds:` header of a program (`NAME>=VERSION`, D117a) names listed seeds: one the index does not have is the same refusal, worded for a program (a project is where `--unlisted` records one).

**`update`** raises the minimum of each registry seed of `[seeds]` and `[test-seeds]` (the named ones, or all) to the newest **listed** version (not yanked, not a pre-release) on the compatible line
of the version now locked, writes it into the manifest as `add` does, and locks again; the lines say what moved (`1.0.0 -> 1.2.0`, the hashes, and the pin if it changed). `--dry-run` writes nothing.
**The lock pins the owner's pin**: a seed whose owner now has another `pin` in the index (control of the account moved by a reviewer's act) is E686 unless `--accept-owner-change OWNER` names that owner. It reads
the registry's local copy: run `registry update` first (`--offline` refuses). **`outdated`** compares the lock with that copy: a newer version on the line, a newer line, whether the locked version is
yanked, and the date it was last published. **`tree`** and **`why`** read the lock only. **`search`** lists the seeds whose name or short name holds the text, those with more versions first (at most 50);
**`info`** shows the owner (its age, a `similar` mark, a `recovered` date), the repository, the short name, the versions newest first with their yanks, the entries of that seed's file that are left out, and with
`@VERSION` that version's commit, hash and requirements. **`info --online`** also asks the registry for current health, dependents, description, licence, targets, release notes and test dependencies where available. `add`, `info` and `outdated` warn when the index says the registry could not read the Git repository. The version stays available for selection and can still be fetched from a reachable source. **Yank warnings** (`warning: acme/json5 1.3.0 is yanked by a reviewer of the registry ...`) are printed by `tree`, `verify`,
`outdated`, `install` and `update` for locked seeds when the registry's local copy exists and says so; they never stop a build, a lock or an install.

## The lock

`tomato.lock` gets a top-level `index = "NAME"` (the registry's name in your settings, not its URL; one lock never mixes registries) and entries like

```toml
[[seed]]
name = "acme/json5"
version = "1.2.0"
source = "registry"
git = "https://git.example.net/acme/json5.git"
commit = "9f2c1d...40 hex"
pin = "p-4kq9x2"                    # the owner's pin in the index when this was locked
hash = "sha256:..."
modules = ["json5"]
seeds = ["other/strutil 0.4.1"]   # what it needs, as its index entry says
```

`path` (a seed in a folder of its repository) is written when the entry has one, and makes the lock's `version` 2, as for a git seed. The lock holds **everything a build needs**: `install --locked`, `install
--offline`, `verify`, `vendor` and every build read the lock and the store only. A lock records no yank. When the lock covers the manifest (the selection below, run over the lock's own `seeds` lists, gives exactly
the locked seeds), `install` does not read the index at all and fetches only what the store lacks; otherwise it reads the registry's local copy, selects again, and refuses an entry that disagrees with the lock about a version it
already holds (a published version never changes: E684). The unlisted seeds (`source = "git"`) are as they were.

## Resolution (design section 4)

The selection is minimal version selection: the highest minimum anyone asks for (the manifest, and the `seeds` of the selected versions' entries), repeated until it stops changing, so a bump drops the requirements of
the version it replaced. The version chosen must exist; two requirements on different compatible lines of one seed (`1.x`; `0.y`) are E683 naming who asked for each; `add` chooses the newest version that is not yanked
and not a pre-release; a pre-release is used only when a requirement names it. `[test-seeds]` takes part in one selection with `[seeds]`, and a seed only the tests reach is `test_only`. A registered seed's own `tomato.toml`,
at the entry's commit, must say what its entry says (its name, version, the seeds it needs, its modules): otherwise E684.

## The index (format 1): what the client reads

`head.toml` and its signature, then pieces. The design (section 9.3) has the whole description; the client reads:

```toml
# head.toml (signed: head.toml.sig is `ssh-keygen -Y sign -n tomato-seeds-index-v1` over these exact bytes)
format = 1                         # another number stops the client (E680)
name = "tomato"                    # display only
serial = 1042                      # a whole number from 1; a client keeps the highest it has seen and refuses a lower one
generated = 2026-12-01T10:15:00Z   # display only
previous = "sha256:..."            # omitted for the first serial

[log]                              # optional (D172a): the transparency log's size and root, covered by the head's signature
origin = "seeds.tomatolang.com/log"
size = 1042
root = "ab12...64hex"

[[piece]]
path = "pieces/ab12...64hex.tar"   # always pieces/ and the piece's own sha256 and .tar: a path cannot leave the folder
sha256 = "ab12...64hex"
size = 123456                      # optional
```

The pieces are tar files (`std/tarfile`: plain or gzip) of the **tree**: all the pieces are unpacked into one folder, and the files of two pieces never share a path.

| File of the tree | Holds |
| --- | --- |
| `config.toml` | `format = 1` (required, and equal to the head's) and `name` |
| `policy.toml` | `version`, `notice_days`, `[listing]`, `[short_name]`, `[demotion]`. The client reads which `[listing]` requirements are on (`level_zero`) for the summary line; it enforces nothing |
| `owners/USER.toml` | `[owner]`: `pin`, `created`, and optionally `similar` (the older username this one is within one edit of) and `recovered` (the date a reviewer recovered the account) |
| `seeds/USER/NAME.toml` | `[[source]]` (`git`, `path`, `mirrors`; the last applies), `[[version]]`, `[[yank]]` (the owner's, while it stands), `[moved]` (`to`) and `[unreachable]` (`since`) |
| `names.toml` | `[[name]]` (`name`, `seed`, `granted`): the short names that stand now; one seed per name (the first of two is kept) |
| `yanks.toml` | `[[yank]]` (`seed`, `version`, `kind`, `reason`, `yanked`): the reviewers' emergency yanks that stand now (listing only) |

A `[[version]]` has `version`, `commit` (40 hex digits for Git SHA-1, 64 for Git SHA-256), an optional `hash` (`sha256:` and 64 hex digits), `tomato`, `modules` (at least one), `seeds` (a table of name to minimum version) and optionally `published` (the author's date) and
`listed` (when it entered the index), and, for the service of D167a (versions come from git tags), `tag` (the tag it was recorded from), `tag_moved` (the date the tag was later seen on another commit; the registry kept the first) and `log` (the zero-based position of the version's leaf in the transparency log, D172a). `seed verify` uses `log`, `tree` and the other pins in the signed entry.

**`tree` and a `hash` that may be absent (D177a).** The service always records the Git tree ID of the seed's folder at the version's commit.
It writes the ID as `tree` with an algorithm prefix, `git-sha1:` and 40 hex digits or `git-sha256:` and 64. For a tree small enough to read,
it also records `hash` (`sha256:` and 64 hex digits), the seed hash v1. The client leaves out an entry with neither pin, a malformed pin,
or a tree whose Git format differs from the commit. The log reader also accepts 64-digit commits with a matching `git-sha256:` tree,
even when the service omits the seed hash. Installation still requires a SHA-1 commit.

The client checks the content hash when the registry supplied one. For a tree-only entry without a lock, it fetches the pinned commit
into a fresh repository so Git checks the objects as they arrive. It reads the tree ID with `git rev-parse COMMIT^{tree}` for a root seed
or `git rev-parse COMMIT:SUBDIR` for a seed in a folder. A mismatch stops with E601 before the seed is stored. Git's tree covers a
committed `builds/`, which seed hash v1 leaves out.

After a successful check, the client computes seed hash v1 and reports that it checked the tree. The computed hash names the store copy and
goes in the existing `tomato.lock` format. A matching locked version at the same commit, URL and path keeps its hash when the index is read
again. Older clients can use the resulting lock with `run`, `seed install --locked` and `seed verify`. `tomato seed info NAME@VERSION`
shows the tree and whether the registry recorded a content hash.

The log leaf includes both Git IDs and the seed hash, or `-` for an absent hash (architecture 24.2). A seed's file may also have an optional `[unreachable]` table with `since` (the registry could not read the repository for a long time; listing-only, D174a). An entry that is not well formed (a bad commit, a version that is not one, a version twice: the first stands) is **left out and noted**; `tomato seed add NAME@VERSION` and `info`
say which. **A file says what is true now; there is no history in it.** Unknown fields and files are ignored, so the registry may add them without a new format; one that changes the meaning of an old one needs a new `format`.
A tree has no signatures inside: the head's signature covers the hash of every piece, so every byte.

## The transparency log (D172a)

The registry keeps an **append-only Merkle tree** (RFC 6962 hashing) of every recorded version and every yank, unyank and takedown. The signed head carries its size and root (`[log]`). The client checks proofs served by the registry and can derive proofs from tiles on a file-based mirror. See `docs/seed-registry-architecture.md` section 24 for the proof and tile formats.

- **`tomato seed registry update`** stores the first log head it sees. It verifies a **consistency proof** when the log grows. A smaller size, a different root at the same size, a new origin, or a missing log after an earlier one is E687 and leaves the old copy usable. `--allow-older` only relaxes the serial check. If the registry announces an intentional reset, `tomato seed registry update NAME --forget-log` accepts a fresh starting point and clears the saved proofs after the update checks succeed.
- **`tomato seed verify OWNER/NAME@VERSION`** rebuilds the version's leaf from the local index and checks its **inclusion proof** against an accepted root. Verification stores the proof for later use with `--offline`, including after the log grows. Exit 0 means verified, 1 means failure (E771 for an entry that does not match the log), and 3 means the check could not be made (E772). For example, a version listed before the log began has no log position. `tomato seed verify` with no arguments checks the store against the lock.
- `run`, `build`, `compile`, `test` and `install` do not check the log. `add` checks continuity only when it refreshes the index after asking for a version.

## Errors

E679 the settings (`[registry]`, `[registries.NAME]`, `[aliases]`, a registry name, an index address or a key, the words of `registry`, `alias`, `unalias`; a registry with no key); E680 the index (no
`config.toml`, another format, not TOML); E681 `ssh-keygen` is missing; E682 a name or version that the registry does not list (a seed it does not have is unlisted), or a word that is not an alias, a short name or a seed name; E683 requirements that cannot
all be met; E684 a seed that is not what its entry says, or a lock and an index that disagree about a published version; E685 an owner's malware yank without `--allow-yanked`; E686 the owner's pin changed (`update`); E687 the registry's index cannot be fetched or does
not verify (file, signature, piece hash, serial or log continuity). E771 is a version entry that fails log verification. E772 is a log check the client could not make. E688 and E689 are retired. E571 is also raised when a name needs a registry and none can be used. E621 is a word
of `add` that is no seed name or shortcut, a shortcut with `--rev`, or `--git` with no `--unlisted`. `docs/errors.md` has the one-line meanings.

## The fixture and the tests

`tests/registry/` is a registry served as data: `index/` (made by `tomato run tests/registry/gen.tom` with the test-only key `keys/registry`, which is public test data: `head.toml`, `head.toml.sig` and the one piece in `pieces/`), `index2/` (the next serial:
the owner of `acme` has a new pin and one more version of `json5`), `tree/` (the files inside the piece, to read), `seeds-src/` (the seeds' files), `tomato run --entry sources tests/registry/gen.tom DEST` (one bare git repository for each seed, with deterministic commits, so the
ids in the index are the ones the script makes on any machine) and `commits.txt` and `fingerprints.txt`. The fixture holds seeds with owner and reviewer yanks, a short name that was granted and one that was released, a similar owner, entries that are not well formed,
and seeds whose entries do not match what is at their commit. `dev/test.tom` has `t_registry_logic` (`tests/registry_logic.tom`, the reader's rules and the head's signature) and `t_cli_registry` (the commands, in parts). The sources are reached through a `git` shim that
maps `https://git.fixture.example/OWNER/NAME.git` to the local repositories. The `curl` shim exercises index fetches, a racing signature and the ask and info API calls. `t_translog_logic` checks the Merkle proofs against shared vectors, and `service/test/node/interop/registry.test.ts` exercises generated heads, tiles and proofs against the client in a disposable local folder.
