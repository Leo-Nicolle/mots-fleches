import { describe, it, expect } from 'vitest';
import { Grid, nullCell, isSplited, clueParagraphIndex, coherentDefinitionText, remapDefinitionText, hasTwoClues } from '../src/Grid';
import type { Cell } from '../src/types';

describe('Grid construction', () => {
  it('builds a rows x cols grid of fresh cells', () => {
    const g = new Grid(2, 3);
    expect(g.rows).toBe(2);
    expect(g.cols).toBe(3);
    expect(g.cells).toHaveLength(2);
    expect(g.cells[0]).toHaveLength(3);
    expect(g.cells[1]).toHaveLength(3);
    expect(g.cells[0][0]).toMatchObject({ x: 0, y: 0, definition: false, text: '' });
    expect(g.cells[1][2]).toMatchObject({ x: 2, y: 1 });
  });

  it('defaults id to a uuid, styleId to default', () => {
    const g = new Grid(1, 1);
    expect(g.id).toBeTruthy();
    expect(g.styleId).toBe('default');
    expect(g.comment).toBe('');
    expect(g.title).toBe('');
    expect(typeof g.created).toBe('number');
  });

  it('honours a provided id', () => {
    const g = new Grid(1, 1, 'my-id');
    expect(g.id).toBe('my-id');
  });
});

describe('Grid.newCell / nullCell', () => {
  it('newCell returns a fully initialized cell', () => {
    const c = Grid.newCell(1, 2);
    expect(c).toEqual({
      x: 1,
      y: 2,
      definition: false,
      highlighted: false,
      spaceV: false,
      spaceH: false,
      arrows: [],
      suggestion: '',
      text: '',
    });
  });

  it('nullCell sits outside the grid', () => {
    expect(nullCell.x).toBe(-1);
    expect(nullCell.y).toBe(-1);
  });
});

describe('isValid / isDefinition / getCell', () => {
  const g = new Grid(2, 2);

  it('validates in-bounds coordinates', () => {
    expect(g.isValid({ x: 0, y: 0 })).toBe(true);
    expect(g.isValid({ x: 1, y: 1 })).toBe(true);
    expect(g.isValid({ x: -1, y: 0 })).toBe(false);
    expect(g.isValid({ x: 0, y: 2 })).toBe(false);
    expect(g.isValid({ x: 2, y: 0 })).toBe(false);
  });

  it('isDefinition reflects the cell definition flag', () => {
    expect(g.isDefinition({ x: 0, y: 0 })).toBe(false);
    g.setDefinition({ x: 0, y: 0 }, true);
    expect(g.isDefinition({ x: 0, y: 0 })).toBe(true);
    expect(g.isDefinition({ x: 99, y: 99 })).toBe(false);
  });

  it('getCell returns the cell', () => {
    expect(g.getCell({ x: 1, y: 0 })).toBe(g.cells[0][1]);
  });
});

describe('resize / clear', () => {
  it('resize preserves overlapping cells and pads the rest', () => {
    const g = new Grid(2, 2);
    g.setText({ x: 0, y: 0 }, 'A');
    g.resize(3, 3);
    expect(g.rows).toBe(3);
    expect(g.cols).toBe(3);
    expect(g.cells).toHaveLength(3);
    expect(g.cells[0][0].text).toBe('A');
    expect(g.cells[2][2]).toMatchObject({ x: 2, y: 2 });
  });

  it('clear resets every cell', () => {
    const g = new Grid(2, 2);
    g.setText({ x: 0, y: 0 }, 'A');
    g.clear();
    expect(g.cells[0][0].text).toBe('');
    expect(g.cells[0][0].definition).toBe(false);
  });
});

describe('setDefinition / setText / setWord', () => {
  it('setDefinition true resets text and sets none arrows', () => {
    const g = new Grid(2, 2);
    g.setDefinition({ x: 0, y: 0 }, true);
    expect(g.cells[0][0].definition).toBe(true);
    expect(g.cells[0][0].arrows).toEqual(['none', 'none', 'none']);
  });

  it('setDefinition false clears arrows', () => {
    const g = new Grid(2, 2);
    g.setDefinition({ x: 0, y: 0 }, true);
    g.setDefinition({ x: 0, y: 0 }, false);
    expect(g.cells[0][0].definition).toBe(false);
    expect(g.cells[0][0].arrows).toEqual([]);
  });

  it('setText keeps only the last char for non-definition cells', () => {
    const g = new Grid(1, 1);
    g.setText({ x: 0, y: 0 }, 'ABC');
    expect(g.cells[0][0].text).toBe('C');
  });

  it('setText keeps the whole text for definition cells', () => {
    const g = new Grid(1, 1);
    g.setDefinition({ x: 0, y: 0 }, true);
    g.setText({ x: 0, y: 0 }, 'ABC');
    expect(g.cells[0][0].text).toBe('ABC');
  });

  it('setText normalizes an accidental triple newline into a single split', () => {
    const g = new Grid(1, 1);
    g.setDefinition({ x: 0, y: 0 }, true);
    g.setText({ x: 0, y: 0 }, 'a\n\n\nb');
    expect(g.cells[0][0].text).toBe('a\n\nb');
  });

  it('setText keeps only the last split when several gaps are typed', () => {
    const g = new Grid(1, 1);
    g.setDefinition({ x: 0, y: 0 }, true);
    g.setText({ x: 0, y: 0 }, 'a\n\nb\n\nc');
    expect(g.cells[0][0].text).toBe('a\nb\n\nc');
  });

  it('setText leaves an already-valid single split untouched', () => {
    const g = new Grid(1, 1);
    g.setDefinition({ x: 0, y: 0 }, true);
    g.setText({ x: 0, y: 0 }, 'a\n\nb');
    expect(g.cells[0][0].text).toBe('a\n\nb');
  });

  it('setWord writes one letter per cell horizontally and clears suggestions', () => {
    const g = new Grid(1, 3);
    g.suggest(['XXX'], [{ x: 0, y: 0 }], ['horizontal']);
    g.setWord('CAT', { x: 0, y: 0 }, 'horizontal');
    expect(g.cells[0][0].text).toBe('C');
    expect(g.cells[0][1].text).toBe('A');
    expect(g.cells[0][2].text).toBe('T');
    expect(g.cells[0][0].suggestion).toBe('');
  });

  it('setWord writes vertically', () => {
    const g = new Grid(3, 1);
    g.setWord('DOG', { x: 0, y: 0 }, 'vertical');
    expect(g.cells[0][0].text).toBe('D');
    expect(g.cells[1][0].text).toBe('O');
    expect(g.cells[2][0].text).toBe('G');
  });
});

describe('Grid.setWord — composed answers', () => {
  // `A LA BONNE FRANQUETTE` is how a composed answer reaches the grid: the fold
  // (`ALABONNEFRANQUETTE`) is the answer key, the spaces are word boundaries.
  // Hyphens are not boundaries (French convention): `À CONTRE-LUMIÈRE` arrives
  // as `A CONTRELUMIERE`, one wall only.
  const word = 'A LA BONNE FRANQUETTE';
  const letters = (g: Grid, direction: 'horizontal' | 'vertical', n: number) =>
    Array.from({ length: n }, (_, i) =>
      direction === 'horizontal' ? g.cells[0][i].text : g.cells[i][0].text
    ).join('');

  it('skips the space, writing one letter per cell', () => {
    const g = new Grid(1, 19);
    g.setWord(word, { x: 0, y: 0 }, 'horizontal');
    expect(letters(g, 'horizontal', 19)).toBe('ALABONNEFRANQUETTE');
  });

  it('draws a vertical wall after the letter before the space (horizontal word)', () => {
    const g = new Grid(1, 19);
    g.setWord(word, { x: 0, y: 0 }, 'horizontal');
    // walls after `A` (0), `LA` (2) and `BONNE` (7)
    expect(g.cells[0].map((c, i) => (c.spaceH ? i : -1)).filter((i) => i >= 0)).toEqual([0, 2, 7]);
    // and not a horizontal wall on the crossing axis
    expect(g.cells[0].some((c) => c.spaceV)).toBe(false);
  });

  it('draws a horizontal wall for a vertical composed word', () => {
    const g = new Grid(19, 1);
    g.setWord(word, { x: 0, y: 0 }, 'vertical');
    expect(letters(g, 'vertical', 19)).toBe('ALABONNEFRANQUETTE');
    expect(g.cells.map((row, i) => (row[0].spaceV ? i : -1)).filter((i) => i >= 0)).toEqual([0, 2, 7]);
    expect(g.cells.some((row) => row[0].spaceH)).toBe(false);
  });

  it('clears the walls of its own direction when a word is overwritten', () => {
    const g = new Grid(1, 19);
    g.setWord(word, { x: 0, y: 0 }, 'horizontal');
    g.setWord('ALABONNEFRANQUETTE', { x: 0, y: 0 }, 'horizontal');
    expect(g.cells[0].some((c) => c.spaceH)).toBe(false);
  });

  it("leaves the other direction's walls alone", () => {
    const g = new Grid(2, 3);
    g.setWord('AB C', { x: 0, y: 0 }, 'horizontal');
    // a vertical word crossing cell (0,0) owns that cell's vertical wall
    g.cells[0][0].spaceV = true;
    g.setWord('ABC', { x: 0, y: 0 }, 'horizontal');
    expect(g.cells[0][0].spaceV).toBe(true);
  });

  it('a composed word is still one word to getBounds/check', () => {
    const g = new Grid(1, 19);
    g.setWord(word, { x: 0, y: 0 }, 'horizontal');
    const bounds = g.getBounds({ x: 3, y: 0 }, 'horizontal');
    expect(bounds.length).toBe(19);
    expect(bounds.cells.map((c) => c.text).join('')).toBe('ALABONNEFRANQUETTE');
  });

  it('tolerates a leading or trailing space without writing a cell or a wall', () => {
    const g = new Grid(1, 3);
    g.setWord(' CAT ', { x: 0, y: 0 }, 'horizontal');
    expect(letters(g, 'horizontal', 3)).toBe('CAT');
    expect(g.cells[0].some((c) => c.spaceH)).toBe(false);
  });

  it('walls a compound written with a hyphen, like a space', () => {
    // The dictionary spells `WAGON-SALON`; `foldSpacing` turns the hyphen into
    // the same boundary a space is, so the grid must draw the wall.
    const g = new Grid(1, 10);
    g.setWord('WAGON SALON', { x: 0, y: 0 }, 'horizontal');
    expect(letters(g, 'horizontal', 10)).toBe('WAGONSALON');
    expect(g.cells[0].map((c, i) => (c.spaceH ? i : -1)).filter((i) => i >= 0)).toEqual([4]);
  });

  it('writes a word with no boundary solid', () => {
    const g = new Grid(1, 9);
    g.setWord('ARCENCIEL', { x: 0, y: 0 }, 'horizontal');
    expect(letters(g, 'horizontal', 9)).toBe('ARCENCIEL');
    expect(g.cells[0].some((c) => c.spaceH)).toBe(false);
  });
});

describe('arrows', () => {
  it('setArrow sets the arrow on the cell', () => {
    const g = new Grid(2, 2);
    g.setArrow({ x: 0, y: 0 }, 1, 'down');
    expect(g.cells[0][0].arrows[1]).toBe('down');
  });

  it('static setArrow initializes a null arrows array', () => {
    const cell = Grid.newCell(0, 0) as unknown as { arrows: unknown };
    cell.arrows = null;
    Grid.setArrow(cell as never, 1, 'down');
    expect(cell.arrows).toEqual(['none', 'down', 'none']);
  });

  it('setArrow ignores out-of-bounds coordinates', () => {
    const g = new Grid(2, 2);
    g.setArrow({ x: 99, y: 99 }, 0, 'right');
    expect(g.cells[0][0].arrows).toEqual([]);
  });
});

describe('directions and movement', () => {
  it('getDirVec maps horizontal/vertical', () => {
    expect(Grid.getDirVec('horizontal')).toMatchObject({ x: 1, y: 0 });
    expect(Grid.getDirVec('vertical')).toMatchObject({ x: 0, y: 1 });
  });

  it('perpendicular swaps direction', () => {
    expect(Grid.perpendicular('horizontal')).toBe('vertical');
    expect(Grid.perpendicular('vertical')).toBe('horizontal');
  });

  it('equal compares coordinates', () => {
    expect(Grid.equal({ x: 1, y: 2 }, { x: 1, y: 2 })).toBe(true);
    expect(Grid.equal({ x: 1, y: 2 }, { x: 2, y: 1 })).toBe(false);
  });

  it('increment/decrement move through cells and return nullCell out of bounds', () => {
    const g = new Grid(1, 2);
    expect(g.increment({ x: 0, y: 0 }, 'horizontal')).toBe(g.cells[0][1]);
    expect(g.increment({ x: 1, y: 0 }, 'horizontal')).toBe(nullCell);
    expect(g.decrement({ x: 1, y: 0 }, 'horizontal')).toBe(g.cells[0][0]);
    expect(g.decrement({ x: 0, y: 0 }, 'horizontal')).toBe(nullCell);
  });
});

describe('getBounds', () => {
  it('returns the full row for an open horizontal word', () => {
    const g = new Grid(1, 3);
    const bounds = g.getBounds({ x: 0, y: 0 }, 'horizontal');
    expect(bounds.length).toBe(3);
    expect(bounds.start).toMatchObject({ x: 0, y: 0 });
    expect(bounds.end).toMatchObject({ x: 2, y: 0 });
    expect(bounds.cells).toHaveLength(3);
  });

  it('returns empty bounds for a definition cell', () => {
    const g = new Grid(2, 2);
    g.setDefinition({ x: 0, y: 0 }, true);
    const bounds = g.getBounds({ x: 0, y: 0 }, 'horizontal');
    expect(bounds.length).toBe(0);
    expect(bounds.cells).toHaveLength(0);
  });

  it('splits a row at a definition cell', () => {
    const g = new Grid(1, 3);
    g.setDefinition({ x: 1, y: 0 }, true);
    const left = g.getBounds({ x: 0, y: 0 }, 'horizontal');
    const right = g.getBounds({ x: 2, y: 0 }, 'horizontal');
    expect(left.length).toBe(1);
    expect(right.length).toBe(1);
  });
});

describe('getWords', () => {
  it('enumerates horizontal and vertical words', () => {
    const g = new Grid(2, 2);
    expect(g.getWords('horizontal')).toHaveLength(2);
    expect(g.getWords('vertical')).toHaveLength(2);
  });
});

describe('serialize / unserialize', () => {
  it('round-trips through a JSON string', () => {
    const g = new Grid(2, 2, 'id-1');
    g.title = 'T';
    g.comment = 'C';
    g.setText({ x: 0, y: 0 }, 'A');
    const restored = Grid.unserialize(JSON.stringify(g.serialize()));
    expect(restored.id).toBe('id-1');
    expect(restored.title).toBe('T');
    expect(restored.comment).toBe('C');
    expect(restored.rows).toBe(2);
    expect(restored.cols).toBe(2);
    expect(restored.cells[0][0].text).toBe('A');
  });

  it('unserialize accepts a GridState object', () => {
    const g = new Grid(1, 1, 'id-2');
    const restored = Grid.unserialize(g.serialize());
    expect(restored.id).toBe('id-2');
  });

  it('recovers rows/cols from cells when they are corrupted', () => {
    const g = new Grid(2, 3);
    const state = g.serialize();
    const corrupted = { ...state, rows: 0, cols: 0 };
    const restored = Grid.unserialize(corrupted);
    expect(restored.rows).toBe(2);
    expect(restored.cols).toBe(3);
  });
});

describe('check', () => {
  it('flags an incomplete word', () => {
    const g = new Grid(1, 3);
    g.setText({ x: 0, y: 0 }, 'C');
    const validity = g.check(new Map());
    const problems = Object.values(validity.horizontal);
    expect(problems.map((p) => p.problem)).toContain('incomplete');
  });

  it('flags an unknown complete word', () => {
    const g = new Grid(1, 3);
    g.setWord('CAT', { x: 0, y: 0 }, 'horizontal');
    const validity = g.check(new Map());
    const problems = Object.values(validity.horizontal);
    expect(problems.map((p) => p.problem)).toContain('unknown');
  });
});

describe('isSplited', () => {
  it('detects a split definition cell', () => {
    const cell: Cell = Grid.newCell(0, 0);
    cell.text = 'a\n\nb';
    expect(isSplited(cell)).toBe(true);
    cell.text = 'a\nb';
    expect(isSplited(cell)).toBe(false);
  });
});

describe('clueParagraphIndex', () => {
  it('maps the top-right exit to the top paragraph and the bottom-right one to the bottom', () => {
    expect(clueParagraphIndex(['right', 'rightdown', 'none'], 0)).toBe(0);
    expect(clueParagraphIndex(['right', 'rightdown', 'none'], 1)).toBe(1);
  });

  it('puts the bottom exit in the bottom paragraph only when another clue comes first', () => {
    expect(clueParagraphIndex(['right', 'none', 'down'], 2)).toBe(1);
    expect(clueParagraphIndex(['none', 'none', 'down'], 2)).toBe(0);
    expect(clueParagraphIndex(['none', 'rightdown', 'down'], 2)).toBe(1);
    expect(clueParagraphIndex([], 2)).toBe(0);
  });

  it('gives a lone clue the top paragraph', () => {
    expect(clueParagraphIndex(['none', 'rightdown', 'none'], 1)).toBe(0);
  });
});

describe('coherentDefinitionText', () => {
  it('keeps the split of a two-clue cell while the bottom clue is empty', () => {
    expect(coherentDefinitionText('capitale', ['right', 'none', 'down'])).toBe('capitale\n\n');
    expect(coherentDefinitionText('capitale\n\n', ['right', 'none', 'down'])).toBe('capitale\n\n');
    expect(coherentDefinitionText('capitale\n\nfleuve', ['right', 'none', 'down'])).toBe('capitale\n\nfleuve');
  });

  it('adds no split to a one-clue cell', () => {
    expect(coherentDefinitionText('capitale', ['right', 'none', 'none'])).toBe('capitale');
    expect(hasTwoClues(['right', 'none', 'none'])).toBe(false);
  });

  it('fixes a whole grid with coherentDefinitions', () => {
    const g = new Grid(2, 2);
    g.setDefinition({ x: 0, y: 0 }, true);
    g.cells[0][0].arrows = ['right', 'none', 'down'];
    g.cells[0][0].text = 'capitale';
    expect(g.coherentDefinitions()).toBe(1);
    expect(g.cells[0][0].text).toBe('capitale\n\n');
    expect(g.coherentDefinitions()).toBe(0);
  });

  it('is applied by Grid.setText', () => {
    const g = new Grid(2, 2);
    g.setDefinition({ x: 0, y: 0 }, true);
    g.cells[0][0].arrows = ['right', 'none', 'down'];
    g.setText({ x: 0, y: 0 }, 'capitale');
    expect(g.cells[0][0].text).toBe('capitale\n\n');
  });
});

describe('remapDefinitionText', () => {
  const set = (on: number[]): Cell['arrows'] =>
    [0, 1, 2].map((i) => (on.includes(i) ? (i === 2 ? 'down' : 'right') : 'none')) as Cell['arrows'];
  const subsets = [[], [0], [1], [2], [0, 1], [0, 2], [1, 2], [0, 1, 2]];
  /** text of each clue, by arrow index (clues sharing a paragraph share a text) */
  function textOf(on: number[]) {
    const arrows = set(on);
    const paragraphs = ['', ''];
    const byArrow: Record<number, string> = {};
    for (const i of on) {
      const p = clueParagraphIndex(arrows, i);
      paragraphs[p] = paragraphs[p] || `clue${i}`;
      byArrow[i] = paragraphs[p];
    }
    const text = hasTwoClues(arrows) ? `${paragraphs[0]}\n\n${paragraphs[1]}` : paragraphs[0];
    return { arrows, text, byArrow };
  }

  for (const before of subsets) {
    for (const after of subsets) {
      // only one exit changes at a time
      const changed = [0, 1, 2].filter((i) => before.includes(i) !== after.includes(i));
      if (changed.length !== 1) continue;
      it(`keeps each surviving clue's text: [${before}] -> [${after}]`, () => {
        const b = textOf(before);
        const a = set(after);
        const res = remapDefinitionText(b.text, b.arrows, a);
        const paragraphs = res.split('\n\n');
        expect(paragraphs.length).toBe(hasTwoClues(a) ? 2 : 1);
        if (after.length === 3 || before.length === 3) {
          // two clues share a paragraph: checked one by one below
          return;
        }
        for (const i of after) {
          const p = clueParagraphIndex(a, i);
          const expected = before.includes(i) ? b.byArrow[i] : '';
          expect(paragraphs[p]).toBe(expected);
        }
        // the removed clue's own text is gone (unless another clue shares it)
        for (const i of before.filter((i) => !after.includes(i))) {
          if (!after.some((j) => before.includes(j) && b.byArrow[j] === b.byArrow[i])) {
            expect(res).not.toContain(b.byArrow[i]);
          }
        }
      });
    }
  }

  it('never loses or duplicates text with three clues in two paragraphs', () => {
    const three: Cell['arrows'] = ['right', 'rightdown', 'down'];
    // adding a third clue: it shares the bottom paragraph
    expect(remapDefinitionText('a\n\nb', ['right', 'none', 'down'], three)).toBe('a\n\nb');
    expect(remapDefinitionText('a\n\nb', ['right', 'rightdown', 'none'], three)).toBe('a\n\nb');
    // [1, 2] -> [0, 1, 2]: arrow 1 moves down next to arrow 2, both texts stay
    expect(remapDefinitionText('a\n\nb', ['none', 'rightdown', 'down'], three)).toBe('\n\na\nb');
    // removing one of three: the shared bottom text goes to one clue only
    expect(remapDefinitionText('a\n\nb', three, ['none', 'rightdown', 'down'])).toBe('b\n\n');
    expect(remapDefinitionText('a\n\nb', three, ['right', 'none', 'down'])).toBe('a\n\nb');
    expect(remapDefinitionText('a\n\nb', three, ['right', 'rightdown', 'none'])).toBe('a\n\nb');
  });

  it('keeps the text when an arrow only changes type on the same exit', () => {
    expect(remapDefinitionText('capitale\n\nfleuve', ['right', 'none', 'down'], ['right', 'none', 'downright']))
      .toBe('capitale\n\nfleuve');
    expect(remapDefinitionText('capitale', ['right', 'none', 'none'], ['rightdown', 'none', 'none'])).toBe('capitale');
  });

  it('gives text written before any arrow to the first clue', () => {
    expect(remapDefinitionText('capitale', ['none', 'none', 'none'], ['right', 'none', 'none'])).toBe('capitale');
  });

  it('gives a prepared second paragraph to the new second clue', () => {
    expect(remapDefinitionText('capitale\n\nfleuve', ['right', 'none', 'none'], ['right', 'none', 'down']))
      .toBe('capitale\n\nfleuve');
  });

  it('is applied by Grid.setArrow', () => {
    const g = new Grid(2, 2);
    g.setDefinition({ x: 0, y: 0 }, true);
    g.setArrow({ x: 0, y: 0 }, 0, 'right');
    g.setText({ x: 0, y: 0 }, 'capitale');
    g.setArrow({ x: 0, y: 0 }, 2, 'down');
    expect(g.cells[0][0].text).toBe('capitale\n\n');
    g.setText({ x: 0, y: 0 }, 'capitale\n\nfleuve');
    g.setArrow({ x: 0, y: 0 }, 0, 'none');
    expect(g.cells[0][0].text).toBe('fleuve');
  });
});

describe('check: definition text', () => {
  // D A B
  // C . .
  // E . .   words: AB (row 0), CE (col 0), the rest is not checked here
  function cornerGrid(arrows: Cell['arrows'], text: string) {
    const g = new Grid(3, 3);
    g.setDefinition({ x: 0, y: 0 }, true);
    g.setWord('AB', { x: 1, y: 0 }, 'horizontal');
    g.setWord('CE', { x: 0, y: 1 }, 'vertical');
    g.cells[0][0].arrows = arrows;
    g.cells[0][0].text = text;
    return g.check(new Map([['AB', 1], ['CE', 1]]));
  }

  it('accepts a single bottom clue written in the only paragraph', () => {
    const v = cornerGrid(['none', 'none', 'down'], 'fleuve');
    expect(Object.values(v.vertical).map((p) => p.problem)).not.toContain('nodef');
  });

  it('flags the bottom clue of a two-clue cell when the bottom paragraph is missing', () => {
    const v = cornerGrid(['right', 'none', 'down'], 'capitale');
    expect(Object.values(v.vertical).map((p) => p.problem)).toContain('nodef');
    expect(Object.values(v.horizontal).map((p) => p.problem)).not.toContain('nodef');
    const ok = cornerGrid(['right', 'none', 'down'], 'capitale\n\nfleuve');
    expect(Object.values(ok.vertical).map((p) => p.problem)).not.toContain('nodef');
  });
});
