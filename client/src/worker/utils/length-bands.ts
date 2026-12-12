/**
 * Word-length bands for picking theme words, longest first. Pure (no engine
 * import): shared by the theme worker and the Theme sidebar.
 */

export type LengthBandKey = "long" | "medium" | "short";

export interface LengthBand {
  key: LengthBandKey;
  min: number;
  max: number;
}

/** Longest theme word worth offering: it must fit a row or column, clue included. */
export function maxThemeLength(rows: number, cols: number): number {
  return Math.max(rows, cols) - 1;
}

/**
 * The word lengths offered for a grid, longest first. Long words structure the
 * grid (they can run along a whole row or column), medium ones are its
 * backbone, short ones fill the gaps. On small grids the long band starts
 * lower so that it is never empty by construction.
 */
export function lengthBands(rows: number, cols: number): LengthBand[] {
  const maxLen = maxThemeLength(rows, cols);
  const longMin = Math.max(6, Math.min(8, maxLen - 2));
  return [
    { key: "long", min: longMin, max: maxLen },
    { key: "medium", min: 5, max: longMin - 1 },
    { key: "short", min: 3, max: 4 },
  ];
}

/** The band a word belongs to (-1 when it fits none). */
export function bandIndex(bands: LengthBand[], word: string): number {
  return bands.findIndex((b) => word.length >= b.min && word.length <= b.max);
}

/** Fewest picks per band before a grid can be built. */
export const MIN_PER_BAND = 2;

/** Long picks asked for on grids of at least {@link BIG_GRID_CELLS} cells. */
export const LONG_PICKS_BIG = 4;
export const BIG_GRID_CELLS = 200;

/**
 * Fewest picks per band (same order as `bands`). Long picks are packed first,
 * so each one adds ~0.5 words of 10+ letters to a 13×20 grid for ~0.3 theme
 * words, at no cost in grid quality: 4 of them reach the long words of
 * published grids. On smaller grids the gain is marginal, so 2 there
 * (`auto-fill/bench/GRID-QUALITY.md`, "How many long words").
 */
export function bandMinimums(bands: LengthBand[], rows: number, cols: number): number[] {
  const longMin = rows * cols >= BIG_GRID_CELLS ? LONG_PICKS_BIG : MIN_PER_BAND;
  return bands.map((b) => (b.key === "long" ? longMin : MIN_PER_BAND));
}
