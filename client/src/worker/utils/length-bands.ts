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

/**
 * How many picks to suggest per band for a grid holding about `capacity` theme
 * words: two long ones (a row and a column can each take one), ~40 % medium,
 * the rest short.
 */
export function bandQuotas(capacity: number): Record<LengthBandKey, number> {
  const long = 2;
  const medium = Math.max(2, Math.round(capacity * 0.4));
  return { long, medium, short: Math.max(1, capacity - long - medium) };
}
