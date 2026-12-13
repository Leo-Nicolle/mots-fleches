import { clueParagraphIndex } from "grid";
import type { ArrowDir, Bounds, Cell, Direction, Grid, GridValidity } from "grid";
import { getParagraph } from "./definitionText";
import { normalizeClue } from "../worker/utils/normalize";
import type { AgreementIssue } from "../worker/utils/definition-search";
import type { Step } from "../types";

/**
 * Per-step progress of a grid, computed from the grid alone (no dictionary).
 * Mirrors the slot rules of `Grid.check` in the grid package.
 */
export type GridProgress = {
  /** letter cells that hold a letter */
  letters: number;
  /** letter cells */
  totalLetters: number;
  /** slots (≥ 2 letters) fed by exactly one arrow */
  arrows: number;
  /** slots fed by no arrow */
  missingArrows: number;
  /** slots fed by more than one arrow */
  extraArrows: number;
  /** slots fed by exactly one arrow (the ones that have a clue to write) */
  clueSlots: number;
  /** slots whose definition text is written */
  definitions: number;
  /** slots (words of 2 letters or more) */
  totalSlots: number;
};

export type GridStatus = "in-progress" | "ready" | "blocked";

/** Arrows that feed a slot, relative to its first cell. */
const FEEDING_ARROWS: Record<Direction, { x: number; y: number; arrow: ArrowDir }[]> = {
  horizontal: [
    { x: -1, y: 0, arrow: "right" },
    { x: 0, y: -1, arrow: "downright" },
  ],
  vertical: [
    { x: 0, y: -1, arrow: "down" },
    { x: -1, y: 0, arrow: "rightdown" },
  ],
};

export type SlotFeed = {
  /** definition cell holding the arrow */
  x: number;
  y: number;
  /** index of the arrow in `cell.arrows` */
  arrowIndex: number;
  /** paragraph of the cell text holding this clue (0 = top, 1 = bottom) */
  line: 0 | 1;
  /** definition text for this slot ('' when not written) */
  text: string;
};

/** Definition cells (with the arrow) that feed a slot. */
export function slotFeeds(grid: Grid, bounds: Bounds, dir: Direction): SlotFeed[] {
  const feeds: SlotFeed[] = [];
  for (const { x, y, arrow } of FEEDING_ARROWS[dir]) {
    const pos = { x: bounds.start.x + x, y: bounds.start.y + y };
    if (!grid.isValid(pos) || !grid.isDefinition(pos)) continue;
    const cell = grid.cells[pos.y][pos.x];
    cell.arrows.forEach((a, arrowIndex) => {
      if (a !== arrow) return;
      const line = clueParagraphIndex(cell.arrows, arrowIndex);
      const text = getParagraph(cell.text || "", line);
      feeds.push({ x: pos.x, y: pos.y, arrowIndex, line, text: text.trim() });
    });
  }
  return feeds;
}

/** All slots of the grid (words of 2 letters or more), both directions. */
export function gridSlots(grid: Grid): { bounds: Bounds; dir: Direction }[] {
  return (["horizontal", "vertical"] as Direction[]).flatMap((dir) =>
    grid
      .getWords(dir)
      .filter((b) => b.length >= 2)
      .map((bounds) => ({ bounds, dir }))
  );
}

/** A word with the clue typed for it: one per slot fed by exactly one arrow. */
export type ClueSlot = {
  /** Position in the list, so a worker answer can be matched back to it. */
  id: number;
  /** The answer, as the grid holds it (bare letters). */
  word: string;
  /** The clue as the checker reads it — see `normalizeClue`. */
  clue: string;
  /** The definition cell holding that clue… */
  cell: Cell;
  /** …and which of its two paragraphs (`0` top, `1` bottom). */
  line: 0 | 1;
  dir: Direction;
  bounds: Bounds;
};

/** One clue the checker disagrees with, attached to the slot it belongs to. */
export type AgreementRow = AgreementIssue & {
  cell: Cell;
  /** paragraph of the cell's text this clue is written in */
  line: 0 | 1;
  dir: Direction;
  bounds: Bounds;
};

/**
 * The clue written for each word, in the order the definitions step lists them:
 * a slot fed by exactly one arrow, holding a complete word and a written clue.
 *
 * The clue is normalized here, not raw: a definition cell stores its text laid
 * out for the cell (`CRITIQUE-\nRONT`), and the raw text would both hide the head
 * word and never match the answer's `clue` back to this slot.
 */
export function clueSlots(grid: Grid): ClueSlot[] {
  const slots: ClueSlot[] = [];
  for (const { bounds, dir } of gridSlots(grid)) {
    const feeds = slotFeeds(grid, bounds, dir);
    if (feeds.length !== 1 || !feeds[0].text) continue;
    const word = bounds.cells.map((c) => c.text || "").join("");
    // An incomplete slot has no word to agree with (it is already reported as
    // such, and the fold would judge half of it).
    if (word.length !== bounds.length) continue;
    const clue = normalizeClue(feeds[0].text);
    if (!clue) continue;
    const { x, y, line } = feeds[0];
    slots.push({ id: slots.length, word, clue, cell: grid.cells[y][x], line, dir, bounds });
  }
  return slots;
}

/**
 * Attach a worker answer to the slots it was asked about, dropping the ones that
 * no longer match: the grid keeps moving between the request and its answer, and
 * ids are positions, so a stale answer must not land on another slot.
 */
export function agreementRows(asked: ClueSlot[], issues: AgreementIssue[]): AgreementRow[] {
  const byId = new Map(asked.map((slot) => [slot.id, slot]));
  return issues.flatMap((issue) => {
    const slot = byId.get(issue.id);
    if (!slot || slot.word !== issue.word || slot.clue !== issue.clue) return [];
    return [{ ...issue, cell: slot.cell, line: slot.line, dir: slot.dir, bounds: slot.bounds }];
  });
}

export function computeProgress(grid: Grid): GridProgress {
  let letters = 0;
  let totalLetters = 0;
  grid.cells.forEach((row) =>
    row.forEach((cell) => {
      if (cell.definition) return;
      totalLetters++;
      if (cell.text && cell.text.trim().length) letters++;
    })
  );
  let arrows = 0;
  let missingArrows = 0;
  let extraArrows = 0;
  let clueSlots = 0;
  let definitions = 0;
  const slots = gridSlots(grid);
  for (const { bounds, dir } of slots) {
    const feeds = slotFeeds(grid, bounds, dir);
    if (feeds.length === 0) missingArrows++;
    else if (feeds.length > 1) extraArrows++;
    else {
      arrows++;
      clueSlots++;
    }
    if (feeds.length === 1 && feeds[0].text.length) definitions++;
  }
  return {
    letters,
    totalLetters,
    arrows,
    missingArrows,
    extraArrows,
    clueSlots,
    definitions,
    totalSlots: slots.length,
  };
}

/** `valid`: the grid is filled with known words. `completed`: nothing is left to do. */
export type GridStage = "filled" | "valid" | "arrows" | "definitions" | "completed";

/**
 * What is done in this grid. Arrows and definitions come from the progress:
 * `Grid.check` names one problem per word, so an incomplete word hides that it
 * has no arrow either.
 */
export function gridStages(p: GridProgress, validity: GridValidity): Set<GridStage> {
  const stages = new Set<GridStage>();
  if (!p.totalSlots) return stages;
  const problems = new Set(
    [validity.horizontal, validity.vertical].flatMap((words) => Object.values(words).map((w) => w.problem))
  );
  if (!problems.has("incomplete")) {
    stages.add("filled");
    if (!problems.has("unknown")) stages.add("valid");
  }
  if (p.arrows === p.totalSlots) stages.add("arrows");
  if (p.definitions === p.totalSlots) stages.add("definitions");
  if (!problems.size) stages.add("completed");
  return stages;
}

/** First step that is not finished: where a grid should reopen. */
export function resumeStep(p: GridProgress): Step {
  if (p.letters < p.totalLetters) return "fill";
  if (p.arrows < p.totalSlots) return "arrows";
  if (p.definitions < p.totalSlots) return "definitions";
  return "check";
}

/**
 * Status shown on a grid card. "blocked" comes from the editor (a slot
 * where no word fits), stored with `rememberBlocked`.
 */
export function gridStatus(grid: Grid, p: GridProgress = computeProgress(grid)): GridStatus {
  if (grid.blocked || isRememberedBlocked(grid.id)) return "blocked";
  if (
    p.totalSlots > 0 &&
    p.letters === p.totalLetters &&
    p.arrows === p.totalSlots &&
    p.definitions === p.totalSlots
  ) {
    return "ready";
  }
  return "in-progress";
}

const BLOCKED_KEY = "motsflex-blocked-grids";

function readBlocked(): Record<string, true> {
  try {
    return JSON.parse(localStorage.getItem(BLOCKED_KEY) || "{}");
  } catch {
    return {};
  }
}

export function isRememberedBlocked(id: string): boolean {
  if (typeof localStorage === "undefined") return false;
  return !!readBlocked()[id];
}

export function rememberBlocked(id: string, blocked: boolean) {
  if (typeof localStorage === "undefined") return;
  const all = readBlocked();
  if (blocked === !!all[id]) return;
  if (blocked) all[id] = true;
  else delete all[id];
  localStorage.setItem(BLOCKED_KEY, JSON.stringify(all));
}
