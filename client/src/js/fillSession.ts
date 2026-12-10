import { reactive } from "vue";
import type { Direction, Grid, Vec } from "grid";
import { workerController } from "../worker";
import type { Placement } from "auto-fill";
import type { ConstructThemeResult } from "../worker/utils/theme-construct";
import { bandIndex, type LengthBand } from "../worker/utils/length-bands";

/**
 * The four ways to fill a grid, offered at the top of the Remplir panel.
 *
 * - `hand`: the user picks the slot and the word (the legacy editor).
 * - `theme`: the user picks theme words, the grid is built around them; then
 *   they choose how to finish (hand, assisted or auto).
 * - `assisted`: the solver picks the next slot (the most constrained one), the
 *   user picks the word.
 * - `auto`: the solver fills every remaining slot.
 */
export type FillMode = "hand" | "theme" | "assisted" | "auto";
export const fillModes: FillMode[] = ["hand", "theme", "assisted", "auto"];

/** One word written by the theme panels, with what it replaced (for undo). */
export type PlacementLogEntry = {
  start: Vec;
  direction: Direction;
  word: string;
  prev: { x: number; y: number; prev: string; wall: boolean }[];
  /** Written by a theme build: never undone by "Annuler". */
  locked: boolean;
};

/** Fewest picked words per length band before the grid can be built. */
export const MIN_PER_BAND = 2;

/**
 * What the fill modes share for one grid: the theme, the selection, the last
 * build and the words written by the solver panels. Kept outside the panels so
 * switching mode (which unmounts them) loses nothing.
 */
export interface FillSession {
  gridId: string;
  /** Theme seed words: they steer the vocabulary search. */
  seeds: string[];
  /** Selected words (normalized), in the order they were picked. */
  picks: string[];
  /** Words the user typed that were not in the vocabulary ("à vous"). */
  custom: string[];
  /** Sub-step of the "Par thème" mode. */
  themeStep: "theme" | "build";
  build: ConstructThemeResult | null;
  /** The grid's edit counter when `build` was written: its fill is valid until then. */
  buildEdits: number;
  log: PlacementLogEntry[];
}

function emptySession(gridId: string): FillSession {
  return {
    gridId,
    seeds: [],
    picks: [],
    custom: [],
    themeStep: "theme",
    build: null,
    buildEdits: -1,
    log: [],
  };
}

const session = reactive<FillSession>(emptySession(""));

/** The fill session of `gridId`; another grid starts a fresh one. */
export function useFillSession(gridId: string): FillSession {
  if (session.gridId !== gridId) Object.assign(session, emptySession(gridId));
  return session;
}

/** The theme as a query for the worker: the seeds, then the theme words placed. */
export function themeQuery(s: FillSession): string {
  return s.seeds.join(" ");
}

/**
 * The query of the "Mots proches" list: the seeds count twice so they keep
 * steering the search while the selection broadens it.
 */
export function vocabularyQuery(s: FillSession): string {
  return [...s.seeds, ...s.seeds, ...s.picks].join(" ");
}

/** Picks in the order the packer places them: longest band first, then pick order. */
export function orderedPicks(picks: string[], bands: LengthBand[]): string[] {
  return bands.flatMap((_, i) => picks.filter((w) => bandIndex(bands, w) === i));
}

/** How many picks fall in each band. */
export function picksPerBand(picks: string[], bands: LengthBand[]): number[] {
  return bands.map((_, i) => picks.filter((w) => bandIndex(bands, w) === i).length);
}

/** Uppercase letters without accents, as words are stored in the vocabulary. */
export function normalizePick(raw: string): string {
  return raw
    .trim()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
}

/** Theme words written by the last build that are still in the grid. */
export function lockedWords(s: FillSession, grid: Grid): string[] {
  const wanted = new Set(s.log.filter((p) => p.locked).map((p) => p.word.toUpperCase()));
  if (!wanted.size) return [];
  const found = new Set<string>();
  for (const dir of ["horizontal", "vertical"] as Direction[]) {
    for (const b of grid.getWords(dir)) {
      if (b.length < 2 || !b.cells.every((c) => c.text)) continue;
      const w = b.cells.map((c) => c.text).join("").toUpperCase();
      if (wanted.has(w)) found.add(w);
    }
  }
  return [...found];
}

/** Write `word` and remember what it replaced. */
export function commitWord(s: FillSession, grid: Grid, word: string, start: Vec, direction: Direction, locked: boolean) {
  const bounds = grid.getBounds(start, direction);
  if (bounds.length < 2) return;
  // The walls of the direction are part of what the placement changed (a
  // composed answer writes them), so undo has to restore them too.
  const wall = direction === "horizontal" ? "spaceH" : "spaceV";
  const prev = bounds.cells.map((c) => ({ x: c.x, y: c.y, prev: c.text, wall: c[wall] }));
  // A composed answer keeps its spaces so the grid draws the word wall.
  grid.setWord(workerController.spaced(word), start, direction);
  s.log.push({ start, direction, word, prev, locked });
}

/** Undo the last word that is not a locked theme word. False when there is none. */
export function undoLast(s: FillSession, grid: Grid): boolean {
  const idx = s.log.map((p) => p.locked).lastIndexOf(false);
  if (idx < 0) return false;
  const [p] = s.log.splice(idx, 1);
  const wall = p.direction === "horizontal" ? "spaceH" : "spaceV";
  for (const { x, y, prev, wall: wasWall } of p.prev) {
    grid.setText({ x, y }, prev);
    grid.getCell({ x, y })[wall] = wasWall;
  }
  return true;
}

/** Show solver placements in pale letters on the grid (nothing is written). */
export function previewPlacements(grid: Grid, ps: Placement[]) {
  grid.suggest(
    ps.map((p) => p.word),
    ps.map((p) => ({ x: p.cells[0].x, y: p.cells[0].y })),
    ps.map((p) => p.direction)
  );
}

export function clearPreview(grid: Grid) {
  grid.suggest([], [], []);
}
