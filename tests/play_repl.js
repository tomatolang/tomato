// The website repl's session logic (site/play.html), driven under node with the page's own script: the DOM is a stub, and a piece is compiled
// and run by the same WebAssembly toolchain the page uses (site/wasm). It prints what the page would log, one entry per line, as `in:`
// (echo of the typed piece), `out:` and `e:` (an error, its lines joined by | ). tests/run.sh compares it with what the installed repl does.
//   node tests/play_repl.js            (run from the repository root; Node 18 or later)
const assert = require("node:assert/strict"), fs = require("fs"), vm = require("vm");
const html = fs.readFileSync("site/play.html", "utf8");
const script = html.slice(html.indexOf("<script>\nfunction $(id)") + "<script>\n".length, html.lastIndexOf("</script>"));
const log = [];
function el(id) {
  const e = { id, value: "", children: [], style: {}, dataset: {}, className: "", textContent: "", set innerHTML(v) { this._h = v; }, get innerHTML() { return this._h || ""; },
    appendChild(c) { this.children.push(c); if (id === "repl-log") log.push(c); return c; }, removeChild() {}, setAttribute() {}, addEventListener() {}, focus() {}, setSelectionRange() {},
    set onclick(f) { this._onclick = f; }, set onsubmit(f) { this._onsubmit = f; }, hidden: false, disabled: false };
  return e;
}
const els = {};
const document = { getElementById(id) { return els[id] || (els[id] = el(id)); }, createElement() { return el("new"); }, createTextNode(t) { const n = { text: t }; Object.defineProperty(n, "data", { get() { return n.text; }, set(v) { n.text = v; } }); return n; } };
const ctx = { document, console, TextEncoder, TextDecoder, WebAssembly, Uint8Array, Uint32Array, Int32Array, BigInt, BigInt64Array, BigUint64Array, DataView, ArrayBuffer, Date, URL, Worker: function () {}, setTimeout, clearTimeout, window: {}, fetch: () => Promise.resolve({ json: () => ({}) }),
  tomatoHighlight: (t) => t, tomatoErrors: (t) => t, tomatoOpensBlock: (l) => /:\s*$/.test(l.replace(/#.*$/, "")), tomatoNextIndent: () => "", tomatoAttachEditor() {} };
ctx.self = ctx; vm.createContext(ctx);
// the toolchain of the page's worker (site/wasm/worker.js), in this context
for (const f of ["wasi.js", "llvm.js", "tomato.js"]) vm.runInContext(fs.readFileSync("site/wasm/" + f, "utf8"), ctx, { filename: f });
ctx.fetch = (u) => { const p = "site/wasm/" + u; return fs.promises.readFile(p).then((b) => ({ ok: true, arrayBuffer: () => Promise.resolve(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)) })); };
vm.runInContext("var toolchain = new TomatoWasm('');", ctx);
vm.runInContext(script, ctx, { filename: "play.html" });
const pieces = JSON.parse(fs.readFileSync(0, "utf8"));    // strings are individual pieces; an array types lines without waiting between them

async function checkWorkerRecovery() {
  const workers = [], timers = new Set();
  ctx.Worker = function () { workers.push(this); };
  ctx.Worker.prototype.postMessage = function (message) { this.message = message; };
  ctx.Worker.prototype.terminate = function () { this.terminated = true; };
  ctx.setTimeout = f => { timers.add(f); return f; };
  ctx.clearTimeout = f => { timers.delete(f); };
  try {
    const failed = ctx.runProgram("failed");
    workers[0].onerror({});
    assert.equal((await failed).error, "the toolchain failed to load");
    assert.equal(timers.size, 0);
    assert.equal(workers[0].terminated, true);

    const retry = ctx.runProgram("retry");
    workers[1].onmessage({ data: { id: workers[1].message.id, result: "ran" } });
    assert.equal(await retry, "ran");

    const one = ctx.runProgram("one"), two = ctx.runProgram("two");
    timers.values().next().value();
    assert.equal((await one).timed_out, true);
    assert.equal((await two).timed_out, true);
    assert.equal(timers.size, 0);
  } finally {
    ctx.setTimeout = setTimeout;
    ctx.clearTimeout = clearTimeout;
  }
}

// what the page shows while a program runs: the text of a Term, a Replay that skips what an earlier run showed, and the Stop button
function shownText(el) { return el.children.map((c) => (c.text !== undefined ? c.text : "")).join(""); }
function checkGlobalLifetime() {
  const memory = new WebAssembly.Memory({ initial: 1 });
  const freed = [];
  let next = 8;
  const inst = { exports: { memory, malloc: size => { const base = next; next += size; return base; }, free: base => freed.push(base) } };
  const replGlobals = { literals: Object.create(null), module: [] };
  const first = new ctx.LlvmMachine(inst, {}, { replGlobals });
  first.loadModule('@.str.0.c = private constant [2 x i8] c"a\\00"\n@cell = global i64 1');
  const oldModule = Array.from(replGlobals.module);
  const second = new ctx.LlvmMachine(inst, {}, { replGlobals });
  second.loadModule('@.str.1.c = private constant [2 x i8] c"a\\00"\n@cell = global i64 2');
  assert.equal(second.globals['.str.1.c'], first.globals['.str.0.c']);
  assert.deepEqual(freed, oldModule);
  assert.equal(new Uint8Array(memory.buffer)[second.globals['.str.1.c']], 97);
  assert.equal(new DataView(memory.buffer).getBigUint64(second.globals.cell, true), 2n);
}
async function checkOutput() {
  const mk = () => { const el = ctx.document.createElement("div"); const t = new ctx.Term(el); t.begin(0); return [el, t]; };
  // "\r" goes back to the start of the line and the next text overwrites it; "\n" ends it
  let [el, t] = mk();
  t.write("abc\rX\nd"); assert.equal(shownText(el), "Xbc\nd");
  // the bar is one line below the text that redraws in place, and joins the text when it ends
  [el, t] = mk();
  t.write("a\n"); t.draw("\r  0%"); t.draw("\r 50%"); assert.equal(shownText(el), "a\n 50%");
  t.draw("\r 75% [00:03<00:01, 1.0it/s]");
  t.draw("\r100%\n"); t.write("b\n"); assert.equal(shownText(el), "a\n100%\nb\n");
  t.finish(); assert.equal(shownText(el), "a\n100%\nb");
  // a bar of an earlier line of the session (skip 1) is not added again; the next one is
  [el, t] = mk(); t.begin(1);
  t.draw("\r100%\n"); assert.equal(shownText(el), ""); t.draw("\r 10%\n"); assert.equal(shownText(el), " 10%\n");
  assert.equal(t.sessionBars(), 2);
  // a bar left unfinished stays when the run ends
  [el, t] = mk(); t.draw("\r 30%"); t.finish(); assert.equal(shownText(el), " 30%");
  // the earlier output is skipped, and all of it is new when the program prints something else
  let got = []; let r = new ctx.Replay("ab\n", (x) => got.push(x));
  r.write("a"); r.write("b\nc"); r.write("d"); assert.deepEqual(got, ["c", "d"]);
  got = []; r = new ctx.Replay("ab\n", (x) => got.push(x)); r.write("a"); r.write("x\n"); r.write("y"); assert.deepEqual(got, ["ax\n", "y"]);
  // Stop: the run ends with what was printed, and the worker is replaced for the next run
  const workers = [];
  ctx.Worker = function () { workers.push(this); };
  ctx.Worker.prototype.postMessage = function (message) { this.message = message; };
  ctx.Worker.prototype.terminate = function () { this.terminated = true; };
  const seen = [];
  const run = ctx.runProgram("s", true, [], "", (stream, text) => seen.push(stream + ":" + text));
  const w = workers[workers.length - 1];
  assert.equal(w.message.timeoutMs, 600000); assert.equal(w.message.tty, true);
  w.onmessage({ data: { id: w.message.id, chunks: [["out", "a\n"], ["tty", "\r 10%"]] } });
  assert.deepEqual(seen, ["out:a\n", "tty:\r 10%"]);
  ctx.stopRun();
  const stopped = await run;
  assert.equal(stopped.stopped, "user"); assert.equal(w.terminated, true);
  assert.match(ctx.endNote(stopped, true), /^interrupted \(the piece was stopped; the session is as it was\)$/);
  assert.match(ctx.endNote({ timed_out: true }, false), /^error\[E369\]: the program ran longer than 10 minutes and was stopped/);
  // the real toolchain: a bar draws on the terminal (one line, redrawn), output comes before the end, and what is printed is in the result as before
  ctx.__seen = [];
  // Browser sleeps advance the scheduler's logical clock. Measure a short stretch of actual work instead.
  ctx.__src = "from itertools import progress_bar\n@main\ndef main():\n    for i in progress_bar(range(3), 'p', 4):\n        print(i)\n        began = clock()\n        while clock() - began < 0.22:\n            pass\n";
  const res = await vm.runInContext("toolchain.build(__src, { tty: true, timeoutMs: 20000, onOutput: function (c) { c.forEach(function (x) { __seen.push(x); }); } })", ctx);
  assert.equal(res.exit, 0); assert.equal(res.stdout, "0\n1\n2\n");
  const redraws = ctx.__seen.filter((c) => c[0] === "tty").map((c) => c[1]).join("");
  assert.match(redraws, /\[00:00<\?, \?it\/s\]/);
  assert.match(redraws, /\[[0-9:]+<[0-9:]+, [0-9.]+(?:it\/s|s\/it)\]/);
  [el, t] = mk();
  ctx.__seen.forEach((c) => { if (c[0] === "out") t.write(c[1]); else if (c[0] === "tty") t.draw(c[1]); });
  t.finish();
  assert.match(shownText(el), /^0\n1\n2\np: 100%\|####\| 3\/3 \[[0-9:]+<00:00, [0-9.]+(?:it\/s|s\/it)\]$/);
  assert.equal(res.stderr, "");   // the bar did not write to standard error
}

(async () => {
  await checkWorkerRecovery();
  checkGlobalLifetime();
  await checkOutput();
  // Call the actual toolchain with the worker's arguments to test session behavior.
  vm.runInContext("var replSession = new TomatoWasm.ReplSession();", ctx);
  ctx.runProgram = function (source, repl, inputs, stdin, onOutput, step) {
    ctx.__args = { source, repl, inputs, stdin, onOutput, step };
    return vm.runInContext(`(function (a) {
      var candidate = a.step.reset ? new TomatoWasm.ReplSession() : replSession;
      return toolchain.build(a.source, { repl: !!a.repl, session: candidate, step: a.step.line, inputs: a.inputs || [],
        stdin: a.stdin || '', ask: true, timeoutMs: 5000, tty: true, onOutput: function (chunks) { chunks.forEach(function (c) {
          a.onOutput(c[0], c[1]);
        }); }
      }).then(function (r) { if (r.ok && r.exit === 0 && !r.explicitExit) replSession = candidate; return r; });
    })(__args)`, ctx).catch((e) => ({ ok: false, stage: "run", error: String(e && e.message || e) }));
  };
  for (const p of pieces) {
    if (Array.isArray(p)) {
      for (const line of p) {
        els["repl-in"].value = line;
        els["repl-form"]._onsubmit({ preventDefault() {} });
      }
      await ctx.replQueue;
    } else {
      await ctx.submit(p, false);
    }
  }
  for (const c of log) {
    const t = c.className + ":" + (c.textContent !== "" ? c.textContent : (c.innerHTML || c.children.map((x) => x.text).join("")));
    console.log(t.replace(/<[^>]*>/g, "").replace(/&gt;/g, ">").replace(/&lt;/g, "<").split("\n").join(" | "));
  }
})();
