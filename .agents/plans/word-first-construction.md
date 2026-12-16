# Word-first construction: the grid shape follows the words

Status: proposal · owner: none · builds on: `auto-fill/src/ac3-solver.ts` (AC-3 feasibility),
`auto-fill/src/filler.ts` / `anytime-filler.ts` (fill oracle), `auto-fill/src/dictionary-index.ts`
(word lookup) · supersedes: `client/src/js/maze-generator.ts` (shape-first generation) · feeds:
`client/src/worker/utils/theme.ts`, `client/src/components/sidebars/Theme.vue`,
`client/src/components/modals/GridModal.vue` · related: [`theme-ui.md`](./theme-ui.md),
[`solver-completeness.md`](./solver-completeness.md), [`solver-performance.md`](./solver-performance.md)

## The problem

Today the app is **shape-first**: `client/src/js/maze-generator.ts` places Definition cells
first (a staircase on row 0 / column 0, then random cuts that chase a target word-length
distribution), and only afterwards does the theme solver try to fill the fixed shape. Two
failures follow from that order:

1. **A fixed shape is a fixed risk.** The solver fills whatever shape was generated; when the
   shape is hard or impossible, the fill just fails or — on a 20×13 magazine grid — cannot
   even reach a verdict inside an interactive budget (measured: `Filler.fill` explores ~3
   nodes/s and returns nothing in 10 s; see `auto-fill/bench/greedy-fill.ts`).
2. **Control and completion pull in opposite directions.** We want the user to choose words,
   but every word the user chooses has to be fit into a shape the user never chose. Greedy
   "pick from the top‑5 suggestions" completes 70 % of 8×8 grids, 47 % of 9×9, and ~0 % of
   13×13 (`greedy-fill.ts`). Dead ends are structural, not just ranking noise.

The fix is to invert the order: **place the words first, and let the grid close itself off**
by adding a Definition cell at the end of every word that is shorter than its run.

## The idea (word-first construction)

Start from an open grid (only the seed pattern on row 0 / column 0). Then, in order, take
the next open run, put a word in it, and:

- if the word fills the whole run, nothing else happens;
- if the word is shorter than the run, **place a Definition cell immediately after it**, which
  splits the run into `[placed word]` + `[a shorter run to fill later]`.

Because every run is *terminated* as soon as a word is placed, the grid is **filled at the
same moment it is constructed**: there is no separate "fill" step, and no shape to fill that
wasn't already consistent with the words. This is the standard crossword-construction
technique (what Crossword Compiler / Qxw do), and it is the clean resolution of the
control-vs-completion tension — the user's word choices *are* the shape.

## The decision

Do **not** rewrite `AC3Solver`/`Filler`. Add a small **Constructor** layer *above* them that
treats "add a Definition cell" as its own search decision and calls the existing solver as a
**feasibility oracle**. The constructor owns the shape search and the placement order; AC-3
stays the cheap "is this partial grid still alive?" check; the bounded `Filler` stays the
occasional "is it still completable?" check.

## New vocabulary (add to `GLOSSARY.md` when implemented)

- **Constructor** — the new word-first engine that builds *and* fills a grid together.
- **Run** — a maximal straight sequence of Letter cells (the thing a word fills), bounded by
  the grid edge or Definition cells.
- **Light order** — the deterministic scan order (leftmost-then-topmost empty cell, its
  horizontal run first); the canonical order for numbering and for the constructor.
- **Shape-first / Word-first** — generate the Definition pattern first and fill later, versus
  derive the Definition pattern from the placed words.
- **Seed** — the initial Definition pattern before any word is placed (row 0 / column 0).

---

## 1. Solver (the constructor)

Location: new module `auto-fill/src/constructor.ts`, exported from `auto-fill/src/index.ts`.

### 1.1 The one operation

`placeWord(state, run, word)`:

1. Write `word` into the run's cells (reuse the existing `toCells`/`GridCell` shape).
2. If `word.length < run.length`, add a Definition cell at `run.cells[word.length]` (the cell
   just past the word). If the word ends exactly at the run's end, add nothing.
3. Recompute runs/slots (`buildRawSlots`, already in `client/src/worker/utils/theme.ts`; move
   a shared copy into `auto-fill` so both sides agree, mirroring the existing convention).

The run to fill is chosen in **light order** by default (deterministic, matches how grids are
numbered), with an optional **MRV** mode (most-constrained run first) as a knob — the
benchmark decides which converges better.

### 1.2 Candidate words

For the current run's pattern (`*` for empty, letters for crossings), `DictionaryIndex`
already gives the matching words. Rank them with the **freedom** heuristic (`AC3Solver.suggest`:
log‑sum of cross-support, i.e. "keep more doors open") and, when a theme is given, theme
relevance first (`buildPriority` in `theme.ts`). This is the same ranking the greedy-fill
benchmark measured as a large win over random.

### 1.3 Feasibility oracle (reuse, don't rewrite)

After each `placeWord`, run **AC-3** (`buildGraph` + `solve`, ~0.4 ms on 20×13) and reject the
placement if any of:

1. a slot domain empties (`hasDeadEnd`) — a letter clash;
2. any run has length 1 — a Definition cell created a one-letter word;
3. (optional) symmetry is violated — see 1.5;
4. the grid is disconnected — see 1.4.

Only when AC-3 is clean do we *optionally* run the full bounded `Filler` as a deeper probe,
and only with the self-calibrating rule from `solver-completeness.md`/the verify discussion:
a small node budget first; escalate the budget only once a search returns a conclusive
verdict. This is the same "right moment to verify" idea, applied to construction.

### 1.4 Invariants (enforced incrementally)

- **Every run ≥ 2 letters.** Placing a Definition at `run.cells[i]` must leave both the left
  and right horizontal remainders, and the top and bottom vertical remainders, either empty
  or ≥ 2 — checked before committing.
- **Connectivity.** All Letter cells reachable via orthogonal Letter-cell steps; a Definition
  must not isolate a region. (Cheap flood-fill after each placement.)
- **All words in the dictionary.** True by construction (words come from `DictionaryIndex`).
- **Optional 180° rotational symmetry** (magazine style). When on, every added Definition is
  mirrored to `(rows-1-y, cols-1-x)` and both cells must satisfy the ≥ 2 rule together.

### 1.5 Shape-level backtracking

The constructor is a recursive search over `(run, word, definition-position)` decisions. When
no candidate for the current run survives the oracle, it **undoes the last placement**
(letters + any Definition it added) and tries the next alternative — this is what replaces the
shape-first "generate a shape and hope it fills" with "grow a shape that is always alive".

### 1.6 Anytime streaming

Like `AnytimeFiller`, the constructor streams every *complete* grid it finds and keeps
searching for better ones (better = more theme words + higher freedom, via
`solutionQuality`). The user can accept early; the engine keeps deepening in the background.

---

## 2. Testing

In `auto-fill/tests/constructor.test.ts` (+ existing suites must stay green):

- **Invariants** — every returned grid: all runs ≥ 2, connected, every word in the dictionary,
  no empty Letter cell, and (with the flag on) 180° symmetric.
- **Termination rule** — a word shorter than its run adds exactly one Definition at its end and
  splits the run correctly; a word equal to the run adds none.
- **One-letter rejection** — a Definition that would create a 1-letter perpendicular run is
  rejected.
- **Oracle** — AC-3 catches a letter clash (constructed by hand) after placement.
- **Backtracking** — a forced dead end is recovered from by undoing a placement.
- **Determinism** — same seed and word choices → byte-identical grid.
- **Validity cross-check** — a constructed grid, re-fed to `Filler`/`AC3Solver`, reports
  `solved`/no dead slot (i.e. the constructor's output is a valid fill).
- **Regression** — `maze-generator.ts` and the whole existing fill pipeline keep working while
  the constructor is additive.

---

## 3. Benchmarking

New `auto-fill/bench/constructor.ts` (reuse `loadZipWords`, `makeGrid`, `mulberry32` from
`bench/profile.ts` and the harness style of `bench/greedy-fill.ts`):

- **Headline metric** — completion rate: fraction of seeds that produce a complete grid within
  a node/time budget, for the constructor **vs the shape-first baseline** (maze generator +
  greedy fill). This is the number that justifies (or kills) the feature.
- **Secondary** — dead-end rate, average word length, Definition-cell count, theme-word
  coverage (when a theme priority is given), nodes and wall-clock per completed grid.
- **Matrix** — 9×9, 13×13, 20×13 × 100 seeded grids × `{light order, MRV}` × symmetry off/on,
  deterministic PRNG, `JSON=1` output.
- **Gate** — ship the feature only if word-first completes meaningfully more grids than
  shape-first at 13×13 (the size where greedy fill already collapses to ~0 %).

---

## 4. UI/UX

A new **Construct** entry point (new-grid flow), not a change to the existing fill steps:

- **Propose next** — the constructor highlights the current run and offers its top candidate
  words (reuse the right-bar candidate list look of `Theme.vue`). Top‑5, per the benchmark.
- **Pick a word** → it commits, the run auto-closes (Definition appears), the grid grows, and
  the next run is proposed. No shape decisions for the user.
- **Regenerate / skip** — replace the proposed word; **undo** — pop the last word *and* the
  Definition it created (the constructor already tracks placement history for backtracking).
- **Symmetry** and **seed** toggles — "magazine symmetry" and "long 1-Across / 1-Down" seed.
- **Auto-build** — the anytime constructor runs in the background, streaming complete grids;
  the user accepts one or keeps a "best so far".
- **Status line** — words placed · definitions added · open runs remaining · best quality.
- Live preview shows letters *and* the emerging shape together, since they now arrive as one.

The existing **À la main** and **theme** steps remain for grids already built; construction is
a new, earlier stage that *replaces* `maze-generator.ts`'s random shape step.

---

## 5. Integration in the app

- `auto-fill/src/constructor.ts` — pure engine, no UI, no worker; exported from
  `auto-fill/src/index.ts`.
- Move the shared `buildRawSlots`/`toCells` helpers into `auto-fill` so the constructor, the
  worker, and `theme.ts` derive slots identically (same convention as `deep.ts` today).
- `client/src/worker/utils/theme.ts` (or a new `utils/construct.ts`) — thin wrapper that
  serializes `Grid` ↔ cells/slots and drives the constructor; `client/src/worker/index.ts`
  gains `construct` / `construct-result` / `construct-progress` messages; a worker
  (`workers/theme.ts` or a new one) runs it off the main thread.
- `client/src/components/` — a `Construct` sidebar/step, wired into the new-grid modal
  (`GridModal.vue` / `NewGridModal.vue`); `maze-generator.ts` stays as a legacy "shape-first"
  option until the benchmark retires it.
- **Persistence** — no schema change: a constructed grid is just cells, so existing
  save/load/collab paths work unchanged.
- **Glossary/ADR** — add the vocabulary above; add an ADR once the benchmark confirms the
  direction ("0003-word-first-construction.md").

---

## Phases

1. **Constructor engine (no UI)** — `auto-fill/src/constructor.ts` with placeWord, light/MRV
   order, AC-3 + run/connectivity/symmetry oracles, shape-level backtracking, anytime
   streaming; unit tests in `constructor.test.ts`.
2. **Benchmark** — `auto-fill/bench/constructor.ts` vs the shape-first baseline; the
   completion-rate matrix decides whether to continue.
3. **Worker integration** — move shared slot helpers into `auto-fill`; wire `construct`
   messages and background streaming.
4. **UI/UX** — the Construct flow (propose/place/undo/symmetry/auto-build) and grid preview.
5. **Theme + quality** — theme-priority ranking in the constructor, `solutionQuality` ranking of
   streamed grids, and the "long 1-Across / 1-Down" seed.

## Risks / open questions

- **Shape search space.** `(word × definition-position)` is large; convergence at 20×13 is
  unproven — the benchmark is the gate, and MRV/light order + AC-3 pruning + anytime streaming
  are the mitigations.
- **Seed semantics.** The current `generate()` staircase (Definition at every even cell of row
  0 / column 0) leaves 1-letter runs; word-first wants an open seed where the pattern emerges
  from the termination rule. Decide the seed in phase 1.
- **Connectivity/symmetry cost.** Both are cheap to check per node but easy to get subtly
  wrong; keep them as explicit, unit-tested predicates.
- **Symmetry vs. freedom.** Rotational symmetry constrains Definition placement and can hurt
  completion; make it opt-in and benchmark it separately.
- **How much control vs auto.** Default is "user picks the word, solver closes the run"; the
  "auto-build" anytime mode is the escape hatch. Tune after the benchmark.
