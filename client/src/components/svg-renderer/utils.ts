import {
  ArrowDir,
  Cell,
  GridStyle,
  Vec,
  cellAndBorderWidth,
  cellWidth,
  outerBorderWidth,
} from "grid";
import { computed, unref } from "vue";
import { definitionCellLayout } from "../../js/definitionLayout";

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
 * Font size of a definition cell's text in grid units with the style's
 * `size` (the size of the old fixed layouts; adaptive layouts pick their
 * own size per clue, see definitionCellLayout).
 */
export function definitionTextSize(style: GridStyle) {
  return (style.grid.cellSize / 4) * style.definition.size;
}
export function useSvgSizes(props: Props) {
  const cellSizeC = computed(() => cellSize(props));
  const textSize = computed(() => props.style.grid.cellSize * (props.zoom || 1));
  const textFont = computed(() => `${textSize.value}px roboto`);
  const defSize = computed(() => +Number(definitionTextSize(props.style) * (props.zoom || 1)).toFixed(1));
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
  "font-size": number;
  "dominant-baseline": "hanging";
  class: "definition";
};
/**
 * Lines of text of a definition cell, with their positions and font sizes
 * (see definitionCellLayout: the size adapts to each clue).
 * The returned objects are bound as attributes of an SVG <text>.
 */
export function definitionLines(cell: Cell, style: GridStyle, origin: Vec = noOrigin): DefinitionLine[] {
  const layout = definitionCellLayout(cell.text, style);
  const x = origin.x + cellWidth(style) / 2;
  return layout.halves.flatMap((half) =>
    half.lines.map((text, i) => ({
      text,
      x,
      y: origin.y + half.ys[i],
      "font-size": half.fontSize,
      "dominant-baseline": "hanging" as const,
      class: "definition" as const,
    }))
  );
}

/**
 * Where the arrows of a definition cell start, as ratios of
 * cellAndBorderWidth, indexed like cell.arrows (y < 0: no such exit).
 */
export function definitionArrowPositions(cell: Cell, style: GridStyle): Vec[] {
  return definitionCellLayout(cell.text, style).rightYs
    .map((y) => ({ x: 1, y }))
    .concat({ x: 0.5, y: 1 });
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
  definitionArrowPositions(cell, style).forEach(({ x, y }, i) => {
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
  const split = definitionCellLayout(cell.text, style).split;
  if (split === null) return null;
  const y = origin.y + split;
  return { x1: origin.x, x2: origin.x + cellWidth(style), y1: y, y2: y };
}
