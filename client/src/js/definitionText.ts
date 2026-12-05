/**
 * Read and write one clue of a definition cell's text.
 * A cell holds at most two clues: the top paragraph and the bottom one,
 * separated by a blank line ("\n\n", see `isSplited` in the grid package).
 * Which arrow goes with which paragraph is `clueParagraphIndex`.
 */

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
 * Adds `addition` to paragraph `index`: replaces it when it is empty (or only
 * spaces), otherwise appends it on a new line.
 */
export function appendToParagraph(text: string, index: number, addition: string): string {
  const current = getParagraph(text, index);
  const next = current.trim() ? `${current}\n${addition}` : addition;
  return setParagraph(text, index, next);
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
