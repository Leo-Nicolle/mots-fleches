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

## Against a commercial magazine (2026-12-10)

`GRIDS=ocr/grids-ocr.md npx vite-node auto-fill/bench/reference-grids.ts`
(`SEEDS=3`). 62 solution grids, 13 columns × 20–21 rows, photographed and OCR'd
(`ocr/`, not committed). 45 kept; 17 dropped: 8 flagged unreadable, 9 caught
by the parser (a run of more than 16 letters = clue cells read as letters, a
broken row-0 / column-0 staircase, letters in two pieces). Kept grids: 82 %
median dictionary hit rate (OCR typos and proper names). Letter typos barely
move the metrics. A clue cell read as a letter would, and those are the rejects.

| | clues | checked | avgLen | 2-let | ≤3 | w/clue | words ≥8 / ≥10 | longest | BR→/↓ |
|---|---|---|---|---|---|---|---|---|---|
| magazine (45) | **19 %** | **98 %** | 4.71 | **9 %** | 34 % | **1.78** | **10.3 / 3.9** | 16 | 6.1 / 4.4 |
| ours (36) | 22 % | 90 % | 4.54 | 14 % | 37 % | 1.47 | 8.2 / 2.0 | 14 | 6.6 / 7.2 |

| | touching | Clark–Evans R | block CV | open square | cut words | bridges | seam crossings | seam φ |
|---|---|---|---|---|---|---|---|---|
| magazine | **1 %** | **1.61** | 0.47 | 3.0 | 2.7 | 2.9 | **13.2** | **0.08** |
| ours | 12 % | 1.33 | 0.55 | 3.6 | 2.4 | 2.4 | 5.8 | 0.04 |

- **Almost every letter is checked (98 % vs 90 %).** This is the largest
  gap. With fewer clue cells, each one serves almost two words (1.78 vs 1.47
  words per clue). A magazine grid rarely has a letter in one word only.
- **Clue cells never touch** off the staircase (1 %) and are spread very
  evenly (R 1.6, 3×3 open squares at most). Ours bunch more (12 % touching,
  R 1.3) and leave bigger open areas (3.6).
- **Interwoven**: the weakest cut through the word graph crosses 13
  letters vs 6 in ours, with twice the conductance. No region hangs on a few
  crossings.
- **Short words are not their tool**: 9 % two-letter words, fewer than ours
  (14 %). This reverses the conclusion drawn from the user grids above
  (27 %), which were amateur grids. The 2-letter penalty can go further.
- **More long words**: 10 words of ≥ 8 letters and 4 of ≥ 10 per grid,
  up to 16 letters (PRESTIDIGITATEUR, DEPERSONNALISENT). Ours stop at 14
  and have half as many ≥ 10.
- **Bottom-right corner**: theirs is ordinary (down word ~4). Our corner
  anchors (7 / 7) are not a magazine trait.

Levers, in order: (1) checked rate as a hard-ish goal in the shaper. Every
cut that leaves a letter unchecked costs, and so does every cell whose
perpendicular run is 1 long. (2) A clue-adjacency penalty strong enough to
reach ~0 % touching, with even spacing. (3) Raise the shaper's length cap so
11–16-letter words can appear. (4) Drop or soften the corner anchors at this
size.

### Tuning toward the magazine (2026-12-10)

New knobs: `CutWeights.single` (score of a piece of 1 letter = an unchecked
letter), `long` (8+ letters), `touch` / `touchInner` (clue cells side by
side, `touchInner` = both off the staircase; Infinity forbids it), `feeds`.
Also `PackOptions.touchPenalty`, `ConstructOptions.relaxWeights` (weights for
the last shape attempt before a theme word is dropped), `scoreWeights`
(best-of-N), `GridQuality.touchingShare`. Benches: `reference-grids.ts` reads
`SHAPE`, `PACK`, `ANCHORS`, `RELAX`, `SCORE`, `SIZES`, `BLANK=1` (no theme
words); `grid-defects.ts` says where touching pairs and unchecked letters come
from. 13×20, 6 themes × 3 seeds, client settings (best-of-N in 1 s); runs in
parallel cost some solve rate, and 2–3 points are noise.

**Shaper alone (no theme words) reaches the magazine**, once touching is
forbidden and runs may reach 11 letters:

| no theme words | clues | checked | 2-let | ≤3 | touching | words ≥10 |
|---|---|---|---|---|---|---|
| magazine | 19 % | 98 % | 9 % | 34 % | 1 % | 3.9 |
| ours, old defaults | 19 % | 95 % | 3 % | 26 % | 2 % | 0 |
| no touching, single −1, maxLen 11 | 18 % | 98 % | 4 % | 30 % | 0 % | 3.0 |

**With theme words the packing sets the ceiling.** Theme letters cover ~45 %
of the grid, with words running in parallel a column apart; the shaper then
has to cut beside fixed letters. What each lever did:

| lever | effect (theme, 13×20) | kept |
|---|---|---|
| forbid touching clue cells (hard) | touching 11 → 0 %, but −2 theme words (shapes fail: "no legal cut" ×2.6) | no |
| …with a fallback: a touching cut only when no other is legal | touching 11–13 → 5–7 %, solved 89 → 100 %, 2-let +3 points at 13×20, theme words = | **yes** (default `touchInner: Infinity`) |
| …relaxed on the last shape try instead | theme words back, but best-of-N then picks the relaxed grids | no |
| unchecked letters: `single` 0.5 → −1 / −3 | unchecked 15 → 7 / 6 per grid, but the shaper puts clue cells side by side instead, and 2-let +3; with the touching rule: checked +1–2, 2-let +2 | no (noise-level net) |
| touching penalty 3 → 8 / 20 (soft) | no change: the touching cuts are forced | no |
| packing: forbid touching closures | no change | no (option kept) |
| `maxLen` 13 | fill fails (0/18 blank, 14/18 theme) | no |
| `maxLen` 11 | blank 13×20: words ≥10 0 → 3, checked 98 %; theme: neutral; blank 10×10: 0 % solved | no default; pass `shape.maxLen: 11` on grids ≥ 13 without theme words |
| no corner anchors | theme: 2-let 16 → 18 %, avgLen 4.49 → 4.33, +0.4 theme words | no (keep anchors) |
| best-of-N weights (checked ×5–10, touching −2–5) | within noise: ~1–2 grids fit in 1 s at 13×20 | no (`scoreWeights` kept) |
| cap theme coverage at 25 % (`pack.maxCoverage`) | checked 92 → 94 %, 2-let 18 → 12 %, clues 21 → 19 %, theme words 14 → 10.5 | product choice |

Now (defaults, theme, 13×20 / 13×21 against the magazine):

| | clues | checked | avgLen | 2-let | ≤3 | touching | words ≥8 / ≥10 | theme words |
|---|---|---|---|---|---|---|---|---|
| magazine (45) | 19 % | 98 % | 4.71 | 9 % | 34 % | 1 % | 10.3 / 3.9 | — |
| ours (36) | 21 % | 90 % | 4.56 | 15 % | 37 % | 7 % | 9.0 / 2.1 | 14.1 |

The remaining gap is the price of ~14 theme words per grid. The next lever is
in packing, not shaping: score a placement by what it leaves the shaper
(parallel theme words one column apart, fixed letters whose perpendicular
runs can only be closed by a 1–2 letter piece), or pack fewer theme words on
big grids.

### Packing by look-ahead (2026-12-10)

Plan: `.agents/plans/theme-packing-quality.md`. Benches as above
(`reference-grids.ts`, 13×20 + 13×21, 6 themes × 3 seeds, best-of-N in 1 s;
`grid-quality.ts` with `QUALITY_MS=1000` for 10×10 / 13×13).

**Where the defects come from** (`grid-defects.ts`, old defaults, per 13×20
grid). Each defect is tagged with the packing geometry around it, first match
wins: parallel theme words 1–2 lines apart > theme closure clue cell >
crossing near a word end > theme letter near the edge > theme letter > none.

| | total | parallel | closure | cross-end | edge | theme | none |
|---|---|---|---|---|---|---|---|
| letter cells in the zone | 204 | 95 | 31 | 12 | 18 | 27 | 21 |
| 2-letter words | 11.6 | 5.1 | 5.6 | 0.1 | 0.3 | 0.2 | 0.2 |
| unchecked letters | 20.0 | 10.2 | 6.8 | 0.3 | 0.6 | 1.0 | 1.2 |

Per cell, closures are the densest source (~0.2 defects per cell, 3× the
parallel zone); parallel words are the widest (half the grid). Of the
unchecked letters, ~8.5 are theme letters, 7 of them between parallel words.
Crossings near word ends and edges barely matter. Reshaping the packed board
(shape only, no fill) splits the cost:

| shape of… | clues | checked | 2-let | ≤3 | touching |
|---|---|---|---|---|---|
| packed board | 21 % | 90 % | 15 % | 37 % | 5 % |
| theme letters erased, closures kept | 19 % | 95 % | 8 % | 24 % | 2 % |
| blank | 19 % | 94 % | 3 % | 26 % | 0 % |

**Levers** (13×20 + 13×21, 36 grids):

| lever | checked | 2-let | touching | theme words | kept |
|---|---|---|---|---|---|
| old defaults | 90 % | 16 % | 7 % | 14.2 | |
| look-ahead score (`PackOptions.leftover`: 1-letter / 2-letter pieces a placement leaves, parallel words) | 90 % | 13 % | 7 % | 14.8 | yes |
| …×2 weights, or parallel ×6 | 90 % | 13 % | 6–10 % | 14.8 | no |
| + `wordValue` 3 (skip placements whose look-ahead cost is higher) | 92 % | 11 % | 5 % | 14.9 | |
| + `wordValue` 2 | 92 % | 9 % | 4 % | 13.8 | |
| + `wordValue` 1 | 93 % | 7 % | 4 % | 12.8 | |
| `wordValue` 2 + shaper `single: -1` | 95 % | 12 % | 6 % | 14.1 | |
| `wordValue` 2 + no touching closures (`touchPenalty: Infinity`) | 92 % | 8 % | 3 % | 13.7 | |
| `wordValue` 1.5 + both | 95 % | 11 % | 3 % | 13.5 | |
| …without the parallel term | 93 % | 14 % | 6 % | 14.3 | (parallel kept) |
| shaper `single: -2` instead | 96 % | 11 % | 4 % | 13.6 | no (touching, 1 fill failure) |
| clean-up after the fill, 150 / 400 ms (`cleanupMs`) | = | −0 / −1 pt | = | = | off by default (cost) |
| `shape.maxLen: 11` | = | = | +1–2 pts | +0.3 | no (2/72 unsolved), but words ≥10 1.0 → 1.8 |

`wordValue` is stepped (look-ahead costs are multiples of 0.25), and small
grids lose more theme words to it, so the default scales with the grid:
`WORD_VALUE_CELLS / cells` with 500 → 1.9 at 13×20, 3 at 13×13, 5 at 10×10.

**Now** (defaults: look-ahead, `wordValue` 500 / cells, no touching closures,
shaper `single: -1`), 6 themes × 6 seeds:

| 13×20 / 13×21 | clues | checked | 2-let | ≤3 | touching | words ≥8 / ≥10 | theme words | solved |
|---|---|---|---|---|---|---|---|---|
| magazine (45) | 19 % | 98 % | 9 % | 34 % | 1 % | 10.3 / 3.9 | — | |
| before | 21 % | 90 % | 16 % | 38 % | 7 % | 9.0 / 2.1 | 14.2 | 35/36 |
| 13×20 now | 20 % | 95 % | 11 % | 33 % | 3 % | 7.1 / 1.0 | 13.2 | 36/36 |
| 13×21 now | 20 % | 95 % | 10 % | 34 % | 2 % | 7.9 / 1.1 | 13.9 | 36/36 |
| backup: coverage 25 % | 19 % | 94 % | 12 % | 32 % | 7 % | — / 2.4 | 10.5 | |

| smaller, theme | checked | 2-let | ≤3 | touching | theme words |
|---|---|---|---|---|---|
| 10×10 before / now | 91 → 95 % | 12 → 12 % | 40 → 40 % | 6 → 2 % | 5.9 → 5.7 |
| 13×13 before / now | 92 → 95 % | 10 → 9 % | 33 → 30 % | 5 → 2 % | 9.1 → 8.6 |

Blank grids change only through `single: -1`: 10×10 2-let 3 → 7 %, ≤3 28 →
20 %, checked 99 → 100 %; 13×13 2-let 4 → 2 %, checked 94 → 96 %.

Costs: `packMs` ~12 → ~22 ms at 13×20 (the look-ahead is scored on every
candidate, applying and undoing the move in place). Long words: fewer theme
words on big grids means fewer long entries (words ≥10: 2.1 → 1.0 per grid);
`maxLen: 11` gets some back at a small cost in solve rate. That is the next
gap to the magazine, with clue density (20 vs 19 %).

### Diagonal clue cells (2026-12-11)

`touchingShare` counts side-by-side clue cells only; the magazine comparison
never checked corner-to-corner adjacency. New metric `diagonalShare` (`diag%`):
ours ran at ~67 % against the magazine's ~17 % — the largest layout gap.

New knobs: `CutWeights.touchDiag` (default 1, soft penalty in the shaper),
`GRID_SCORE_WEIGHTS.shortShare` (-0.5) and `diagonalShare` (-1) in best-of-N.

| 13×20 / 13×21 | checked | 2-let | ≤3 | touching | diag | theme words | solved |
|---|---|---|---|---|---|---|---|
| magazine | 98 % | 9 % | 34 % | 1 % | 17 % | — | |
| before | 94 % | 11 % | 33 % | 3 % | 67 % | 13.4 | 36/36 |
| now | 96 % | 10 % | 32 % | 2 % | 57 % | 13.6 | 36/36 |

`touchDiag` swept 0–3 at 13×20 (6 themes × 3 seeds): 1 is the sweet spot —
higher keeps cutting `diag%` (47 % at 3) but drops the solve rate (16–17/18).
A packing-side diagonal penalty was measured and reverted (no `diag%` gain,
theme words down). The rest of the `diag%` gap is packing closures, which the
shaper cannot move.

### Word families, long words, moving theme words (2026-12-11)

Theme words may go in as any **word family** form (`wordFamily`: prefix
search, client filter = embedding similarity ≥ 0.5; replaces the fixed
`INFLECTIONS` list). Benches pass the same filter (`relatedBy`).
`reference-grids.ts` gained `LONG_FIRST=n` (the n longest pool words first,
as the client packs the user's long picks).

13×20, 6 themes × 3 seeds (× 6 where noted):

| change | checked | 2-let | touching | words ≥10 | row 1 longest | theme words | kept |
|---|---|---|---|---|---|---|---|
| suffix list (before, 6 × 6) | 95 % | 11 % | 3 % | 1.0 | — | 13.2 | |
| word families | 95 % | 10 % | 4 % | 0.9 | 50 % | 13.5 | **yes** |
| + re-place each word at its best spot, 1 / 2 passes | 95 / 94 % | 11 % | 5 / 4 % | 1.1 / 1.0 | 50 % | 13.7 / 13.5 | no |
| + pack & shape 4 / 8 candidates, fill the best shape | 95 % | 11 / 10 % | 4 % | 1.1 | 55 % | 12.8 / 13.4 | no |
| + word value × length / 6 | 94 % | 11 % | 4 % | 1.3 | 58 % | 13.2 | no |
| all long words first | 94 % | 14 % | 5 % | **4.1** | 56 % | 11.7 | (pool order) |
| 2 longest first | 93 % | 14 % | 6 % | 2.2 | 51 % | 13.0 | (pool order) |
| `showcase` 4, × 6 seeds | 94 % (95) | 12 % (11) | 4 % | 1.1 (1.1) | **60 %** (52) | 13.5 (13.4) | **yes** (default) |
| `showcase` 4 + 2 longest first, × 6 seeds | 94 % (94) | 13 % (12) | 3 % (4) | 2.2 (2.3) | **68 %** (49) | 13.1 (12.8) | |

(Brackets: the same run without `showcase`.)

- **Why long words go missing**: the look-ahead cost of a placement grows
  with the word's length, against a flat `wordValue`, so long words are the
  first skipped. The bench pools held 6–13 words of ≥ 10 letters per theme;
  ~1 got placed. Packed first, they get in — at the cost of ~2 points of
  2-letter words and, all of them, 2 theme words.
- **Moving words did nothing**: re-placing each word given all the others
  barely moves the packing score's optimum, and picking the best of 8 shapes
  before filling is undone by the fill's repair cuts and by fewer best-of-N
  rounds. Removed.
- **Showcase**: a long word on row 1 (the magazine's 63 %), neutral on
  everything else.

Smaller grids with the new defaults (theme, 6 × 3): 10×10 checked 94 %,
2-let 10 %, touching 4 %, 5.4 theme words; 13×13 95 %, 9 %, 2 %, 8.8.

### How many long words to pack first (2026-12-11)

`LONG_FIRST=n` (the n longest pool words first, rest by relevance), defaults,
13×20, 6 themes × 6 seeds:

| long first | words ≥10 | words ≥8 | row 1 longest | theme words | checked | 2-let | ≤3 | touching | solved |
|---|---|---|---|---|---|---|---|---|---|
| 0 | 1.1 | 7.2 | 58 % | 13.5 | 94 % | 12 % | 35 % | 4 % | 35/36 |
| 1 | 1.5 | 6.9 | 68 % | 13.1 | 94 % | 11 % | 36 % | 3 % | 36/36 |
| 2 | 2.1 | 7.2 | 67 % | 13.2 | 94 % | 12 % | 34 % | 3 % | 36/36 |
| 3 | 2.8 | 7.4 | 72 % | 12.1 | 94 % | 12 % | 37 % | 3 % | 35/36 |
| 4 | 3.5 | 7.0 | 73 % | 12.4 | 94 % | 13 % | 36 % | 5 % | 35/36 |
| 6 | 4.3 | 8.2 | 71 % | 11.5 | 94 % | 11 % | 34 % | 4 % | 36/36 |
| magazine | 3.9 | 10.3 | 63 % | — | 98 % | 9 % | 34 % | 1 % | |

Grid quality does not move with n (all within noise). Each long word packed
first adds ~0.5 words of ≥ 10 letters and costs ~0.3 theme words — fewer but
longer theme words. 4–6 long picks reach the magazine's long words.

Smaller grids (`grid-quality.ts`, `LONG_FIRST`, 6 × 6; "long" = words of the
client's long band, 7+ at 10×10, 8+ at 13×13): 2 → 4 long first gives
10×10 long 5.3 → 5.4, theme words 5.8 → 5.3, touching 4 → 7 %; 13×13 long
4.9 → 5.4, theme words 8.5 → 8.1, the rest flat. **Adopted**: the build panel
asks for 4 long picks on grids of ≥ 200 cells, 2 elsewhere (`bandMinimums`).
