// Compare the API directly. The command-line JS runner adds line endings and a ~rc record.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { spawnSync } = require("node:child_process");
const [compiler, runtime, work] = process.argv.slice(2);
const ctx = vm.createContext({
  TextEncoder, TextDecoder, WebAssembly, console,
  fetch: async path => new Response(await fs.promises.readFile(path))
});
ctx.self = ctx;
for (const file of ["wasi.js", "llvm.js", "tomato.js"])
  vm.runInContext(fs.readFileSync("site/wasm/" + file, "utf8"), ctx, { filename: file });

function run(cmd, args, status = 0) {
  const r = spawnSync(cmd, args, { timeout: 10000, maxBuffer: 16 << 20 });
  if (r.error) throw r.error;
  assert.equal(r.status, status, cmd + ": " + r.stderr);
  return r;
}

async function check() {
  const toolchain = new ctx.TomatoWasm("site/wasm/");
  for (const [name, stdout, stderr, exit] of [
    ["output_marks", "\uFEFFA\uFEFFB\n\n", "\uFEFFE ", 0],
    ["exit_default", "partial line", "", 0],
    ["exit_status", "before\npending ", "", 3],
    ["divide_by_zero", "", "error[E01]: division by zero\n  at main (line 4)\n", 1]
  ]) {
    const file = "tests/runtime/" + name + ".tom";
    const ir = work + "/output.ll", exe = work + "/output";
    fs.writeFileSync(ir, run(compiler, [file, "main", "std/"]).stdout);
    run("clang", ["-w", "-o", exe, ir, runtime, "-pthread", "-lm"]);
    const native = run(exe, [], exit);
    assert.deepEqual(native.stdout, Buffer.from(stdout), name + " native stdout");
    assert.deepEqual(native.stderr, Buffer.from(stderr), name + " native stderr");

    const chunks = { out: "", err: "" };
    const result = await toolchain.build(fs.readFileSync(file, "utf8"), {
      outputLimit: 4096, timeoutMs: 5000,
      onOutput(batch) {
        for (const [channel, text] of batch) chunks[channel] += text;
      }
    });
    assert.equal(result.ok, true, result.error);
    assert.equal(result.exit, native.status, name + " exit");
    for (const channel of ["out", "err"]) {
      const key = "std" + channel;
      assert.deepEqual(Buffer.from(result[key]), native[key], name + " " + key);
      assert.deepEqual(Buffer.from(chunks[channel]), native[key], name + " streamed " + key);
    }
  }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
