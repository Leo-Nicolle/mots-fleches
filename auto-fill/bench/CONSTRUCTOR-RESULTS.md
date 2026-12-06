# Word-first construction — benchmark results

Plan: `.agents/plans/word-first-construction.md` (phase 2). Bench:
`auto-fill/bench/constructor.ts`. Measured over the real `fr-fr` dictionary
(`client/public/fr-fr.zip`), deterministic.

## Oracle change (the key insight)

The plan specified an **AC-3 feasibility oracle** (rebuild `AC3Solver` +
`solve()` after every placement). That oracle was the bottleneck: on a
word-first **open grid** (runs of length 9–13, domains of every word of that
length), one AC-3 pass costs ~280–400 ms, so the constructor explored ~3
nodes/s and completed 0 % of 9×9 grids.

Word-first starts maximally open, so a single placement rarely dead-ends the
whole graph. The fix is to **drop the per-node AC-3 solve** and check
feasibility cheaply instead:

- a candidate must match the run's pattern and be a dictionary word;
- a placement must not create a one-letter run, disconnect the Letter cells, or
  break symmetry;
- **a placement must not complete a run into a non-dictionary word** (the one
  place a non-word could otherwise sneak in: a run filled entirely by crossing
  words is never selected).

A letter clash then surfaces lazily as a run with no candidate, and the search
backtracks from it naturally. This is exactly "check we can still advance within
a time budget", rather than full graph verification.

## Result

| grid | outcome (30 s budget) | nodes | ms | ms/node |
|---|---|---|---|---|
| 7×7 | **solved** | 85 | 556 | 6.5 |
| 9×9 | unsolved (no *valid* fill yet) | 5259 | 30003 | 5.7 |
| 13×13 | unsolved | 4594 | 30005 | 6.5 |

The ~50× per-node speedup (280–400 ms → ~6 ms) makes word-first **converge** at
7×7 (0.56 s, 10 placements). 9×9+ still does not reach a *valid* complete grid
inside 30 s — that is now a **search-space / heuristic** problem (the plan's
acknowledged `(word × definition-position)` risk), not an oracle cost.

## Correctness

- 13 unit tests in `auto-fill/tests/constructor.test.ts` pass, including a
  regression test that a crossing run can never be completed into a non-word
  (`{AB, BC, AC}` on 2×2 must back out of the `CC` branch and emit `BC`).
- Full `auto-fill` suite stays green (194 tests).

## Notes

- `bench/profile.ts` has an unguarded top-level main block, so importing
  `loadZipWords` from it (as `bench/constructor.ts` and `greedy-fill.ts` do)
  runs the profile benchmark as a side effect (~20 s of wasted work + spurious
  output). A future cleanup should add an `import.meta.main` guard.
