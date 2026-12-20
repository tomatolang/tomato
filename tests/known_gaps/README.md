# Known gaps

Each program is a rule the decisions settle but the compiler written in Tomato does not meet yet. `tomato run dev/test.tom` passes
while the gap exists and fails when it closes; then move the program to `tests/negative` (must be rejected) or
`tests/programs` (must work, with its expected output in `tests/expected`).

- `should_reject_*`: the compiler accepts the program; the decisions say compilation must fail (for example, D12x).
- `should_work_*`: the compiler rejects or mis-runs the program; the decisions say it works.

Today's programs:

| Program | Rule | What happens now |
| --- | --- | --- |
| `should_reject_dead_conversion_overflow` | D05x, D40a | `uint[length=8](300)` in a dead branch is accepted |
| `should_reject_dead_division_overflow` | D05ag, D40a | `10 ** 400 / 1` in a dead branch is accepted |
| `should_reject_dead_rational_zero` | D05ap, D40a | `rational(1, 0)` in a dead branch is accepted |
| `should_work_union_entry_input` | D28b | E157: entry inputs must be `int`, `bool` or `str` |
| `should_work_interface_intersection` | D23h | `Named & Measured` as a parameter type gives E313 |
| `should_work_class_conversion` | D12az | `Circle(s)` with `s: Shape` gives E128 (the provisional row P15 was removed in the triage, D109a) |
| `should_work_interface_conversion` | D12bh | `Tag(n)` with `n: Named` gives E324 (same) |

While those three `should_work_*` forms are still rejected, a 1.x program uses the forms in the guide and in
`docs/errors.md`: `if s is Circle:` and `if n is Tag:` narrow the local; a function takes `Named` and `Measured`
as two parameters and can receive the same object as both; an entry takes `str` and an ordinary helper returns
`int | str`, catching `ValueError` from `int(word)`. Davis kept class calls as construction through 1.x
(2026-12-19), so `should_work_class_conversion` and `should_work_interface_conversion` stay until a later major
version. `should_work_interface_intersection` and `should_work_union_entry_input` stay because those features
are not built.

A `NAME.expected` file next to a `should_work_*` program holds the output the decisions call for (a regression oracle for
when the feature is rebuilt; the suite does not compare it while the gap stands).

The ~670 Python unit tests (rational, float and mixed arithmetic, `//`, `**`, unions, `x in Type` (now `x is Type`), tuples, `*args`/`**kwargs`,
unbounded `int`, the static check pass and more) are in git at the tag `v0.5`: `git show v0.5:tests/test_more.py`.

Cases the deleted Python test suite covered that are not yet expressible here, kept for when the features return
(they remain in git history under `tests/`): constant overflow of fixed-width arithmetic in dead branches and in
nested expressions (D05v-x), `rational` construction and reduction rules (D05am-ar, subject to the 1.x runtime rule for zero denominators), float rounding and signs of zero for `/` (D05ad–aj, as updated by D77a and D77b), integer conversions between widths (D05o-r), union entry-point inputs (D28b), intersection
types (D23h), `x is Type` for classes, interfaces and plain int (D23f, D23i), tuple immutability and keyword-argument errors
(D39a), module-private names and import cycles (D24), and the compile-time cycle notice.
