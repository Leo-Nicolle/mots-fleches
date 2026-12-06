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
   picks first), each to its best legal spot: crossings `+3`, side-by-side
   letter contacts `-2`, new clue cells `-0.5`, random tie-break. A placed word
   closes itself with clue cells before/after; at the edge its clue must be the
   perpendicular neighbour. Feasibility = `segmentAlive`: every contiguous
   perpendicular letter segment must still extend to a dictionary word.
2. **Shape** (`buildShape`): free cells count as letters; cut clue cells into
   free cells until no run > `maxLen` (9), every run matches a word, density ≥
   24 %, every letter covered by a 2+ run, arrows assignable, and
   `firstDeadRun` finds nothing. Cuts are scored by `scoreCut`.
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

## Clue cells that feed nothing

A clue cell feeds a word only if a 2+ run starts right of it or below it.
Mandatory clue cells are marked with `keep` on the Definition cell (staircase,
theme-word closures). `buildShape` turns a non-mandatory idle clue cell back
into a letter **only when both merged runs stay ≤ `maxLen` and match a word**.
Uncutting unconditionally regressed solve rate to 94 % and made 5× more shape
attempts. Packing also penalises closures on the last row/column. Result: ~0.35 idle clue cells per
13×13 grid (mostly the staircase cell on the bottom row, which is mandatory).

## Client integration (Theme sidebar, "Par thème")

- Worker: `client/src/worker/utils/theme-construct.ts`. `themeVocabulary`
  (embedding rank → dictionary words that fit → `dedupeNear`), `buildPool`
  (picks first, then near-duplicate-free top-up, sliced to `poolSize`),
  `constructTheme` → `{ definitions, themeWords, fill, picksPlaced,
  picksDropped }`. Messages `vocab` / `construct` on the theme worker.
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
- Measured in the app: build 0.5–1.0 s (10×10, 20×13), vocabulary ready when
  the user opens Suggestions.
- Testing alongside other agents: run a private dev server with `hmr: false`
  and `watch.ignored: ["**/*"]`, and restart it after each edit (no watch =
  stale modules). Also `npm run build` in `auto-fill` before the client sees
  new exports, plus `--force` once to drop Vite's pre-bundled copy.
