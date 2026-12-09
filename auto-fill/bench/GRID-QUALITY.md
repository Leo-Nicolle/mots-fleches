# Grid quality — metrics and tuning

Metrics: `auto-fill/src/grid-quality.ts` (`gridQuality`, `gridScore`).
Bench: `npx vite-node auto-fill/bench/grid-quality.ts` (env: `SIZES`, `SEEDS`,
`MODES=theme,blank`, `SHAPE`, `PACK`, `ANCHORS`, `QUALITY_MS` as JSON/ms).
6 themes × 3 seeds per row; differences under ~2 points are noise.

## Metrics

| metric | meaning | good |
|---|---|---|
| clues% | clue cells / cells | low |
| checked% | letters in an across **and** a down word, row 0 / column 0 left out (the staircase makes them single by design) | high |
| avgLen, 2-let%, ≤3% | word lengths | long, few short |
| Σlen/cell | total word length / cells = (letters + checked letters) / cells | high |
| λ2, flow | algebraic connectivity (normalised Laplacian) of the word graph; flow = λ2 × checked | high |
| w/clue | words per clue cell (max 3) | high |
| BR≤3% | share of ≤ 3-letter words in the bottom-right quarter | low |
| BR→ / BR↓ | lengths of the two words through the bottom-right cell | long |
| score | `gridScore`: 3·theme coverage + checked + 0.25·avgLen − 2-let − 0.5·BR≤3 − clues | high |

λ2 / flow shrink with grid size (a grid-shaped graph has λ2 ~ 1/n²) and hardly
separate our variants: useful to compare against reference grids, which we do
not have offline. The other metrics drive the tuning.

## Where we started (2026-12-09)

| grid | mode | clues | checked | avgLen | 2-let | ≤3 | BR≤3 | BR→/↓ | theme words |
|---|---|---|---|---|---|---|---|---|---|
| 13×13 | theme | 22 % | 91 % | 4.34 | 20 % | 40 % | 34 % | 5.2 / 5.3 | 9.4 |
| 13×13 | blank | 20 % | 96 % | 4.64 | 11 % | 27 % | 25 % | 6.0 / 4.0 | — |
| 20×13 | theme | 22 % | 91 % | 4.43 | 19 % | 40 % | 39 % | 5.0 / 5.7 | 14.7 |
| 20×13 | blank | 20 % | 97 % | 4.41 | 9 % | 34 % | 31 % | 5.0 / 5.0 | — |

`blank` = same shaper and filler with no theme word: the cost of the theme.

## Where the short words come from (13×13, 8 grids)

- 91 two-letter words: **49 cross a theme letter** (the shaper cuts next to
  fixed theme letters, whose long crossing runs are hard to fill), 23 touch a
  packing closure, 17 elsewhere.
- Clue cells: 13 staircase + ~11 packing closures + ~13 shaper cuts (blank:
  13 + 19.5 cuts, all for too-long runs).
- Unchecked letters: half are the staircase (now excluded from the metric).

## What was tried

| change | effect (13×13 unless noted) | kept |
|---|---|---|
| 2-letter cut weight 0.15 → −1 | 2-let 20 → 14 %, ≤3 40 → 35 %, BR≤3 34 → 29 % | **yes** (default) |
| best of N grids in 1 s (`qualityMs`) | 2-let 14 → 12 %, BR≤3 29 → 26 %, checked +1, theme words = | **yes** (client: 1000 ms) |
| best of N in 2 s | 2-let 11 %, ≤3 32 % — diminishing; 20×13 takes 2.5 s | no |
| corner anchors (2 runs of 6 ending bottom-right, never cut) | BR→/↓ 4.6/5.1 → 7.0/6.9; other metrics within noise; theme words 9.8 → 10.1 | **yes** (default) |
| + top-left anchors (row 1, column 1) | −1 theme word, nothing gained | no |
| packing: penalise letters boxed in one way | no change (they are not made by packing) | removed |
| packing: penalise 1–2 cell gaps after closures | within noise | removed |
| shaper: penalise unchecked cuts / short corner pieces / anchor-line cuts | within noise | removed |

## Now (defaults + client `qualityMs: 1000`)

| grid | clues | checked | avgLen | 2-let | ≤3 | BR≤3 | BR→/↓ | theme words | time |
|---|---|---|---|---|---|---|---|---|---|
| 10×10 | 21 % | 92 % | 4.50 | 12 % | 35 % | 18 % | 6.5 / 6.6 | 6.3 | 0.7 s |
| 13×13 | 21 % | 92 % | 4.69 | 10 % | 32 % | 24 % | 7.0 / 6.9 | 10.1 | 1.2 s |
| 20×13 | 22 % | 90 % | 4.50 | 15 % | 38 % | 33 % | 7.1 / 7.0 | 14.8 | 1.5 s |

13×13 now matches the no-theme grids on short words; 20×13 still trails.

## Next levers (not done)

- **Crossing-aware packing**: half the 2-letter words cross a theme letter.
  Score a placement by how fillable the perpendicular runs through its letters
  stay (pattern counts of the 3–7 letter windows), not just "alive".
- **Shape repair toward length**: after a solved fill, try uncutting clue
  cells next to 2-letter words and refill locally (cheap with the proven fill).
- **Reference grids**: a handful of published grids typed in would give
  targets for checked % / clues % / flow instead of the no-theme baseline.
