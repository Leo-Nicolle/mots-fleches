# Word-first construction (`auto-fill/src/constructor.ts`) — know-how

> **Superseded direction (2026-12-06).** Building the *whole* grid word-first
> solved the wrong problem. The product only needs the user's theme words
> placed (packing) and the rest finishable (shape-first filler). That hybrid,
> `auto-fill/src/theme-pack.ts`, solves 100 % of 9×9 / 13×13 / 20×13 grids
> with 5–19 theme words in 30–320 ms median. See
> `auto-fill/bench/THEME-PACK-RESULTS.md`. Reused from here: `slots.ts`, the
> "dictionary lookups instead of per-node AC-3" insight, and the lesson that
> per-letter normalisation biases word-length choice.

A new **Constructor** engine that builds *and* fills a crossword together: it
places a word into a **Run**, and when the word is shorter than the run it
closes the run with a **Definition cell**, so the Definition pattern is derived
from the placed words instead of drawn first (the inverse of the legacy
`client/src/js/maze-generator.ts` shape-first path). It is a layer *above*
`AC3Solver`/`Filler`, which it originally called as a feasibility oracle.

**Headline finding:** with the AC-3 oracle removed (see below), word-first
converges at 7×7 (tens of ms) and 9×9 (~3 min, MRV order), but **does not reach
13×20** — the `(word × definition-position)` search space grows super-linearly.
This is the plan's own acknowledged *"convergence at 20×13 is unproven"* risk.

Plan: `.agents/plans/word-first-construction.md`. Contract:
`.agents/tmp/constructor-contract.md`. Results: `auto-fill/bench/CONSTRUCTOR-RESULTS.md`.

## The UX problem it solves

The app's **"by theme"** flow (`client/src/worker/utils/theme.ts` —
`resolveTheme`, `nextPlacement`, `canPlace`, `finishGrid`/`deepenGrid`) lets a
user type a free-text theme ("animaux sauvages"), get theme-relevant word
suggestions, and place them one by one. But those words land in a **shape the
user never chose**: `client/src/js/maze-generator.ts` draws a random Definition
pattern first, and the theme engine then tries to fit the user's words into it.

That order causes the two failures the plan names:

1. **A fixed shape is a fixed risk.** The solver must fill whatever shape was
   generated; when it is hard or impossible the fill just fails, or cannot even
   reach a verdict inside an interactive budget.
2. **Control and completion pull in opposite directions.** The user controls the
   *words*, but every word must fit a *shape* outside their control. Measured
   greedy theme filling completes ~70 % of 8×8, ~47 % of 9×9, and ~0 % of 13×13 —
   dead ends are structural, not just ranking noise.

Word-first inverts that order: **the user's word choice *is* the shape.** Placing
a word auto-closes its run (a Definition appears when the word is shorter), the
next run is proposed, and the user never makes a shape decision. Control and
completion align because every run is terminated the moment a word is placed. The
planned UI (`.agents/plans/construct-ui-design.md`) mirrors the existing theme
step: propose next (highlight the run, top-5 candidates), pick/place, undo (pop
the word *and* its Definition), symmetry/seed toggles, and an anytime
"auto-build" that streams complete grids.

## Layout

```
auto-fill/src/constructor.ts   # Constructor class + proposeNext/applyPlacement step primitives
auto-fill/src/slots.ts         # Run, buildRuns (maximal runs incl. length-1), buildRawSlots (≥ 2)
auto-fill/tests/constructor.test.ts   # 13 unit tests
auto-fill/bench/constructor.ts        # word-first vs deterministic maze-generator + greedy fill
```

## The key optimization: no per-node AC-3

The plan specified `buildGraph + solve()` (AC-3) after every placement as the
feasibility oracle. That was the bottleneck: on an **open grid** (word-first's
starting state) a run is 9–13 letters and its domain is *every* word of that
length, so one AC-3 pass costs ~280–400 ms. Word-first starts maximally open, so
a single placement rarely dead-ends the whole graph — the full verification is
wasted. Dropping it and checking feasibility with pure dictionary lookups gives
a **~50× per-node speedup**.

| | with AC-3 | without AC-3 |
|---|---|---|
| per-node cost | ~280–400 ms | ~6 ms (9×9) / ~2.3 ms (13×20) |

The replacement feasibility checks (all cheap, no AC-3):

- a candidate matches the run's pattern and is a dictionary word;
- a placement must not create a one-letter run, disconnect the Letter cells, or
  break 180° symmetry;
- **a placement must not complete a run into a non-dictionary word**
  (`hasCompletedNonDictRun`) — the one place a non-word could otherwise sneak
  in, because a run filled entirely by *crossing* words is never selected.

A letter clash surfaces lazily as a run with no candidate, and the search
backtracks from it naturally ("check we can still advance", rather than full
graph verification).

## Candidate ranking (what actually helped)

- **Freedom normalization** — the freedom score was `Σ log(support)` over the
  word's cells, so a long (full-length) word always outranked a short (split)
  word just by accumulating more terms. A 9×9 grid *must* split (full 9×9 word
  squares don't exist), so split words never reached the capped candidate list.
  Dividing by word length made splits compete. This is what took 7×7 from
  ~85 nodes (light) / ~226 (mrv) to **10 / 57**.
- **Freedom-rank all split words** — the split candidates were a per-length
  dictionary-order sample (first 60), not the freedom-best. Scoring every split
  word (and sorting) put the good splits in the top-60. Further helped 7×7.
- **MRV over light order** — MRV (`domainSize` = full-length domain size) is the
  order that converges; light order does not at 9×9.

## Measurements (real `fr-fr` dict, `npx vite-node`)

| grid | order | nodes | time | outcome |
|---|---|---|---|---|
| 7×7 | mrv | 57 | ~0.3 s | **solved** |
| 7×7 | light | 10 | ~0.4 s | **solved** |
| 9×9 | mrv | 32,420 | ~168 s | **solved** (28 placements) |
| 9×9 | light | — | 180 s | unsolved |
| 13×20 | mrv | 128,052 | 300 s | **unsolved** |

The blocker is **node count, not per-node cost** (13×20 is *faster* per node than
9×9). For scale, the shape-first baseline (maze-generator + greedy fill)
completes 9×9 in ~370 ms, so word-first also loses the plan's §3 gate by a wide
margin.

## What did NOT help (each measured, then reverted)

- **Eager "unsupported letter" prune** (reject a run whose fixed letter has no
  full-length word) — regressed mrv 7×7 57 → 2447 nodes.
- **Short-run fillability check** (length-2/3 runs must still take a word) —
  same 57 → 2447 regression.
- **`remainder === 1` split-skip** (skip the split length that leaves a 1-cell
  remainder) — same 57 → 2447 regression. Surprising: it only drops dead
  candidates, yet it reshapes the top-60 and hurts.
- **`Filler` hybrid finisher** (once the shape is nearly fixed, let the bounded
  shape-first `Filler` close the last runs) — slowed 7×7 (0.26 → 1.36 s), no
  help at 9×9. The constructor's slowness is *bad shapes* (unfillable runs), not
  slow filling of good shapes, so a shape-first finisher can't rescue it.
- **`maxCandidates` 10 / 40 / 200** — no convergence change.

## Correctness details that were easy to get wrong

- **Symmetry mirror** — 180° rotation is `(x, y) → (cols-1-x, rows-1-y)`. The
  first contract draft wrote `(cols-1-y, rows-1-x)` (an anti-diagonal
  reflection), which the coder faithfully implemented and flagged; both were
  corrected.
- **1-D grids** — a 1×N / N×1 grid has no second dimension: its vertical/horizontal
  single cells and its Definition-splits are inherent, not one-letter runs or
  disconnection. Both the length-1 and connectivity oracles exempt 1-D grids.
- **AC-3 "length death" vs "clash"** — in the earlier AC-3-oracle version, a run
  with no full-length word tripped `hasDeadEnd`, wrongly rejecting the splits
  word-first exists to make; only pattern/clash deaths are real.

## Remaining lever (unattempted)

A **beam / best-first search** (keep the top-K partial grids, scored by depth +
freedom, instead of depth-first backtracking) is the one structural change not
tried. It is more robust at "find *a* solution" but is a substantial rewrite
with no guarantee it reaches 13×20. The cheaper, measured levers above are
exhausted.
