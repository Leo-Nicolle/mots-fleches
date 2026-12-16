<template>
  <svg ref="container" class="grid" :viewBox="`${-outerLineStroke} ${-outerLineStroke} ${gridTotalWidth(
    grid,
    style
  )} ${gridTotalHeight(grid, style)}`" :width="`${gridTotalWidth(grid, style) / (zoom || 1)}px`"
    :height="`${gridTotalHeight(grid, style) / (zoom || 1)}px`" @click="onClick" @dblclick="onDblClick"
    @mousemove="onMouseMove"
    @mouseout="onMouseLeave" xmlns="http://www.w3.org/2000/svg">
    <FontLoader :value="style.definition" />
    <FontLoader v-if="isSolutionStyle(style)" :value="style.solutions" />
    <defs></defs>
    <g class="cells" text-anchor="middle" alignment-baseline="middle" dominant-baseline="hanging">
      <g v-for="(cell, i) in textCells" :key="i" :class="getCellClass(cell, focus)">
        <rect :x="cellAndBorderWidth(style) * cell.x" :y="cellAndBorderWidth(style) * cell.y" :width="cellWidth(style)"
          :height="cellWidth(style)" :fill="exportOptions.fills && cell.definition
            ? defBackgroundColor
            : 'none'
            " />
        <g v-if="cell.definition && exportOptions.definitions">
          <text v-for="(sp, k) in lines(cell)" :key="k" :line-height="defSize" :font-size="defSize"
            :font-family="defFontFamily" :font-weight="defFontWeight" :fill="defColor" v-bind="sp">
            {{ sp.text }}
          </text>
        </g>
        <text :x="xText(cell)" :y="yText(cell) + textSize / 2 + offset" :alignment-baseline="alignBs" :dominant-baseline="alignBs"
          :font-family="textFontFamily" :font-weight="textFontWeight" :fill="textFontColor" :font-size="textSize"
          :fill-opacity="isPale(cell) ? 0.3 : undefined" :class="{ forced: isForced(cell) }"
          v-else-if="!cell.definition && exportOptions.texts">
          {{ cell.text || cell.suggestion || forcedAt(cell) }}
        </text>
      </g>
    </g>
    <rect v-if="exportOptions.outerBorders" :x="-outerLineStroke / 2" :y="-outerLineStroke / 2"
      :width="gridTotalWidth(grid, style) - outerLineStroke" :height="gridTotalHeight(grid, style) - outerLineStroke"
      :stroke-width="outerLineStroke" :stroke="outerLineColor" fill="none" stroke-miterlimit="10" class="outerRect" />
    <g class="lines">
      <line v-for="i in rows.length - 1" :key="i" :x1="0" :y1="i * cellWidth(style) + (i - 0.5) * borderWidth(style)"
        :x2="gridWidth(grid, style)" :y2="i * cellWidth(style) + (i - 0.5) * borderWidth(style)" fill="none"
        :stroke-width="lineStroke" stroke-miterlimit="10" :stroke="lineColor" />
      <line v-for="i in cols.length - 1" :key="i" :x1="i * cellWidth(style) + (i - 0.5) * borderWidth(style)" :y1="0"
        :x2="i * cellWidth(style) + (i - 0.5) * borderWidth(style)" :y2="gridHeight(grid, style)" fill="none"
        :stroke-width="lineStroke" stroke-miterlimit="10" :stroke="lineColor" />
    </g>
    <g class="arrows" stroke-linecap="round" stroke-width="10" fill="none" :stroke="style.arrow.color"
      v-if="exportOptions.arrows">
      <g v-for="(arrow, i) in arrows" :key="i"
        :transform="`translate(${arrow.x},${arrow.y})scale(${arrowScale},${arrowScale})`">
        <path :class="arrow.dir" :d="getD(arrow.dir)" :transform="arrow.transform" />
      </g>
    </g>

    <g class="splits" v-if="exportOptions.splits">
      <line v-for="(line, i) in splits" :key="i" :x1="line.x1" :y1="line.y1" :x2="line.x2" :y2="line.y2" class="split"
        :stroke-width="lineStroke" stroke-miterlimit="10" :stroke="lineColor" />
    </g>
    <g class="spaces" v-if="exportOptions.spaces">
      <line v-for="(line, i) in spaces" :key="i" :x1="line.x1" :y1="line.y1" :x2="line.x2" :y2="line.y2" class="space"
        :stroke-width="spaceStroke" stroke-miterlimit="10" :stroke="lineColor" />
    </g>
  </svg>
</template>

<script setup lang="ts">
import FontLoader from "../fonts/FontLoader.vue";
import { ref, computed, nextTick } from "vue";
import { getD } from "../../js/paths";
import {
  Grid,
  GridStyle,
  gridWidth,
  gridHeight,
  gridTotalWidth,
  gridTotalHeight,
  cellAndBorderWidth,
  borderWidth,
  cellWidth,
  Cell,
  nullCell,
  SolutionStyle,
  isSolutionStyle,
} from "grid";
import { ExportOptions } from "../../types";
import { definitionArrows, definitionLines, definitionSplit, definitionTextSize } from "./utils";
import { getCellClass } from "../../js/utils";
/**
 * Component to render a grid as an SVG
 */
const container = ref<SVGSVGElement>(null as unknown as SVGSVGElement);
const props = defineProps<{
  /**
   * The grid to render
   */
  grid: Grid;
  /**
   * The style of the grid
   */
  style: SolutionStyle | GridStyle;
  /**
   * The focused cell (can be nullCell)
   */
  focus: Cell;
  /**
   * What to display or not (arrows, definitions, etc.)
   */
  exportOptions: Partial<ExportOptions>;
  /**
   * The zoom level
   */
  zoom?: number;
  /**
   * Letters the solver proved are the only ones left in empty cells, keyed
   * `x,y`: drawn faded until the user (or a word) writes them.
   */
  forced?: Map<string, string>;
}>();
function forcedAt(cell: Cell) {
  return props.forced?.get(`${cell.x},${cell.y}`) ?? "";
}
function isForced(cell: Cell) {
  return !cell.text && !cell.suggestion && !!forcedAt(cell);
}
/** A letter nobody wrote yet: forced by the solver, or only proposed. */
function isPale(cell: Cell) {
  return !cell.text && (!!cell.suggestion || !!forcedAt(cell));
}
const emit = defineEmits<{
  /**
   * Emitted when a cell is clicked
   */
  (event: "focus", value: Cell): void;
  /**
   * Emitted when mousemove on a cell
   */
  (event: "hover", value: Cell, evt: MouseEvent): void;
  /**
   * Emitted when a text cell is double-clicked
   */
  (event: "toggle-direction"): void;
}>();
const rows = computed(() =>
  new Array(props.grid.rows).fill(0).map((e, i) => i)
);
const cols = computed(() =>
  new Array(props.grid.cols).fill(0).map((e, i) => i)
);
const textCells = computed(() =>
  props.grid.cells.flat().filter((c) => c.definition || props.exportOptions.texts)
);
const arrowScale = computed(() => 0.01 * props.style.arrow.size);
const lineStroke = computed(() => props.style.grid.borderSize);
const lineColor = computed(() => props.style.grid.borderColor);
const spaceStroke = computed(() => props.style.grid.spaceSize);
const outerLineStroke = computed(() => props.style.grid.outerBorderSize);
const outerLineColor = computed(() => props.style.grid.outerBorderColor);
const alignBs = computed(() => props.style.solutions.alignmentBaseline);
const offset = computed(() => props.style.solutions.offset);
const defSize = computed(() => definitionTextSize(props.style));
const textSize = computed(() => {
  return (
    (isSolutionStyle(props.style) ? props.style.solutions.size : 1) *
    props.style.grid.cellSize
  );
});
const textFontFamily = computed(() => props.style.solutions.family);
const textFontWeight = computed(() => props.style.solutions.weight);
const textFontColor = computed(() => props.style.solutions.color);
const defFontFamily = computed(() => `${props.style.definition.family}`);
const defFontWeight = computed(() => `${props.style.definition.weight}`);

const defBackgroundColor = computed(
  () => props.style.definition.backgroundColor
);
const defColor = computed(() => props.style.definition.color);

/** Top-left corner of a cell in the grid. */
function cellOrigin(cell: Cell) {
  return {
    x: cellAndBorderWidth(props.style) * cell.x,
    y: cellAndBorderWidth(props.style) * cell.y,
  };
}
/**
 * The arrows to display
 */
const arrows = computed(() =>
  props.grid.cells
    .flat()
    .filter((c) => c.definition && c.arrows.length > 0)
    .flatMap((cell) => definitionArrows(cell, props.style, cellOrigin(cell)))
);
/**
 * The splits to display
 */
const splits = computed(() =>
  props.grid.cells
    .flat()
    .filter((c) => c.definition)
    .map((cell) => definitionSplit(cell, props.style, cellOrigin(cell)))
    .filter((l): l is NonNullable<typeof l> => !!l)
);
/**
 * The spaces to display
 */
const spaces = computed(() => {
  return props.grid.cells
    .flat()
    .filter((c) => !c.definition && (c.spaceH || c.spaceV))
    .reduce((spaces, cell) => {
      const xTop = cell.x * cellAndBorderWidth(props.style);
      const yTop = cell.y * cellAndBorderWidth(props.style);
      const width = cellWidth(props.style);
      if (cell.spaceH) {
        spaces.push({
          x1: xTop + width,
          x2: xTop + width,
          y1: yTop,
          y2: yTop + width,
        });
      }
      if (cell.spaceV) {
        spaces.push({
          y1: yTop + width,
          y2: yTop + width,
          x1: xTop,
          x2: xTop + width,
        });
      }
      return spaces;
    }, [] as { x1: number; x2: number; y1: number; y2: number; }[]);
});

function xText(cell: Cell) {
  return cell.x * cellAndBorderWidth(props.style) + cellWidth(props.style) / 2;
}
function yText(cell: Cell) {
  return cell.y * cellAndBorderWidth(props.style);
}
/**
 * For a definition cell,
 * computes the lines to display
 */
function lines(cell: Cell) {
  return definitionLines(cell, props.style, cellOrigin(cell));
}

function getCell(evt: MouseEvent) {
  const x = evt.offsetX - outerLineStroke.value;
  const y = evt.offsetY - outerLineStroke.value;
  const maxX = gridTotalWidth(props.grid, props.style) / (props.zoom || 1);
  const maxY = gridTotalHeight(props.grid, props.style) / (props.zoom || 1);
  const cWidth =
    container.value && container.value.getBoundingClientRect()
      ? container.value.getBoundingClientRect().width
      : gridTotalWidth(props.grid, props.style);
  const ratio = cWidth / gridTotalWidth(props.grid, props.style);
  if (x < 0 || y < 0 || x > maxX || y > maxY) {
    return nullCell;
  }
  const cY = Math.floor(y / cellAndBorderWidth(props.style) / ratio);
  const cX = Math.floor(x / cellAndBorderWidth(props.style) / ratio);
  if (cX < 0 || cX > props.grid.cols - 1 || cY < 0 || cY > props.grid.rows - 1) return nullCell;
  return props.grid.cells[cY][cX];
}
function onClick(evt: MouseEvent) {
  const cell = getCell(evt);
  if (!cell) return;
  emit("focus", cell);
}

function onDblClick(evt: MouseEvent) {
  const cell = getCell(evt);
  if (!cell || cell.definition) return;
  emit("toggle-direction");
}

function onMouseMove(evt: MouseEvent) {
  const cell = getCell(evt);
  if (!cell) return;
  emit("hover", cell, evt);
}
function onMouseLeave(evt: MouseEvent) {
  const cell = getCell(evt);
  if (!cell) return;
  emit("hover", cell, evt);
}
</script>

<style></style>