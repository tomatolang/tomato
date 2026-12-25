# An HTTP server in std: a design for Davis to review

Status: **decided (D186a, Davis's answers of 2026-12-19, section 9) and built** in `std/httpserver.tom`, unstable under U9. Davis decides every API choice (the numbered questions in section 9). His direction for
this module: one obvious API on the existing `socket` and `asyncio`, not a framework; ordinary `async`/`await`, with multicore where
the island workers make it natural; generous limits that can be changed; explicit errors; a narrow 1.x promise with the uncertain parts
provisional (D126a: "freeze less than more").

Requirement R09 ("support web servers"). Written against `main` at `eaa8e185e` (Tomato 1.1.0 plus later work). Evidence marks:
**[V]** read in the source or run on this machine, **[M]** measured here, **[I]** inferred.

---

## 1. The whole thing on one page

A server for flight positions: text and JSON routes, a query string, a JSON body, a path parameter, a static file, and handlers that
await a database call and a `requests` call.

```tomato
import httpserver
import requests
import sqlite3                                   # allow: unstable
from httpserver import Request, Response
from value import Value, Dict, List, Str, Int, Bool

@frozen                                          # allow: unstable   (frozen: each connection can run on any worker)
class Flights:
    const db: sqlite3.Pool                       # allow: unstable   (state requests change lives in the database)
    const public: str                            # the folder of static files

    @init
    def make(self, db: sqlite3.Pool, public: str):   # allow: unstable
        self.db = db
        self.public = public

    async def handle(self, req: Request) -> Response:
        if req.match('GET', '/') is not None:
            return httpserver.text('flight server\n')
        if req.match('GET', '/flights') is not None:
            return await self.list_flights(int(req.arg('limit', '50')))     # ?limit=10 (a ValueError is a 500)
        p = req.match('GET', '/flights/{id}')
        if p is not None:
            return await self.get_flight(p['id'])
        if req.match('POST', '/positions') is not None:
            return await self.add_position(req.json())                       # not JSON: 400
        if req.match('GET', '/weather') is not None:
            r = await requests.get('https://aviationweather.gov/api/data/metar', params={'ids': req.arg('icao', 'KSFO')}, timeout=5)
            return httpserver.text(r.text)
        if req.match('GET', '/static/{rest...}') is not None:
            return await httpserver.file(self.public, req.param('rest'))     # no '..', dot files, links or listings
        raise httpserver.HTTPError(404)

    async def list_flights(self, limit: int) -> Response:
        conn = await self.db.reader()
        try:
            rows = await conn.query('select id, lat, lon from flights limit ?', [Int(limit)])
        finally:
            conn.close()
        out: list[Value] = []
        for row in rows.rows:
            out.append(Dict({'id': row[0], 'lat': row[1], 'lon': row[2]}))
        return httpserver.json(List(out))

    async def get_flight(self, id: str) -> Response:
        conn = await self.db.reader()
        try:
            rows = await conn.query('select lat, lon from flights where id = ?', [Str(id)])
        finally:
            conn.close()
        if len(rows.rows) == 0:
            raise httpserver.HTTPError(404, f'no flight {id}')
        return httpserver.json(Dict({'lat': rows.rows[0][0], 'lon': rows.rows[0][1]}))

    async def add_position(self, body: Value) -> Response:
        conn = await self.db.writer()
        try:
            await conn.execute('insert into flights(id, lat, lon) values (?, ?, ?)', [body['id'], body['lat'], body['lon']])
        finally:
            conn.close()
        return httpserver.json(Dict({'ok': Bool(True)}), status=201)

@main
async def main(port: int = 8080):
    db = await sqlite3.connect_pool('flights.db')                 # allow: unstable
    server = await httpserver.listen('127.0.0.1', port)          # port 0 picks a free one: server.port says which
    print(f'listening on {server.port}')
    await httpserver.serve(server, Flights(db, 'public'))        # until Ctrl-C or TERM, then finishes what is in flight
    await db.close()
```

What it shows:

- **The app is one class with `async def handle(self, req)`** (D186a: Davis, "the class would be cleaner", "multithread is
  necessary"). There is no decorator, router object, middleware stack or global state; routing is `if` statements with `req.match`.
- **`@frozen` makes it multithreaded.** Every field is `const` and sendable (a `sqlite3.Pool` is), so `serve` can run each
  connection on any worker (D182a). A class with a mutable field works the same way on one thread, and the compiler refuses
  `@frozen` on it, so mutable state cannot be shared across threads by accident.
- **Errors are ordinary errors.** `raise httpserver.HTTPError(404)` answers 404; any other error answers 500 and logs it to standard
  error; the connection and the server carry on.
- **The server stops cleanly by itself** on INT and TERM: it stops accepting, lets requests in flight finish (up to a time limit),
  closes idle connections and returns from `serve`, so `db.close()` runs.

---

## 2. The API surface

All of it, in one module `httpserver` (Davis's choice; `http` stays reserved).

| Name | What it is |
| --- | --- |
| `listen(host, port, **limits) -> Server` | binds and listens (through `socket.listen`); the limits of section 4 are keyword arguments with safe defaults |
| `serve(server, app, signals=True)` | accepts connections and answers each request with `await app.handle(req)` until `server.stop()` or INT/TERM, then drains and returns. Generic over the app's class (generic methods are not built, so it is a function) |
| `Server` | `port`, `host`, `limits` (`const`); `stop()` (safe from a handler or another task); `stopping()`; `connections()` |
| `Request` | `method`, `path` (percent-decoded, dot segments removed), `raw_path` (as sent), `query` (the text after `?`), `version`, `peer_host`, `peer_port`, `body` (`bytes`); methods `header(name, default='')`, `headers()` (the `(name, value)` pairs in order), `arg(name, default='')`, `args(name) -> list[str]`, `match(method, pattern) -> dict[str, str] \| None`, `param(name)` (from the last match), `text()`, `json() -> Value`, `form() -> dict[str, list[str]]` |
| `Response` | `status`, `body` (`bytes`); `Response(status, body, content_type)`; `set_header(name, value)`, `add_header(name, value)` (for `Set-Cookie`), `header(name)` |
| `text(s, status=200, content_type='text/plain; charset=utf-8')`, `html(s, status=200)`, `json(v, status=200)`, `redirect(url, status=303)`, `async file(root, relpath, max_bytes)` | the ways to make a `Response`; `json` takes a `Value` (the same `value` module `json.dumps` writes) |
| `HTTPError(status, message='')` | raise it in a handler to answer that status; the message is the body (text) |
| `async stream(req, content_type, status=200) -> Stream` | start a response whose body is written piece by piece (section 5) |
| `Stream` | `async write(text_or_bytes)`, `async event(data, name='', id='')` (Server-Sent Events), `closed() -> bool`, `done() -> Response` |

**Deliberately not in it:** function handlers and a route table (they keep connections on one thread; see D186a), middleware (a
`handle` can call another object's `handle`), cookies and sessions, templates, compression, multipart form parsing, an HTTP client
(that is `requests`), WebSockets, HTTP/2, TLS (put the server behind a reverse proxy such as Caddy or nginx), and range requests.

Patterns (`match`): a segment `{name}` matches one non-empty segment and gives it by name; a final `{name...}` matches the rest of
the path. `HEAD` matches a `GET` pattern (the server drops the body).

---

## 3. HTTP/1.1, and nothing else

The server speaks HTTP/1.1 (and answers 1.0 requests as 1.0 without keep-alive unless asked). It follows RFC 9112 and is strict
where being lenient makes request smuggling or ambiguity possible.

- **Framing.** A body is given by `Content-Length` or by `Transfer-Encoding: chunked`, never both (400). Several `Content-Length`
  headers that disagree, or one that is not plain digits, is 400. Any transfer coding other than exactly `chunked` is 501. Chunk
  sizes are hexadecimal with a bounded length; chunk extensions are bounded and ignored; trailers are read, bounded and dropped.
- **Headers.** Names are tokens (RFC 9110 characters) with no space before the colon; obsolete line folding is 400; a bare CR is 400;
  lines end in CRLF (a bare LF is accepted, as RFC 9112 allows, so that hand-typed `nc` requests work). Exactly one `Host` header in a
  1.1 request. Header names are matched without regard to case; `headers()` keeps them as sent.
- **Request line.** The method is a token (any token: `PROPFIND` reaches the handler); the target is origin form (`/path?query`),
  or `*` for `OPTIONS`; absolute form is accepted and its path used; `CONNECT` is 501. Versions other than 1.0 and 1.1 are 505.
- **Keep-alive.** On by default for 1.1; `Connection: close` from either side ends it after the response. Pipelined requests are
  answered one at a time, in order. A request whose body the handler did not read is read and discarded (up to the body limit) before
  the next request; past that the connection is closed.
- **Responses.** The server adds `Content-Length` (or chunked framing for a stream), `Date`, and `Connection: close` when it closes.
  A `HEAD` answer has headers only. 1xx, 204 and 304 answers have no body. Header values set by the program are checked for CR and
  LF (an error in the program, E-numbered, not a response-splitting hole).
- **Paths.** `req.path` is `raw_path` before `?`, percent-decoded as UTF-8, with `.` and `..` segments resolved (RFC 3986 section
  5.2.4: a `..` can never climb above `/`). An encoded slash (`%2F`) stays `%2F` in `path`, so it cannot form a new segment.
  A NUL anywhere, or invalid percent-escapes, is 400.
- **Static files** (`httpserver.file(root, relpath)`): `relpath` is split on `/`; an empty, `.`, `..` or dot-file segment, a backslash or a
  NUL is 404; a symbolic link anywhere below `root` is 404 (each folder is opened without following one, so a file that is swapped for
  a link during the check is refused too); a directory, a named pipe or a device is 404 (no listings,
  no `index.html` by default; a program does that itself). The content type comes from a small built-in table of extensions
  (`.html .css .js .json .txt .svg .png .jpg .gif .webp .ico .wasm .pdf`, otherwise `application/octet-stream`). It sends
  `Last-Modified` and answers `If-Modified-Since` with 304. A file larger than `max_bytes` is 500 with an explicit error id.
  All of it runs on the blocking-call pool, on four workers of its own, so a slow disk holds up no other task and slow SQLite queries
  hold up no file. A file of at most 256 KiB is the response's `body`. For a larger one `body` is empty and the connection opens the
  file again when it sends: the head with `Content-Length`, then a piece of 256 KiB at a time, so memory use does not grow with the
  file. Bytes a handler puts in `body` are sent instead. The pieces share one `write_timeout`. A file removed by then is 404; one that becomes shorter while it is sent
  ends the connection, since the promised length cannot be kept.

---

## 4. Limits

Every limit is a keyword argument of `listen`, with a default that is generous enough that ordinary programs never meet it and small
enough that one client cannot hold the server.

| Limit | Default | When it is reached |
| --- | --- | --- |
| `max_connections` | 10,000 | `serve` stops accepting until one closes (the kernel's backlog holds the rest) |
| `max_request_line` | 16 KiB | 414 |
| `max_header_bytes` (all headers of one request) | 64 KiB | 431 |
| `max_headers` (count) | 200 | 431 |
| `max_body_bytes` | 16 MiB | 413 (checked against `Content-Length` before reading, and while reading chunks) |
| `header_timeout` (from the first byte of a request to the end of its headers) | 30 s | 408, then close: the defence against slow-header (slowloris) clients, since it is a total, not a per-read, time |
| `body_timeout` (to read the whole body) | 60 s | 408, then close |
| `idle_timeout` (keep-alive wait for the next request) | 75 s | close, with no response |
| `write_timeout` (to send one response: for a large file, all its pieces together, reading them included) | 60 s | close |
| `max_bytes` (`httpserver.file`) | 64 MiB | 500, E-numbered |
| `drain_timeout` (graceful stop) | 10 s | connections still busy are closed |

Each limit is also a `const` field of `Server` (read only). A value of 0 means no limit for the counts and sizes; the timeouts
must be positive. The limits are enforced with one watchdog task per connection that closes the socket when a deadline passes
(closing wakes the reading task with `SocketError` [V, measured 0.2 s]), so no read pays for its own timer.

A request the server refuses never reaches the handler. The server answers it (with `Connection: close`) and, when
`log_errors` is on (the default), writes one line to standard error: `httpserver: 431 from 10.0.0.5:51234: headers larger than 65536 bytes (E7xx)`.

---

## 5. Streaming responses and Server-Sent Events

A handler that cannot build its whole body first calls `stream`, writes, and returns what the stream gives:

```tomato
if req.match('GET', '/live') is not None:
    out = await httpserver.stream(req, 'text/event-stream')     # sends the status and headers now, chunked
    while not out.closed():                               # the client went away: closed() turns True
        pos = await latest_positions(self.db)
        await out.event(pos, name='positions')            # 'event: positions\ndata: ...\n\n'
        await sleep(1)
    return out.done()
```

`write` sends a chunk at once (no buffering past one call). `event` writes one SSE event (multi-line data becomes several `data:`
lines). A write to a client that has gone raises nothing: it marks the stream closed, so a loop like the one above ends by itself.
`done()` ends the chunked body and gives the `Response` the handler must return; returning another response after `stream` was called
is an error (E-numbered). The `idle_timeout` does not apply while a stream is open; `write_timeout` applies to each write.

**Left for later:** WebSockets (needs an upgrade path and framing; possible in pure Tomato later, as a `Stream`-like object), HTTP/2
(not planned: a reverse proxy speaks it to browsers), TLS (reverse proxy), compression, range requests.

---

## 6. Concurrency

- **One task per connection**: `serve` accepts, and `start`s a connection task that reads requests one after the other and awaits
  `app.handle(req)` for each (in a child task, so a stop can cancel it). A slow handler (a database call, a `requests` call) holds
  only its own connection.
- **Multicore** (built). With `TOMATO_THREADS=N`, a connection task runs on any worker when the compiler proves it free (D182a):
  - The connection's inputs are sendable. Server state is a `@frozen` hub of std's shared classes (`socket.Server`, `asyncio`
    `Event`, `Semaphore`, and a `Queue` that counts open connections); log lines go through a `Queue[str]` to one logger task,
    because writing to standard error is not worker-safe. The app must be `@frozen`; an app with a mutable field, or one typed by an
    interface, keeps its connections on the accepting thread. A native build warns at the call to `serve` when the app's type is
    island-local.
  - The runtime operations on the path are proven: the compiler's list of worker-safe operations grew by an audit of the string,
    dict, list, clock and JSON functions the parser and typical handlers use (each reads only its operands and writes only new
    objects; the long-text index cache belongs to the running island). A handler that parses JSON, queries `sqlite3` and answers
    JSON, or one that answers with `httpserver.file`, stays eligible; one that calls `requests` or `os` pins its connections to
    one thread for now.
  - The app is a class with a `handle` method (D186a). The general worker-placement rules also support forwarding proven callback
    parameters through nested starts.
  - **Throughput does not grow with workers yet.** Even a bare Tomato socket echo server with free connection tasks barely scales
    (measurements in section 6, below); the limit is the runtime's multi-worker socket path, left for its own task. The server needs
    no change when that is fixed.
- **State across requests** lives in the database or a shared std class (`asyncio.Queue`, `Lock`), not in the app, as the threads
  design recommends for the flight server (D182a, question 9). A mutable app still works: its tasks share one thread, so an
  await-free stretch of `handle` is atomic, exactly as today.

**First numbers** [M] (a 40-line throwaway prototype on `socket` that answers a fixed 11-byte body with keep-alive; a Go load
generator, 50 connections, 5 s; this shared 128-core Linux host; each line is one run):

| Server | req/s | p50 | p99 |
| --- | --- | --- | --- |
| Tomato prototype, 1 worker | 42,253 | 1.21 ms | 2.38 ms |
| Tomato prototype, 8 workers (pinned, so the same) | 42,075 | 1.19 ms | 2.41 ms |
| Go `net/http`, `GOMAXPROCS=1` | 37,414 | 1.30 ms | 3.30 ms |
| Go `net/http`, `GOMAXPROCS=8` | 95,801 | 0.29 ms | 3.17 ms |
| Python 3.14 asyncio streams, hand-parsed like the prototype | 18,630 | 2.53 ms | 3.68 ms |
| Python 3.14 `httpserver.server.ThreadingHTTPServer` | 936 | 41 ms | 43 ms |

The prototype parses much less than `net/http`; the real server will be slower than its row. The build plan measures the real server
the same way at each slice, against the same baselines.

---

## 7. Pure Tomato, except for reading files

Everything is Tomato over `socket`, `asyncio`, `signal`, `urlparse`, `json`, `value` and `time`. **No runtime change
and so no rebuild of `site/wasm/*.wasm`** for the server itself; `httpserver.file` came later to use file jobs on the runtime's
blocking-call pool (`tomato_served_*`). If profiling later shows header scanning in Tomato is the bottleneck,
a C helper is possible, but it is not in this plan. The multicore list (Q12) is a compiler change.

Graceful shutdown: `serve` calls `signal.watch(['INT', 'TERM'])` unless `serve(server, app, signals=False)`. A watched signal does not
wake a task that waits on a socket (the runtime cuts only a pure `sleep` short), so one small task looks for it five times a second
(`signal.check()` after `await sleep(0.2)`), as the runtime's own process waits look every 100 ms; it is one timer for the whole
server, not one per connection. Then `stop()` closes the listening socket, idle keep-alive connections close at once, busy ones finish
their current request (answered with `Connection: close`) within `drain_timeout`, a handler still running then is cancelled, and
`serve` returns. A second Ctrl-C ends the program at once (the `signal` module's existing rule).

The browser playground has no sockets: `listen` raises `SocketError` there, as `socket.listen` does. The module is listed in
`site/wasm/tomato.js` as native-only.

---

## 8. What 1.x promises

**Nothing, at first.** The whole `httpserver` module joins **U9** (`docs/provisional.md`: "the `sqlite3` driver and connection pool ...
and planned HTTP server"), so its names and behaviour may change in any release while the flight server uses it, and the compiler warns
at its first use (`# allow: unstable` silences it). A later decision can promote the parts that held up; my expectation is `listen`,
`serve`, `Request.method/path/body/header/arg/json`, `Response`, `text`, `json`, `HTTPError` and the security rules of section 3.
The limits' default values are never promised (they may grow), only that they exist and can be set.

---

## 9. Questions for Davis

Each has a recommendation (**rec**). Davis answered all of them on 2026-12-19: Q1 and Q2 as noted, every other one as recommended.

1. **Module name.** *Answered (2026-12-19): `httpserver`* (I had recommended `http`).
2. **The handler.** *Answered (2026-12-19): first an async function value* (`async fn(Request) -> Response`, D185a, built); *then,
   seeing that function handlers keep connections on one thread, the app as a class* with `async def handle(self, req)`, passed to
   a generic `serve` (my first recommendation), `@frozen` for multithreading.
3. **Routing.** (a) a `routes([...])` helper that makes the one handler from a table (automatic 404 and 405), plus `req.match` for
   hand-written handlers; (b) only `req.match` and `if` statements; (c) only the table. *Answered (a), built, then (b) with the
   class app: a table of function values would pin connections to one thread.*
4. **Starting and stopping.** (a) `server = await httpserver.listen(host, port, ...)` then serving (the port is known before
   serving, which tests need), with INT/TERM handled by default; (b) one call `serve('host:port', handle)`; (c) (a) without automatic
   signals. **rec: (a).** *Answered: (a)*, as `await httpserver.serve(server, app)` (`signals=False` turns signals off).
5. **Reading a request.** (a) methods: `req.header('content-type')`, `req.arg('limit', '50')`, `req.args('id')`, with `query`
   kept as raw text; (b) dict fields: `req.headers['content-type']`, `req.query['limit'][0]`. **rec: (a)**: methods hide case and
   repeated names, and leave the object free to become a shared class later (D182a's rule for std handles).
6. **Making a response.** (a) helper functions `httpserver.text/html/json/redirect/file` and `HTTPError`, plus a `Response` with
   `set_header`; (b) one `Response(body, status, headers)` constructor only. **rec: (a)**: the helpers set the content type, which is
   the usual mistake.
7. **Errors in a handler.** `HTTPError(status, message)` answers that status with the message as text; any other error answers a bare
   `500 Internal Server Error` (no details to the client) and writes the error and its trace to standard error. A `ValueError` from
   `int(req.arg(...))` is therefore a 500, not a 400. **rec: as written**; the alternative is to map `ValueError` to 400, which hides
   real bugs.
8. **Streaming.** `out = await httpserver.stream(req, content_type)`, `await out.write(...)`, `await out.event(...)`, `return out.done()`,
   as in section 5. The alternative is a handler that returns a `Response` whose body is an async producer object (a class with an
   `async def next()`), which reads less directly. **rec: as written.**
9. **Middleware.** None in the module; a handler is a function, so a program wraps one by calling it. **rec: none.**
10. **Limits.** The defaults in section 4, all settable on `listen`, all checked with explicit error ids and one log line each.
    **rec: as written** (they are close to nginx and Go: nginx's header buffers are 4 x 8 KiB, Go's `MaxHeaderBytes` is 1 MiB, nginx's
    `client_max_body_size` is 1 MiB, which is too small for JSON uploads, so 16 MiB here).
11. **Logging.** Refused requests and handler errors go to standard error by default; no access log by default (a program writes its
    own line in `handle`). **rec: as written**, with `log_errors=False` to silence it.
12. **Multicore.** Ship the server single-core in practice (correct under workers), then widen the compiler's worker-safe operation
    list in its own slice, measured against Go with `GOMAXPROCS=N`. **rec: yes, as a separate slice after the server works.**
13. **Promise.** The whole module unstable under U9 until the flight server has used it. **rec: yes.**

---

## 10. Build plan (after the answers)

Each slice: code in `std/httpserver.tom`, tests in `tests/programs` (a client in the test connects to the server on `127.0.0.1` with port
0, no outside network), docs, one full test run.

1. Request parsing and responses with `Content-Length`, keep-alive, `listen`/`serve`/`stop`, errors to 500, `HTTPError`. Tests:
   routes, query, JSON body, keep-alive, pipelining, `HEAD`.
2. Hostile and malformed requests: the section 3 and 4 rules, each with a test (a table of raw requests and expected status), slow
   clients against the timeouts, `max_connections`.
3. Chunked request bodies, streaming and SSE.
4. Static files, path normalisation and traversal tests.
5. Graceful shutdown with signals (a test that sends TERM to a child process and checks a request in flight still completes).
6. Docs: `docs/specification.md`, `docs/decisions.md` (new D numbers), `std/errors.txt`, `docs/changelog.md`, `docs/provisional.md`
   (U9), `site/wasm/tomato.js` (native-only).
7. Performance against Python and Go, every number with its baseline.
8. (If Q12 is yes) the worker-safe operation list, measured with workers.
