import { ArrowDir, Bounds, Cell, Direction, GridState, GridValidity, ProblemBound, Vec } from "./types";
import Vector from "vector2js";
import { v4 as uuid } from "uuid";

/**
 * Null cell
 * Used to represent a cell that is not in the grid
 */
export const nullCell: Cell = {
  x: -1,
  y: -1,
  definition: false,
  highlighted: false,
  spaceH: false,
  spaceV: false,
  suggestion: '',
  arrows: [],
  text: ''
};
/**
 * Checks that a definition cell is splited or not
 * @param cell cell to check 
 * @returns wether the cell is splited or not
 */
export function isSplited(cell: Cell) {
  return cell.text.includes("\n\n");
}

/** whether an arrow is set (calls for a clue) */
function isActive(arrow: ArrowDir | undefined) {
  return !!arrow && arrow !== 'none';
}

/**
 * Which paragraph of a definition cell's text (paragraphs are separated by
 * "\n\n", see isSplited) holds the clue of the arrow at `arrowIndex`.
 * Arrows are indexed like arrowPositions: 0 is the (top) right exit, 1 the
 * bottom-right exit (only drawn on a split cell), 2 the bottom exit.
 * The first set arrow (in that order) has the top paragraph, the others the
 * bottom one; a cell with a single clue only uses the top paragraph.
 * @param arrows the cell's arrows
 * @param arrowIndex index of the arrow in `arrows`
 */
export function clueParagraphIndex(arrows: ArrowDir[], arrowIndex: number): 0 | 1 {
  const first = [0, 1, 2].find((i) => isActive(arrows[i]));
  return first === undefined || arrowIndex <= first ? 0 : 1;
}

/** Whether the cell's arrows call for two clues (top and bottom paragraphs). */
export function hasTwoClues(arrows: ArrowDir[]): boolean {
  return [0, 1, 2].filter((i) => isActive(arrows[i])).length >= 2;
}

/**
 * The text a definition cell must hold: normalized, and split (with the
 * "\n\n" right after the top clue) whenever the cell has two clues, even
 * while the bottom clue is still empty ("top\n\n").
 * A cell with one clue keeps the split only if its text already has one
 * (it is how a second right-hand exit is made available).
 */
export function coherentDefinitionText(text: string, arrows: ArrowDir[]): string {
  const normalized = normalizeDefinitionText(text);
  if (hasTwoClues(arrows) && !normalized.includes("\n\n")) return `${normalized}\n\n`;
  return normalized;
}

/**
 * The text of a definition cell after its arrows change from `before` to
 * `after`: every clue keeps its own text (also when it moves between the top
 * and bottom paragraphs), the text of a removed arrow is erased, and a new
 * arrow starts empty, or takes text that belonged to no clue (e.g. text
 * written before the arrows). Changing an arrow's type on the same exit
 * (straight / bent) keeps its text.
 */
export function remapDefinitionText(text: string, before: ArrowDir[], after: ArrowDir[]): string {
  const paragraphs = (text || '').split("\n\n");
  const old = [paragraphs[0] ?? '', paragraphs.slice(1).join("\n")];
  const hadSplit = paragraphs.length > 1;
  const oldClues = [0, 1, 2].filter((i) => isActive(before[i]));
  const used = new Set(oldClues.map((i) => clueParagraphIndex(before, i)));
  // paragraphs no clue owned, in order
  const free = [0, 1].filter((p) => !used.has(p as 0 | 1) && (p === 0 || hadSplit)).map((p) => old[p]);
  // surviving clues first, so a new clue never takes a paragraph from one
  const newClues = [0, 1, 2].filter((i) => isActive(after[i]))
    .sort((a, b) => +!isActive(before[a]) - +!isActive(before[b]));
  const out = ['', ''];
  const filled = [false, false];
  // an old paragraph goes to one place only (two clues could share it)
  const taken = new Set<number>();
  for (const i of newClues) {
    const p = clueParagraphIndex(after, i);
    let t = '';
    if (isActive(before[i])) {
      const q = clueParagraphIndex(before, i);
      if (!taken.has(q)) { taken.add(q); t = old[q]; }
    } else if (!filled[p]) {
      t = free.shift() ?? '';
    }
    // two clues in one paragraph (a cell with three arrows): keep both texts
    out[p] = filled[p] && out[p] && t ? `${out[p]}\n${t}` : (out[p] || t);
    filled[p] = true;
  }
  // text no clue owns any more stays in the free paragraphs
  const rest = free.filter((t) => t);
  if (!filled[0] && rest.length) { out[0] = rest.shift()!; filled[0] = true; }
  if (!filled[1] && rest.length) { out[1] = rest.join("\n"); filled[1] = true; }
  const res = filled[1] ? `${out[0]}\n\n${out[1]}` : out[0];
  return coherentDefinitionText(res, after);
}

/**
 * Normalizes a definition cell's raw text so the single-split invariant
 * always holds: collapses runs of 3+ consecutive newlines (accidental
 * double-Enter) down to a single split marker "\n\n", and if more than one
 * "\n\n" gap remains, keeps only the last one as the real split and
 * demotes every earlier one to a plain "\n".
 * @param text raw definition text
 * @returns normalized text with at most one split
 */
export function normalizeDefinitionText(text: string): string {
  const collapsed = text.replace(/\n{3,}/g, "\n\n");
  const segments = collapsed.split("\n\n");
  if (segments.length <= 2) return collapsed;
  const last = segments[segments.length - 1];
  const rest = segments.slice(0, -1).join("\n");
  return `${rest}\n\n${last}`;
}

/**
 * Grid class
 * Represents a grid
 * has many helper functions to manipulate the grid
 */
export class Grid {
  /**
   * nuber of rows within the grid
   */
  public rows: number;
  /**
   * number of columns within the grid
   */
  public cols: number;
  /**
   * Comment of the grid
   */
  public comment: string;
  /**
   * Title of the grid
   */
  public title: string;
  /**
   * Cells of the grid
   */
  public cells: Cell[][];
  /**
   * Id of the grid(db)
   */
  public id: string;
  /**
   * Date of creation(db)
   */
  public created: number;
  /**
   * Id of the style(db)
   * @see GridStyle
   * Might be removed soon with books
   */
  public styleId: string;
  /**
   * Whether the editor flagged the grid as blocked (no word fits a slot).
   */
  public blocked: boolean;

  /**
   * Grid constructor
   * @param rows Number of rows
   * @param cols Number of columns
   * @param id id of the grid
   */
  constructor(rows: number, cols: number, id?: string) {
    this.cols = cols;
    this.rows = rows;
    this.comment = '';
    this.title = '';
    this.styleId = 'default';
    this.blocked = false;
    this.id = id || uuid();
    this.created = Date.now();
    this.cells = new Array(rows)
      .fill(0)
      .map((_, y) => new Array(cols)
        .fill(0)
        .map((_, x) => Grid.newCell(x, y))
      );
  }

  /**
   * Checks wether coordinates are within the bounds of the grid
   * @param point coordinates 
   * @returns false if x or y is out of bounds
   */
  isValid({ x, y }: Vec): boolean {
    return x >= 0 && x < this.cols && y >= 0 && y < this.rows;
  }
  /**
   * Checks if the cell at the given coordinates is a definition cell
   * @param point coordinates
   * @returns true if the cell is a definition cell
   */
  isDefinition({ x, y }: Vec): boolean {
    return this.isValid({ x, y }) && this.cells[y][x].definition;
  }

  /**
   * Resizes the grid to the given dimensions
   * @param rows height of the grid
   * @param cols width of the grid
   */
  resize(rows: number, cols: number) {
    const newCells = new Array(rows)
      .fill(0)
      .map((_, i) => new Array(cols).fill(0)
        .map((_, j) => {
          if (this.cells[i] && this.cells[i][j]) {
            return this.cells[i][j];
          }
          return Grid.newCell(j, i);
        }));
    this.rows = rows;
    this.cols = cols;
    this.cells = newCells;
  }

  /**
   * Resets every cell of the grid to a fresh, empty, non-definition cell
   * while keeping the current dimensions.
   */
  clear(): void {
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        this.cells[y][x] = Grid.newCell(x, y);
      }
    }
  }

  /**
   * Set the cell at the given coordinates as a definition cell (or not)
   * @param coordinates
   * @param value true to make it a definition cell, false to make it a normal cell 
   */
  setDefinition({ x, y }: Vec, value: boolean): void {
    this.cells[y][x].definition = value;
    this.cells[y][x].text = '';
    if (value) {
      this.cells[y][x].arrows = ['none', 'none', 'none'];
    } else {
      this.cells[y][x].arrows = [];

    }
  }

  /**
   * Makes every definition cell's text coherent with its arrows (see
   * coherentDefinitionText), e.g. for grids saved before the rule existed.
   * @returns the number of cells changed
   */
  coherentDefinitions(): number {
    let changed = 0;
    for (const cell of this.cells.flat()) {
      if (!cell.definition) continue;
      const text = coherentDefinitionText(cell.text || '', cell.arrows || []);
      if (text !== cell.text) {
        cell.text = text;
        changed++;
      }
    }
    return changed;
  }
  /**
   * Set the text to the cell at the given coordinates
   * @param coordinates 
   * @param value text to set 
   */
  setText({ x, y }: Vec, value: string) {
    const cell = this.cells[y][x];
    if (cell.definition) {
      cell.text = coherentDefinitionText(value, cell.arrows || []);
    } else {
      cell.text = value.slice(-1);
    }
  }
  /**
   * Write a word within the grid, one letter per cell
   *
   * A space in `word` is a **word boundary**, not a letter: it consumes no cell
   * and draws a wall after the previous letter — a vertical wall for a
   * horizontal word (`spaceH` on that cell), a horizontal wall for a vertical
   * one (`spaceV`). That is how a composed answer (`A LA BONNE FRANQUETTE`,
   * whose key is `ALABONNEFRANQUETTE`) renders with the thicker wall the editor
   * already supports (`|`/`_`, `style.grid.spaceSize`).
   *
   * The direction's own wall of every written cell is cleared as it goes, so
   * overwriting a word never leaves a wall from the previous answer *on the
   * cells it writes*. Walls of the *other* direction belong to the crossing
   * word and are left alone.
   *
   * @param word word to write, letters and `' '` only
   * @param point start coordinates of the word
   * @param direction writing direction
   */
  setWord(word: string, point: Vec, direction: Direction) {
    const v = Grid.getDirVec(direction);
    const s = new Vector(point.x, point.y);
    const wall = direction === 'horizontal' ? 'spaceH' : 'spaceV';
    let offset = 0;
    // Leading/trailing spaces are not word boundaries.
    for (const char of word.trim()) {
      if (char === ' ') {
        // The wall goes on the cell just before the boundary.
        if (offset > 0) {
          const { x, y } = s.add(v.mulScalar(offset - 1));
          const cell = this.cells[y]?.[x];
          if (cell) cell[wall] = true;
        }
        continue;
      }
      const { x, y } = s.add(v.mulScalar(offset));
      const cell = this.cells[y]?.[x];
      if (cell) {
        cell.text = char;
        cell.suggestion = '';
        cell[wall] = false;
      }
      offset++;
    }
  }
  /**
   * Set one of the arrows of a definition cell
   * @param cell cell to set the arrow 
   * @param index The index of the arrow to set
   * @param direction arrow direction
   */
  static setArrow(cell: Cell, index: number, direction: ArrowDir): void {
    if (!cell.arrows) {
      cell.arrows = ['none', 'none', 'none'];
    }
    const before = [...cell.arrows];
    cell.arrows[index] = direction;
    if (cell.definition) {
      cell.text = remapDefinitionText(cell.text || '', before, cell.arrows);
    }
  }

  /**
   * Set the arrow of a definition cell
   * @param coordinates coordinates of the cell
   * @param index The index of the arrow to set
   * @param direction arrow direction
   * @see Grid.setArrow
   */
  setArrow(v: Vec, index: number, direction: ArrowDir): void {
    if (!this.isValid(v)) return;
    Grid.setArrow(this.cells[v.y][v.x], index, direction);
  }
  /**
   * Set horizontal space of a cell
   * @param coordinates coordinates of the cell
   * @param value true to set the space, false to remove it
   */
  setSpaceH({ x, y }: Vec, value: boolean): void {
    this.cells[y][x].spaceH = value;
  }
  /**
   * Set vertical space of a cell
   * @param coordinates coordinates of the cell
   * @param value true to set the space, false to remove it
   */
  setSpaceV({ x, y }: Vec, value: boolean): void {
    this.cells[y][x].spaceV = value;
  }

  /**
   * Increment a position by a direction, and return the cell at the new position
   * @param v starting position
   * @param direction direction to increment
   * @returns the cell at the new position, or nullCell if the new position is out of bounds
   */
  increment(v: Vec, direction: Direction): Cell {
    const { x, y } = new Vector(v.x, v.y).add(Grid.getDirVec(direction));
    if (this.isValid({ x, y })) return this.cells[y][x];
    return nullCell;
  }

  /**
   * Decrement a position by a direction, and return the cell at the new position
   * @param v starting position
   * @param direction direction to decrement
   * @returns the cell at the new position, or nullCell if the new position is out of bounds
   */
  decrement(v: Vec, direction: Direction): Cell {
    const { x, y } = new Vector(v.x, v.y).sub(Grid.getDirVec(direction));
    if (this.isValid({ x, y })) return this.cells[y][x];
    return nullCell;
  }

  /**
   * Get the cell at the given coordinates
   * @param coordinates coordinates of the cell
   * @returns the cell at the given coordinates
   */
  getCell({ x, y }: Vec): Cell {
    return this.cells[y][x];
  }
  /**
   * Highlight the given cells (unhighlight all other cells)
   * @param cells cells to highlight
   */
  highlight(cells: Cell[]) {
    this.cells.forEach((row) => {
      row.forEach((cell) => {
        cell.highlighted = false;
      });
    });
    cells.forEach((c) => {
      c.highlighted = true;
    });
  }
  /**
   * Set the suggestion of the given cells
   * @param words Words to suggest
   * @param start start position of each word
   * @param directions direction of each word
   */
  suggest(words: string[], start: Vec[], directions: Direction[]) {
    this.cells.forEach((row) => {
      row.forEach((cell) => {
        cell.suggestion = '';
      });
    });
    words.forEach((word, i) => {
      const s = new Vector(start[i].x, start[i].y);
      const v = Grid.getDirVec(directions[i]);
      word.split('').forEach((letter, j) => {
        const { x, y } = s.add(v.mulScalar(j));
        this.cells[y][x].suggestion = letter;
      });
    });
  }
  /**
   * Checks if two cells have the same coordinates
   * @param a First cell
   * @param b Second cell
   * @returns Weather the two cells have the same coordinates
   */
  static equal(a: Vec, b: Vec): boolean {
    return a.x === b.x && a.y === b.y;
  }

  /**
   * Converts a direction to a vector
   * @param direction Direction to convert
   * @returns Vector corresponding to the direction
   */
  static getDirVec(direction: Direction): Vector {
    return direction === 'horizontal'
      ? new Vector(1, 0)
      : new Vector(0, 1);
  }
  /**
   * Converts a direction to its perpendicular vector
   * @param direction Direction to convert
   * @returns Vector perpendicular to the direction
   */
  static perpendicular(direction: Direction): Direction {
    return direction === 'vertical' ? 'horizontal' : 'vertical';
  }
  /**
   * Given a cell and a direction, returns the bounds of the word
   * @param coordinates coordinates of the cell
   * @param direction The direction of the word
   * @returns All the cells of the word, and the start and end positions
   */
  getBounds({ x, y }: Vec, direction: Direction): Bounds {
    if (!this.isValid({ x, y }) || this.isDefinition({ x, y })) return {
      start: { x, y },
      end: { x, y },
      cells: [],
      length: 0
    };
    const v = Grid.getDirVec(direction);
    const vm = v.mulScalar(-1);
    const start = new Vector(x, y);
    const end = new Vector(x, y);
    let length = 0;
    while (this.isValid(start) && !this.isDefinition(start)) {
      length++;
      start.addSelf(vm);
    }
    start.addSelf(v);

    length--;
    while (this.isValid(end) && !this.isDefinition(end)) {
      end.addSelf(v);
      length++;
    }
    end.addSelf(vm);
    const cells = new Array(length)
      .fill(0)
      .map((_, i) => this.cells[start.y + v.y * i][start.x + v.x * i]);

    return {
      start, end, length,
      cells
    };
  }

  /**
   * Converts the grid to a sreialized string
   * @returns GridState JSON string
   */
  serialize() {
    const gridState: GridState = {
      id: this.id,
      rows: this.rows,
      cols: this.cols,
      cells: this.cells,
      comment: this.comment,
      created: this.created,
      title: this.title,
      styleId: this.styleId,
      blocked: this.blocked
    };
    return gridState;
  }
  /**
   * Creates a grid from a serialized string
   * @param s GridState JSON string
   * @returns A new grid
   */
  static unserialize(s: string | GridState) {
    let state: GridState;
    if (typeof s === 'string') {
      state = JSON.parse(s) as GridState;
    } else {
      state = s;
    }
    const { comment, title, id, cells, created, styleId, blocked } = state;
    // Recover from corrupted rows/cols by falling back to the cells dimensions.
    const rows =
      typeof state.rows === "number" && Number.isFinite(state.rows) && state.rows > 0
        ? state.rows
        : (cells && cells.length) || 0;
    const cols =
      typeof state.cols === "number" && Number.isFinite(state.cols) && state.cols > 0
        ? state.cols
        : (cells && cells[0] && cells[0].length) || 0;
    const res = new Grid(rows, cols, id);
    cells.forEach((row, i) => {
      row.forEach((cell, j) => {
        cell.highlighted = false;
        cell.suggestion = '';
        if (!res.cells[i]) return;
        res.cells[i][j] = {
          ...res.cells[i][j],
          ...cell
        }
      });
    });
    res.title = title;
    res.comment = comment;
    res.created = created;
    res.styleId = styleId;
    res.blocked = !!blocked;
    return res;
  }

  copyFrom(grid: Grid) {
    this.rows = grid.rows;
    this.cols = grid.cols;
    this.comment = grid.comment;
    this.title = grid.title;
    this.styleId = grid.styleId;
    this.blocked = grid.blocked;
    this.id = grid.id;
    this.created = grid.created;
    this.cells = grid.cells.map(row => row.map(cell => ({ ...cell })));
  }
  /**
   * Creates a new cell
   * @param x x coordinate
   * @param y y coordinate
   * @returns new cell
   */
  static newCell(x: number, y: number): Cell {
    return {
      x,
      y,
      definition: false,
      highlighted: false,
      spaceV: false,
      spaceH: false,
      arrows: [],
      suggestion: '',
      text: "",
    };
  }

  getWords(direction: Direction) {
    const words: Bounds[] = [];
    const visited = new Set<string>();
    const vec = Grid.getDirVec(direction);
    for (let i = 0; i < this.rows; i++) {
      for (let j = 0; j < this.cols; j++) {
        const id = `${i}-${j}`;
        if (visited.has(id)) continue;
        const bounds = this.getBounds({ x: j, y: i }, direction);
        if (bounds.length < 1) continue;
        for (let k = 0; k < bounds.length; k++) {
          visited.add(`${bounds.start.y + k * vec.y}-${bounds.start.x + k * vec.x}`);
        }
        words.push(bounds);
      }
    }
    return words;
  }

  check(words: Map<string, number>): GridValidity {
    const arrows: { x: number; y: number; arrow: ArrowDir; }[][] = [
      [
        { x: -1, y: 0, arrow: 'right' },
        { x: 0, y: -1, arrow: 'downright' },
      ],
      [
        { x: 0, y: -1, arrow: 'down' },
        { x: -1, y: 0, arrow: 'rightdown' },
      ]
    ];

    const [horizontal, vertical] = [this.getWords('horizontal'), this.getWords('vertical')]
      .map((boundsVH, i) => boundsVH
        .reduce((acc, bounds) => {
          if (bounds.length < 2) return acc;
          const text = bounds.cells.map((c) => c.text).join('');
          const myArrows = arrows[i].reduce((sum, { x, y, arrow }) => {
            const pos = { x: bounds.start.x + x, y: bounds.start.y + y };
            if (!this.isValid(pos)) return sum;
            const cell = this.cells[pos.y][pos.x];
            if (!cell || !this.isDefinition(cell)) return sum;
            const matches = cell.arrows.reduce((acc, a) => acc + (a === arrow ? 1 : 0), 0);
            return sum + matches;
          }, 0);

          if (text.length !== bounds.length) {
            acc[`${bounds.start.y}-${bounds.start.x}`] = {
              ...bounds,
              problem: 'incomplete'
            };
          } else if (!words.has(text)) {
            acc[`${bounds.start.y}-${bounds.start.x}`] = {
              ...bounds,
              problem: 'unknown'
            };
          } else if (myArrows === 0) {
            acc[`${bounds.start.y}-${bounds.start.x}`] = {
              ...bounds,
              problem: 'noarrow'
            };
          }
          else if (myArrows > 1) {
            acc[`${bounds.start.y}-${bounds.start.x}`] = {
              ...bounds,
              problem: 'too-many-arrows'
            };
          }
          else if (arrows[i].some(({ x, y, arrow }) => {
            const pos = { x: bounds.start.x + x, y: bounds.start.y + y };
            if (!this.isValid(pos)) return false;
            const cell = this.cells[pos.y][pos.x];
            if (!this.isDefinition(cell)) return false;
            const arrowIndex = cell.arrows.findIndex(a => a === arrow);
            if (arrowIndex < 0) return false;
            const lines = cell.text.split('\n\n');
            const lineIndex = clueParagraphIndex(cell.arrows, arrowIndex);
            return !lines[lineIndex] || !lines[lineIndex].length
              || lines[lineIndex].match(/^\s+$/);
          })) {
            acc[`${bounds.start.y}-${bounds.start.x}`] = {
              ...bounds,
              problem: 'nodef'
            };
          }

          return acc;
        }, {} as Record<string, ProblemBound>));
    // const definitions = this.cells
    //   .flat()
    //   .filter(c => c.definition)
    //   .reduce((acc, c) => {
    //     const splited = isSplited(c);
    //     const arrows = c.arrows;
    //   }, {} as Record<string, ProblemBound>)
    return { horizontal, vertical };
  }

}