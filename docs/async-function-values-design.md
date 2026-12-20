# Async function values: design

Status: decided and built as D185a (Davis chose both points in "Choices", 2026-12-19); the rest follows from decisions already
made (D51a–D58e, D63a, D76b, D180a, D182a). It unblocks the `httpserver` handler (`serve(addr, handle)` with `handle: async fn(Request) -> Response`) and
async test callbacks (B-Q6 in `docs/wave2-api-sheets.md`).

## 1. The type

```tomato
handle: async fn(Request) -> Response
check: async fn()                       # returns nothing
```

`async fn(A, B) -> R` is the type of an async function value. It is its own type: there is no conversion between it and
`fn(A, B) -> R`, or `fn(A, B) -> task[R]`, in either direction (D63a: function types match exactly). Like `fn(...)`, it is not
comparable, printable, a dict key or set item, or part of a union or optional.

## 2. What can be one

- A named `async def` at module level, passed by name: `serve(addr, handle)`, `h = handle`. Its parameters and result give the type.
- An async lambda (choice 2): `async req -> await route(app, req)`. One expression, which may use `await`; parameter types come
  from the expected `async fn` type, as for lambdas (D63a); it captures by value as D180a lambdas do.
- Not, as with `fn` values: async methods and bound methods (`obj.handle`), generic async functions, async functions with `*args`
  or `**kwargs`, and async functions that `yield` statuses (`-> R yields S`). Each can be added later without changing a program
  that compiles today.

## 3. Calling, awaiting and `start`

A call of an async function value is an async call, with the same rules as calling an `async def` by name (D51a, D51b):

```tomato
resp = await handle(req)          # runs it, waits, gives the Response
t = start handle(req)             # task[Response]; runs when this task next waits
handle(req)                       # compile error: async, so it must be awaited or started
```

`await f(x)` through a value behaves exactly like `await g(x)` by name: the new task runs at once up to its first wait, a
cancel of the awaiting task reaches into it (D76b), and an error in it is raised at the await. `start f(x)` gives a
`task[R]` that is awaited, cancelled and reported like any other (D58a, D58d).

## 4. Scheduler, islands and workers

- The cooperative rules do not change: an async function value runs as a task like any other, and a stretch with no await is
  atomic on its island.
- Sendability (D182a): an async function value is sendable exactly when a `fn` value would be: a named function is, and a lambda
  is when everything it captured is sendable. The check is at the lambda, as today.
- Placement: a call such as `start serve(addr, handle)` or `await serve(addr, handle)` can give the new frame a proof of its
  callback arguments. A nested direct start can forward that proof. A start through a proven async value is eligible if its
  arguments and result are sendable. The same launch can stay local when a different caller supplies a mutable capture or an
  unknown value. This also applies to starts that forward synchronous `fn` callbacks to an async function. In a placement
  explanation, `conditionally free` denotes a launch guarded by the proof on the caller's frame. Scheduling is provisional (U6).
- Errors crossing islands keep the D182a snapshot rules (E716, E717); there are no new runtime errors. New compile errors: E726
  to E729 (`docs/errors.md`).

## 5. Provisional in 1.x

The type syntax and the rules above are meant to be stable. Marked provisional (U-list): which starts through a value run on a
worker island (U6 already covers placement), and the excluded forms in section 2 (they may be added).

## 6. Cost

- No new runtime object or runtime function. An async function value is the same object as a `fn` value (header, code
  address, captures). For a named `async def` the code is a small wrapper that tail-calls the task constructor; for an async
  lambda the code is the constructor itself, taking the captures first.
- A call through a value costs one load and one indirect call more than calling by name; the frame allocation is the same.
  An async lambda that captures something allocates its object once where it is evaluated (D180a), not per call.
- Compile time: a few type-checking branches; nothing is compiled for programs that do not use the feature.

## Choices

1. Type syntax: `async fn(A) -> R` (recommended) or `fn(A) -> task[R]`. **Davis chose `async fn(A) -> R`.**
2. Async lambdas: `async x -> expr` capturing by value (recommended), or only named `async def` in this version. **Davis chose
   async lambdas, capturing by value.**
