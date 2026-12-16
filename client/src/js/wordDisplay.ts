/**
 * The faithful spelling to show for a word, on the main thread.
 *
 * A grid answer is a **fold** (bare letters: `ETE`, `ACONTRELUMIERE`), but the
 * dictionary knows how the word is really written (`ÉTÉ`, `À CONTRE-LUMIÈRE`).
 * Suggestion lists show the faithful spelling while the slot keeps the fold —
 * the same `folded → spelled` map the definitions worker uses, without shipping
 * it or folding the word list again in every component.
 *
 * Kept out of `worker/index.ts` on purpose: presentational components must not
 * pull in the `WorkerController` singleton (it creates Web Workers at import
 * time). The controller registers the map once per locale load
 * (`setDisplayForms`), and components read it (`displayWord`).
 */
import { normalizeWord } from "../worker/utils/normalize";

let forms: Map<string, string> = new Map();

/**
 * Install the display map for the loaded locale.
 * @param next folded key → faithful spelling (see `buildDisplayForms`)
 */
export function setDisplayForms(next: Map<string, string>) {
  forms = next;
}

/**
 * The faithful spelling of `word`, or `word` itself when the dictionary has
 * nothing better (unknown word, ambiguous fold, or one/two-letter answer).
 *
 * Accepts a folded word (what the workers return) or a user-typed one; the
 * lookup is done on the fold, so `w`, `éTé` and `ETE` all find `ÉTÉ`.
 */
export function displayWord(word: string): string {
  return forms.get(normalizeWord(word)) ?? word;
}
