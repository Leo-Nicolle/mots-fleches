<template>
  <div class="gridhighlightcontainer" ref="container">
    <span v-if="false" class="lines">
      <span style="top: 102.5px; background-color: blue" />

      <span style="top: 56.6px" />
      <span style="top: 136px" />
    </span>
    <span v-if="false" class="v-lines">
      <span />
      <span style="transform: translate(10px,29px);" />
      <span style="transform: translate(20px,58px);" />
      <span style="transform: translate(30px,87px);" />
      <span style="transform: translate(40px,116px);" />
      <span style="transform: translate(50px,145px);" />
      <span style="transform: translate(60px,174px);" />
    </span>
    <span class="heatmap" v-if="mode === 'heatmap'">
      <canvas ref="heatmapref" />
    </span>
    <span class="heatmap" v-if="mode === 'theme'">
      <canvas ref="themeHeatref" />
    </span>
    <span v-for="{ style, key, problem } in highlights" :class="`problem ${problem}`" :key="key" :style="style">
    </span>
    <span v-for="{ style, key, kind } in blockedBoxes" :class="kind" :key="key" :style="style"></span>
    <span v-for="{ style, key } in mentionBoxes" class="mention" :key="key" :style="style"></span>
    <span class="gridhighlight" v-if="visible && tooltip">
      <span class="highlight"> </span>
    </span>
    <span v-if="visible && tooltip" :class="['tooltip', { 'tooltip--interactive': interactive }]" :style="tooltipStyle"
      @mouseenter="hovered = true" @mouseleave="hovered = false">
      <span v-if="tooltip === 'unknown'">
        <n-button @click="add" circle> + </n-button>
        {{ $t("tooltips.add", { word }) }}
      </span>
      <span v-if="tooltip === 'incomplete'">
        {{ word }} {{ $t("tooltips.incomplete") }}
      </span>
      <span v-if="tooltip === 'nodef'">
        {{ word }} {{ $t("tooltips.nodef") }}</span>
      <span v-if="tooltip === 'noarrow'">
        {{ word }} {{ $t("tooltips.noarrow") }}</span>
      <span v-if="tooltip === 'too-many-arrows'">
        {{ word }} {{ $t("tooltips.toomanyarrows") }}</span>
      <span v-if="tooltip === 'heatmap' && (hotLetters.length || cellHeat.length)">
        {{ hotLetters }}
      </span>
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, toRaw, watch, watchEffect } from "vue";
import {
  Cell,
  Direction,
  Grid,
  GridStyle,
  GridValidity,
  nullCell,
} from "grid";
import throttle from "lodash.throttle";
import {
  cellAndBorderSize,
  useTransform,
} from "./utils";
import { heatBucket, heatColors } from "../../theme/heat";
import { overlay } from "../../theme/tokens";
import type { HandAnalysis } from "../../worker/utils/hand";
import type { BlockedSlot } from "../../js/slots";
import type { Mention } from "../../js/mentions";
import { api } from "../../api";
import { Mode } from "../../types";
import { workerController } from "../../worker";
import { onMounted } from "vue";


/**
 * Button to add words from the grid to the dictionnary
 */
const props = defineProps<{
  /**
   * The grid to edit
   */
  cell: Cell;
  /** Mouse position over the grid (viewport px): where the tooltip shows. */
  pointer: { x: number; y: number };
  /** AC-3 analysis of the grid (heatmap and blocked squares). */
  analysis: HandAnalysis | null;
  /** Slots blocking the grid, outlined on the heatmap. */
  blocked?: BlockedSlot[];
  /** Outline the blocking slots in a mode without heatmap (which draws its own). */
  outlineBlocked?: boolean;
  mode: Mode;
  grid: Grid;
  style: GridStyle;
  zoom: number;
  offset: [number, number];
  dir: Direction;
  themeHeat?: { x: number; y: number; domain: number }[];
  recommendedSlot?: { x: number; y: number }[];
  /** Words / cells hovered in the aside. */
  mentions?: Mention[];
}>();
const emit = defineEmits<{
  /**
   * The grid has been updated
   */
  (event: "update"): void;
}>();
const word = ref("");
const heatmapref = ref<HTMLCanvasElement>(null);
const themeHeatref = ref<HTMLCanvasElement | null>(null);
const heatmapTransform = ref("");
const transform = ref("");
const hovered = ref(false);
const hotLetters = ref("");
const cellHeat = ref("");
const width = ref<string | number>(0);
const validity = ref<GridValidity>();
const height = ref<string | number>(0);
const visible = computed(() => {
  return !Grid.equal(props.cell, nullCell) && !props.cell.definition;
});
const cellWidth = ref(0);
const tooltip = ref<string>("");
/** Word under the pointer (direction and first cell). */
const wordKey = ref("");
const container = ref<HTMLDivElement | null>(null);
/** The tooltip of an unknown word holds the "add to dictionary" button. */
const interactive = computed(() => tooltip.value === "unknown");
const tooltipStyle = ref<Record<string, string>>({});
function refreshValidity() {
  workerController.checkGrid(props.grid);
}
const throttledRefresValidity = throttle(refreshValidity, 60);
workerController.on("check-result", (data) => {
  validity.value = data;
});

watchEffect(() => {
  if (hovered.value) return;
  if (props.mode === "heatmap") {
    width.value = cellAndBorderSize(props, 1);
    height.value = cellAndBorderSize(props, 1);
    word.value = "";
    transform.value = useTransform(props, props.cell);
    heatmapTransform.value = useTransform(props, props.grid.cells[0][0]);
    cellWidth.value = Number(cellAndBorderSize(props, 1).slice(0, -2));
    tooltip.value = "heatmap";
    return;
  }
  if (props.mode === "theme") {
    cellWidth.value = Number(cellAndBorderSize(props, 1).slice(0, -2));
    heatmapTransform.value = useTransform(props, props.grid.cells[0][0]);
    width.value = 0;
    height.value = 0;
    transform.value = "";
    tooltip.value = "";
    return;
  }
  const bounds = props.grid.getBounds(props.cell, props.dir);
  if (!bounds || !bounds.length || bounds.length === 1 || !validity.value) {
    transform.value = "";
    width.value = 0;
    height.value = 0;
    tooltip.value = "";
    return;
  }
  const { cells, length } = bounds;
  wordKey.value = `${props.dir}-${bounds.start.y}-${bounds.start.x}`;
  word.value = cells.map((cell) => cell.text).join("");
  width.value = cellAndBorderSize(
    props,
    props.dir === "horizontal" ? length : 1
  );
  height.value = cellAndBorderSize(
    props,
    props.dir === "horizontal" ? 1 : length
  );
  transform.value = useTransform(props, cells[0]);
  const cellVal =
    validity.value[props.dir][`${bounds.start.y}-${bounds.start.x}`];
  tooltip.value = cellVal ? cellVal.problem : "";
});

/**
 * Shows the tooltip at the pointer. It follows the mouse, except when it holds
 * a button: it then stays where the pointer entered the word, to be reachable.
 */
watch([() => props.pointer, tooltip, wordKey], ([pointer, kind, key], [, oldKind, oldKey]) => {
  if (!container.value || hovered.value) return;
  if (interactive.value && kind === oldKind && key === oldKey) return;
  const rect = container.value.getBoundingClientRect();
  const x = pointer.x - rect.left;
  const y = pointer.y - rect.top;
  // On the right half of the grid it opens to the left, to stay on screen.
  const shiftX = x > rect.width / 2 ? "-100%" : "0";
  // No gap above the pointer when interactive: the mouse must not cross another word.
  const gap = interactive.value ? 0 : 8;
  tooltipStyle.value = {
    left: `${x}px`,
    top: `${y - gap}px`,
    transform: `translate(${shiftX}, -100%)`,
  };
});

const highlights = computed(() => {
  if (!validity.value || props.mode !== 'check') return [];
  const res = Object.entries(validity.value[props.dir])
    .map(([key, { problem }]) => {
      const [y, x] = key.split("-").map(Number);
      const bounds = props.grid.getBounds({ x, y }, props.dir);
      return {
        key,
        style: {
          width: cellAndBorderSize(
            props,
            props.dir === "horizontal" ? bounds.length : 1
          ),
          height: cellAndBorderSize(
            props,
            props.dir === "horizontal" ? 1 : bounds.length
          ),
          transform: useTransform(props, bounds.cells[0])
        },
        problem,
      };
    });
  return res;
});

const mentionBoxes = computed(() =>
  [...new Map((props.mentions ?? []).map((m) => [`${m.x}-${m.y}-${m.length > 1 ? m.dir : ""}-${m.length}`, m]))].map(([key, m]) => ({
    key,
    style: {
      width: cellAndBorderSize(props, m.dir === "horizontal" ? m.length : 1),
      height: cellAndBorderSize(props, m.dir === "horizontal" ? 1 : m.length),
      transform: useTransform(props, m as unknown as Cell),
    },
  }))
);

/** The squares to blame, then an outline around each blocking slot. */
const blockedBoxes = computed(() => {
  if (!props.outlineBlocked) return [];
  const box = (kind: string, cell: { x: number; y: number }, w: number, h: number) => ({
    kind,
    key: `${kind}-${cell.x}-${cell.y}-${w}-${h}`,
    style: {
      width: cellAndBorderSize(props, w),
      height: cellAndBorderSize(props, h),
      transform: useTransform(props, cell as Cell),
    },
  });
  const blocked = props.blocked ?? [];
  const causes = new Map(blocked.flatMap((b) => b.causes).map((c) => [`${c.x},${c.y}`, c]));
  return [
    ...[...causes.values()].map((c) => box("blocked-cause", c, 1, 1)),
    ...blocked.map(({ bounds, dir }) =>
      box("blocked-slot", bounds.cells[0], dir === "horizontal" ? bounds.length : 1, dir === "horizontal" ? 1 : bounds.length)
    ),
  ];
});

function getLetters(cell: Cell, analysis: HandAnalysis | null) {
  if (!analysis || !cell) return "";
  const cellLetters = analysis.letters[cell.y]?.[cell.x];
  if (!cellLetters) return "";
  const letters = Object.entries(cellLetters).sort(
    ([_, a], [__, b]) => b - a
  );
  return letters
    .slice(0, 5)
    .filter(([_, proba]) => proba > 0.01)
    .map(([l, proba]) => `${l}: ${proba}`)
    .join(", ");
}

async function refreshHeatmap() {
  // Number of words that can still go through each cell, bucketed like the
  // legend under the grid (≥ 200 / 50–200 / < 50 / none).
  const letters = props.analysis?.letters ?? [];
  const canvas = heatmapref.value;
  const width = cellWidth.value;
  if (canvas && width) {
    canvas.width = width * props.grid.cols;
    canvas.height = width * props.grid.rows;
    canvas.style.width = `${width * props.grid.cols}px`;
    canvas.style.height = `${width * props.grid.rows}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < props.grid.rows; y++) {
      for (let x = 0; x < props.grid.cols; x++) {
        const cell = props.grid.cells[y][x];
        const l = letters[y]?.[x];
        if (!l || cell.definition || cell.text) continue;
        const total = Object.values(l).reduce((acc, v) => acc + v, 0);
        ctx.fillStyle = heatColors[heatBucket(total)];
        ctx.fillRect(x * width, y * width, width, width);
      }
    }
    // Blocked slots: the squares to blame, then an outline around the slot.
    for (const b of props.blocked ?? []) {
      ctx.fillStyle = overlay.heatNone;
      for (const c of b.causes) {
        if (props.grid.cells[c.y]?.[c.x]?.text) ctx.fillRect(c.x * width, c.y * width, width, width);
      }
      const first = b.bounds.cells[0];
      const last = b.bounds.cells[b.bounds.cells.length - 1];
      ctx.strokeStyle = overlay.blockedOutline;
      ctx.lineWidth = 3;
      ctx.strokeRect(
        first.x * width + 1.5,
        first.y * width + 1.5,
        (last.x - first.x + 1) * width - 3,
        (last.y - first.y + 1) * width - 3
      );
    }
  }
}

watchEffect(() => {
  hotLetters.value = getLetters(props.cell, props.analysis);
  refreshHeatmap();
  refreshThemeHeat();
});
watch(() => [props.mode, props.grid], () => {
  throttledRefresValidity();
});
onMounted(() => {
  throttledRefresValidity();
});
function refreshThemeHeat() {
  const canvas = themeHeatref.value;
  const width = cellWidth.value;
  if (!canvas || !width) return;

  const heat = props.themeHeat || [];
  const byCell = new Map<string, number>();
  let maxDomain = 1;
  for (const h of heat) {
    byCell.set(`${h.x},${h.y}`, h.domain);
    if (h.domain > maxDomain) maxDomain = h.domain;
  }
  const norm = Math.log(maxDomain + 1);

  canvas.width = width * props.grid.cols;
  canvas.height = width * props.grid.rows;
  canvas.style.width = `${width * props.grid.cols}px`;
  canvas.style.height = `${width * props.grid.rows}px`;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (let y = 0; y < props.grid.rows; y++) {
    for (let x = 0; x < props.grid.cols; x++) {
      const cell = props.grid.cells[y][x];
      if (cell.definition || cell.text.length) continue;
      const domain = byCell.get(`${x},${y}`);
      if (domain === undefined) continue;

      if (domain === 0) {
        ctx.fillStyle = overlay.heatNone;
      } else {
        // Small domain = most constrained = complete first → stronger magenta.
        const urgency = 1 - Math.log(domain) / norm;
        ctx.fillStyle = `rgba(216,71,151,${(0.1 + 0.35 * urgency).toFixed(3)})`;
      }
      ctx.fillRect(x * width, y * width, width, width);
    }
  }

  // Highlight the recommended next slot with a solid border.
  const slot = props.recommendedSlot || [];
  if (slot.length) {
    ctx.strokeStyle = overlay.slotOutline;
    ctx.lineWidth = 3;
    ctx.strokeRect(
      Math.min(...slot.map((c) => c.x)) * width,
      Math.min(...slot.map((c) => c.y)) * width,
      (Math.max(...slot.map((c) => c.x)) - Math.min(...slot.map((c) => c.x)) + 1) * width,
      (Math.max(...slot.map((c) => c.y)) - Math.min(...slot.map((c) => c.y)) + 1) * width
    );
  }
}

function add() {
  api.db.pushWord(toRaw(word.value)).then(() => {
    tooltip.value = "";
    // the tooltip is removed under the mouse: no mouseleave will come
    hovered.value = false;
    emit("update");
  });
}
/*
"rgba(255, 107, 107, 0.8)",
"rgba(255, 209, 102, 0.8)",
"rgba(6, 214, 160, 0.8)",
"rgba(17, 138, 178, 0.8)",
"rgba(255, 127, 80, 0.8)",
"rgba(94, 96, 206, 0.8)"
*/
</script>

<style>
.gridhighlightcontainer {
  position: relative;
  pointer-events: none;
  display: grid;
}

.gridhighlightcontainer>* {
  grid-area: 1 / 1 / 1 / 1;
}

.gridhighlightcontainer>.gridhighlight {
  top: 0;
  left: 0;
  padding: 0;
  margin: 0;
  height: v-bind(height);
  max-height: v-bind(height);
  transform: v-bind(transform);
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 10px;
  pointer-events: none;
}

.gridhighlightcontainer>.gridhighlight>.highlight {
  width: v-bind(width);
  height: v-bind(height);
  outline: 3px solid var(--mf-primary);
  outline-offset: -1px;
  border-radius: 3px;
}

.gridhighlightcontainer>.tooltip {
  pointer-events: none;
  position: absolute;
  z-index: 10;
  padding: 6px 10px;
  background-color: var(--mf-surface);
  color: var(--mf-ink);
  font-size: 13px;
  border: 1px solid var(--mf-line);
  border-radius: 8px;
  box-shadow: 0 8px 20px -12px rgba(14, 47, 49, .45);
  display: flex;
  align-content: flex-start;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.gridhighlightcontainer>.tooltip--interactive {
  pointer-events: auto;
}

.gridhighlightcontainer>.heatmap {
  position: relative;
  top: 0;
  left: 0;
  transform: v-bind(heatmapTransform);
  pointer-events: none;
}

.gridhighlightcontainer>.lines {
  position: relative;
}

.gridhighlightcontainer>.lines>span {
  width: 1500px;
  height: 1px;
  background-color: red;
  position: absolute;
}

.gridhighlightcontainer>.v-lines {
  position: relative;
}

.gridhighlightcontainer>.v-lines>span {
  left: 204px;
  width: 102px;
  height: 29px;
  background-color: red;
  position: absolute;
  opacity: 0.5;
}

.problem {
  z-index: -1;
}

.gridhighlightcontainer>.mention {
  pointer-events: none;
  background: color-mix(in srgb, var(--mf-primary) 22%, transparent);
  outline: 3px solid var(--mf-primary);
  outline-offset: -1px;
  border-radius: 3px;
}

.gridhighlightcontainer>.blocked-cause {
  pointer-events: none;
  background: v-bind("overlay.heatNone");
}

.gridhighlightcontainer>.blocked-slot {
  pointer-events: none;
  box-sizing: border-box;
  background: color-mix(in srgb, var(--mf-error) 12%, transparent);
  border: 3px solid v-bind("overlay.blockedOutline");
}

.problem.incomplete {
  background-color: rgba(130, 9, 51, .16);
}

.problem.unknown {
  background-color: rgba(130, 9, 51, .42);
}

.problem.nodef {
  background-color: rgba(47, 156, 149, .28);
}

.problem.noarrow {
  background-color: rgba(150, 186, 240, .7);
}

.problem.too-many-arrows {
  background-color: rgba(216, 71, 151, .30);
}
</style>
