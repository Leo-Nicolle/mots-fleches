import { DictionaryIndex } from "auto-fill";
import { Grid, Direction } from "grid";
import type { GridState } from "grid";

/**
 * The dictionary the machine fills from: the user's dictionary minus the words
 * it must never place by itself (`offensiveWords`). The full dictionary stays
 * for the "by hand" paths.
 *
 * A banned word the user has already written in full in the grid stays
 * allowed for that grid, so finishing still works around it: the machine never
 * adds such a word, but does not refuse the user's.
 */
export class AutoDictionary {
  private readonly words: string[];
  private readonly banned: Set<string>;
  /**
   * Which words the machine may place, beyond the banned ones. The knowability
   * floor lives here: `graded` drops the words no corpus has ever attested, so
   * the generator never *introduces* an unknown word — while the dictionary the
   * user edits with keeps them (the prover must still know they exist).
   */
  private readonly allow: (word: string) => boolean;
  private readonly base: DictionaryIndex;
  /** Last index built for a grid that spells banned words (rare: one entry). */
  private cached: { key: string; index: DictionaryIndex } | null = null;

  /**
   * @param words normalized and deduplicated dictionary words
   * @param banned normalized forms the machine must not place by itself
   * @param options.allow extra filter for the machine's own placement (e.g. a
   *   knowability floor); a word the user already wrote stays placeable for that
   *   grid, as with the banned list
   */
  constructor(words: string[], banned: Iterable<string>, options: { allow?: (word: string) => boolean } = {}) {
    this.words = words;
    this.banned = new Set(banned);
    this.allow = options.allow ?? (() => true);
    this.base = this.build(new Set());
  }

  /** The index for a grid, given the words it already spells in full. */
  forWords(spelled: Iterable<string>): DictionaryIndex {
    // A word the machine must not *introduce* — banned, or below the knowability
    // floor — is still usable where the user already wrote it.
    const allowed = [...new Set(spelled)]
      .filter((w) => this.banned.has(w) || !this.allow(w))
      .sort();
    if (!allowed.length) return this.base;
    const key = allowed.join(",");
    if (this.cached?.key !== key) {
      this.cached = { key, index: this.build(new Set(allowed)) };
    }
    return this.cached.index;
  }

  /** The index for a grid (a `Grid`, its state or its JSON). */
  forGrid(grid: Grid | GridState | string | null | undefined): DictionaryIndex {
    if (!grid) return this.base;
    const g = grid instanceof Grid ? grid : Grid.unserialize(grid as GridState);
    return this.forWords(spelledWords(g));
  }

  private build(allowed: Set<string>): DictionaryIndex {
    return new DictionaryIndex(
      this.words.filter((w) => (!this.banned.has(w) || allowed.has(w)) && (this.allow(w) || allowed.has(w)))
    );
  }
}

/** Words written in full in the grid (every letter cell of the slot filled). */
export function spelledWords(grid: Grid): Set<string> {
  const spelled = new Set<string>();
  (["horizontal", "vertical"] as Direction[]).forEach((direction) => {
    grid.getWords(direction).forEach((b) => {
      if (b.length < 2) return;
      if (b.cells.some(({ x, y }) => !grid.cells[y][x].text.length)) return;
      spelled.add(b.cells.map(({ x, y }) => grid.cells[y][x].text).join(""));
    });
  });
  return spelled;
}
