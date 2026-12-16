/**
 * "Build around the theme": the worker side of theme packing.
 *
 * The user picks words from a theme vocabulary; we top the selection up (or
 * slice it) to what the grid can hold, then `themeConstruct` (auto-fill) packs
 * the words, builds the Definition pattern around them and proves the rest can
 * be filled. See `.agents/notes/theme-pack.md`.
 */
import { themeConstruct } from "auto-fill";
import type { DictionaryIndex, Placement, ThemePlacement } from "auto-fill";
import {
  buildPriority,
  embedQuery,
  rankCandidates,
  wordSimilarity,
  normalizeWord,
  type KnowledgeOptions,
  type ThemeVectors,
} from "./theme";
import { lengthBands, maxThemeLength } from "./length-bands";

export { lengthBands, maxThemeLength } from "./length-bands";
export type { LengthBand, LengthBandKey } from "./length-bands";

export interface VocabularyWord {
  word: string;
  relevance: number;
}

/**
 * Two words are near-duplicates when one is an inflection or a close
 * derivative of the other (CUISINE / CUISINES / CUISINIERE, MER / MERS): a
 * grid showing both wastes a theme slot. Heuristic: a shared prefix of at
 * least max(4, shorter length − 1); for words of ≤ 3 letters, only the plural.
 */
export function isNearDuplicate(a: string, b: string): boolean {
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  let p = 0;
  while (p < s.length && s[p] === l[p]) p++;
  if (s.length <= 3) return p === s.length && l.length - s.length <= 1;
  return p >= Math.max(4, s.length - 1);
}

/** Keep the first of each group of near-duplicates, preserving order. */
export function dedupeNear<T>(items: T[], word: (item: T) => string, kept: string[] = []): T[] {
  const seen = [...kept];
  const out: T[] = [];
  for (const item of items) {
    const w = word(item);
    if (seen.some((k) => isNearDuplicate(k, w))) continue;
    seen.push(w);
    out.push(item);
  }
  return out;
}

const isLetters = (w: string) => /^[A-Z]+$/.test(w);

function inDictionary(dict: DictionaryIndex, word: string): boolean {
  const bits = dict.getMatchingWords(word.length, word);
  return !!bits && !bits.isEmpty();
}

/**
 * How close a pick must be to a seed to steer the search. In fr-fr, the words
 * listed for AMOUR score 0.4-0.65 against it and at most 0.32 against INDUSTRIE;
 * 0.35 is about the 1000th closest word of a seed.
 */
const STEER_SIMILARITY = 0.35;

/**
 * The query of the "Mots proches" list: the seeds, counted twice so they keep
 * steering, and the picks, which broaden the search. The query is embedded as
 * one averaged vector, so picks left from a replaced seed would outvote the new
 * one: only the picks close to a current seed count. Without a usable seed
 * the picks are all there is to go by, and they all count.
 */
export function vocabularyQuery(vectors: ThemeVectors | null, seeds: string[], picks: string[]): string {
  const seedVectors = vectors ? seeds.map((s) => embedQuery(vectors, s)).filter((v) => v !== null) : [];
  const steering = seedVectors.length
    ? picks.filter((pick) => {
        const p = embedQuery(vectors!, pick);
        return !!p && seedVectors.some((v) => v!.reduce((dot, x, d) => dot + x * p[d], 0) >= STEER_SIMILARITY);
      })
    : picks;
  return [...seeds, ...seeds, ...steering].join(" ");
}

/** How deep to look into the theme ranking: long theme words are rare near the top. */
const VOCAB_DEPTH = 4000;

/**
 * The theme's vocabulary for a `rows × cols` grid: dictionary words, ranked by
 * similarity to the theme, that fit the grid, without near-duplicates.
 *
 * With `perBand`, up to that many words of each {@link lengthBands} band (each
 * band ranked by relevance), so the long words are not crowded out by the
 * short ones; otherwise the top `n` overall.
 */
export function themeVocabulary(
  dict: DictionaryIndex | null,
  vectors: ThemeVectors | null,
  theme: string,
  rows: number,
  cols: number,
  n = 40,
  perBand = 0
): VocabularyWord[] {
  if (!dict || !vectors) return [];
  const query = embedQuery(vectors, theme);
  if (!query) return [];
  const maxLen = maxThemeLength(rows, cols);
  const depth = perBand ? VOCAB_DEPTH : Math.max(400, n * 10);
  const ranked = dedupeNear(
    rankCandidates(vectors, query, depth).filter(
      ({ word }) => word.length >= 3 && word.length <= maxLen && isLetters(word) && inDictionary(dict, word)
    ),
    (r) => r.word
  );
  if (!perBand) return ranked.slice(0, n);
  return lengthBands(rows, cols).flatMap((band) =>
    ranked.filter(({ word }) => word.length >= band.min && word.length <= band.max).slice(0, perBand)
  );
}

/**
 * How many theme words to hand the packer for a grid. Packing saturates at
 * ~45 % of the cells holding theme letters; past this size, more words only
 * cost time (`auto-fill/bench/THEME-PACK-RESULTS.md`).
 */
export function poolSize(rows: number, cols: number): number {
  return Math.min(32, Math.max(12, Math.round((rows * cols) / 8)));
}

/**
 * The words handed to the packer, in priority order: the user's picks first
 * (they are placed first), then the best vocabulary words that are not
 * near-duplicates of anything already in, up to {@link poolSize}.
 */
export function buildPool(picks: string[], vocabulary: VocabularyWord[], rows: number, cols: number): string[] {
  const size = poolSize(rows, cols);
  const maxLen = maxThemeLength(rows, cols);
  const pool: string[] = [];
  for (const raw of picks) {
    const w = normalizeWord(raw);
    if (w.length < 2 || w.length > maxLen || !isLetters(w) || pool.includes(w)) continue;
    pool.push(w);
  }
  const topUp = dedupeNear(vocabulary, (v) => v.word, pool).map((v) => v.word);
  return [...pool, ...topUp].slice(0, size);
}

export interface ConstructThemeRequest {
  rows: number;
  cols: number;
  theme: string;
  /** Words the user picked, in their order (highest priority first). */
  picks: string[];
  /** Vary to get another grid for the same picks. */
  seed?: number;
  budgetMs?: number;
  /** Time spent building alternative grids to keep the best one. Default 1000 ms. */
  qualityMs?: number;
}

export interface ConstructThemeResult {
  status: "solved" | "unsolved";
  rows: number;
  cols: number;
  /** `true` = Definition cell, row-major `[y][x]`. */
  definitions: boolean[][];
  /** Theme words placed, with their position. */
  themeWords: ThemePlacement[];
  /** The user's picks that made it into the grid, and those that did not. */
  picksPlaced: string[];
  picksDropped: string[];
  /** A complete fill of the other words (proof that the grid can be finished). */
  fill: Placement[];
  ms: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pack the picks (topped up from the theme), shape the grid, prove it fillable.
 *
 * @param known the knowability term for the fill (see `theme.ts`'s
 *   `KnowledgeOptions`): the last line of defence for this path, since the theme
 *   words are the user's own picks and only the filler's words are the engine's.
 */
/** Least embedding similarity for a form to stand for a theme word. */
const RELATED_MIN = 0.5;

export function constructTheme(
  dict: DictionaryIndex | null,
  vectors: ThemeVectors | null,
  req: ConstructThemeRequest,
  known: KnowledgeOptions = {}
): ConstructThemeResult {
  const t0 = performance.now();
  const { rows, cols } = req;
  const empty: ConstructThemeResult = {
    status: "unsolved",
    rows,
    cols,
    definitions: [],
    themeWords: [],
    picksPlaced: [],
    picksDropped: req.picks.map(normalizeWord),
    fill: [],
    ms: 0,
  };
  if (!dict) return empty;

  const vocabulary = themeVocabulary(dict, vectors, req.theme, rows, cols, 60);
  const pool = buildPool(req.picks, vocabulary, rows, cols);
  const priority = buildPriority(vectors, req.theme, 300);
  const res = themeConstruct(dict, rows, cols, pool, {
    rng: mulberry32(req.seed ?? 1),
    budgetMs: req.budgetMs ?? 3000,
    // Build a few grids and keep the best by grid quality (fewer short words,
    // more crossings, more theme letters): see auto-fill/bench/GRID-QUALITY.md.
    qualityMs: req.qualityMs ?? 1000,
    priority,
    knowability: known.knowability,
    knowabilityWeight: known.knowabilityWeight,
    // A theme word may be placed as another form of it (PIRATES for PIRATE)
    // only when the two mean the same: a shared prefix alone also gives
    // RHUM → RHUME, PORT → PORTE (similarity ~0.3 vs ~0.7 for plurals).
    related: (form, word) => !!vectors && wordSimilarity(vectors, form, word) >= RELATED_MIN,
  });
  const ms = performance.now() - t0;
  if (res.status !== "solved" || !res.cells) return { ...empty, ms };

  // A pick placed as an inflection (PIRATES for PIRATE) still counts as placed.
  const placed = new Set(res.placed.map((p) => p.source ?? p.word));
  const picks = req.picks.map(normalizeWord);
  return {
    status: "solved",
    rows,
    cols,
    definitions: res.cells.map((row) => row.map((c) => c.definition)),
    themeWords: res.placed,
    picksPlaced: picks.filter((w) => placed.has(w)),
    picksDropped: picks.filter((w) => !placed.has(w)),
    fill: res.fill,
    ms,
  };
}
