// Runs the Tomato toolchain off the page thread, so a program that never ends can be stopped by terminating this worker.
// What the program prints goes to the page while it runs ({ id, chunks: [[stream, text], ...] }); the result ({ id, result }) comes last.
importScripts("wasi.js", "llvm.js", "tomato.js");
var toolchain = new TomatoWasm("");
var session = null;
onmessage = function (e) {
  var id = e.data.id;
  if (e.data.replStep && !session) session = new TomatoWasm.ReplSession(e.data.checkpoint);
  var candidate = e.data.replStep && (e.data.replStep.reset ? new TomatoWasm.ReplSession() : session);
  toolchain.build(e.data.source, { repl: !!e.data.repl, session: candidate, step: e.data.replStep && e.data.replStep.line,
    inputs: e.data.inputs || [], stdin: e.data.stdin || "", ask: !!e.data.ask, timeoutMs: e.data.timeoutMs || 5000,
    tty: !!e.data.tty, outputLimit: e.data.outputLimit || 0, onOutput: function (chunks) { postMessage({ id: id, chunks: chunks }); } }).then(
    function (r) {
      if (candidate && r.ok && r.exit === 0 && !r.explicitExit) {
        session = candidate;
        r.checkpoint = session.saved;
      } else if (candidate && r.explicitExit) session = null;
      postMessage({ id: id, result: r });
    },
    function (err) { postMessage({ id: id, result: { ok: false, stage: "run", error: String(err && err.message || err) } }); });
};
