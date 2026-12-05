import {
  ArrowDir,
  Cell,
  GridStyle,
  Vec,
  arrowPositions,
  cellAndBorderWidth,
  cellWidth,
  getLines,
  getOffsetY,
  isSplited,
  outerBorderWidth,
  splitIndex,
  splitPosition,
} from "grid";
import { computed, unref } from "vue";

type Props = {
  style: GridStyle;
  zoom?: number;
  offset: [number, number];
};
export function cellAndBorderSize(props: Props, scale = 1) {
  return `${cellAndBorderWidth(props.style) * (props.zoom || 1) * scale}px`;
}

export function cellSize(props: Props, scale = 1) {
  return `${cellWidth(props.style) * (props.zoom || 1) * scale}px`;
}
/**
 * Effective font size (px) for a definition cell's text, at a given zoom.
 * Shared by useSvgSizes (on-grid rendering) and definitionLayout.ts's
 * auto-wrap (which needs the exact same size to measure text correctly).
 */
export function definitionFontSize(style: GridStyle, zoom = 1) {
  return +Number(style.grid.cellSize / 4 * style.definition.size * zoom).toFixed(1);
}
/**
 * Font size of a definition cell's text in grid units, as printed (Grid.vue).
 * Unlike definitionFontSize it is not rounded.
 */
export function definitionTextSize(style: GridStyle) {
  return (style.grid.cellSize / 4) * style.definition.size;
}
export function useSvgSizes(props: Props) {
  const cellSizeC = computed(() => cellSize(props));
  const textSize = computed(() => props.style.grid.cellSize * (props.zoom || 1));
  const textFont = computed(() => `${textSize.value}px roboto`);
  const defSize = computed(() => definitionFontSize(props.style, props.zoom || 1));
  const defFont = computed(() => `${defSize.value}px ${props.style.definition.family}`);

  return {
    cellSize: cellSizeC,
    textSize,
    textFont,
    defSize,
    defSizePx: `${Math.floor(defSize.value)}px`,
    defFont,
  };
}
export function useTransform(props: Props, origin: Cell) {
  const o = {
    x: unref(origin.x),
    y: unref(origin.y),
  };
  const { x, y } = o;
  return `translate(${(x * cellAndBorderWidth(props.style) +
    outerBorderWidth(props.style)) *
    (props.zoom || 1) -
    props.offset[0] * 0
    }px, ${(y * cellAndBorderWidth(props.style) +
      outerBorderWidth(props.style)) *
    (props.zoom || 1) -
    props.offset[1] * 0
    }px)`;
}
/**
 * Geometry of a definition cell as printed: text lines, arrows and split line.
 * Shared by the grid renderer (Grid.vue) and the definition preview
 * (DefinitionCellPreview.vue) so both draw exactly the same thing.
 * Every position is `origin` + an offset inside the cell; Grid.vue passes the
 * cell's top-left corner in the grid, the preview passes {x: 0, y: 0}.
 */
const noOrigin: Vec = { x: 0, y: 0 };

export type DefinitionLine = {
  text: string;
  x: number;
  y: number;
  height: number;
  "dominant-baseline": "hanging";
  class: "definition";
};
/**
 * Lines of text of a definition cell, with their positions.
 * The returned objects are bound as attributes of an SVG <text>.
 */
export function definitionLines(cell: Cell, style: GridStyle, origin: Vec = noOrigin): DefinitionLine[] {
  const cellHeight = cellWidth(style);
  const splited = isSplited(cell);
  const split = splitIndex(cell);
  const lines = getLines(cell);
  const ln = lines.length;
  const borderSize = style.grid.borderSize;
  const fourth = cellHeight / 4;
  const freeSpace = Math.max(0, cellHeight - (+splited * borderSize) - ln * fourth) / (ln + 1);
  const oys = getOffsetY(cell.text, style.definition.lineSpacings);
  const x = origin.x + cellWidth(style) / 2;
  return lines.map((line, i) => ({
    text: line,
    x,
    y:
      origin.y
      + (oys[i] || 0)
      + freeSpace * (i + 1)
      + i * fourth
      + (+(splited && i >= split)) * borderSize,
    height: freeSpace / ln,
    "dominant-baseline": "hanging",
    class: "definition",
  }));
}

export type DefinitionArrow = {
  /** index of the arrow in cell.arrows */
  index: number;
  dir: ArrowDir;
  x: number;
  y: number;
  transform: string;
};
/** Visible arrows of a definition cell (the "none" ones and hidden exits are skipped). */
export function definitionArrows(cell: Cell, style: GridStyle, origin: Vec = noOrigin): DefinitionArrow[] {
  const w = cellAndBorderWidth(style);
  const res: DefinitionArrow[] = [];
  arrowPositions(cell).forEach(({ x, y }, i) => {
    const dir = cell.arrows[i];
    if (!dir || dir === "none" || y < 0) return;
    res.push({
      index: i,
      dir,
      x: origin.x + w * x,
      y: origin.y + w * y,
      transform: dir.startsWith("right") ? "rotate(180)scale(-1, -1)" : "scale(-1, 1)rotate(90)",
    });
  });
  return res;
}

/** The line between the two clues of a split definition cell, or null. */
export function definitionSplit(cell: Cell, style: GridStyle, origin: Vec = noOrigin) {
  if (cell.text.split("\n\n").length < 2) return null;
  const y = origin.y + splitPosition(cell) * cellWidth(style);
  return { x1: origin.x, x2: origin.x + cellWidth(style), y1: y, y2: y };
}
