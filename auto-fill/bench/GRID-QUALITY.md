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

## Against user grids (2026-12-09)

`npx vite-node auto-fill/bench/reference-grids.ts [file]` (default:
`grids-sample.md` at the repo root, not committed: 12 grids typed in by
users, one duplicate; in 9 of them row 0 had one leading space too many,
fixed by the staircase rule — dictionary hit rate confirms it).

| | clues | checked | avgLen | 2-let | ≤3 | BR≤3 | BR→/↓ | words ≥ 10 | row 1 / col 1 longest |
|---|---|---|---|---|---|---|---|---|---|
| users (11) | 22 % | 94 % | 4.32 | 27 % | 49 % | 41 % | 3.5 / 4.3 | 2.1 / grid | 95 % / 86 % |
| ours, defaults | 20 % | 93 % | 4.72 | 11 % | 31 % | 24 % | 7.6 / 7.2 | 0.5 | ~60 % |
| ours, full top-left anchors | 19 % | 92 % | 4.95 | 12 % | 34 % | 24 % | 7.5 / 7.1 | 2.2–2.6 | 100 % |

Same sizes (10×13, 9×9, 11×15), 6 themes × 2 seeds.

- On the tuned metrics our grids already beat the user grids: fewer clue
  cells, longer average words, far fewer short words. The user grids lean on
  short words (abbreviations, initials, proper names: PC, BTS, RSA,
  HENNEBONT…) — our dictionary knows only ~75–85 % of their words.
- What they have and we lacked: **full-length words on row 1 and column 1**
  (REAPPROUVE / VERMICELLERIE…) and ~2 words of 10+ letters per grid. Ours
  were capped by the shaper's 9-letter limit. Full-length top-left anchors
  (`anchors: { topLeft: 14 }`) reproduce it, at a cost of ~1–2 theme words
  (10×13: 7.3 → 6.4, 11×15: 9.2 → 7.2) and one 9×9 failure in 12.
- So "short words are bad" is not how published grids are judged; the
  short-word penalty should not be pushed further. Long showcase words on
  the top-left lines are the visible signature.

## Layout: spacing and connectivity (2026-12-09)

`src/grid-layout.ts` (`gridLayout`), reported by `bench/reference-grids.ts`.
Spacing counts clue cells off the row-0 / column-0 staircase.

| | touching | Clark–Evans R | 3×3 block CV | open square | islands | cut words | bridges | seam crossings | seam φ (worst) |
|---|---|---|---|---|---|---|---|---|---|
| users (11) | 21 % | 1.29 | 0.55 | 3.1 | 1.00 | 2.1 | 2.5 | 6.9 | 0.09 (0.03) |
| ours 10×13, before | 6 % | 1.28 | 0.73 | 3.6 | **1.08** | 1.4 | 1.5 | 4.8 | 0.07 (0.00) |
| ours 10×13 | 4 % | 1.29 | 0.73 | 3.8 | 1.00 | 0.8 | 1.0 | 6.0 | 0.08 (0.06) |
| ours 9×9 | 12 % | 1.21 | 0.57 | 3.3 | 1.00 | 0.8 | 0.6 | 7.3 | 0.17 (0.08) |
| ours 11×15 | 8 % | 1.37 | 0.55 | 3.3 | 1.00 | 1.6 | 1.6 | 6.3 | 0.07 (0.03) |

- **Islands were a real bug**: 1 grid in 12 at 10×13 was two separate grids.
  Now a hard rule (`lettersConnected` in packing moves, cuts and the final
  check); 0 audit failures, 100 % solved, ~10–30 % slower median.
- **Spacing** is as even as the user grids (R ≈ 1.2–1.4: spread out, not
  clustered; same open squares). Ours rarely put clue cells side by side
  (4–12 % vs 21 %) because of the touching penalty — stricter than needed.
  Region-to-region evenness (block CV) is a little worse at 10×13.
- **Connectivity**: ours have fewer cut words and bridges than the user
  grids, and seams of similar strength. The weakest user grid (VOYAGEAMES)
  hangs its bottom third on 2 crossings.
- Full-length top-left anchors improve the seams further (10×13: 0.12 vs
  0.08, cut words 0.5).
