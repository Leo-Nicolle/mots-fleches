import { describe, expect, it } from "vitest";
import { loadWords, mulberry32 } from "../bench/bench-data";
import { DictionaryIndex } from "../src/dictionary-index";
import { rankRepairs, repairLayout } from "../src/repair-layout";
import { exploreUnblocks } from "../src/unblock";
import type { UnblockSolution } from "../src/unblock";
import { buildRawSlots } from "../src/slots";
import type { GridCell } from "../src/ac3-solver";

const words = new Set(loadWords("fr-fr"));
const dict = new DictionaryIndex([...words]);

const parse = (rows: string[]): GridCell[][] =>
  rows.map((row, y) => [...row].map((c, x) => ({ x, y, definition: c === "#", text: /[A-Z]/.test(c) ? c : "" })));

/** A real 13×20 grid: three long theme words, several independent blocks. */
const BLOCKED = [
  "#R#.#.#P#.#R#",
  ".A.....A...E.",
  "#D.....T...N.",
  ".I.....I...S.",
  "#O.#...S..#E.",
  ".E#....S...I.",
  "#L..#..E#..G.",
  ".E.....R...N.",
  "#C...#.I...E.",
  ".T.....E.#.M#",
  "#R....#C..#E.",
  ".O.....O...N.",
  "#N.#...N...T.",
  ".I...#AFTER#.",
  "#C.....I.....",
  ".I..#..S..#..",
  "#E....#E.....",
  ".N.....R.#..#",
  "#N..#..I.....",
  ".E.#..#E.....",
];

describe("repairLayout", () => {
  it("rearranges the clue cells until the grid fills, letters untouched", { timeout: 60_000 }, () => {
    const original = parse(BLOCKED);
    const solution = repairLayout(dict, original, { timeBudgetMs: 15_000, rng: mulberry32(4) });
    expect(solution).not.toBeNull();

    const grid = parse(BLOCKED);
    const set = ({ x, y }: { x: number; y: number }, definition: boolean) => {
      expect(original[y][x].text).toBe("");
      expect(x === 0 || y === 0).toBe(false);
      grid[y][x] = { x, y, definition, text: "" };
    };
    for (const edit of solution!.edits) {
      if (edit.type === "set-definition") set(edit.cell, true);
      else if (edit.type === "clear-definition") set(edit.cell, false);
      else if (edit.type === "move-definition") {
        set(edit.from, false);
        set(edit.to, true);
      } else throw new Error(`unexpected ${edit.type}`);
    }
    for (const p of solution!.placements)
      p.cells.forEach(({ x, y }, k) => {
        expect(["", p.word[k]]).toContain(grid[y][x].text);
        grid[y][x].text = p.word[k];
      });
    for (const { cells } of buildRawSlots(grid)) expect(words).toContain(cells.map(({ x, y }) => grid[y][x].text).join(""));
    expect(grid.flat().every((c) => c.definition || c.text)).toBe(true);
  });

  it("prefers one unchecked letter to several more clue cells", () => {
    const make = (definitions: number, oneLetterWords: number): UnblockSolution => ({
      edits: [{ type: "set-definition", cell: { x: definitions, y: 1 } }],
      placements: [],
      quality: 0,
      removedBlocks: [],
      shape: { definitions, oneLetterWords, shortWords: 0, slots: 0, letters: 0 },
      proof: "solved",
      provenance: "search",
    });
    const ranked = rankRepairs([make(43, 0), make(40, 1), make(41, 0)]);
    expect(ranked.map((s) => s.shape.definitions)).toEqual([41, 40, 43]);
  });

  it("changes no cell of a grid that already fills, and returns its fill", () => {
    const open = parse(["#.#.#", ".....", "#...#", ".....", "#.#.."]);
    const solution = repairLayout(dict, open, { timeBudgetMs: 3000, rng: mulberry32(1) });
    expect(solution!.edits).toEqual([]);
    expect(solution!.placements).toHaveLength(buildRawSlots(open).length);
  });
});

/** A real 10×12 grid: column 9 cannot satisfy rows 2–5, whose letters come from two long words. */
const BLOCKED_BY_LETTERS = [
  "#C#.#.#F#.",
  "PARAMETREE",
  "#TUBA#.AM.",
  ".A#RIA#GI.",
  "#LAI#..IE.",
  "COPTE#.LT.",
  "#G.#...IT#",
  ".U#FIA#SET",
  "#EPIERRERA",
  ".R...#.RAL",
  "#A..#..#IL",
  ".I.#..#.SE",
];

describe("a grid blocked by its letters", () => {
  it("finds the far-away words to clear when no edit near the clash helps", { timeout: 60_000 }, () => {
    const cells = parse(BLOCKED_BY_LETTERS);
    const slots = buildRawSlots(cells);
    expect(exploreUnblocks(dict, cells, slots)).toEqual([]);

    const solutions = exploreUnblocks(dict, cells, slots, { clearAnyWord: true });
    const cleared = solutions.map(({ edits }) =>
      edits.flatMap((e) => (e.type === "clear-slot" ? e.cells.map(({ x, y }) => cells[y][x].text) : ["?"])).join("")
    );
    expect(cleared).toEqual(["FRAGILISER", "EMIETTERAIS"]);
    for (const { placements } of solutions) for (const { word } of placements) expect(words).toContain(word);
  });
});
