# Theme packing — benchmark results

Engine: `auto-fill/src/theme-pack.ts` (`themeConstruct`). Bench:
`auto-fill/bench/theme-pack.ts`. Real `fr-fr` dictionary + `fr-fr.vec.bin`
embeddings, themes `animaux, cuisine, mer, musique, sport, jardin`, 3 seeds,
3 s budget. Every solved grid is re-checked by an independent audit (every run
≥ 2 is a dictionary word, every Letter cell covered, staircase intact, every
word can get an arrow): **0 audit failures**.

## Why this instead of word-first construction

Word-first (`constructor.ts`) searched the *whole grid* word-by-word, theme
only as a tie-break: it hit 32k nodes at 9×9 and never solved 13×20. The
product need is narrower: place the user's **theme words** (a handful — the
precious part) and make the rest finishable (filler — commodity). So:

1. **Pack** the theme words on the bare staircase grid (greedy, crossings
   rewarded, side-by-side contacts penalised). A placed word closes itself with
   Definition cells. Feasibility = dictionary lookups on the perpendicular
   letter segments it creates.
2. **Shape** the rest: free cells become letters, then Definition cells are
   cut in until no run > 9, every run matches a word, density ≥ 24 %, every
   Letter cell is covered and arrows are assignable (bipartite matching: 2 right
   exits + 1 bottom exit per clue cell). Then **`firstDeadRun`** — an
   arc-consistency pass that stops at the *first* run to die — and cut there.
3. **Fill** with the existing `Filler` (2000-node cap).

## The two things that mattered

- **Localised dead-run detection.** Without it, 100 % of fill failures at
  20×13 were AC-3 *root* dead-ends (the shape was locally fine but crossing-
  inconsistent), each costing a reshape and eventually a dropped theme word.
  AC-3 can't say where (its fixpoint wipes every domain), so `firstDeadRun`
  stops at the first empty domain and the shaper cuts there. After it: **fills
  succeed first try (~1.0 fill attempts / grid)**, words kept 9.3 → 14.3 at
  20×13 / K=16, median 1111 → 173 ms.
- **Cut scoring by length, not support-per-letter.** `log2(matches)/length`
  made 2-letter pieces win every cut (37 % of words were 2 letters). Length
  preference first, support as tie-break: 2-letter share 15–23 %, avg word
  length 3.6 → 4.1, no speed loss.

## Results (current engine, valid clue cells)

Since 2026-12-06 every clue cell must define a word (no "walls": a clue
square with nothing to define, or clusters of them, make a grid invalid).
`words/clue` = words per clue cell, `touching` = clue cells side by side
(outside the staircase). 5 seeds × 6 themes, 3 s budget.

| grid | K | packed | solved | placed | cov | median | p90 | 2-letter | words/clue | touching |
|---|---|---|---|---|---|---|---|---|---|---|
| 9×9 | 12 | 5.3 | 100 % | 5.0 | 35 % | 47 ms | 95 ms | 19 % | 1.53 | 1.2 |
| 10×10 | 12 | 6.7 | 100 % | 6.2 | 36 % | 36 ms | 118 ms | 18 % | 1.53 | 2.6 |
| 13×13 | 21 | 10.8 | 100 % | 9.6 | 35 % | 172 ms | 462 ms | 19 % | 1.51 | 3.3 |
| 13×13 | 24 | 10.6 | 100 % | 10.0 | 36 % | 143 ms | 372 ms | 21 % | 1.49 | 3.6 |
| 20×13 | 12 | 11.7 | 100 % | 10.8 | 27 % | 201 ms | 829 ms | 15 % | 1.58 | 4.5 |
| 20×13 | 24 | 15.7 | 100 % | 14.3 | 36 % | 437 ms | 894 ms | 20 % | 1.52 | 5.5 |
| 20×13 | 32 | 16.9 | 100 % | 15.0 | 36 % | 520 ms | 1299 ms | 18 % | 1.51 | 5.1 |

Clue density ~21–22 % (was a 24 % floor). Pirate list from a beta tester
(14 words, 20×13): 12–13 kept, ~300 ms, 0 walls.

What it took (each measured):

- **Hard rule in the shaper** (`planCut`): a cut must define a word, must not
  leave a neighbouring clue cell with nothing to define, and must not complete
  a 2×2 block or a line of three. A neighbour left useless is **moved** (turned
  back into a letter in the same step) when it is not mandatory and the merged
  runs stay legal. Final check: `wallClues` empty and `cluesAssignable` — a
  flow with lower bounds (each word gets exactly one clue, each clue cell ≥ 1
  word, ≤ 2 exits right + 1 bottom).
- **No density floor**: clue cells appear only where runs must end.
- **Packing forbids side-by-side theme words** (contacts): the forced letter
  pairs needed clue cells that define nothing. 20×13/K=24 61 % → 83 %.
- **Inflections** (`inflections`): a theme word may be placed as its plural /
  singular / suffix feminine (PIRATES, CHEVAUX, FLIBUSTIERE), a small
  penalty against the exact word. Bare "+E" and tense changes are excluded:
  they often change the word (RHUM → RHUME, MATELOT → MATELOTE, BERGER →
  BERGE), and the embeddings can't tell (LION/LIONNE 0.45 vs CAP/CAPE 0.65).
- **Speed**: `firstDeadRun` letter support via early-exit `hasOverlap` (2×),
  clue rules checked lazily from the top-ranked cut down, each fill attempt
  capped at budget / 5 (a stuck fill moved on instead of eating the budget:
  20×13 75 % → 100 %).

## Earlier results (walls allowed, 24 % density floor)

`K` = words requested (top-K by theme similarity). `packed` = placed by the
pack step, `placed` = kept in the final grid, `cov` = cells holding theme
letters.

| grid | K | packed | solved | placed | cov | median | p90 | 2-letter |
|---|---|---|---|---|---|---|---|---|
| 9×9 | 8 | 5.2 | 100 % | 4.9 | 35 % | 27 ms | 42 ms | 22 % |
| 9×9 | 16 | 6.0 | 100 % | 5.8 | 40 % | 32 ms | 62 ms | 21 % |
| 9×9 | 48 | 7.3 | 100 % | 6.9 | 45 % | 39 ms | 124 ms | 25 % |
| 13×13 | 8 | 7.7 | 100 % | 7.6 | 29 % | 106 ms | 147 ms | 15 % |
| 13×13 | 24 | 11.6 | 100 % | 11.3 | 41 % | 116 ms | 425 ms | 23 % |
| 13×13 | 48 | 13.7 | 100 % | 12.8 | 44 % | 126 ms | 477 ms | 23 % |
| 20×13 | 8 | 8.0 | 100 % | 8.0 | 20 % | 125 ms | 195 ms | 15 % |
| 20×13 | 16 | 14.2 | 100 % | 14.0 | 35 % | 207 ms | 379 ms | 20 % |
| 20×13 | 24 | 16.9 | 100 % | 16.3 | 40 % | 231 ms | 524 ms | 21 % |
| 20×13 | 48 | 20.3 | 100 % | 19.3 | 45 % | 319 ms | 1138 ms | 21 % |

Packing saturates at ~45 % theme coverage; beyond that, more requested words
only cost time.

## Word-count adaptation (recommendation)

Words are packed **in order**, so the user's picks go first and the top-up
only fills the gaps:

- internal pool `K = clamp(round(cells / 8), 12, 32)` → 9×9: 12, 13×13: 21,
  20×13: 32 (p90 < 1 s everywhere);
- user picked fewer → append the best theme suggestions (deduplicated by stem:
  CUISINE / CUISINES / CUISINER / CUISINIERE all came out of one theme);
- user picked more → keep their order, slice to `K`; words that don't fit are
  reported back (`dropped`), not silently lost.

## Open

- Near-duplicate theme words (stem dedupe) — pool-building, client side.
- Fill words can be obscure (dictionary quality, unchanged from the Filler).
- Packing is greedy; a small beam could raise coverage past 45 % if wanted.
