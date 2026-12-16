/**
 * Read and write one clue of a definition cell's text.
 * A cell holds at most two clues: the top paragraph and the bottom one,
 * separated by a blank line ("\n\n", see `isSplited` in the grid package).
 * Which arrow goes with which paragraph is `clueParagraphIndex`.
 */

import { normalizeClue } from "../worker/utils/normalize";

export const SPLIT = "\n\n";

/** The text of paragraph `index` (0 = top, 1 = bottom); "" when missing. */
export function getParagraph(text: string, index: number): string {
  const paragraphs = (text || "").split(SPLIT);
  if (index === 0) return paragraphs[0] ?? "";
  // normalizeDefinitionText keeps one split; tolerate more by joining the rest.
  return paragraphs.slice(1).join("\n");
}

/**
 * Returns `text` with paragraph `index` replaced by `value`.
 * Writing the bottom paragraph creates the split; the split then stays, even
 * when the bottom clue is emptied: whether a cell is split follows its arrows
 * (see coherentDefinitionText / remapDefinitionText in the grid package), not
 * whether the bottom clue has text yet. A blank line inside `value` can't be
 * stored (it would be read as a split), so it is collapsed to one line break.
 */
export function setParagraph(text: string, index: number, value: string): string {
  const clean = value.replace(/\n{2,}/g, "\n");
  const split = index === 1 || (text || "").includes(SPLIT);
  const top = index === 0 ? clean : getParagraph(text, 0);
  const bottom = index === 0 ? getParagraph(text, 1) : clean;
  return split ? `${top}${SPLIT}${bottom}` : top;
}

/**
 * What a clue field should show: the stored paragraph, or the field's own
 * draft when it only differs by trailing line breaks. A top clue ending with
 * a line break can't be stored ("top\n" + split reads as "\n\n\n", which is
 * collapsed), so without this an Enter typed at the end of the top clue
 * would vanish before the next character is typed.
 */
export function displayParagraph(stored: string, draft: string | undefined): string {
  if (draft !== undefined && draft !== stored && draft.replace(/\n+$/, "") === stored) return draft;
  return stored;
}

/** Write `expected` with the casing of the clue word it replaces. */
function matchCase(value: string, like: string): string {
  if (like === like.toLowerCase()) return value.toLowerCase();
  const rest = like.slice(1);
  if (like[0] === like[0].toUpperCase() && rest === rest.toLowerCase()) {
    return value[0].toUpperCase() + value.slice(1).toLowerCase();
  }
  return value;
}

/**
 * Replace the clue's head word with its agreed form, keeping everything else as
 * written: `saisit vite` + `saisit` → `SAISIR` gives `saisir vite`.
 *
 * The cell stores the clue **as drawn**, so a word ends at a line break and the
 * head word can itself be split across one (`sai-\nsit`): tokens are compared
 * through `normalizeClue`, which undoes the layout's hyphen break, and without
 * their punctuation. Only the first match is rewritten. `head` can be several
 * words (`A CAT` → `CATS`), replaced together.
 */
export function replaceHeadWord(paragraph: string, head: string, expected: string): string {
  const bare = (token: string) => normalizeClue(token).toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}']+$/gu, "");
  const wanted = head.split(/\s+/).map(bare).filter(Boolean);
  if (!wanted.length) return paragraph;
  const tokens = [...paragraph.matchAll(/(?:-\s*\n\s*|\S)+/g)];
  const at = tokens.findIndex((_, i) => wanted.every((word, k) => tokens[i + k] && bare(tokens[i + k][0]) === word));
  if (at < 0) return paragraph;
  const last = tokens[at + wanted.length - 1];
  const from = tokens[at].index!;
  const to = last.index! + last[0].length;
  const text = paragraph.slice(from, to);
  const lead = text.match(/^[^\p{L}\p{N}]*/u)?.[0] ?? "";
  const trail = text.match(/[^\p{L}\p{N}]*$/u)?.[0] ?? "";
  const fixed = matchCase(expected, text.slice(lead.length, text.length - trail.length));
  return `${paragraph.slice(0, from)}${lead}${fixed}${trail}${paragraph.slice(to)}`;
}
