<template>
  <div class="step-head">
    <div class="step-head-text">
      <span class="step-eyebrow">{{ $t("definitions.eyebrow", { done: progress.definitions, total: progress.totalSlots }) }}</span>
      <h2>{{ $t("steps.definitions") }}</h2>
    </div>
    <div class="nav-btns">
      <button type="button" class="mf-btn icon-btn" :aria-label="$t('definitions.previous')" :disabled="!clues.length"
        @click="move(-1)">↑</button>
      <button type="button" class="mf-btn icon-btn" :aria-label="$t('definitions.next')" :disabled="!clues.length"
        @click="move(1)">↓</button>
    </div>
  </div>

  <template v-if="active">
    <div class="step-row">
      <span class="step-title">{{ $t("definitions.counter", { i: activeIndex + 1, n: clues.length }) }}</span>
      <span class="step-meta"><span class="step-word">{{ active.word }}</span> · {{ cellName(active.cell) }}, {{ slotLabel(active) }} {{ active.dir === "vertical" ? "↓" : "→" }}</span>
    </div>
    <div class="step-section">
      <label class="def-label" :for="textareaId">{{ $t("definitions.textOf", { word: active.word }) }}</label>
      <textarea :id="textareaId" ref="textarea" class="def-text" rows="3" :value="active.text"
        @input="onInput(($event.target as HTMLTextAreaElement).value)"></textarea>
      <div class="step-row">
        <span class="step-meta">{{ $t("definitions.chars", { n: active.text.length }) }} · {{ $t("definitions.lines", { n: lineCount }, lineCount) }}</span>
        <div class="toggle-chips">
          <button type="button" class="toggle-chip" :aria-pressed="!!cellOf(active).spaceV" @click="toggleSplit">
            {{ $t("definitions.split") }}
          </button>
        </div>
      </div>
    </div>

    <div class="def-preview" :style="previewStyle" aria-hidden="true">
      <span v-for="(l, i) in previewLines" :key="i">{{ l }}</span>
    </div>

    <section class="step-section">
      <h3>{{ $t("definitions.suggestions") }}</h3>
      <Definition :grid="grid" :focus="cellOf(active)" :dir="active.dir" :style="style" />
    </section>
  </template>
  <p v-else class="step-empty">{{ clues.length ? $t("definitions.pick") : $t("definitions.noClue") }}</p>

  <section class="step-section all-defs">
    <div class="step-row">
      <h3>{{ $t("definitions.all") }}</h3>
      <span class="step-meta">{{ $t("definitions.toWrite", { n: toWrite }, toWrite) }}</span>
    </div>
    <ul class="def-list">
      <li v-for="(c, i) in clues" :key="c.key">
        <button type="button" :class="['def-row', i === activeIndex && 'def-row--active']" @click="select(i)">
          <span class="def-pos mf-mono">{{ cellName(c.cell) }} {{ c.dir === "vertical" ? "↓" : "→" }}</span>
          <span class="def-word mf-mono">{{ c.word }}</span>
          <span :class="['def-clue', !c.text && 'def-clue--empty']">{{ c.text || $t("definitions.empty") }}</span>
        </button>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { Grid } from "grid";
import type { Cell, Direction, GridStyle, Vec } from "grid";
import Definition from "../sidebars/Definition.vue";
import type { GridProgress } from "../../js/gridProgress";
import { gridSlots, slotFeeds } from "../../js/gridProgress";
import { cellName, slotIndex, slotPattern } from "../../js/slots";
import { layoutDefinitionText } from "../../js/definitionLayout";
import "./steps.css";

type Clue = {
  key: string;
  cell: Vec;
  /** paragraph of the cell text holding this clue */
  line: number;
  dir: Direction;
  start: Vec;
  word: string;
  text: string;
};

const props = defineProps<{
  grid: Grid;
  focus: Cell;
  style: GridStyle;
  progress: GridProgress;
  version: number;
}>();
const emit = defineEmits<{
  (event: "update"): void;
  (event: "focus", cell: Cell, dir: Direction): void;
}>();
const { t } = useI18n();
const textareaId = `def-text-${Math.random().toString(36).slice(2, 8)}`;
const textarea = ref<HTMLTextAreaElement | null>(null);

/** One clue per word fed by exactly one arrow, in reading order of their cell. */
const clues = computed<Clue[]>(() => {
  props.version;
  const res: Clue[] = [];
  for (const { bounds, dir } of gridSlots(props.grid)) {
    const feeds = slotFeeds(props.grid, bounds, dir);
    if (feeds.length !== 1) continue;
    const f = feeds[0];
    res.push({
      key: `${f.x}-${f.y}-${f.arrowIndex}`,
      cell: { x: f.x, y: f.y },
      line: f.arrowIndex === 2 ? 1 : 0,
      dir,
      start: bounds.start,
      word: slotPattern(bounds),
      text: f.text,
    });
  }
  return res.sort((a, b) => a.cell.y - b.cell.y || a.cell.x - b.cell.x || a.line - b.line);
});
const toWrite = computed(() => clues.value.filter((c) => !c.text).length);

const activeKey = ref("");
const activeIndex = computed(() => clues.value.findIndex((c) => c.key === activeKey.value));
const active = computed(() => clues.value[activeIndex.value]);

// Clicking a definition cell on the grid selects its first clue.
watch(
  () => [props.focus.x, props.focus.y, props.focus.definition],
  () => {
    if (!props.focus.definition) return;
    if (active.value && Grid.equal(active.value.cell, props.focus)) return;
    const c = clues.value.find((c) => Grid.equal(c.cell, props.focus));
    if (c) activeKey.value = c.key;
  },
  { immediate: true }
);

function cellOf(c: Clue): Cell {
  return props.grid.cells[c.cell.y][c.cell.x];
}
function slotLabel(c: Clue) {
  return t(c.dir === "vertical" ? "fill.column" : "fill.row", { n: c.dir === "vertical" ? c.start.x : c.start.y });
}
function select(i: number) {
  const c = clues.value[i];
  if (!c) return;
  activeKey.value = c.key;
  emit("focus", cellOf(c), c.dir);
  nextTick(() => textarea.value?.focus());
}
function move(delta: number) {
  const n = clues.value.length;
  if (!n) return;
  select(((activeIndex.value < 0 ? -1 : activeIndex.value) + delta + n) % n);
}
function onInput(value: string) {
  const c = active.value;
  if (!c) return;
  const cell = cellOf(c);
  const paragraphs = (cell.text || "").split("\n\n");
  while (paragraphs.length <= c.line) paragraphs.push("");
  paragraphs[c.line] = value;
  props.grid.setText(cell, layoutDefinitionText(paragraphs.join("\n\n"), props.style));
  emit("update");
}
function toggleSplit() {
  const c = active.value;
  if (!c) return;
  const cell = cellOf(c);
  props.grid.setSpaceV(cell, !cell.spaceV);
  emit("update");
}

const lineCount = computed(() => (active.value?.text ? active.value.text.split("\n").length : 0));
const previewLines = computed(() => (active.value ? (cellOf(active.value).text || "").split("\n") : []));
const previewStyle = computed(() => ({
  background: props.style.definition.backgroundColor,
  color: props.style.definition.color,
}));
</script>

<style scoped>
.nav-btns {
  display: flex;
  gap: 6px;
}

.icon-btn {
  width: 36px;
  height: 36px;
  padding: 0;
}

.def-label {
  font-size: 13px;
  font-weight: 600;
}

.def-text {
  font: inherit;
  font-size: 15px;
  width: 100%;
  box-sizing: border-box;
  padding: 10px 12px;
  border: 1px solid var(--mf-line-strong);
  border-radius: var(--mf-radius-md);
  resize: vertical;
  color: var(--mf-ink);
  background: var(--mf-surface);
}

.def-preview {
  align-self: center;
  width: 96px;
  height: 96px;
  box-sizing: border-box;
  border: 1px solid #000;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-family: 'Roboto Condensed', 'Arial Narrow', sans-serif;
  font-size: 11px;
  line-height: 1.15;
  text-transform: uppercase;
  padding: 4px;
  overflow: hidden;
}

.all-defs {
  border-top: 1px solid var(--mf-line);
  padding-top: 14px;
}

.def-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.def-row {
  font: inherit;
  cursor: pointer;
  width: 100%;
  display: grid;
  grid-template-columns: 48px 84px 1fr;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--mf-radius-md);
  border: 1px solid transparent;
  background: transparent;
  text-align: left;
  color: var(--mf-ink);
  font-size: 13px;
}

.def-row:hover {
  background: var(--mf-paper);
}

.def-row--active {
  border-color: var(--mf-primary);
  background: var(--mf-primary-soft);
}

.def-pos {
  font-size: 11.5px;
  color: var(--mf-ink-2);
}

.def-word {
  font-size: 12.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
}

.def-clue {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-transform: uppercase;
  font-size: 12px;
}

.def-clue--empty {
  text-transform: none;
  color: var(--mf-on-accent);
  font-style: italic;
}
</style>
