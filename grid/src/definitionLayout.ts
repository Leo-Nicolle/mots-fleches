import { GridStyle } from "./types";
import { cellAndBorderWidth, cellWidth, getOffsetY, splitLayout, getLineCaseIndex } from "./utils";
import { rightArrowYs } from "./types";

/**
 * Layout of the text of a definition cell: which font size each clue gets,
 * where its lines break, where they are drawn and where the split goes.
 *
 * The stored text only holds the line breaks the user typed: the breaks
 * needed to fit the cell are added here, at render time, for the font size
 * picked. Each clue (half of a split cell) gets the largest size in
 * [minSize, maxSize] (see definitionSizeRange) that fits its half, and the
 * split line moves so both halves fit as well as they can.
 *
 * Styles made before adaptive sizes have minSize = maxSize = size: as long as
 * their text fits the old fixed layouts (at most 4 lines, see lineCases) they
 * are drawn exactly as before ("legacy" layout, with the style's lineSpacings).
 */

/** Distance between two lines, in font sizes, for adaptive layouts. */
export const DEFINITION_LINE_HEIGHT = 1.1;
/** em distance between the top of a CSS content box and the hanging baseline */
export const HANGING_OFFSET = 0.12;
/** The split line never goes closer than this to the top or bottom of the cell (ratio). */
const SPLIT_MIN = 0.2;
/** Steps tried for the split position, as a fraction of the cell height. */
const SPLIT_STEP = 1 / 24;
/** Empty room kept above and below the text of each half, as a fraction of the cell height. */
const HALF_PADDING = 0.03;
/** Empty room kept on each side of the text in adaptive layouts, as a fraction of the cell width. */
const SIDE_PADDING = 0.04;

/** Width of `text` at `fontSize` px, in the same unit as the cell size. */
export type MeasureText = (text: string, fontSize: number) => number;

export type DefinitionHalfLayout = {
  /** paragraph of the cell text: 0 = top clue, 1 = bottom clue */
  index: number;
  /** the lines drawn, user breaks and wraps included */
  lines: string[];
  /** y of each line (SVG hanging baseline), from the top of the cell */
  ys: number[];
  fontSize: number;
  /** distance between two consecutive lines */
  lineHeight: number;
  /** extent of the half, from the top of the cell */
  top: number;
  bottom: number;
  /** top of the first line box (where an input field puts its first line) */
  boxTop: number;
  /** the text doesn't fit, even at the smallest size */
  overflow: boolean;
};

export type DefinitionCellLayout = {
  halves: DefinitionHalfLayout[];
  /** y of the split line from the top of the cell, or null for a single clue */
  split: number | null;
  /** y of the right arrows, as ratios of cellAndBorderWidth (-1: no arrow) */
  rightYs: number[];
  /** room on each side of the lines: they are at most cellWidth - 2 × inset wide */
  inset: number;
  /** drawn with the old fixed layouts */
  legacy: boolean;
  overflow: boolean;
};

export type DefinitionLayoutOptions = {
  /** add line breaks so lines fit the cell width (default true) */
  wrap?: boolean;
};

/**
 * Font size range of the definitions, in the unit of `definition.size`
 * (1 = a quarter of the cell height). Styles made before the range existed
 * use their `size` for both ends.
 */
export function definitionSizeRange(style: GridStyle): { min: number; max: number } {
  const { size, minSize, maxSize } = style.definition;
  const min = minSize ?? maxSize ?? size;
  const max = Math.max(min, maxSize ?? minSize ?? size);
  return { min, max };
}

/**
 * Breaks a single word that doesn't fit on its own line into hyphenated
 * chunks ("chunk-", "chunk-", ..., "rest"), each fitting within maxWidth.
 */
export function hyphenateWord(word: string, width: (text: string) => number, maxWidth: number): string[] {
  const pieces: string[] = [];
  let current = "";
  for (const char of word) {
    const candidate = current + char + "-";
    if (current && width(candidate) > maxWidth) {
      pieces.push(`${current}-`);
      current = char;
    } else {
      current += char;
    }
  }
  pieces.push(current);
  return pieces;
}

/**
 * Greedily wraps a single paragraph (no forced breaks) so each resulting
 * line fits within maxWidth. A word too wide to fit on a line by itself is
 * cut with a hyphen instead of overflowing.
 */
export function wrapParagraph(paragraph: string, width: (text: string) => number, maxWidth: number): string[] {
  if (!paragraph) return [paragraph];
  const words = paragraph.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && width(candidate) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) lines.push(current);
    if (width(word) <= maxWidth) {
      current = word;
    } else {
      const pieces = hyphenateWord(word, width, maxWidth);
      lines.push(...pieces.slice(0, -1));
      current = pieces[pieces.length - 1];
    }
  }
  lines.push(current);
  return lines;
}

/** Lines of one clue at a font size: the user's breaks, plus wraps when asked. */
function clueLines(clue: string, fontSize: number, measure: MeasureText, maxWidth: number, wrap: boolean): string[] {
  const hard = clue.split("\n");
  if (!wrap) return hard;
  const width = (t: string) => measure(t, fontSize);
  return hard.flatMap((p) => wrapParagraph(p, width, maxWidth));
}

type Fit = { lines: string[]; fontSize: number; overflow: boolean };

/**
 * Largest font size in [fMin, fMax] at which `clue` fits a box of
 * maxWidth × height. A size only fits when no word has to be hyphenated:
 * hyphens are kept for the smallest size.
 */
function fitClue(
  clue: string,
  height: number,
  fMin: number,
  fMax: number,
  measure: MeasureText,
  maxWidth: number,
  wrap: boolean
): Fit {
  const words = clue.split(/[\n ]/).filter(Boolean);
  const hard = clue.split("\n");
  const fits = (f: number): string[] | null => {
    // a word (or, without wrapping, a line) wider than the cell: too big
    const units = wrap ? words : hard;
    if (units.some((w) => measure(w, f) > maxWidth)) return null;
    const lines = clueLines(clue, f, measure, maxWidth, wrap);
    return lines.length * f * DEFINITION_LINE_HEIGHT <= height ? lines : null;
  };
  const atMax = fits(fMax);
  if (atMax) return { lines: atMax, fontSize: fMax, overflow: false };
  const atMin = fits(fMin);
  if (!atMin) {
    return { lines: clueLines(clue, fMin, measure, maxWidth, wrap), fontSize: fMin, overflow: true };
  }
  let lo = fMin;
  let hi = fMax;
  let best = atMin;
  for (let i = 0; i < 14 && hi - lo > 0.01; i++) {
    const mid = (lo + hi) / 2;
    const lines = fits(mid);
    if (lines) {
      lo = mid;
      best = lines;
    } else {
      hi = mid;
    }
  }
  // round down to a tenth of a unit, when that still is in the range
  const rounded = Math.floor(lo * 10) / 10;
  if (rounded >= fMin) {
    const lines = fits(rounded);
    if (lines) return { lines, fontSize: rounded, overflow: false };
  }
  return { lines: best, fontSize: lo, overflow: false };
}

/** Places the lines of a clue, centred in its half. */
function placeHalf(index: number, fit: Fit, top: number, bottom: number): DefinitionHalfLayout {
  const lineHeight = fit.fontSize * DEFINITION_LINE_HEIGHT;
  const block = fit.lines.length * lineHeight;
  const boxTop = top + Math.max(0, (bottom - top - block) / 2);
  const glyph = (lineHeight - fit.fontSize) / 2 + fit.fontSize * HANGING_OFFSET;
  return {
    index,
    lines: fit.lines,
    ys: fit.lines.map((_, i) => boxTop + i * lineHeight + glyph),
    fontSize: fit.fontSize,
    lineHeight,
    top,
    bottom,
    boxTop,
    overflow: fit.overflow,
  };
}

/** The old fixed layouts (lineCases), for styles with a single size. */
function legacyLayout(clues: string[][], style: GridStyle): DefinitionCellLayout {
  const C = cellWidth(style);
  const b = style.grid.borderSize;
  const splited = clues.length === 2;
  const text = clues.map((c) => c.join("\n")).join("\n\n");
  const all = clues.flat();
  const ln = all.length;
  const fourth = C / 4;
  const fontSize = fourth * style.definition.size;
  const freeSpace = Math.max(0, C - +splited * b - ln * fourth) / (ln + 1);
  const oys = getOffsetY(text, style.definition.lineSpacings);
  const layout = splitLayout(text);
  const split = layout ? layout.split * C : null;
  const step = fourth + freeSpace;
  let first = 0;
  const halves = clues.map((lines, index) => {
    const top = index === 1 && split !== null ? split : 0;
    const bottom = index === 0 && split !== null ? split : C;
    const ys = lines.map((_, k) => {
      const i = first + k;
      return (oys[i] || 0) + freeSpace * (i + 1) + i * fourth + +(splited && index === 1) * b;
    });
    first += lines.length;
    const lineY = ys[0] ?? top;
    const pad = Math.max(0, lineY - top - (step - fontSize) / 2 - fontSize * HANGING_OFFSET);
    return { index, lines, ys, fontSize, lineHeight: step, top, bottom, boxTop: top + pad, overflow: false };
  });
  return {
    halves,
    split,
    rightYs: layout ? layout.rightYs : rightArrowYs[getLineCaseIndex(text)],
    inset: b / 2,
    legacy: true,
    overflow: false,
  };
}

/** Whether lines split as `clues` have a layout in the old fixed tables. */
function hasLegacyLayout(clues: string[][]): boolean {
  const total = clues.reduce((n, c) => n + c.length, 0);
  if (total > 4) return false;
  return clues.length === 1 || splitLayout(clues.map((c) => c.join("\n")).join("\n\n")) !== null;
}

/**
 * Lays out the text of a definition cell (see the top of this file).
 * @param text normalized definition text (at most one "\n\n" split)
 * @param measure width of a text at a font size, in grid units
 */
export function layoutDefinitionCell(
  text: string,
  style: GridStyle,
  measure: MeasureText,
  options: DefinitionLayoutOptions = {}
): DefinitionCellLayout {
  const wrap = options.wrap ?? true;
  const C = cellWidth(style);
  const b = style.grid.borderSize;
  // the grid lines are drawn over the cell edges: keep the text inside them
  const maxWidth = C - b;
  const unit = C / 4;
  const range = definitionSizeRange(style);
  const fMin = range.min * unit;
  const fMax = range.max * unit;
  const parts = (text || "").split("\n\n");
  const clues = parts.length > 1 ? [parts[0], parts.slice(1).join("\n")] : [parts[0]];

  if (range.min === range.max) {
    const lines = clues.map((c) => clueLines(c, fMin, measure, maxWidth, wrap));
    if (hasLegacyLayout(lines)) return legacyLayout(lines, style);
  }
  return adaptiveLayout(clues, style, measure, wrap, fMin, fMax);
}

/** Per-clue font sizes and a free split position (see the top of this file). */
function adaptiveLayout(
  clues: string[],
  style: GridStyle,
  measure: MeasureText,
  wrap: boolean,
  fMin: number,
  fMax: number
): DefinitionCellLayout {
  const C = cellWidth(style);
  const b = style.grid.borderSize;
  // big letters must not touch the grid lines
  const inset = b / 2 + SIDE_PADDING * C;
  const maxWidth = C - 2 * inset;
  const pad = HALF_PADDING * C;
  const w = cellAndBorderWidth(style);
  if (clues.length === 1) {
    const fit = fitClue(clues[0], C - 2 * pad, fMin, fMax, measure, maxWidth, wrap);
    const half = placeHalf(0, fit, 0, C);
    return { halves: [half], split: null, rightYs: [C / 2 / w, -1], inset, legacy: false, overflow: fit.overflow };
  }

  // Split cell: try every split position, keep the one where the smaller of
  // the two sizes is the largest, then the largest sum, then the most even
  // empty room between the two halves.
  type Candidate = { split: number; top: Fit; bottom: Fit; score: number[] };
  const fit = (clue: string, height: number): Fit =>
    clue.trim()
      ? fitClue(clue, height, fMin, fMax, measure, maxWidth, wrap)
      : { lines: clue.split("\n"), fontSize: fMin, overflow: clue.split("\n").length * fMin * DEFINITION_LINE_HEIGHT > height };
  let best: Candidate | null = null;
  const steps = Math.round((1 - 2 * SPLIT_MIN) / SPLIT_STEP);
  for (let k = 0; k <= steps; k++) {
    const split = (SPLIT_MIN + k * SPLIT_STEP) * C;
    const topH = split - b / 2 - 2 * pad;
    const bottomH = C - split - b / 2 - 2 * pad;
    const top = fit(clues[0], topH);
    const bottom = fit(clues[1], bottomH);
    const used = (f: Fit) => f.lines.length * f.fontSize * DEFINITION_LINE_HEIGHT;
    // an empty clue (a split waiting for its text) only keeps room for one
    // line at the smallest size: it doesn't count in the sizes to maximise
    const written = [top, bottom].filter((_, i) => clues[i].trim());
    const sizes = written.length ? written.map((f) => f.fontSize) : [0];
    const score = [
      -(+top.overflow + +bottom.overflow),
      Math.min(...sizes),
      sizes.reduce((x, y) => x + y, 0),
      -Math.abs(topH - used(top) - (bottomH - used(bottom))),
    ];
    if (!best || better(score, best.score)) best = { split, top, bottom, score };
  }
  const { split, top, bottom } = best!;
  const halves = [placeHalf(0, top, 0, split - b / 2), placeHalf(1, bottom, split + b / 2, C)];
  return {
    halves,
    split,
    rightYs: halves.map((h) => (h.top + h.bottom) / 2 / w),
    inset,
    legacy: false,
    overflow: top.overflow || bottom.overflow,
  };
}

/** Lexicographic comparison, with a small tolerance (sizes are floats). */
function better(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i++) {
    if (Math.abs(a[i] - b[i]) > 1e-6) return a[i] > b[i];
  }
  return false;
}
