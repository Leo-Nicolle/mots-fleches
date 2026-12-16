/**
 * Knowability — "how likely is a person to know this word?" — as the ranking
 * term that keeps generated grids out of the rare tail.
 *
 * The score is a **zipf** value (`log10 occurrences per million + 3`: ~3 is
 * "rare but real", ≥ 4 "common", < 2 "obscure", 0 "unattested in every corpus
 * scored"). It ships per locale in `freq.bin` inside `client/public/{key}.zip`,
 * built by `scripts/build-frequency.mjs`; the measurements behind it are in
 * `.agents/notes/word-knowability.md`.
 *
 * The term is always a **soft tax on the tail**, never a filter: a word nobody
 * knows still wins when it is the only one left at its crossings, which is what
 * keeps a search converging. Words the map does not score (a user word, a locale
 * without an asset) take no tax at all.
 *
 * A plain `Map<string, number>` satisfies {@link Knowability}, so callers can
 * pass a map when the dictionary is small, or an adapter that reads a byte array
 * when it is not (see the client's `worker/utils/frequency.ts`).
 */
export interface Knowability {
  /** Zipf of `word`, or `undefined` when it was never scored. */
  get(word: string): number | undefined;
}

/** The zipf at which the tax is zero: below it a word pays, above it it earns. */
export const KNOWLEDGE_PIVOT = 3;

/** Zipf below which a word counts as "obscure" for the solution ranking. */
export const KNOWLEDGE_FLOOR = 1.5;

/** Zipf at which a word counts as fully "known" for the solution ranking. */
export const KNOWLEDGE_CEILING = 5;

/**
 * The tax a word pays for being obscure, added to a freedom score:
 * `weight × (zipf − pivot)`. Zero for an unscored word, so an asset-less locale
 * ranks exactly as before.
 *
 * @param weight the caller's knob (0 disables the term); 0.5 was measured to
 *   move placed words from the rare tail to the known core without starving the
 *   search.
 */
export function knowabilityTax(
  knowability: Knowability | undefined,
  word: string,
  weight: number
): number {
  if (!knowability || weight === 0) return 0;
  const zipf = knowability.get(word);
  return zipf === undefined ? 0 : weight * (zipf - KNOWLEDGE_PIVOT);
}

/**
 * A word's knowability as a fraction in `[0, 1]`: 0 at
 * {@link KNOWLEDGE_FLOOR} or below, 1 at {@link KNOWLEDGE_CEILING} or above.
 * This is the shape {@link solutionQuality} averages, so a grid of common words
 * scores high and a grid of exotica scores low, on a scale comparable between
 * grids of different sizes.
 */
export function knowledgeFraction(
  knowability: Knowability | undefined,
  word: string
): number {
  if (!knowability) return 0;
  const zipf = knowability.get(word) ?? KNOWLEDGE_PIVOT;
  const fraction = (zipf - KNOWLEDGE_FLOOR) / (KNOWLEDGE_CEILING - KNOWLEDGE_FLOOR);
  return fraction < 0 ? 0 : fraction > 1 ? 1 : fraction;
}
