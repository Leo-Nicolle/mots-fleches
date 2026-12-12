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

/**
 * What the fill modes share for one grid: the theme, the selection, the last
 * build and the theme words it wrote. Kept outside the panels so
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
  /** Words written by the last theme build (uppercase): shown as locked. */
  themeWords: string[];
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
    themeWords: [],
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
  const wanted = new Set(s.themeWords);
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

/**
 * Write `word`; a theme word (`locked`) is remembered so the panels show it
 * as part of the theme. Taking a word back is the editor's undo (js/history).
 */
export function commitWord(s: FillSession, grid: Grid, word: string, start: Vec, direction: Direction, locked: boolean) {
  const bounds = grid.getBounds(start, direction);
  if (bounds.length < 2) return;
  // A composed answer keeps its spaces so the grid draws the word wall.
  grid.setWord(workerController.spaced(word), start, direction);
  if (locked) s.themeWords.push(word.toUpperCase());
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
