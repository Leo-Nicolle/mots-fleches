import type { Edit, UnblockSolution } from "auto-fill";
import type { Direction, Grid, Vec } from "grid";
import { cellMention, type Mention } from "./mentions";
import { cellName } from "./slots";

/**
 * How the Remplir aside presents one verified unblocking solution: i18n keys
 * and their parameters (so this stays a pure, DOM-free function) plus the cells
 * to outline on the grid while the proposal is hovered.
 *
 * Only the edits are described and, on "Valider", applied: the solution's fill
 * is the proof that the edited grid can be finished, and is reported as such
 * ("a complete fill exists"), never written.
 */

/** An i18n key with its named parameters. */
export type Message = { key: string; params: Record<string, string | number> };

export interface ProposalView {
  /** One per edit, joined by the caller. */
  titles: Message[];
  description: Message;
  /** Muted: the edit leaves one-letter words (valid, just ranked lower). */
  warning: Message | null;
  mentions: Mention[];
}

/** The subset of the grid the description reads (the current, unedited one). */
export interface GridCellsLike {
  cells: { text: string }[][];
}

function directionOf(cells: readonly Vec[]): Direction {
  return cells.length > 1 && cells[0].y !== cells[1].y ? "vertical" : "horizontal";
}

/** The letters a cleared word holds now, `·` for the empty squares. */
function wordAt(grid: GridCellsLike, cells: readonly Vec[]): string {
  return cells.map(({ x, y }) => grid.cells[y]?.[x]?.text || "·").join("");
}

function describeEdit(edit: Edit, grid: GridCellsLike): { title: Message; mentions: Mention[] } {
  switch (edit.type) {
    case "clear-slot": {
      const dir = directionOf(edit.cells);
      const start = edit.cells[0];
      return {
        title: { key: "fill.unblock.clearWord", params: { word: wordAt(grid, edit.cells) } },
        mentions: start
          ? [{ x: start.x, y: start.y, dir, length: edit.cells.length, focusDir: dir }]
          : [],
      };
    }
    case "set-definition":
      return {
        title: { key: "fill.unblock.setDefinition", params: { cell: cellName(edit.cell) } },
        mentions: [cellMention(edit.cell)],
      };
    case "clear-definition":
      return {
        title: { key: "fill.unblock.clearDefinition", params: { cell: cellName(edit.cell) } },
        mentions: [cellMention(edit.cell)],
      };
    case "move-definition":
      return {
        title: {
          key: "fill.unblock.moveDefinition",
          params: { from: cellName(edit.from), to: cellName(edit.to) },
        },
        mentions: [cellMention(edit.from), cellMention(edit.to)],
      };
  }
}

/** Beyond this many clue-cell edits, a title counts them instead of naming each. */
const MAX_NAMED_EDITS = 2;

function titlesOf(solution: UnblockSolution, named: Message[]): Message[] {
  if (!named.length) return [{ key: "fill.unblock.asIs", params: {} }];
  const count = (type: Edit["type"]) => solution.edits.filter((e) => e.type === type).length;
  if (named.length <= MAX_NAMED_EDITS || count("clear-slot")) return named;
  return [
    { key: "fill.unblock.addCells", params: { n: count("set-definition") } },
    { key: "fill.unblock.moveCells", params: { n: count("move-definition") } },
    { key: "fill.unblock.removeCells", params: { n: count("clear-definition") } },
  ].filter((m) => m.params.n > 0);
}

/** One-letter words of a grid, counted as `shapeOf` does (row 0 / column 0 excepted). */
export function oneLetterWords(grid: Grid): number {
  return (
    grid.getWords("horizontal").filter((b) => b.length === 1 && b.start.y > 0).length +
    grid.getWords("vertical").filter((b) => b.length === 1 && b.start.x > 0).length
  );
}

/** @param oneLetterBefore one-letter words the grid already has: not the fix's doing */
export function describeProposal(solution: UnblockSolution, grid: GridCellsLike, oneLetterBefore = 0): ProposalView {
  const parts = solution.edits.map((edit) => describeEdit(edit, grid));
  const words = solution.placements.length;
  const oneLetter = (solution.shape?.oneLetterWords ?? 0) - oneLetterBefore;
  return {
    titles: titlesOf(
      solution,
      parts.map((p) => p.title)
    ),
    description: words
      ? { key: "fill.unblock.fillExists", params: { n: words } }
      : { key: "fill.unblock.alreadyComplete", params: {} },
    warning: oneLetter > 0 ? { key: "fill.unblock.oneLetter", params: { n: oneLetter } } : null,
    mentions: parts.flatMap((p) => p.mentions),
  };
}
