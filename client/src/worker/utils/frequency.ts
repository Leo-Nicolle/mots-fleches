/**
 * Decode the locale **knowability** asset (`freq.bin`, inside
 * `client/public/{locale}.zip`).
 *
 * The asset answers "how likely is a person to know this word?" with one graded
 * byte per `dico.txt` spelling, **in `dico.txt` order**, so it lines up with the
 * words the worker already receives. Built by `scripts/build-frequency.mjs`; the
 * measurements behind it are in `.agents/notes/word-knowability.md`.
 *
 * Binary format (little-endian):
 *   magic "MFFQ" (4 bytes) + version u8 = 1
 *   count   u32                    number of grades (= number of spellings)
 *   grades  count × u8             round(zipf · 32) capped at 255, 0 = unattested
 */
import type { Knowability } from "auto-fill";
import { normalizeWord } from "./normalize";

const MAGIC = "MFFQ";
const VERSION = 1;
const HEADER = MAGIC.length + 1 + 4;

/** Zipf per graded byte; see `GRADE_SCALE` in `scripts/build-frequency.mjs`. */
export const GRADE_SCALE = 32;

/**
 * Decode a `freq.bin` buffer. Returns `null` when the buffer is not a valid
 * asset (the caller then treats every word as equally known, which is exactly
 * the pre-asset behaviour).
 */
export function decodeFreq(buffer: ArrayBuffer | Uint8Array | undefined | null): Uint8Array | null {
  if (!buffer) return null;
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length < HEADER) return null;
  if (String.fromCharCode(...bytes.subarray(0, MAGIC.length)) !== MAGIC) return null;
  if (bytes[MAGIC.length] !== VERSION) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(MAGIC.length + 1, true);
  if (bytes.length < HEADER + count) return null;
  return bytes.subarray(HEADER, HEADER + count);
}

/** Zipf of one graded byte: `undefined` if the word was not scored. */
export function zipfOfGrade(grade: number | undefined): number | undefined {
  if (grade === undefined) return undefined;
  return grade > 0 ? grade / GRADE_SCALE : 0;
}

/**
 * How much the generation paths let knowability bend a word's freedom score
 * (`auto-fill`'s `knowabilityWeight`): 0.5 moved placed words from the rare tail
 * to the known core in the measurements of `.agents/notes/word-knowability.md`.
 * One constant, so a product decision stays visible in one place.
 */
export const KNOWLEDGE_WEIGHT = 0.5;

/**
 * Zipf per raw `dico.txt` spelling, in order, as a `Float32Array` parallel to
 * the spellings the zip lists (`NaN` past the asset's last grade, so a user word
 * appended after it stays "not scored" rather than "unattested").
 *
 * This is the whole decode step: no string is built here, so a worker can align
 * these grades with the dictionary it already holds (see
 * {@link KnowabilityTable.from}) instead of re-folding 440 k words.
 */
export function gradePerSpelling(
  spellings: string[],
  frequencies: Uint8Array | null
): Float32Array | null {
  if (!frequencies || frequencies.length === 0) return null;
  const count = Math.min(spellings.length, frequencies.length);
  const grades = new Float32Array(spellings.length).fill(NaN);
  for (let i = 0; i < count; i++) {
    const grade = frequencies[i];
    grades[i] = grade > 0 ? grade / GRADE_SCALE : 0;
  }
  return grades;
}

/**
 * A `Knowability` (auto-fill) over an already-folded dictionary: the words the
 * solvers will ask about, and their zipf, index for index.
 *
 * A sorted index plus a binary search rather than a `Map`: 440 k entries as a
 * Map cost ~39 MB of heap in the theme worker, this costs ~2 MB. The lookup is
 * O(log n) instead of O(1), which is invisible next to the search it feeds.
 *
 * The words are *borrowed*, not copied: pass the array the worker already holds.
 */
export class KnowabilityTable implements Knowability {
  /** Indexes into {@link words}, sorted by word. */
  private readonly order: Int32Array;
  private readonly words: readonly string[];
  private readonly grades: Float32Array;

  private constructor(words: readonly string[], grades: Float32Array) {
    this.words = words;
    this.grades = grades;
    const order = new Int32Array(words.length);
    for (let i = 0; i < words.length; i++) order[i] = i;
    // Int32Array.sort takes a comparator like any array.
    order.sort((a, b) => (words[a] < words[b] ? -1 : words[a] > words[b] ? 1 : a - b));
    this.order = order;
  }

  /**
   * @param words the folded dictionary words, in the solver's own order
   * @param grades their zipf, index for index (`NaN` = not scored)
   */
  static from(words: readonly string[], grades: Float32Array | null): KnowabilityTable | null {
    if (!grades || !words.length) return null;
    return new KnowabilityTable(words, grades);
  }

  /** Zipf of `word` (folded or not), or `undefined` when it was never scored. */
  get(word: string): number | undefined {
    // `normalizeWord` allocates nothing when the word is already folded.
    const key = normalizeWord(word);
    const { order, words, grades } = this;
    let low = 0;
    let high = order.length - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      const index = order[mid];
      const probe = words[index];
      if (probe === key) {
        const grade = grades[index];
        return Number.isNaN(grade) ? undefined : grade;
      }
      if (probe < key) low = mid + 1;
      else high = mid - 1;
    }
    return undefined;
  }
}

/**
 * The knowability floor the machine places under: a word is admitted unless the
 * asset positively says it is unattested (zipf 0). Unscored words (a user's own
 * additions, a locale without an asset) pass — the floor removes the *unknown*,
 * never the *unmeasured*.
 *
 * This is the only floor the measurements support: a floor at 2.5 starves the
 * search, and a word like `PALERON` (a cut of beef, zipf 2.1) is a fair crossword
 * answer. See `.agents/notes/word-knowability.md`.
 */
export function admitsWord(zipf: number | undefined): boolean {
  return zipf === undefined || zipf > 0;
}

/**
 * A comparator-friendly key: the zipf of a word, or `NEUTRAL_ZIPF` when the word
 * has no grade (a user word, or a locale without an asset). Neutral sits above
 * "unattested" but below the common core, so an unscored word is never punished
 * for being unknown to the corpora.
 */
export const NEUTRAL_ZIPF = 3;

/** Sort key for "most likely known first", then a stable alphabetical tiebreak. */
export function byKnowability(
  a: { word: string; zipf: number | undefined },
  b: { word: string; zipf: number | undefined }
): number {
  const za = a.zipf ?? NEUTRAL_ZIPF;
  const zb = b.zipf ?? NEUTRAL_ZIPF;
  if (za !== zb) return zb - za;
  return a.word.localeCompare(b.word);
}
