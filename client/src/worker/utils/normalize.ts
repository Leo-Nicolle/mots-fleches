/**
 * Dictionary-word helpers.
 *
 * Kept out of `utils/theme.ts` on purpose: that module imports the solver, and
 * the main thread (`WorkerController.addWords`) needs the same normalisation
 * without dragging `auto-fill` into the app bundle. `utils/theme.ts` re-exports
 * {@link normalizeWord} so the workers keep their existing import.
 */

/**
 * The fold: the canonical dictionary form of a word, i.e. the match key the
 * grid uses.
 *
 * Grid cells hold bare letters and players type without diacritics, so the
 * *key* strips accents, apostrophes, hyphens and the spaces of composed
 * answers (`À CONTRE-LUMIÈRE` → `ACONTRELUMIERE`). The faithful spelling is
 * kept next to the key (`definitions.txt`, `spacedForms` below) — only the key
 * is folded. Matches `fold` in `scripts/build-definitions.mjs` and
 * `normalizeDictWord` in `scripts/build-embeddings.mjs`. Every worker folds the
 * word list with it before building its `DictionaryIndex`, so anything that
 * adds words at runtime must produce the same form or it would never match a
 * pattern.
 */
export function normalizeWord(w: string): string {
  return w
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ ?'?-?/g, "")
    .toUpperCase();
}

/**
 * The clue text as the checker reads it.
 *
 * A definition cell holds its clue **as drawn**: the cell's layout breaks a word
 * that does not fit with a hyphen (`CRITIQUE-\nRONT`, see `hyphenateWord` in
 * `js/definitionLayout.ts`) and wraps the rest with newlines, so the text on
 * screen is not the text a head word can be looked up in. Undoing the hyphen
 * break and collapsing every whitespace run gives the clue back
 * (`CRITIQUERONT`). It is also the one form the check step compares a worker
 * answer with: the raw text differs on every line break, so a wrapped clue would
 * never match the slot it was asked about.
 */
export function normalizeClue(text: string): string {
  return text
    .replace(/-\s*\n\s*/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The same letters as {@link normalizeWord}, but the **word boundaries** of a
 * compound answer are kept (`À LA BONNE FRANQUETTE` → `A LA BONNE FRANQUETTE`,
 * `WAGON-SALON` → `WAGON SALON`, `ARC-EN-CIEL` → `ARC EN CIEL`).
 *
 * A space **and a hyphen** are word boundaries, and the grid draws both as the
 * same thicker wall (`Grid.setWord`): a hyphen is how a compound is written
 * (`wagon-salon`, `arc-en-ciel`), so a suggestion shown as `WAGON-SALON` must
 * not land in the grid as a solid `WAGONSALON`. An apostrophe is not a boundary
 * — it marks an elision inside one word — so `L'ENVERS` and `AUJOURD'HUI` stay
 * solid.
 *
 * A boundary in the result is a wall, not a letter: it consumes no cell, and the
 * wall goes on the cell just before it.
 */
export function foldSpacing(w: string): string {
  return w
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    // Any whitespace is a word boundary; the dictionary uses plain spaces but
    // a glued source line (`A\nB`) means the same thing.
    .replace(/\s+/g, " ")
    // A separator run becomes a single boundary when it contains a space or a
    // hyphen; an apostrophe alone (`L'ENVERS`) leaves no wall.
    .replace(/ ?'?-?/g, (separator) => (/[ -]/.test(separator) ? " " : ""))
    .toUpperCase()
    .replace(/ {2,}/g, " ")
    .trim();
}

/**
 * The folded keys of the dictionary words that have a **word boundary** — a
 * space (`À LA BONNE FRANQUETTE`) or a hyphen (`WAGON-SALON`) — mapped to their
 * walled form (`A LA BONNE FRANQUETTE`, `WAGON SALON`).
 *
 * ~6 400 entries (716 with a space, 5 682 with a hyphen), so this map is built
 * on load rather than shipped. The first spelling of a key wins: two composed
 * spellings of the same letters (`À PIC` and `À-PIC`) fold to the same key, and
 * both now yield the same wall.
 *
 * @param rawWords the dictionary word list, in its faithful form (`dico.txt`)
 * @returns folded key → spaced form (see {@link foldSpacing})
 */
export function buildSpacedForms(rawWords: readonly string[]): Map<string, string> {
  const forms = new Map<string, string>();
  // Cheap pre-filter: only a word written with a space or a hyphen can have a
  // wall (716 + 5 682 entries in fr-fr), so the 454 000 others never see NFD.
  const boundary = /[ -]/;
  for (const raw of rawWords) {
    if (!boundary.test(raw)) continue;
    const key = normalizeWord(raw);
    // `Grid.setWord` writes one character per cell, so only a word made of
    // plain `A`-`Z` letters can take a wall. The dictionary still holds a few
    // dirty entries (`B.A.BA`, `HO!HO!`) and ligatures (`CLIN D'ŒIL`): they keep
    // their (punctual) spelling and no wall.
    if (!/^[A-Z]+$/.test(key) || forms.has(key)) continue;
    forms.set(key, foldSpacing(raw));
  }
  return forms;
}

/**
 * A spelling that differs from its fold: it carries a diacritic or one of the
 * separators the fold drops. This is a cheap character test, deliberately
 * applied to the *raw* word so the ~427 000 plain words never go through NFD.
 */
const SPELLED = /[\u00c0-\u024f\u1e00-\u1eff'\u2019 -]/;

/**
 * The faithful spelling to **show** for a dictionary word, by folded key
 * (`ETE` → `ÉTÉ`, `ALABONNEFRANQUETTE` → `À LA BONNE FRANQUETTE`,
 * `ARCENCIEL` → `ARC-EN-CIEL`). Rendering only: the grid still matches the fold,
 * so this is what suggestion lists display next to a slot's bare letters.
 *
 * Only words that are *spelled* differently enter the map; a word that is its
 * own fold needs no entry. When several spelled variants fold alike
 * (`ABÎME`/`ABÎMÉ`, 614 keys) the word is left out rather than guessed, and so
 * are one- and two-letter answers, whose folds pair words the language
 * distinguishes (`a`/`à`, `ou`/`où`, `ne`/`né`).
 *
 * @param rawWords the dictionary word list, in its faithful form (`dico.txt`)
 * @returns folded key → faithful spelling; absent keys display as they are
 */
export function buildDisplayForms(rawWords: readonly string[]): Map<string, string> {
  const display = new Map<string, string>();
  const ambiguous = new Set<string>();
  for (const raw of rawWords) {
    if (!SPELLED.test(raw)) continue;
    const word = raw.trim();
    const key = normalizeWord(word);
    if (key.length <= 2 || ambiguous.has(key)) continue;
    const seen = display.get(key);
    if (seen === undefined) display.set(key, word);
    else if (seen !== word) {
      display.delete(key);
      ambiguous.add(key);
    }
  }
  return display;
}

/**
 * True when a normalised word can actually fill a slot: two letters or more,
 * `A`-`Z` only (a composed answer's spaces are not part of the key).
 */
function isPlayable(normalized: string): boolean {
  if (normalized.length < 2) return false;
  for (let i = 0; i < normalized.length; i++) {
    const c = normalized.charCodeAt(i);
    if (c < 65 || c > 90) return false;
  }
  return true;
}

/**
 * Normalise `added` and keep only the words the dictionary does not already
 * have, in the order given.
 *
 * "Already has" is compared on the **normalised** form, because that is what
 * every worker indexes: a user word stored as `séx` and a dictionary entry
 * `SEX` are the same word to the solver, and adding both would only make the
 * index bigger. Unplayable entries (shorter than two letters, or not
 * `A`-`Z` once normalised) are dropped rather than indexed and never matched.
 *
 * @param existing - the current word list, in any form.
 * @param added - the words to add, in any form.
 * @returns the normalised words that are actually new (empty when all known).
 */
export function mergeWords(
  existing: readonly string[],
  added: readonly string[]
): string[] {
  const known = new Set(existing.map(normalizeWord));
  const merged: string[] = [];
  for (const word of added) {
    const normalized = normalizeWord(word);
    if (!isPlayable(normalized)) continue;
    if (known.has(normalized)) continue;
    known.add(normalized);
    merged.push(normalized);
  }
  return merged;
}
