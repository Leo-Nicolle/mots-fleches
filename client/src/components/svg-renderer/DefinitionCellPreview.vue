<template>
  <svg class="def-cell-preview" :viewBox="`${outer - margin} ${outer - margin} ${size} ${size}`" :width="size * scale"
    :height="size * scale" xmlns="http://www.w3.org/2000/svg" role="group">
    <!--
      The cell is drawn by the grid renderer itself (Grid.vue, on a 1 × 1 copy
      of the grid), so the preview can't drift from the grid or the print.
      Grid.vue's own viewBox starts at -outer, so the cell sits at (outer, outer).
    -->
    <SvgGrid class="def-cell-preview-grid" :grid="mini" :style="style" :focus="nullCell"
      :export-options="exportOptions" :zoom="1" />
    <!-- Editor-only layers: the cell frame and one clickable zone per clue -->
    <g :transform="`translate(${outer},${outer})`">
      <rect :x="-border / 2" :y="-border / 2" :width="cw + border" :height="cw + border" fill="none"
        :stroke="style.grid.borderColor" :stroke-width="border" />
      <g class="def-cell-preview-zones">
        <rect v-for="z in zones" :key="z.line" :class="['zone', z.line === activeLine && 'zone--active']" :x="0"
          :y="z.y" :width="cw" :height="z.height" @click="emit('select', z.line)">
          <title>{{ z.label }}</title>
        </rect>
      </g>
    </g>
  </svg>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { Grid, cellWidth, nullCell } from "grid";
import type { Cell, GridStyle } from "grid";
import SvgGrid from "./Grid.vue";
import { definitionSplit } from "./utils";
import { defaultExportOptions } from "../../types";

/**
 * A single definition cell drawn exactly as on the printed grid, scaled up,
 * with clickable zones for its clues (editor UI, never printed).
 */
const props = withDefaults(
  defineProps<{
    cell: Cell;
    style: GridStyle;
    /** the clues of the cell: paragraph index and accessible label */
    clues: { line: number; label: string }[];
    /** paragraph of the active clue */
    activeLine?: number | null;
    /** CSS scale of the drawing */
    scale?: number;
    /** bumped by the parent when the cell text changes */
    version?: number;
  }>(),
  { activeLine: null, scale: 3, version: 0 }
);
const emit = defineEmits<{
  (event: "select", line: number): void;
}>();

const exportOptions = { ...defaultExportOptions, texts: false, outerBorders: false, highlight: false };
const cw = computed(() => cellWidth(props.style));
const border = computed(() => props.style.grid.borderSize);
const outer = computed(() => props.style.grid.outerBorderSize);
/** room around the cell for the arrows, which stick out of it as on the grid */
const margin = computed(() => Math.ceil(props.style.arrow.size * 1.3 + border.value));
const size = computed(() => cw.value + 2 * margin.value);

/** a 1 × 1 grid holding a copy of the cell */
const mini = computed(() => {
  props.version;
  const g = new Grid(1, 1);
  g.cells[0][0] = {
    ...props.cell,
    arrows: [...(props.cell.arrows || [])],
    x: 0,
    y: 0,
  };
  return g;
});

/** Top / bottom halves (at the split line when there is one), or the whole cell for a single clue. */
const zones = computed(() => {
  props.version;
  const sorted = [...props.clues].sort((a, b) => a.line - b.line);
  if (sorted.length < 2) {
    return sorted.map((c) => ({ ...c, y: 0, height: cw.value }));
  }
  const split = definitionSplit(props.cell, props.style);
  const y = split ? split.y1 : cw.value / 2;
  return sorted.slice(0, 2).map((c, i) => ({
    ...c,
    y: i === 0 ? 0 : y,
    height: i === 0 ? y : cw.value - y,
  }));
});
</script>

<style scoped>
.def-cell-preview {
  display: block;
  max-width: 100%;
  height: auto;
  overflow: hidden;
}

/* let the arrows stick out of the 1 × 1 grid, as they do on the grid */
.def-cell-preview-grid {
  overflow: visible;
}

.zone {
  fill: transparent;
  cursor: pointer;
}

.zone:hover {
  fill: rgba(23, 100, 95, .08);
}

.zone--active,
.zone--active:hover {
  fill: rgba(23, 100, 95, .14);
  stroke: var(--mf-primary);
  stroke-width: 1.2;
}
</style>
