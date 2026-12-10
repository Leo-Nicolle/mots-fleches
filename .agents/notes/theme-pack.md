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
   theme word are forbidden. A word may also go in as an inflection (plural,
   singular, suffix feminine; `-1.5`). A placed word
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

## Picking by word length (2026-12-09)

The build panel picks in three steps, longest first (`worker/utils/length-bands.ts`):
long (8 → max, lower on small grids), medium (5–7), short (3–4). The worker
returns up to 15 words per band from the top 4000 of the theme ranking
(`themeVocabulary(…, perBand)`, ~200–300 ms): long theme words are rare near
the top, so a top-40 list almost never offered any. Picks go to the packer
longest band first. Suggested picks per band: 2 long, ~40 % medium, rest
short (`bandQuotas`). Next: put a picked long word on the full-length row 1 /
column 1 (engine `anchorWords`, not done).

## Offensive words: machine only (2026-12-10)

`worker/utils/offensive-words.ts` lists slurs and crude words per locale, in
every inflected form (expanded from lemmas with the morphology maps; innocent
homographs such as BRANLE, NIQUE, FUELLE left out). They stay in the
dictionary: hand mode, search and suggestions still offer them. The theme
worker (vocabulary, construction, resolve, place, finish, next, deepen) and the
deep worker search an `AutoDictionary` without them. The hand analysis keeps the
full index. A banned word the user wrote in full in the grid stays allowed for
that grid, so finishing works around it (index rebuilt, ~65 ms, cached).
