# Assisted autocomplete: control at each step, deepening as it gets faster

Status: proposal · owner: none · depends on: [`solver-performance.md`](./solver-performance.md) (for the deepening)

## The paradox this plan resolves

Good solutions are expensive to find; bad ones (dead ends) are cheap to find. The
current feature is binary:

- **Full auto** (`finishGrid` in `client/src/worker/utils/theme.ts`) runs one
  bounded backtracking pass and either fills the whole grid or reports a dead end.
- **Click a word** (`canPlace` + `Theme.vue`) verifies a single placement with a
  real fill, but only answers "can it still be completed?", not "is this a *good*
  next step?", and it gives the user nothing between "one word" and "everything".

There is no middle ground where the solver and the user trade work incrementally.
This plan adds that middle ground.

## Core idea: an *anytime*, *stepwise* solver

Turn the one-shot `Filler.fill` into two cooperating modes that share one engine:

1. **Step mode** — the solver proposes the single next placement (the most
   constrained slot and its best candidates); the user accepts, regenerates,
   skips, or locks. This is the "little control at each step".
2. **Deepen mode** — the solver searches in the background, finds a complete
   solution, then keeps searching for a *better* one, streaming each improvement
   to the UI. The user accepts the current best at any time.

"Deepen" is the key to reliability: the solver's completeness (and thus its chance
of finding a solution at all) is a function of how deep it is allowed to search.
Today that is a fixed `maxCandidates: 40` and a 3s `shouldStop`. The plan makes it
a *budget the user controls* — the longer it runs, the deeper it goes, the more
reliable it becomes.

## Solver changes (in `auto-fill`)

Extend `Filler` (or add `AnytimeFiller` alongside it) with:

- `onSolution(placements, quality)` — fires whenever a *new best* complete
  solution is found (not just the first).
- `onProgress({ depth, nodes, solutions, best })` — periodic, throttled.
- A **quality score** to rank solutions: weighted sum of theme relevance
  (reuse `buildPriority` in `theme.ts`) plus freedom (log-domain), so "better"
  means "more on-theme and more flexible", not just "first found".
- **Iterative deepening** as the time budget: restart the search with a growing
  `maxCandidates` (5 → 10 → 20 → 40 → 80 …) rather than one fixed cap. Early
  tiers answer "is there a solution?" fast; later tiers answer "is there a *good*
  solution?".
- Keep `shouldStop` so the UI can interrupt cleanly and keep the best-so-far.

A **next-placement API** for step mode:

```
nextPlacement(cells, rawSlots) → {
  slot: SlotId,           // most constrained (MRV) slot
  candidates: {           // its top-K words
    word, possibilities, relevance, solvable
  }[]
}
```

This is basically `resolveTheme` + `placementScore` generalized to any slot and
made incremental (see `solver-performance.md` — the same propagation must be
reused, not recomputed per candidate).

## Left-panel options (the "more options" ask)

Replace the current single click-to-place list with a small control surface that
changes with the mode:

**Step mode** (per slot)
- The recommended next slot is highlighted on the grid (reuse the constraint
  heatmap already in `GridHighlight.vue`).
- A candidate list for that slot: `word · possibilities · relevance · ✕dead-end`.
- Hover = preview (already works via `grid.suggest`); click = `canPlace` verify +
  commit.
- Buttons: **Regenerate** (next candidate), **Skip** (leave slot for later),
  **Lock** (pin a word so the solver works around it).

**Deepen mode** (whole grid)
- **Complete the rest** — starts anytime deepening, shows the current best dimmed.
- **Find better** — keeps the best-so-far but continues searching.
- **Accept** / **Accept one** — commit everything vs. commit just the next word.
- **Undo** — pop the last committed placement (the `Filler` already tracks
  placement order via `onPlacement`).
- A live status line: `depth 6 · 12 solutions found · best quality 0.83`, plus a
  small "still searching…" spinner.

## Progressive deepening ("as it gets faster, it tries deeper")

The UI ties the depth budget to responsiveness:

- The solver starts shallow (fast first answer) and self-increases depth on a
  timer while the tab is idle, so it is *always* getting more reliable in the
  background.
- A "search harder" slider/button maps 1:1 to the deepening budget. When the
  solver gets faster (see `solver-performance.md`), the same wall-clock budget
  buys more depth automatically — no UX change needed.

## Phases

1. **Anytime Filler** — add `onSolution`/`onProgress`/quality + iterative
   deepening; unit-test that a hard grid returns the shallow solution first and
   better ones later.
2. **Step API** — `nextPlacement` in the worker (`workers/theme.ts`), returning
   the MRV slot + ranked candidates, reusing one AC-3 pass.
3. **Left-panel step controls** — regenerate/skip/lock/undo in `Theme.vue`.
4. **Deepen controls + status** — complete-the-rest / find-better / accept /
   accept-one, with the depth/quality readout.

## Risks / open questions

- **Worker streaming** — `onProgress` must be throttled (e.g. ≤ 10 Hz) or
  `postMessage` floods the UI thread.
- **Quality metric** — theme relevance vs. freedom vs. "few words" need a
  tunable weight; expose it behind one constant first.
- **Lock semantics** — locking a word should pin it in `Filler` (a `pinned`
  option, like the removed `proposeCrossings` pinned a word) so it is never
  backtracked.
- **Undo** — committing placements mutates the live `grid`; keep a placement log
  so undo is exact, not a re-solve.
