import { describe, it, expect } from 'vitest';
import {
  defaultStyles,
  cellWidth,
  cellAndBorderWidth,
  definitionSizeRange,
  hyphenateWord,
  layoutDefinitionCell,
  wrapParagraph,
} from 'grid';
import type { GridStyle } from 'grid';

// A fake measure: every character is half a font size wide.
const measure = (text: string, fontSize: number) => text.length * fontSize * 0.5;
// For wrapParagraph / hyphenateWord: fixed 10px per character.
const width = (text: string) => text.length * 10;

function withRange(min: number, max: number): GridStyle {
  return { ...defaultStyles, definition: { ...defaultStyles.definition, minSize: min, maxSize: max } };
}
const adaptive = withRange(0.6, 1.6);
const fixed = withRange(1, 1);
const C = cellWidth(defaultStyles);
const maxWidth = C - defaultStyles.grid.borderSize;

describe('hyphenateWord', () => {
  it('cuts a word into hyphenated pieces that each fit maxWidth', () => {
    const pieces = hyphenateWord('abstraction', width, 50);
    expect(pieces.length).toBeGreaterThan(1);
    pieces.slice(0, -1).forEach((p) => expect(p.endsWith('-')).toBe(true));
    pieces.forEach((p) => expect(width(p)).toBeLessThanOrEqual(50));
    expect(pieces.join('').replace(/-/g, '')).toBe('abstraction');
  });

  it('keeps at least one character per piece even on a very narrow width', () => {
    expect(hyphenateWord('ab', width, 5).join('').replace(/-/g, '')).toBe('ab');
  });
});

describe('wrapParagraph', () => {
  it('wraps at spaces when words fit, without adding hyphens', () => {
    const lines = wrapParagraph('hello world', width, 60);
    expect(lines).toEqual(['hello', 'world']);
  });

  it('leaves short text on one line', () => {
    expect(wrapParagraph('hi', width, 60)).toEqual(['hi']);
  });

  it('hyphenates a single word too wide to fit on its own line', () => {
    const lines = wrapParagraph('supercalifragilisticexpialidocious', width, 50);
    expect(lines.length).toBeGreaterThan(1);
    lines.slice(0, -1).forEach((l) => expect(l.endsWith('-')).toBe(true));
    expect(lines.join('').replace(/-/g, '')).toBe('supercalifragilisticexpialidocious');
  });
});

describe('definitionSizeRange', () => {
  it('falls back to size for styles made before the range existed', () => {
    const old = { ...defaultStyles, definition: { ...defaultStyles.definition, size: 0.8, minSize: undefined, maxSize: undefined } };
    expect(definitionSizeRange(old)).toEqual({ min: 0.8, max: 0.8 });
  });
  it('never returns a max below the min', () => {
    expect(definitionSizeRange(withRange(1.2, 0.8))).toEqual({ min: 1.2, max: 1.2 });
  });
});

describe('layoutDefinitionCell: fixed size (old styles)', () => {
  it('draws a short text with the old fixed layout', () => {
    const layout = layoutDefinitionCell('fleuve', fixed, measure);
    expect(layout.legacy).toBe(true);
    expect(layout.halves[0].fontSize).toBe(C / 4);
    // one line of C/4: free space is split above and below it
    expect(layout.halves[0].ys[0]).toBeCloseTo((C - C / 4) / 2);
    expect(layout.split).toBeNull();
  });

  it('keeps the old split positions and arrows', () => {
    const layout = layoutDefinitionCell('a\nb\n\nc', fixed, measure);
    expect(layout.legacy).toBe(true);
    expect(layout.split).toBeCloseTo((2 / 3) * C);
    expect(layout.rightYs).toEqual([1 / 3, 5 / 6]);
  });

  it('leaves the old layouts when the text needs more than 4 lines', () => {
    const layout = layoutDefinitionCell('a\nb\nc\nd\ne', fixed, measure);
    expect(layout.legacy).toBe(false);
    expect(layout.halves[0].lines).toHaveLength(5);
  });
});

describe('layoutDefinitionCell: adaptive size', () => {
  it('draws a short word at the largest size', () => {
    const layout = layoutDefinitionCell('or', adaptive, measure);
    expect(layout.legacy).toBe(false);
    expect(layout.halves[0].fontSize).toBeCloseTo(1.6 * C / 4);
    expect(layout.halves[0].lines).toEqual(['or']);
  });

  it('shrinks a long clue and wraps it so it fits the cell', () => {
    const text = 'qui se rapporte à la capitale de la france';
    const layout = layoutDefinitionCell(text, adaptive, measure);
    const half = layout.halves[0];
    expect(half.fontSize).toBeLessThan(1.6 * C / 4);
    expect(half.fontSize).toBeGreaterThanOrEqual(0.6 * C / 4);
    expect(half.lines.length).toBeGreaterThan(1);
    expect(half.lines.join(' ')).toBe(text);
    half.lines.forEach((l) => expect(measure(l, half.fontSize)).toBeLessThanOrEqual(maxWidth));
    expect(half.lines.length * half.lineHeight).toBeLessThanOrEqual(C);
    expect(layout.overflow).toBe(false);
  });

  it('gives a longer clue a smaller size than a shorter one', () => {
    const short = layoutDefinitionCell('fleuve', adaptive, measure).halves[0].fontSize;
    const long = layoutDefinitionCell('fleuve qui arrose paris', adaptive, measure).halves[0].fontSize;
    expect(long).toBeLessThan(short);
  });

  it('keeps the user line breaks', () => {
    const layout = layoutDefinitionCell('a\nb', adaptive, measure);
    expect(layout.halves[0].lines).toEqual(['a', 'b']);
  });

  it('does not add line breaks when wrapping is off: it shrinks instead', () => {
    const layout = layoutDefinitionCell('capitale de', adaptive, measure, { wrap: false });
    const half = layout.halves[0];
    expect(half.lines).toEqual(['capitale de']);
    expect(measure('capitale de', half.fontSize)).toBeLessThanOrEqual(maxWidth);
  });

  it('flags a text that does not fit even at the smallest size', () => {
    const text = Array(40).fill('mot').join(' ');
    const layout = layoutDefinitionCell(text, adaptive, measure);
    expect(layout.overflow).toBe(true);
    expect(layout.halves[0].fontSize).toBeCloseTo(0.6 * C / 4);
  });
});

describe('layoutDefinitionCell: split cells', () => {
  it('gives each clue its own size and moves the split towards the short one', () => {
    const layout = layoutDefinitionCell('or\n\nfleuve de paris', adaptive, measure);
    const [top, bottom] = layout.halves;
    expect(layout.split).not.toBeNull();
    expect(layout.split!).toBeLessThan(C / 2);
    expect(top.fontSize).toBeGreaterThan(bottom.fontSize);
    // every line sits in its half
    top.ys.forEach((y) => expect(y + top.fontSize).toBeLessThanOrEqual(layout.split!));
    bottom.ys.forEach((y) => expect(y).toBeGreaterThanOrEqual(layout.split!));
    bottom.ys.forEach((y) => expect(y + bottom.fontSize).toBeLessThanOrEqual(C));
  });

  it('puts the split near the middle for two similar clues', () => {
    const layout = layoutDefinitionCell('fleuve\n\nrivière', adaptive, measure);
    expect(Math.abs(layout.split! - C / 2)).toBeLessThan(C / 8);
  });

  it('keeps a long clue as large as it can rather than growing the short one', () => {
    const layout = layoutDefinitionCell('or\n\nfleuve qui arrose la ville de paris', adaptive, measure);
    const [top, bottom] = layout.halves;
    expect(top.fontSize).toBeGreaterThanOrEqual(bottom.fontSize);
    expect(layout.overflow).toBe(false);
  });

  it('puts each right arrow at the middle of its half', () => {
    const layout = layoutDefinitionCell('or\n\nfleuve qui arrose paris', adaptive, measure);
    const w = cellAndBorderWidth(adaptive);
    layout.halves.forEach((h, i) => expect(layout.rightYs[i] * w).toBeCloseTo((h.top + h.bottom) / 2));
  });

  it('gives most of the cell to the written clue while the other is empty', () => {
    const layout = layoutDefinitionCell('fleuve qui arrose paris\n\n', adaptive, measure);
    expect(layout.halves).toHaveLength(2);
    expect(layout.halves[1].lines).toEqual(['']);
    expect(layout.split!).toBeGreaterThan(C / 2);
    const alone = layoutDefinitionCell('fleuve qui arrose paris', adaptive, measure).halves[0].fontSize;
    expect(layout.halves[0].fontSize).toBeGreaterThan(alone * 0.7);
    expect(layout.overflow).toBe(false);
  });
});
