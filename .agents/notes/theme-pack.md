# Theme packing (`auto-fill/src/theme-pack.ts`) — know-how

Builds a complete grid around the user's **theme words**: pack them, shape the
rest, fill the rest. Replaces the whole-grid word-first search
([word-first-construction.md](./word-first-construction.md)), which solved the
wrong problem. Results: `auto-fill/bench/THEME-PACK-RESULTS.md`.

## The framing that unlocked it

Theme words are precious and few; filler words are commodity. So don't search
the whole grid word-by-word — place the theme words (a small packing problem),
then let the shape-first machinery that already works finish the rest.

## Pipeline

1. **Pack** (`packThemeWords`) on `emptyBoard` (only the mandatory alternating
   clue staircase on row 0 / column 0; the letters between them and the cells
   next to those are `keep` = must stay letters). Words go in **order** (user
   picks first), each to its best legal spot: crossings `+3`, new clue cells
   `-0.5`, clue cells touching clue cells `-2`, closures on the last
   row/column `-1.5`, random tie-break. Side-by-side contacts with another
   theme word are forbidden. A word may also go in as another form of its
   **word family** (`wordFamily`: prefix search `DictionaryIndex.withPrefix`,
   shared prefix ≥ max(4, shorter − 1), ±2 letters, and in the client an
   embedding similarity ≥ 0.5 so RHUM → RHUME / PORT → PORTE stay out; `-1.5`).
   A long word on row 1 / column 1 gets a bonus (`showcase`). A placed word
   closes itself with clue cells before/after; at the edge its clue must be the
   perpendicular neighbour. Feasibility = `segmentAlive`: every contiguous
   perpendicular letter segment must still extend to a dictionary word.
2. **Shape** (`buildShape`): free cells count as letters; cut clue cells into
   free cells until no run > `maxLen` (9), every run matches a word, every
   letter covered by a 2+ run, no wall, clues assignable, and `firstDeadRun`
   finds nothing. Cuts are scored by `scoreCut` and validated by `planCut`.
3. **Fill** with `Filler` (maxCandidates 40, 2000 nodes). On a root dead-end,
   cut in the first dead run and refill (`maxRepairs`); after `shapeTries`
   failed shapes, drop the most-blamed theme word (owner of uncuttable dead
   cells, else the last one) and re-pack.

## Things that were easy to get wrong

- **AC-3 can't localise.** Its fixpoint empties *every* domain once one dies,
  so `deadSlots` lists the whole grid. `firstDeadRun` is a queue-based
  arc-consistency that stops at the first empty domain — the only usable
  repair target. This took fills from ~20 failing attempts to 1.0 per grid.
- **Support per letter biases toward 2-letter words.** `log2(matches)/len`
  made every cut favour 2-letter pieces (37 % of words). Score length first,
  support (capped, not divided) as tie-break → 15–23 %.
- **Theme words longer than `maxLen`** are their own uncuttable run — exempt
  runs without cuttable cells from the length rule.
- **A dead piece is only fatal if uncuttable** — otherwise penalise and let a
  later cut fix it (shape success 0–40 % → 82–100 %).
- **Arrow capacity**: a clue cell has 2 exits on its right side, 1 at the
  bottom; a word starting at (x,y) is fed from (x-1,y) right side or (x,y-1)
  bottom. The staircase makes the column-0/row-0 starts consistent (their
  perpendicular runs are length 1). Checked as a bipartite matching
  (`arrowsAssignable`).

## Word-count policy

Packing saturates at ~45 % theme-letter coverage. Internal pool
`clamp(round(cells / 8), 12, 32)`: user picks first, topped up by theme
suggestions (stem-deduplicated), sliced to the pool size.

## Running

`npx vite-node auto-fill/bench/theme-pack.ts` (env: `SIZES`, `KS`, `SEEDS`,
`BUDGET`, `THEMES`, `VERBOSE`, `FAILS`). Use `npm test` in `auto-fill`, not
bare `npx vitest` (resolves a stale v0.29 that fails every suite).

## Clue cells: the hard rule (no walls)

A clue square that defines nothing — or a cluster of them — makes a grid
**invalid**, not just ugly (beta feedback, 2026-12-06). Treating it as a
cosmetic metric was the mistake. Rules now enforced:

- every clue cell defines ≥ 1 word (`clueFeeds` > 0; `wallClues` empty);
- every word gets exactly one clue, within 2 right exits + 1 bottom exit per
  clue cell (`cluesAssignable`: max-flow with lower bounds);
- no 2×2 block of clue cells, no line of three (staircase excepted);
- as few clue cells as possible: no density floor.

`planCut` checks a cut against those rules locally; a neighbour it leaves
useless is *moved* (uncut in the same step, marked `keep`) when legal. The
lesson from earlier still holds: uncut only when the merged runs stay legal.
Packing must forbid theme words running side by side: their forced letter
pairs were the main source of walls.

## Client integration (Theme sidebar, "Par thème")

- Worker: `client/src/worker/utils/theme-construct.ts`. `themeVocabulary`
  (embedding rank → dictionary words that fit → `dedupeNear`), `buildPool`
  (picks first, then near-duplicate-free top-up, sliced to `poolSize`),
  `constructTheme` → `{ definitions, themeWords, fill, picksPlaced,
  picksDropped }`. Messages `vocab` / `construct` on the theme worker.
- Inflected placements carry `source` (the pick they stand for):
  `picksPlaced` and the chip highlight use `source ?? word`.
- Near-duplicates: shared prefix ≥ max(4, shorter − 1); ≤ 3 letters: plural
  only. Catches CUISINE/CUISINES/CUISINIERE, MER/MERS, JARDIN/JARDINIER; false
  positive accepted: CHAT/CHATON.
- `Theme.vue`: on an **empty** grid the Suggestions step becomes "Construire
  la grille autour du thème": vocabulary chips (numbered in pick order), build
  (redraws Definition cells, writes theme words as locked placements, previews
  the proven fill as the Compléter "best"), "Une autre grille" (new seed),
  "Garder cette grille" → Compléter, where "Accepter" applies the fill.
  Non-empty grids keep the old slot-by-slot flow.
- Worker queue gotcha: jobs are serialized per worker, so a slow `next`
  (slot analysis) delays `vocab` by seconds. On an empty grid, adding a theme
  word asks for the vocabulary instead (`refreshSuggestions`).
- Measured in the app (before the clue rule): build 0.5–1.0 s; the engine is
  now 2× faster (see results).
- Testing alongside other agents: run a private dev server with `hmr: false`
  and `watch.ignored: ["**/*"]`, and restart it after each edit (no watch =
  stale modules). Also `npm run build` in `auto-fill` before the client sees
  new exports, plus `--force` once to drop Vite's pre-bundled copy.

## Grid quality (2026-12-09)

Metrics in `auto-fill/src/grid-quality.ts`, tuning log in
`auto-fill/bench/GRID-QUALITY.md`. Lessons:

- Measure before weighting: most "obvious" penalties did nothing because the
  defect came from another stage (unchecked letters: half are the staircase;
  2-letter words: mostly the shaper cutting beside fixed theme letters).
- The checked rate must leave out row 0 / column 0 (single by design).
- The cheapest real gains: a negative 2-letter cut weight, and best-of-N
  selection by `gridScore` (the engine is fast enough to build several grids).
- Corner anchors (`anchoredBoard`) give long bottom-right words for free; the
  top-left pair costs a theme word.

## Against a commercial magazine (2026-12-10)

45 OCR'd magazine grids (`ocr/grids-ocr.md`, `GRIDS=… bench/reference-grids.ts`)
are the target now: 19 % clues, 98 % checked, 9 % 2-letter words, clue cells
almost never side by side (1 %). Lessons (`bench/GRID-QUALITY.md`):

- The shaper alone (no theme words) reaches those numbers with touching
  forbidden and `maxLen` 11. With theme words, packing sets the ceiling:
  shaper weights move almost nothing but touching.
- Forbidding touching clue cells outright drops ~2 theme words (no legal cut
  left beside the theme closures). Forbid, but allow a penalised touching cut
  when nothing else is legal (`touchInner: Infinity` + `TOUCH_FALLBACK`).
- Penalising unchecked letters makes the shaper put clue cells side by side
  instead: the two rules have to come together.
- `bench/grid-defects.ts` attributes touching pairs / unchecked letters to
  theme closures, theme letters or the shaper — run it before tuning a weight.

## Diagonal clue cells (2026-12-11)

"Touching" was always the 4-neighbourhood only (`x±1,y`, `x,y±1`): a clue cell
diagonally adjacent was never penalised (the hard rules only forbid a full 2×2
block or 3-in-a-line). Measured: **~67 % of interior clue cells have a diagonal
neighbour** against ~17 % in the magazine — the largest layout gap we had, far
bigger than touching (3 % vs 1 %).

- `GridQuality.diagonalShare` (new metric, `diag%` in the benches);
  `touchingShare` stays orthogonal-only so the magazine comparison holds.
- `CutWeights.touchDiag` (default 1): soft penalty in `scoreCut` per clue cell
  diagonally adjacent to a new cut. Softer than `touch` (a diagonal neighbour
  does not block a run).
- `GRID_SCORE_WEIGHTS.shortShare: -0.5` (≤3-letter words, previously unscored)
  and `diagonalShare: -1` for best-of-N selection.

One soft knob moved all three quality goals at once (13×20/13×21, 1000 ms
best-of-N, 6 themes × 3 seeds, 100 % solved): checked 94 → 96 %, 2-letter
11 → 10 %, ≤3 33 → 32 %, touching 3 → 2 %, clues 20 → 19 %, **diagonal
67 → 57 %**, theme words 13.4 → 13.6 (kept).

- `touchDiag` is a sweet-spot knob, not "more is better": swept 0–3, the best
  is 1. Higher (1.5–3) keeps cutting `diag%` (to ~47 %) but drops grids
  unsolved at 13×20 (16–17/18) — the soft reorder shifts the shaper into
  unlucky dead-ends, like the touching rule did.
- A packing-side diagonal penalty (`PackOptions.touchDiagPenalty`) was measured
  and reverted: closures are few and mostly forced, so it reorders where theme
  words go (theme words down, `touch%` up) without lowering `diag%`.
- The remaining ~57 % is packing closures (placed before the shaper, which
  cannot move them) and forced cuts — the next lever if wanted.

## Word families, long words, moving theme words (2026-12-11)

- `INFLECTIONS` (a fixed suffix list) gave way to `wordFamily`: prefix search
  on the per-position index (`withPrefix`, one pattern per length; no trie
  needed) and the near-duplicate rule. A prefix alone drifts in meaning
  (RHUME 0.36, PORTE 0.32, BERGE 0.21 vs plurals ~0.7), hence the client's
  `related` filter (`wordSimilarity` ≥ 0.5). Quality and theme words: same.
- **Long theme words are dropped by the look-ahead**: their cost grows with
  length against a flat `wordValue`; the bench pools held 6–13 words of ≥ 10
  letters per theme and placed ~1. Packing the 2 longest first (what the
  client does with the user's long picks) doubles words ≥ 10 (1.1 → 2.2 per
  13×20 grid) for −0.4 theme words and ~+2 points of 2-letter words; all of
  them first reaches the magazine (4.1) but costs 2 theme words.
- Tried and removed (no effect, 13×20): re-placing each packed word at its
  best spot given the others (1–2 passes), packing + shaping 4–8 candidates
  and filling the best shape, a word value growing with length. A closing
  clue cell is forced by its word (a run must end), so moving a clue cell
  means moving the word: that is what re-placing tried.

## Picking by word length (2026-12-09)

The build panel picks in three steps, longest first (`worker/utils/length-bands.ts`):
long (8 → max, lower on small grids), medium (5–7), short (3–4). The worker
returns up to 15 words per band from the top 4000 of the theme ranking
(`themeVocabulary(…, perBand)`, ~200–300 ms): long theme words are rare near
the top, so a top-40 list almost never offered any. Picks go to the packer
longest band first. The build needs `bandMinimums` picks per band: 2 each,
but 4 long ones on grids of ≥ 200 cells (13×20: words ≥ 10 letters 2.1 →
3.5 per grid for −0.8 theme words, quality unchanged; on 10×10 / 13×13 the
gain is marginal). The engine's `showcase` bonus puts one of them on row 1 /
column 1.

## Offensive words: machine only (2026-12-10)

`worker/utils/offensive-words.ts` lists slurs and crude words per locale, in
every inflected form (expanded from lemmas with the morphology maps; innocent
homographs such as BRANLE, NIQUE, FUELLE left out). They stay in the
dictionary: hand mode, search and suggestions still offer them. The theme
worker (vocabulary, construction, resolve, place, finish, next, deepen) and the
deep worker search an `AutoDictionary` without them. The hand analysis keeps the
full index. A banned word the user wrote in full in the grid stays allowed for
that grid, so finishing works around it (index rebuilt, ~65 ms, cached).

## Repairing a grid that cannot be filled (`repair-layout.ts`)

`exploreUnblocks` tries one edit and rejects any that reveals another block, so
it finds nothing on a grid with several independent blocks. `repairLayout`
chains cuts (`firstDeadRun` → `bestCut`) until the grid really fills, then takes
clue cells away with a local refill (`tryChange`) to stay dense.

- A grid with **no blocked slot is not a fillable grid**: a hand repair that
  cleared every red slot still had no fill. Always end on a real fill.
- A full diagnosis per candidate (~250 ms) is too slow for a beam search;
  greedy cuts with random restarts (~350 ms per attempt) work.
- When the slot that died cannot be cut, cut the next one or a crossing word,
  or every restart dies in the same corner.
- Cap each removal at 150 ms: one refill took 6 s of an 8 s budget.
- It must use the graded dictionary of the Auto mode, or Auto could not finish
  the grid it repaired.

## Assisted mode when a word is refused

A refused click used to be a dead end: an error line and nothing else. Now
`Assisted.vue` removes the word and starts `UnblockSolutions`; the fill that
comes back is kept (`provenFill`, read by `wordOfFill`) and its word is listed
first, so the next clicks follow a path known to work until the user leaves it.

- `nextPlacement` gives each word a 150 ms look. That proves some blocking
  words, not all: on a 13×20 grid a full check takes up to 3 s per word.
- A click that ends `unknown` is still placed, so a grid that is already
  blocked may only show it a few words later.
