import { Grid } from "grid";
import type { Bounds, Direction, Vec } from "grid";
import type { BlockedCell, Placement } from "auto-fill";
import type { HandAnalysis, HandSlot } from "../worker/utils/hand";

/** Letters and definitions of a grid: what an AC-3 analysis depends on. */
export function gridSignature(grid: Grid): string {
  return grid.cells
    .map((row) => row.map((c) => (c.definition ? "#" : c.text || ".")).join(""))
    .join("/");
}

/** Spreadsheet-like name of a cell: column letter + row number, e.g. "G0". */
export function cellName({ x, y }: Vec): string {
  let col = "";
  let n = x;
  do {
    col = String.fromCharCode(65 + (n % 26)) + col;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return `${col}${y}`;
}

/** Index shown in "Colonne 3" / "Ligne 2". */
export function slotIndex(bounds: Bounds, dir: Direction): number {
  return dir === "vertical" ? bounds.start.x : bounds.start.y;
}

/** Text of a slot, with "·" for empty cells. */
export function slotPattern(bounds: Bounds): string {
  return bounds.cells.map((c) => (c.text ? c.text : "·")).join("");
}

/** Word crossing `cell` in the other direction, if it has 2+ letters. */
export function crossingBounds(grid: Grid, cell: Vec, dir: Direction): Bounds | null {
  const b = grid.getBounds(cell, Grid.perpendicular(dir));
  return b && b.length >= 2 ? b : null;
}

/** Letters that can still go in a square, from the AC-3 analysis (-1: unknown). */
export function playableLetters(analysis: HandAnalysis | null, { x, y }: Vec): number {
  const l = analysis?.letters?.[y]?.[x];
  if (!l) return -1;
  return Object.values(l).filter((v) => v > 0).length;
}

/** Words that can still go through a square (sum over its letters), -1 if unknown. */
export function squareHeat(analysis: HandAnalysis | null, { x, y }: Vec): number {
  const l = analysis?.letters?.[y]?.[x];
  if (!l) return -1;
  return Object.values(l).reduce((acc, v) => acc + v, 0);
}

export interface BlockedSlot {
  bounds: Bounds;
  dir: Direction;
  slot: HandSlot;
  /** Squares the solver blames for this slot, with the reason. */
  causes: BlockedCell[];
}

/** Slots that block the grid (root causes only, one entry per slot). */
export function blockedSlots(grid: Grid, analysis: HandAnalysis | null): BlockedSlot[] {
  // A slightly stale analysis (one keystroke behind) is kept rather than
  // flickering the blocked panel off and on while the worker catches up.
  if (!analysis) return [];
  return analysis.slots
    .filter((s) => s.blocked)
    .map((slot) => ({
      bounds: grid.getBounds(slot.start, slot.direction),
      dir: slot.direction,
      slot,
      causes: analysis.blockedCells.filter((b) => b.slotId === slot.id),
    }))
    .filter((b) => b.bounds && b.bounds.length >= 2);
}

/** The blocked slot matching `bounds`, if any. */
export function blockedSlotAt(list: BlockedSlot[], bounds: Bounds | null, dir: Direction): BlockedSlot | null {
  if (!bounds) return null;
  return list.find((b) => b.dir === dir && Grid.equal(b.bounds.start, bounds.start)) ?? null;
}

/**
 * The word a known complete fill puts in the slot starting at `start`, or null
 * when the grid (letters or clue cells) no longer agrees with that fill.
 */
export function wordOfFill(grid: Grid, fill: Placement[], start: Vec, direction: Direction): string | null {
  // By letters, not by words: a fill may leave out a slot its crossings wrote.
  const letters = new Map<string, string>();
  for (const p of fill) p.cells.forEach(({ x, y }, i) => letters.set(`${x},${y}`, p.word[i]));
  for (const { x, y, definition, text } of grid.cells.flat()) {
    const letter = letters.get(`${x},${y}`);
    if (definition ? letter : text ? letter && letter !== text : !letter) return null;
  }
  const { cells } = grid.getBounds(start, direction);
  return cells.map(({ x, y, text }) => text || letters.get(`${x},${y}`)).join("") || null;
}
