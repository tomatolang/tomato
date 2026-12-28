<h1 align="center"><img src="site/assets/tomato-logo-full.svg#gh-light-mode-only" alt="Tomato" height="96"><img src="site/assets/tomato-logo-full-dark.svg#gh-dark-mode-only" alt="Tomato" height="96"></h1>

Tomato is a statically typed, reference-counted language with indentation syntax, compiled through LLVM, designed by Davis McDowell. Its compiler is written in Tomato and compiles itself; there is no other implementation.

- **Status: an implemented subset.** The status table in `docs/specification.md` says what is built and what is not; `tests/known_gaps/` explains how unbuilt rules are tracked. Programs have no top-level code: they start at a function marked `@main`.
- **Version:** in `VERSION`: MAJOR.MINOR.PATCH from 1.0.0 on (before it 0.1 to 0.51), with pre-releases such as 1.1.0-rc.1; the language is frozen in 1.x, std modules and functions go only after a minor release deprecated them, and the [unstable list](docs/provisional.md) includes `@frozen` classes. The compiler warns at the first unsuppressed class marker in a build. Add `# allow: unstable` to the marker line to suppress that use.
- **Install on a Mac:** download `tomato-VERSION.pkg` (or the same package in a `tomato-VERSION.dmg` disk image) from the Download page (signed and notarized by Apple, see `docs/releasing.md`). It installs prebuilt universal binaries into `/usr/local/lib/tomato` and links `/usr/local/bin/tomato`; programs are still compiled with `clang`, so a Mac needs the command line tools (`xcode-select --install`). `dev/pkg.tom` builds the package and `dev/sign.tom` signs and notarizes it.
- **Install on Linux (x86-64) or from source:** needs `clang` (`apt install clang` or the like; the Linux release tests use clang 21); `tomato update` and the `requests` library need the system libcurl. Download `tomato-VERSION.tar.gz` from the Download page (or clone the repository), build the program with the one clang command of `compiler/bootstrap/README.md` and run `./tomato install` (a release that carries a prebuilt program for your machine, `prebuilt/OS-ARCH/tomato`, can be installed with `prebuilt/OS-ARCH/tomato install` and no build): it copies the program and the folders next to it into `~/.tomato/native` and links `~/.local/bin/tomato` (put `~/.local/bin` on your `PATH`; `TOMATO_HOME` and `TOMATO_BIN` choose other places), after starting the new program to see that it works; the install it replaces is kept as `~/.tomato/previous`. `tomato doctor` checks the C compiler, the linker and link-time optimization and says what to install. It installs `tomato` (`init`, `run`, `build`, `compile`, `test`, `explain`, `config`, `seed`, `repl`, `doctor`, `install`, `update`, `version`, `help`); the repl's line editor is part of the program (it colors the code as you type, following `--color` and `NO_COLOR`). In the REPL, call `exit()` or `exit(code)` to leave. Pass files on the command line with `tomato repl FILE`.
- **Try it:** the website (https://tomatolang.com) compiles and runs programs in the browser, with no install.
- **Numbers:** `int` has unlimited size (a number beyond 4.6 quintillion is a heap number that its variable, field or container owns, copies on assignment and frees when overwritten or dropped, D05av); fixed-width integers stop on overflow.
- **Errors:** compile errors, warnings, runtime errors (with a call trace) and the repl share one format, described in `docs/errors.md`; on a terminal they are colored (`--color=auto|always|never`, `NO_COLOR`), with the same words as plain text.
- **Update trust:** `tomato update` trusts HTTPS plus the checksum in `site/latest.json`; archives are not signed yet.
- **Test:** `tomato run dev/test.tom` (the whole suite, in Tomato; it needs a `tomato` on `PATH`, made with the one clang command of `compiler/bootstrap/README.md` and `./tomato install`, and clang. It runs the tests in parallel: `-j N` or `TOMATO_TEST_JOBS=N` sets how many at once, by default the smaller of 8 and a quarter of the cores, and `-j 1` runs them one after another; the output and the result are the same either way; `--fast` runs a smaller tier, `--times` shows the slowest tests, and `tests/README.md` has the rest. `tests/run.sh` is only the list of the tests that are not ported to Tomato yet and the bridge `dev/test.tom` runs them through; run alone it says so. The WebAssembly checks run in `jsc` on macOS or in `node` on Linux, via `native/jsc-on-node.js`, and are skipped when neither exists. `expect` is for the pty checks of the repl's line editor and of `terminal`). CI is GitHub Actions: `.github/workflows/tests.yml` runs it on macOS and `.github/workflows/pages.yml` deploys the website (independently of the tests); `.github/workflows/linux.yml` runs it on Ubuntu (clang, node, `expect`) with LeakSanitizer reporting leaks in the `-fsanitize=address` checks, which macOS cannot do. Run the Linux flavor locally with `ASAN_OPTIONS=detect_leaks=1 ASAN_SYMBOLIZER_PATH=$(command -v llvm-symbolizer) tomato run dev/test.tom`.

## REPL versions

On a Tomato build with version selection, run `tomato repl --use 1.1.0` to start the REPL from a local installation of 1.1.0. You can append startup files as usual.

Put each side-by-side install at `${TOMATO_HOME:-$HOME/.tomato}/versions/VERSION`, or link that version directory to an existing install root that contains `bin/tomato`. For example, for a private 1.1.0 build installed at `$HOME/opt/tomato-1.1.0-rc1`:

```sh
versions="${TOMATO_HOME:-$HOME/.tomato}/versions"
mkdir -p "$versions"
ln -s "$HOME/opt/tomato-1.1.0-rc1" "$versions/1.1.0"
tomato repl --use 1.1.0
```

Use the exact version reported by the installed build's `tomato version`. The version directory takes precedence. If it is absent and the requested version matches the running Tomato, the REPL uses that build. Otherwise an unavailable or mismatched install is an error. Selection uses local files and preserves the default install. Plain `tomato repl` uses the running Tomato as usual.

## Quick start

```
$ cat hello.tom
@main
def main():
    print("hello", 6 * 7)
$ tomato run hello.tom
hello 42
$ tomato build hello.tom -o hello_bin && ./hello_bin     # a native program
hello 42
```

A project is a folder made by `tomato init`: `tomato.toml`, code in `src/` (the program is `src/main.tom`), tests in `tests/`, and what `tomato build` writes in `builds/`.

```
$ mkdir hello && cd hello && tomato init
$ tomato run                  # runs src/main.tom
$ tomato run --entry prime 17 # an entry of src/main.tom other than main (--entry NAME), with its input; inputs follow the file
$ tomato build                # writes builds/hello
$ builds/hello main           # the built program takes [ENTRY [INPUTS...]]
```

Programs have no top-level code: statements go inside a function, and `@main` marks the one that starts the program. After an install, `~/.tomato/native/examples/` holds the sample programs (`tomato run ~/.tomato/native/examples/compiled.tom 12`); the guide on the website tours the language.

A worker-capable native program defaults to one worker. To request two runtime workers, launch it with `TOMATO_THREADS=2 ./app`. Use `tomato build --explain-islands` to see which task launches are eligible for worker placement. `--jobs N` controls parallel compilation. Pinned-only programs, `tomato test`, builds with `--test-seeds`, the REPL and the browser use one worker. Scheduling and worker count are provisional (U6).

### Build speed and caching

For large debug programs (at least 4 MiB of generated LLVM IR), `tomato build` and `tomato run` compile up to four parts in parallel. This can use more memory and produce a larger executable. Use `tomato build --jobs 1` for a single module. An explicit `--jobs N` still selects the number of parts. Automatic splitting skips supplied LLVM files and release builds, so a default release build keeps link-time optimization.

Below 4 MiB of generated LLVM IR, a build compiles only the functions the program can reach from `main` and from its class tables; the rest of the prelude and of the imported modules is left out before clang runs. Extra LLVM files (`--llvm`) and a `.ll` program turn this off, because they may call anything.

Tomato saves whole-program LLVM IR across `tomato compile`, `tomato build` and `tomato run`. It also caches compiled program files for native builds, including the bitcode that goes into a release LTO link. When the input file is `.ll`, Tomato recompiles it on every build because inline assembly can read other files. The runtime cache still applies. Each command checks the current source and imports, project settings, and seed lock and consent. Compiler warnings are shown again on cache hits. Native builds still link with the current linker and libraries, and release LTO still optimizes across the program and runtime. Changing an import recompiles the whole program. Hashing inputs and recording artifacts adds time to cold builds. A full release LTO link can still dominate repeated builds.

Native cache keys include most of the build environment. Even a change to `OLDPWD` can cause a miss. Clang wrappers can change the actual compile based on variables that never appear in their version, command preview or preprocessed output. Set `TOMATO_CACHE=off` for a custom wrapper that reads additional files or needs to run on every compile.

The cache lives in `TOMATO_CACHE_DIR` when set, otherwise in `~/Library/Caches/tomato` on macOS or `${XDG_CACHE_HOME:-~/.cache}/tomato` on Linux. Set `TOMATO_CACHE=off` to bypass the build and compiled-runtime caches. Delete the `build-v1` subfolder to clear cached program IR and objects. Existing `rt-*` and `src-*` entries hold reusable runtime objects and embedded runtime sources. The program cache and compiled-runtime cache each keep up to 128 entries totaling 512 MiB. On a write, Tomato also evicts entries unused for 31 days. An individual entry can be up to 64 MiB. Larger artifacts and builds with an unavailable cache use the ordinary compile path.

## Layout

| Folder | What it holds |
| --- | --- |
| `compiler/src/` | the lexer, parser, error reporting and compiler, written in Tomato |
| `compiler/bootstrap/` | `tomato.ll`, the IR of the `tomato` program (`compiler/src/tomato.tom`: the command line and the compiler), so a machine with only clang builds it with one command (`compiler/bootstrap/README.md`); `tomato run dev/refresh.tom` regenerates it |
| `runtime/` | the C runtime every program links with |
| `std/` | the standard library, written in Tomato: `math`, `rational`, `itertools`, `cache` (LRU cache, `memoize`), `time`, `json` (JSON and MessagePack), `toml`, `bitarray`, `requests` (HTTP); the folder `builtin/` holds the names every file can use (`Error`, `RuntimeError` and the other error classes) and `errors.txt` the table of error ids |
| `native/` | the two helpers that run the WebAssembly compiler in `jsc` or `node` (`tomato-jsc.js`, `jsc-on-node.js`); the repl is part of the `tomato` program (`compiler/src/cli_repl.tom`) |
| `site/` | the website for tomatolang.com; `site/wasm/` is the compiler, runtime and IR interpreter that run in the browser |
| `editors/` | the VS Code extension: TextMate grammar, snippets, language configuration |
| `dev/` | the project's own tools, written in Tomato: `release.tom` makes a whole release (see `docs/releasing.md`, with `fakebin.tom` and `release_resume.tom` testing it); `build.tom` builds the archive and the `latest.json` that `tomato update` reads, `pkg.tom`, `sign.tom` and `dmg.tom` the macOS installer, `site.tom`, `wasm.tom`, `perf_snapshot.tom`, `bench.tom`, `tables.tom` the website, the wasm files, the performance notes, the benchmarks and the Unicode tables, `linux_setup.tom` and `linux_run.tom` the Linux step; `test.tom` is the test suite |
| `docs/` | the specification, decision log, decision inventory, open questions, the unstable list of provisional choices (`provisional.md`), its triage (`provisional-triage.md`) and the error-message guide (`errors.md`), which the website's Reference shows; also the style guide (`style.md`), `performance.md`, `releasing.md`, `next-features.md` (a ranked roadmap), `language-design-review.md` (what to decide before 1.0 fixes compatibility), `third-audit.md` (the audit of the work after it: what was fixed and what is open), `testing.md` (the guide to `tomato test` and the `testing` module) and `handoff.md` |
| `examples/` | sample programs (the website's example menu is generated from them by `dev/site.tom examples`) |
| `benchmarks/` | the cross-language benchmark suite (see `benchmarks/README.md`) and its results |
| `tools/` | C programs that generate the Unicode case and character-class tables in the runtime |
| `tests/` | programs, expected outputs, rejected programs (`negative/`, `errors/`), runtime failures (`runtime/`) and `known_gaps/` |

## License

Tomato's original code is licensed under the [Apache License, Version 2.0](LICENSE).
The [third-party notices](site/wasm/THIRD-PARTY-NOTICES.txt) cover the Unicode data and the libraries linked into the WebAssembly tools.
The main site's Quicksand font is covered by the [SIL Open Font License](site/assets/fonts/OFL.txt).
