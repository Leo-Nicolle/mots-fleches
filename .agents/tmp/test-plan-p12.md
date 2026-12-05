# Test plan — `solver-completeness.md` phases 1–2

For the TESTING agent. Fixtures live in `auto-fill/tests/helpers/grids.ts` (dependency-free,
deterministic, documented with the numbers measured today). Spec:
`.agents/tmp/solver-completeness-spec.md`. Plan: `.agents/plans/solver-completeness.md` §1–§3.

Baseline to keep green: `cd auto-fill && npx tsc --noEmit` clean and
`npx vitest run` = 7 files / 63 tests before your additions (plus whatever the
implementation agent added; do not delete their tests).

## Ground rules (read before writing a single assertion)

1. **Never use wall clock for a proof assertion.** `timeBudgetMs`, `canPlace`'s 3 s ladder and
   `progressIntervalMs` are interactive knobs; a test that asserts `exhausted`/`proof`/`unsolved`
   must run with `maxCandidates: Infinity`, `maxNodes: Infinity`, no `shouldStop`, no
   `timeBudgetMs`. A timing-based assertion is a flaky assertion *and* an overclaim.
2. **`budget` is never "unsolvable".** Any test of the tri-state click path must assert that
   `reason: "budget"` maps to `"unknown"`, not to `"unsolved"`.
3. **Do not `JSON.stringify` a result to compare it.** `bounds.maxCandidates` /
   `bounds.maxNodes` are `Infinity` in the complete case and `JSON.stringify` turns `Infinity`
   into `null`. Compare fields individually (`toBe`, `toEqual`, `Object.is`).
4. **Import the fixtures, never copy them.** `import { gridCapTruncated } from "./helpers/grids"`.
   Call the factory per test — every call returns fresh cells, and fixtures are mutated by tests.
5. **Assert the mechanism, not one lucky word.** Placement *order* depends on `suggest`
   scoring; where a specific word is not the point, assert validity (every slot filled, every
   crossing agrees, every word in `fixture.words`).

Fixture summary (all verified today against `AC3Solver` + `Filler`):

| factory | grid | words | AC-3 | what it pins |
|---|---|---|---|---|
| `gridSolvable3x3()` | 3×3, defined corners → 2 slots (len 3), 1 crossing | `tinyDict()` (20) | clean, domains 20/20 | the "a fill exists" floor; `solved` shape |
| `gridAc3Dead()` | 1×4 row | `tinyDict()` | **dead**, `deadSlots [0]`, 4 × `length` blocks | root `dead-end` is a verdict |
| `gridAc3CleanButUnfillable()` | 3×3 fully open → 6 slots (len 3), degree 3 each | 8 words | clean, no blocked cells, domains all 2 | AC-3-clean-but-unfillable ⇒ `exhausted` + absolute proof |
| `gridExhaustedButBudgetCut()` | 5×3: that square + separator row + one isolated singleton slot | 8 words | clean, domains `[2,2,2,1,2,2,2]` | `maxNodes` cut ⇒ `budget`, same grid un-cut ⇒ `exhausted` |
| `gridCapTruncated()` | 3×3 fully open → 6 slots, degree 3 each | 15 words | clean, domains all 3 | candidate cap ⇒ `bounds.truncated`, proof only relative |

---

## File 1 — `auto-fill/tests/fill-status.test.ts`

Phase-1 contract on `Filler` (`FillResult.reason` / `nodes` / `bounds`, `FillOptions.maxNodes`).
Import: `import { AC3Solver, Filler, DictionaryIndex } from "../src/index"` plus the fixture
factories from `./helpers/grids`.

### 1.1 `solved includes nodes and bounds`

- Arrange: `f = gridSolvable3x3()`, `new Filler(new DictionaryIndex(f.words)).fill(f.cells, f.slots, { maxCandidates: Infinity, maxNodes: Infinity })`.
- Assert:
  ```ts
  expect(result.status).toBe("solved");
  if (result.status !== "solved") return;
  expect(result.nodes).toBeGreaterThan(0);
  expect(result.bounds).toEqual({ maxCandidates: Infinity, maxNodes: Infinity, truncated: false });
  expect(result.placements).toHaveLength(2);           // 2 slots in this grid
  ```
  plus a rerun of the assertions on the placement: each placed word is in `f.words`, and the two
  words share the letter at the crossing cell `(1,1)`.
- Why: the whole plan rests on *every* result carrying its epistemic status. A `solved` result
  with no `bounds` would let a downstream consumer print "proven" for a truncated search.
  Measured today: `nodes === 2`, placements `["CAT","CAT"]` (`suggest` order — do not assert the
  words, assert the crossing).

### 1.2 `root dead-end is dead-end, not exhausted, and not budget`

- Arrange: `f = gridAc3Dead()` (1×4, 3-letter dictionary), unbounded options.
- Assert:
  ```ts
  // same fixture through AC-3, to show the diagnosis and the verdict agree
  const solver = new AC3Solver(new DictionaryIndex(f.words));
  solver.buildGraph(f.cells, f.slots);
  const ac3 = solver.solve();
  expect(ac3.hasDeadEnd).toBe(true);
  expect(ac3.deadSlots).toEqual([0]);

  expect(result.status).toBe("unsolved");
  if (result.status !== "unsolved") return;
  expect(result.reason).toBe("dead-end");
  expect(result.nodes).toBe(0);
  expect(result.deadSlots).toContain(0);
  expect(result.blockedCells.length).toBe(4);
  for (const c of result.blockedCells) expect(c.reason).toBe("length");
  ```
- Why: honesty rule #1 of the spec — a grid that is **provably** unfillable as-is must say
  `dead-end` (a verdict), and the diagnosis must survive. Measured: `reason "dead-end"`,
  `nodes 0`, `deadSlots [0]`, four `length` blocks.

### 1.3 `unbounded exhaustion is exhausted with absolute proof`

- Arrange: `f = gridAc3CleanButUnfillable()`, `{ maxCandidates: Infinity, maxNodes: Infinity }`.
- Assert:
  ```ts
  expect(result.status).toBe("unsolved");
  if (result.status !== "unsolved") return;
  expect(result.reason).toBe("exhausted");
  expect(result.reason).not.toBe("dead-end");          // no Domain emptied at the root
  expect(result.bounds.truncated).toBe(false);
  expect(result.bounds.maxCandidates).toBe(Infinity);
  expect(result.bounds.maxNodes).toBe(Infinity);
  expect(result.deadSlots).toEqual([]);                // no witness — see note below
  expect(result.blockedCells).toEqual([]);             // AC-3 has nothing to diagnose
  expect(result.nodes).toBe(0);
  ```
  Plus a guard test in the same file: the AC-3 pass on this grid is genuinely clean
  (`hasDeadEnd === false`, `blockedCells.length === 0`, six domains of size 2) — otherwise the
  fixture silently stops testing what it claims.
- Why: THE central honesty rule. This grid is unfillable, AC-3 says nothing, and the only
  honest output is "explored to the end, no fill". It also pins the `dead-end` /
  `exhausted` boundary: `nodes === 0` here (every root candidate cascades into a dead crossing
  inside `setWord`) yet it is *not* a root dead end. **If the implementation returns
  `dead-end` for this fixture, that is a spec violation — report it, don't loosen the test.**
  Note for phase 3: `deadSlots` is empty here, so this grid has no search witness to seed an
  edit from — that is a finding, not a fixture defect.

### 1.4 `a node-budget cut is budget, on the same grid that exhausts without a budget`

- Arrange: `f = gridExhaustedButBudgetCut()` (unfillable square + separated singleton slot).
- Assert, three runs on three fresh factory calls:
  ```ts
  // complete
  expect(full.status).toBe("unsolved");
  if (full.status === "unsolved") {
    expect(full.reason).toBe("exhausted");
    expect(full.nodes).toBe(1);                        // singleton slot committed first
    expect(full.bounds.maxNodes).toBe(Infinity);
  }
  // cut at one commit
  expect(cut.status).toBe("unsolved");
  if (cut.status === "unsolved") {
    expect(cut.reason).toBe("budget");
    expect(cut.bounds.maxNodes).toBe(1);
  }
  // maxNodes: 2 leaves the verdict intact
  if (full2.status === "unsolved") expect(full2.reason).toBe("exhausted");
  ```
- Why: `budget` must be reachable *and* distinguishable from `exhausted` on the same grid — this
  is the "don't know" row of the status table. Measured: `Infinity → exhausted (nodes 1)`,
  `maxNodes: 1 → budget (nodes 1)`, `maxNodes: 2 → exhausted (nodes 1)`.

### 1.5 `bounds.truncated detects the per-slot candidate cap`

- Arrange: `f = gridCapTruncated()` (6 slots, 3 candidates each).
- Assert:
  ```ts
  // complete
  expect(full.status).toBe("solved");                  // words PLA, LAC, ACO  (nodes 3)
  if (full.status === "solved") expect(full.bounds.truncated).toBe(false);
  // cap 3 = exactly the domain size → still complete, no truncation
  if (cap3.status === "solved") expect(cap3.bounds.truncated).toBe(false);
  // cap 2 → the cap bit
  expect(cap2.status).toBe("unsolved");
  if (cap2.status === "unsolved") {
    expect(cap2.reason).toBe("exhausted");             // searched everything it was allowed
    expect(cap2.bounds.truncated).toBe(true);          // …but the bounds were not complete
    expect(cap2.bounds.maxCandidates).toBe(2);
  }
  // cap 1 → same story
  if (cap1.status === "unsolved") expect(cap1.bounds.truncated).toBe(true);
  ```
- Why: the plan calls the cap an *incompleteness* knob. `exhausted` + `truncated: true` must never
  be presented as a proof; `truncated` is the field that lets the deep tier refuse to stop at
  tier `k` and escalate. Measured today: cap `Infinity`/`3` → solved, `2`/`1` → exhausted with
  `truncated: true`, `nodes 0`.
- Extra value: this also pins the `suggest` interaction the spec mentions — words dropped by
  `suggest`'s zero-support check must **not** count as truncation (a cap that never bound must
  leave `truncated === false`, which the cap-3 case proves).

### 1.6 `default maxCandidates (60) is recorded in bounds`

- Arrange: `gridSolvable3x3()`, call `fill` with `{}` (no options).
- Assert: `result.bounds.maxCandidates === 60` (the documented default) and
  `result.bounds.maxNodes === Infinity`.
- Why: `bounds` must describe the search that actually ran, not the caller's intent. A silent
  default is exactly how "truncated" gets overclaimed.

---

## File 2 — `auto-fill/tests/deep-filler.test.ts`

Phase-2 contract on `DeepFiller` / `DEEP_TIERS` / `defaultTranspositionSize`.
Import from `../src/index` (`DeepFiller`, `DEEP_TIERS`, `defaultTranspositionSize`, `Filler`,
`DictionaryIndex`).

### 2.1 `tier ladder escalates past a truncated exhaustion and reports the verdict tier`

- Arrange: `f = gridCapTruncated()`, `search(f.cells, f.slots, { tiers: [2, Infinity] })`.
- Assert:
  ```ts
  expect(result.status).toBe("solved");
  expect(result.reason).toBeNull();
  expect(result.proof).toBeNull();
  expect(result.tier).toEqual({ index: 2, maxCandidates: Infinity });
  expect(result.bounds.truncated).toBe(false);
  ```
  and the mirror case: `tiers: [2]` only ⇒ `status "unsolved"`, `reason "exhausted"`,
  `proof "relative"`, `bounds.truncated === true`, `tier.maxCandidates === 2`.
- Why: the ladder's rule — a truncated exhaustion is not a verdict, so the deep tier must widen.
  Also pins "which tier produced the verdict", without which a `proof` cannot be scoped.

### 2.2 `unfillable grid is proven — absolute with a complete tier, and still a verdict on the default ladder`

- Arrange: `f = gridAc3CleanButUnfillable()`.
- **2.2a — absolute proof, unambiguous configuration.** `search(f.cells, f.slots, { tiers: [Infinity] })`,
  no `maxNodes`, no `timeBudgetMs`, no `shouldStop`:
  ```ts
  expect(result.status).toBe("unsolved");
  expect(result.reason).toBe("exhausted");
  expect(result.proof).toBe("absolute");        // both caps Infinity and nothing truncated
  expect(result.bounds.truncated).toBe(false);
  expect(result.bounds.maxCandidates).toBe(Infinity);
  expect(result.bounds.maxNodes).toBe(Infinity);
  expect(result.tier).toEqual({ index: 1, maxCandidates: Infinity });
  ```
- **2.2b — default ladder.** `search(f.cells, f.slots)` with no options:
  ```ts
  expect(DEEP_TIERS[DEEP_TIERS.length - 1]).toBe(Infinity);
  expect(result.status).toBe("unsolved");
  expect(result.reason).toBe("exhausted");
  expect(result.bounds.truncated).toBe(false);
  expect(result.proof).not.toBeNull();          // a verdict, not a cut
  ```
  Assert **only** that a proof was claimed here, not which word it uses — see the ambiguity note
  below.
- Why: the headline promise of the plan — "verified or honestly unknown" — and the definition of
  *absolute* (both caps `Infinity`, nothing truncated). Relative proof is a different claim, so the
  absolute assertion is made under a configuration where the spec's definition is unambiguous.
- **Ambiguity to escalate, not to bake in.** Spec: `exhausted` "is absolute only when
  `bounds.maxCandidates === Infinity && bounds.maxNodes === Infinity && !bounds.truncated`", and
  `DeepResult.bounds` is "bounds of the tier that produced the verdict". On this fixture every
  domain has 2 words, so the *first* default tier (`maxCandidates: 40`) cannot truncate: it
  explores the whole tree and ends the ladder with `bounds.maxCandidates === 40`. Read literally,
  `proof` is then `"relative"` even though the search was genuinely complete. Both answers are
  defensible; only the orchestrator can pick one. Assert 2.2b as written
  (`proof` is non-null) and raise the choice with the implementation agent — do not pin
  `"absolute"` or `"relative"` there.

### 2.3 `a node budget makes the same grid budget, with no proof`

- Arrange: **`gridExhaustedButBudgetCut()`** (not `gridAc3CleanButUnfillable` — see the trap
  below), `{ maxNodes: 1 }` and separately `{ tiers: [Infinity], maxNodes: 1 }`.
- Assert:
  ```ts
  expect(result.status).toBe("unsolved");
  expect(result.reason).toBe("budget");
  expect(result.proof).toBeNull();
  expect(result.nodes).toBeLessThanOrEqual(1);
  expect(result.bounds.maxNodes).toBe(1);
  ```
- Why: `budget` ⇒ `proof: null` is the type-level version of "never map budget to unsolvable".
  Also asserts the geometric budget split does not let a narrow tier eat the budget and then
  claim a verdict (if it does, this test is the alarm).
- **Trap this fixture exists for.** `gridAc3CleanButUnfillable` consumes **zero** nodes (every
  root candidate dies inside `setWord`), so `{ maxNodes: 1 }` — even `{ maxNodes: 5 }` — does not
  cut it: it still returns `exhausted`. A "budget" test built on that grid would be testing
  nothing. `gridExhaustedButBudgetCut` commits the singleton word first (`nodes === 1`), so the
  cut lands. (`maxNodes: 0` cuts everything unconditionally and is fine as an extra case, but it
  does not exercise "the budget ran out mid-search".)

### 2.4 `Filler and DeepFiller agree on the verdict (identity parity)`

- Arrange: `tiers: [Infinity]` so the two configurations are identical (same caps, same ordering),
  run both on all five fixtures.
- Assert per fixture: same `status`; when unsolved, `deep.reason === filler.reason`,
  `expect(deep.deadSlots).toEqual(filler.deadSlots)`,
  `expect(deep.blockedCells).toEqual(filler.blockedCells)`; when solved, both satisfied and the
  fills are valid (re-run `AC3Solver` on the filled grid: no dead slot, every crossing agrees).
  Recommended-but-optional: `expect(deep.placements).toEqual(filler.placements)` — it holds today
  because the configuration is identical, but if the deep tier adds restarts/ordering later the
  honest test is validity + verdict parity, not word-for-word identity.
- Why: the deep tier is *configuration + orchestration* over `Filler`, not a second solver. Any
  verdict difference at identical bounds is a bug in the orchestration, and this is the cheapest
  way to catch a mis-wired `dead-end`/`exhausted` mapping.

### 2.5 `deep search is deterministic under a node budget`

- Arrange: `gridExhaustedButBudgetCut()`, `{ maxNodes: 1 }`, run twice; and
  `gridCapTruncated()` with `{ tiers: [1, 2, Infinity], maxNodes: 5_000 }`, run twice.
- Assert (field by field, never via `JSON.stringify`):
  ```ts
  expect(r2.status).toBe(r1.status);
  expect(r2.reason).toBe(r1.reason);
  expect(r2.nodes).toBe(r1.nodes);
  expect(r2.proof).toBe(r1.proof);
  expect(r2.tier).toEqual(r1.tier);
  expect(r2.deadSlots).toEqual(r1.deadSlots);
  expect(r2.blockedCells).toEqual(r1.blockedCells);
  expect(r2.placements).toEqual(r1.placements);
  expect(r2.bounds.truncated).toBe(r1.bounds.truncated);
  ```
- Why: plan §Risks "determinism": proof-shaped claims used by tests and by "unsolvable" UI copy
  must not depend on timing. A node budget that yields a different `nodes` twice means something
  time-based leaked into the deep tier.

### 2.6 `defaultTranspositionSize is monotonic, floored and bounded`

- Arrange: `[0, 1, 2, 5, 10, 50, 200, 1000].map(defaultTranspositionSize)`.
- Assert:
  ```ts
  const sizes = ...;
  for (const s of sizes) { expect(Number.isInteger(s)).toBe(true); expect(s).toBeGreaterThanOrEqual(4096); }
  for (let i = 1; i < sizes.length; i++) expect(sizes[i]).toBeGreaterThanOrEqual(sizes[i - 1]);
  expect(sizes[sizes.length - 1]).toBeLessThanOrEqual(4 * 1024 * 1024);   // memory-sane ceiling
  ```
  (adjust the ceiling to the constant the implementation documents — the assertion is "there is a
  ceiling and it is not `Infinity`", not a magic number).
- Why: plan §2 "transposition sizing". The floor defends the old fixed 4096; monotonicity makes
  the scaling rule citable; a ceiling keeps a busy grid from allocating unbounded memory in the
  worker pool. `Infinity` (or 0) here would silently disable dead-subtree memoization.

### 2.7 `canPlace's tri-state mapping` (phase 1, client-facing, unit-tested here if exported)

- If the implementation exposes the mapper (or an equivalent pure function) from `auto-fill` or
  from a testable util, assert the truth table without a browser:
  `solved → "solved"`, `unsolved + dead-end → "unsolved"`, `unsolved + exhausted → "unsolved"`,
  `unsolved + budget → "unknown"`.
- Otherwise mark this as a review item only (the client mapper lives in
  `client/src/worker/utils/theme.ts`, outside `auto-fill`'s tsconfig and outside this test plan's
  scope). Do **not** add a `client/` test for it in this phase.
- Why: the plan's UI rule "never present a budget cutoff as a verdict" is enforced by this mapping.

---

## File 3 — `auto-fill/tests/anytime-status.test.ts`

`AnytimeResult.verdict` / `reason` / `nodes` (spec: phase 1, `anytime-filler.ts`). New file so the
existing `anytime.test.ts` stays untouched.

### 3.1 `verdict names the tier that produced the fill`

- Arrange: `f = gridCapTruncated()`, `new AnytimeFiller(dict).search(f.cells, f.slots, { tiers: [2, Infinity] })`.
- Assert: `status "solved"`, `verdict` equals `{ tier: 2, maxCandidates: Infinity }` (1-based tier
  index, as the progress callback already uses), `nodes` is the sum over tiers
  (`expect(result.nodes).toBeGreaterThan(0)`).
- Why: `verdict` is the "which tier produced this answer" field; without it, an anytime result
  cannot be turned into an honest proof claim.

### 3.2 `verdict and reason on a proven-unfillable grid`

- Arrange: `gridExhaustedButBudgetCut()`, `{ tiers: [Infinity] }`.
- Assert: `status "unsolved"`, `reason "exhausted"`, `verdict` equals
  `{ tier: 1, maxCandidates: Infinity }`, `nodes >= 1`.
- Why: same epistemic contract as `DeepFiller`, at the anytime surface. Also catches `reason`
  defaulting to something like `"exhausted"` when no tier ever ran.

### 3.3 `no verdict when the whole ladder is cut`

- Arrange: `gridSolvable3x3()`, `{ tiers: [5, 10], shouldStop: () => true }`.
- Assert: `status "unsolved"`, `verdict` is `null`, `reason` is `"budget"` (nothing completed a
  search), and — the honesty bit — `expect(result.verdict).toBeNull()` **not**
  `toEqual({ tier: 0, ... })`.
- Why: spec: `verdict` is `null` when the search was cut before any tier reached a verdict. A
  `null` verdict is the only thing that stops the UI from saying "proven dead".

### 3.4 `AnytimeFiller never reports budget as unsolvable quality/placements`

- Arrange: as 3.3.
- Assert: `placements` empty, `deadSlots`/`blockedCells` empty arrays, `quality === 0`, and no
  `onSolution` callback fired.
- Why: "don't know" carries no evidence; an empty-but-present placements array is fine, fabricated
  evidence is not.

---

## File 4 — `auto-fill/tests/fixtures.test.ts` (fixture guards)

Cheap, fast, and it protects every other test in this plan from silent fixture rot.

- 4.1 For each factory: `cells.length` × `cells[0].length`, number of slots, each slot's length,
  and `new Set(fixture.words).size === fixture.words.length` (no duplicate words — duplicates
  would change domain sizes).
- 4.2 AC-3 facts per fixture (`buildGraph` + `solve`): `gridSolvable3x3` → clean; `gridAc3Dead` →
  `hasDeadEnd`, `deadSlots [0]`; `gridAc3CleanButUnfillable` → clean, `blockedCells.length === 0`,
  six domains of size 2, every slot degree 3; `gridExhaustedButBudgetCut` → clean, domain sizes
  `[2,2,2,1,2,2,2]`; `gridCapTruncated` → clean, six domains of size 3.
- 4.3 Freshness: `expect(gridAc3CleanButUnfillable().cells).not.toBe(gridAc3CleanButUnfillable().cells)`
  and mutating one call's cells leaves a later call's cells untouched (`setText` then re-read).
- 4.4 Primitives: `buildSlots` derives H before V and drops length-1 runs; `setText` throws on a
  definition cell; `applyWord` throws on a length mismatch; `tinyDict()` has 20 words.
- Why: these fixtures encode *measured* claims (domain sizes, AC-3 cleanliness). If a solver change
  quietly makes `gridAc3CleanButUnfillable` AC-3-dirty, every later assertion would still pass
  while testing the wrong thing — exactly the failure mode the plan's honesty rules exist to
  prevent.

---

## Ordering, cost and things that will bite

- Suggested implementation order: File 4 (guards) → File 1 → File 3 → File 2. Files 1/3/4 need
  only today's API (already landed: `filler.ts` returns `status/reason/nodes/bounds`, verified at
  time of writing); File 2 needs `DeepFiller`.
- Everything here is millisecond-scale: the five fixtures are 1–8 slots with 2–20 words; the
  largest exhaustive search measured is 3 nodes. No fixture loads `client/public/fr-fr.zip`, so
  none of these tests needs the `CI` skip that `tests/solver-reliability.test.ts` uses.
- **Import risk.** The fixtures import only `type { GridCell }` from `../src/ac3-solver` and
  `type { RawSlot }` from `../src/filler` — both existed before this plan and are not expected to
  move. Everything else in this plan imports from `../src/index`; if the implementation agent
  renames `FillReason`/`FillBounds`/`DeepResult`/`defaultTranspositionSize`/`DEEP_TIERS` or moves
  them out of `index.ts`, fix the import path, not the assertions.
- **Semantic risk to escalate, not to paper over.** (a) `gridAc3CleanButUnfillable` must be
  `exhausted`, never `dead-end`, even though `nodes === 0`. (b) It also yields `deadSlots === []`
  on exhaustion — if phase 3 is supposed to seed edits from the search's `deadSlots` (§3 of the
  plan), this grid shows the seed can be empty; raise it with the orchestrator rather than
  weakening an assertion. (c) `gridExhaustedButBudgetCut` relies on a *separator row* and one
  isolated singleton slot purely so that an exhaustive search commits at least one placement — if
  the implementation changes what counts as a "node" (e.g. counting `setWord` attempts instead of
  commits), re-measure `nodes` here before asserting exact values; assert `reason` and relative
  `nodes` comparisons (`cut.nodes <= full.nodes`) if that happens.
- **`nodes` is a claim about the implementation, not about the grid.** Two fixtures are sensitive
  to it: `gridAc3CleanButUnfillable` (`nodes === 0`) and `gridExhaustedButBudgetCut`
  (`nodes === 1`). Keep those exact numbers as long as they hold (they are what makes the
  `dead-end` boundary and the budget cut testable at all), but if a solver change moves them,
  re-measure and update the fixture's doc comment — an assertion pinned to a stale node count is
  the one failure mode `npx vitest run` cannot distinguish from a real regression.
- A scratch test file (`tests/_scratch-deep.test.ts`) from the implementation agent may appear in
  `tests/` while this work is in flight. Do not edit or delete it; just don't let it stand in for
  a real test.
- Do not add wall-clock assertions anywhere. If a test needs a cut, cut with `maxNodes`,
  `shouldStop: () => true`, or `tiers` — never with `timeBudgetMs`.
