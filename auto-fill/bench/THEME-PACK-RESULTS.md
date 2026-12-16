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

## Re-measured (2026-12-10, engine `5b55f69` "better generator")

The "current engine" table above is the **2026-12-06** engine (`e51a7ba`).
`5b55f69` then tuned the shaper for *grid quality* (no clue cells side by side,
1- and 2-letter cuts penalised, feeder cuts, corner anchors — see
[`GRID-QUALITY.md`](./GRID-QUALITY.md)), and that is where the numbers below
come from. Same bench, same data (`fr-fr.zip`, 460 587 forms; `fr-fr.vec.bin`),
5 seeds × 6 themes, 3 s budget, **0 audit failures**. Reproduced byte for byte on
a `git worktree` of `HEAD`, so this is the commit's trade-off and not the
in-progress knowability work (which is opt-in: the bench passes no `knowability`
and `solutionQuality` without a map is unchanged).

| grid | K | packed | solved | placed | cov | median | p90 | 2-letter | words/clue | touching | dens |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 9×9 | 12 | 4.9 | 100 % | 4.6 | 32 % | 58 ms | 130 ms | 16 % | 1.58 | 1.4 | 21 % |
| 10×10 | 12 | 6.0 | 100 % | 5.5 | 32 % | 46 ms | 102 ms | 17 % | 1.58 | 2.6 | 22 % |
| 13×13 | 21 | 9.2 | 100 % | 8.5 | 30 % | 151 ms | 1927 ms | 13 % | 1.63 | 2.8 | 20 % |
| 13×13 | 24 | 9.3 | 100 % | 9.3 | 33 % | 126 ms | 232 ms | 14 % | 1.58 | 2.9 | 21 % |
| 20×13 | 12 | 10.1 | 100 % | 9.9 | 24 % | 215 ms | 792 ms | 10 % | 1.69 | 3.6 | 19 % |
| 20×13 | 24 | 12.5 | 100 % | 12.3 | 29 % | 215 ms | 1385 ms | 11 % | 1.66 | 4.2 | 20 % |
| 20×13 | 32 | 13.9 | 100 % | 13.2 | 30 % | 387 ms | 1284 ms | 13 % | 1.66 | 3.9 | 20 % |

**Verdict: fewer theme words, better grids.**

| | before → now |
|---|---|
| theme words kept | **−7 to −14 %** (20×13/K=24: 14.3 → 12.3) |
| theme-letter coverage | **−3 to −7 points** (35–36 % → 24–33 %) |
| 2-letter words | **−1 to −9 points** (19–21 % → 10–17 %) |
| avg word length | 4.1 → **4.2–4.7** |
| words per clue cell | 1.49–1.58 → **1.58–1.69** |
| clue cells touching | 1.2–5.5 → **1.4–4.2** |
| clue density | 21–22 % → 19–22 % |
| time | about the same median; p90 worse at 13×13/K=21 (0.46 → 1.9 s) |

The cost is documented where it was paid: forbidding touching clue cells drops
~2 theme words ([`theme-pack.md`](../../.agents/notes/theme-pack.md), "Against a
commercial magazine"), because a theme closure sometimes leaves no legal cut
beside it. A 3 s budget then spends the difference on shapes (13×13/K=21: 8.0
shape attempts per grid, against ~1.0 in the 2026-12-06 engine).

### What those theme words bought

The same engine, re-measured 2026-12-10 with the benches of
[`GRID-QUALITY.md`](./GRID-QUALITY.md) — `GRIDS=ocr/grids-ocr.md
SIZES=13×20,13×21 SEEDS=6 npx vite-node auto-fill/bench/reference-grids.ts`
(45 magazine grids as the target, best-of-N in 1 s) and `grid-quality.ts` with
`QUALITY_MS=1000`. Every "now" number of that report reproduces:

| 13×20 / 13×21 | before | now | magazine (45) |
|---|---|---|---|
| checked letters | 90 % | **95 %** | 98 % |
| 2-letter words | 16 % | **10–11 %** | 9 % |
| ≤3-letter words | 38 % | **33–34 %** | 34 % |
| clue cells side by side | 7 % | **2–3 %** | 1 % |
| theme words | 14.2 | 13.3 / 13.7 | — |
| solved | 35/36 | 36/36 | — |

| 10×10 / 13×13 (theme) | before → now |
|---|---|
| checked | 91 → **95 %** / 92 → **95 %** |
| 2-letter | 12 → 12 % / 10 → **9 %** |
| touching | 6 → **2 %** / 5 → **2 %** |
| theme words | 5.9 → 5.6 / 9.1 → 8.8 |

Spacing and connectivity (the layout table of `GRID-QUALITY.md`, 13×20/13×21
versus the magazine): islands **1.08 → 1.00** (the "one grid in twelve was two
grids" bug is gone), seam crossings **5.8 → 7.3 / 7.2** (magazine 13.2), seam φ
0.05 (worst 0.02, magazine 0.08), cut words 2.2, bridges 2.4 / 2.0 (users 2.7 /
2.9). Spacing stays spread rather than clustered (Clark–Evans R 1.30 vs 1.61)
and region-to-region is still less even (block CV 0.62 vs 0.47) — the two gaps
the magazine comparison already lists.

So the −7 to −14 % of theme words above **is** this column: the look-ahead
packing (`PackOptions.leftover`), the touching rule with its fallback, the
1-letter cut weight and corner anchors. Not a regression — the price, paid once,
on a report written before it was paid. The client path also softens the price:
it builds best-of-N in 1 s (`qualityMs: 1000`), and at 13×20 that keeps **13.3**
theme words (against 12.3 in the plain 3 s bench above).

**K=21 is no longer the sweet spot at 13×13.** With 10 seeds: K=21 keeps 8.6
theme words (p90 1.1 s), K=24 keeps 9.1 (p90 0.39 s) — the pool size the
"word-count adaptation" section recommends is now the worse of the two. Worth
re-tuning `clamp(round(cells / 8), 12, 32)` or the pack order before shipping.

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
