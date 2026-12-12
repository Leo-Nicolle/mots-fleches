import { StringBS } from "./string-bs";
import { buildSpacedForms, normalizeWord } from "./normalize";

export const ACode = "A".charCodeAt(0);
export const ZCode = "Z".charCodeAt(0);


/**
 * Dico is a sigleton class that contains the dictionnary
 * It is used to search for words in the grid
 */
export class Dico {
  /**
   * The list of words in the dictionnary
   */
  public words: string[] = [];
  /**
   * The map of words in the dictionnary
   */
  public wordsMap: Map<string, number> = new Map();

  public sorted: number[];
  public definitions: string[] = [];
  public stringBS: StringBS;
  /**
   * Composed answers (`À LA BONNE FRANQUETTE`) by folded key → their spaced form
   * (`A LA BONNE FRANQUETTE`). The fold drops those spaces, so the grid would
   * otherwise write the answer solid; `spaced` gives the placement paths the
   * form that draws the word wall. See `buildSpacedForms`.
   */
  public spacedForms: Map<string, string> = new Map();
  /**
   * Knowability grade per word, aligned with `words` (one byte each, 0 =
   * unattested), decoded from the zip's `freq.bin`. `null` when the locale has
   * no asset (older zips, or a locale never scored) — callers then get
   * `undefined` from {@link zipfOf} and must treat every word as equal.
   * See `scripts/build-frequency.mjs` and `.agents/notes/word-knowability.md`.
   */
  public grades: Float32Array | null = null;
  /** Zipf per graded byte: `freq.bin` stores `round(zipf · 32)` capped at 255. */
  private static readonly GRADE_SCALE = 32;

  constructor() {
    this.words = [];
    this.sorted = [];
    this.stringBS = new StringBS(this.words, this.sorted);
    this.wordsMap = new Map();
    this.spacedForms = new Map();
  }

  /**
   * Load the dictionnary from the files in the dictionnary folder
   * And in the user's dictionary
   *
   * @param frequencies the zip's `freq.bin` grades, one per `rawWords` entry in
   *   the same order (`dico.txt` order). Entries past its length (the user's own
   *   words, appended after the zip's) keep no grade. Optional: without it every
   *   word is equally (un)known.
   */
  load(rawWords: string[], bannedWords: string[], frequencies?: Uint8Array | null) {
    const bannedMap = new Set(bannedWords);
    this.words = [];
    this.wordsMap = new Map();
    const graded = frequencies && frequencies.length ? frequencies : null;
    const grades = graded ? new Float32Array(rawWords.length).fill(NaN) : null;
    // The word list arrives faithful (`dico.txt`: accents, composed-word
    // spaces); only the key is folded.
    this.spacedForms = buildSpacedForms(rawWords);
    rawWords
      .map(normalizeWord)
      // .sort((a, b) => Math.abs(b.length - 10) - Math.abs(a.length - 10))
      .forEach((word, rawIndex) => {
        if (this.wordsMap.has(word) || bannedMap.has(word)) return;
        const dicoIndex = this.words.length;
        this.wordsMap.set(word, dicoIndex);
        this.words.push(word);
        // A user word past the asset's last index stays NaN ("not scored"), so
        // it is never mistaken for an unattested one.
        if (grades && rawIndex < graded!.length) {
          const grade = graded![rawIndex];
          grades[dicoIndex] = grade > 0 ? grade / Dico.GRADE_SCALE : 0;
        }
      });

    this.grades = grades;
    this.sorted = new Array(this.words.length)
      .fill(0)
      .map((e, i) => i)
      .sort((a, b) => {
        const d = this.words[a].length - this.words[b].length;
        if (d !== 0) return d;
        return this.words[a].localeCompare(this.words[b]);
      });
    this.stringBS = new StringBS(this.words, this.sorted);
  }

  /**
   * How likely a person is to know `word`, in zipf units (log10 occurrences per
   * million + 3): ~3 is "rare but real", ≥4 "common", <2 "obscure", 0
   * "unattested in every corpus we scored". `undefined` when the locale has no
   * `freq.bin` or the word is not in the dictionary (e.g. a user word).
   *
   * Accepts a folded word (the dictionary's own form, as `dico.words` holds it)
   * and folds anything else first.
   */
  zipfOf(word: string): number | undefined {
    if (!this.grades) return undefined;
    let index = this.wordsMap.get(word);
    if (index === undefined) index = this.wordsMap.get(normalizeWord(word));
    if (index === undefined) return undefined;
    const grade = this.grades[index];
    return Number.isNaN(grade) ? undefined : grade;
  }

  /**
   * Zipf of the dictionary word at `index` in {@link words} (0-based, the same
   * index `sorted` and `wordsMap` use). The cheap form for hot loops over many
   * words: no fold, no hash lookup.
   */
  zipfAt(index: number): number | undefined {
    if (!this.grades) return undefined;
    const grade = this.grades[index];
    return grade === undefined || Number.isNaN(grade) ? undefined : grade;
  }

  /** The whole grade table as `folded word -> zipf`, for the solver libraries. */
  knowabilityMap(): Map<string, number> {
    const map = new Map<string, number>();
    if (!this.grades) return map;
    for (let i = 0; i < this.words.length; i++) {
      const grade = this.grades[i];
      if (!Number.isNaN(grade)) map.set(this.words[i], grade);
    }
    return map;
  }


  findLengthInterval(length: number) {
    const start = this.stringBS.byLengthStart(length, 0, this.words.length - 1);
    const end = this.stringBS.byLengthEnd(length, start, this.words.length - 1);
    return [start, end];
  }

  findInterval(query: string) {
    const startL = this.stringBS.byLengthStart(
      query.length,
      0,
      this.words.length - 1
    );
    const endL = this.stringBS.byLengthEnd(
      query.length,
      startL,
      this.words.length - 1
    );

    let stack = [[startL, endL]];
    let newStack: number[][] = [];
    for (let i = 0; i < query.length; i++) {
      newStack = [];
      while (stack.length) {
        const [start, end] = stack.pop()!;
        const code = query.charCodeAt(i);
        if (query.charAt(i) === "*") {
          for (let j = 0; j < 26; j++) {
            const newStart = this.stringBS.findStartIdx(
              ACode + j,
              i,
              start,
              end
            );
            const newEnd = this.stringBS.findEndIdx(
              ACode + j,
              i,
              newStart,
              end
            );
            if (newStart > newEnd) continue;
            newStack.push([newStart, newEnd]);
          }
          continue;
        }
        const newStart = this.stringBS.findStartIdx(code, i, start, end);
        const newEnd = this.stringBS.findEndIdx(code, i, newStart, end);
        if (newStart > newEnd) continue;
        newStack.push([newStart, newEnd]);
      }
      stack = newStack;
    }

    return newStack;
  }

  queryBinary(query: string) {
    const intervals = this.findInterval(query);
    return intervals.reduce((acc, [start, end]) => {
      if (start > end) return acc;
      if (start === end) {
        acc.push(start);
        return acc;
      } else {
        acc.push(
          ...new Array(end - start + 1).fill(0).map((_, i) => start + i)
        );
      }
      return acc;
    }, [] as number[]);
  }

  /**
   * Get the list of words in the dictionnary
   * @returns All the words in the dictionnary
   */
  getWords() {
    return this.words;
  }

  /**
   * The form to hand to `Grid.setWord` for a dictionary word: the folded word,
   * with the spaces of a composed answer kept so the grid draws a word wall
   * between the parts.
   *
   * @param word a folded dictionary word (`ALABONNEFRANQUETTE`)
   * @returns the spaced form (`A LA BONNE FRANQUETTE`), or the word unchanged
   *   when it is not composed
   */
  spaced(word: string): string {
    return this.spacedForms.get(normalizeWord(word)) ?? word;
  }

}

export const dico = new Dico();
