<template>
  <div class="step-head">
    <div class="step-head-text">
      <span class="step-eyebrow">{{ $t("definitions.eyebrow", { done: progress.definitions, total: progress.clueSlots }) }}</span>
      <h2>{{ $t("steps.definitions") }}</h2>
    </div>
  </div>

  <div class="pager">
    <button type="button" class="mf-btn pager-btn" :aria-label="$t('definitions.previous')" :disabled="!clues.length"
      @click="move(-1)">‹ {{ $t("definitions.previousShort") }}</button>
    <span class="step-title pager-count" aria-live="polite">
      {{ active ? $t("definitions.counter", { i: activeIndex + 1, n: clues.length }) : "" }}
    </span>
    <button type="button" class="mf-btn pager-btn" :aria-label="$t('definitions.next')" :disabled="!clues.length"
      @click="move(1)">{{ $t("definitions.nextShort") }} ›</button>
  </div>

  <section v-if="active" class="step-section editor-block">
    <div class="step-row">
      <span class="step-title">{{ $t("arrows.cell", { cell: cellName(active.cell) }) }}</span>
      <span class="step-meta">{{ $t("arrows.clues", { n: cellClues.length }) }}</span>
    </div>

    <DefinitionCellPreview class="preview" :cell="activeCell!" :style="style" :clues="previewClues"
      :active-line="active.line" :version="version" :aria-label="$t('definitions.previewLabel', { cell: cellName(active.cell) })"
      @select="selectLine" />

    <div v-for="c in cellClues" :key="c.key" :class="['clue-field', c.key === active.key && 'clue-field--active']"
      @mouseenter="enter(mentionsOf(c))" @mouseleave="leave"
      :aria-current="c.key === active.key ? 'true' : undefined">
      <label class="clue-head" :for="fieldId(c)">
        <span v-if="showHalves" class="clue-half">{{ $t(c.line === 0 ? "definitions.top" : "definitions.bottom") }}</span>
        <svg class="clue-arrow" :viewBox="arrowViewBox(c.arrow)" aria-hidden="true">
          <path :d="getD(c.arrow)" :transform="arrowTransform(c.arrow)" />
        </svg>
        <span class="clue-dir">{{ $t(`fill.${c.dir}`) }}</span>
        <span class="mini-letters" :aria-label="c.word">
          <span v-for="(l, k) in c.letters" :key="k" aria-hidden="true">{{ l || "·" }}</span>
        </span>
      </label>
      <textarea :id="fieldId(c)" :ref="(el) => setFieldRef(c.key, el)" class="def-text"
        :rows="Math.min(6, Math.max(2, paragraphOf(c).split('\n').length))"
        :value="fieldValue(c)" :aria-label="$t('definitions.fieldLabel', { word: c.word, dir: $t(`fill.${c.dir}`) })"
        @focus="activate(c)" @input="onInput(c, ($event.target as HTMLTextAreaElement).value)"
        @keydown="onKeydown"></textarea>
    </div>

    <div class="step-row">
      <span class="step-meta">{{ $t("definitions.chars", { n: activeText.length }) }} · {{ $t("definitions.lines", { n: lineCount }, lineCount) }}</span>
      <div class="toggle-chips">
        <button type="button" class="toggle-chip" :aria-pressed="autoWrap" :title="$t('tooltips.autoLayout')"
          @click="toggleAutoWrap">
          <span aria-hidden="true">{{ autoWrap ? "✓" : "" }}</span>{{ $t("definitions.autoWrap") }}
        </button>
      </div>
    </div>
    <p class="step-note keys-hint">{{ $t("definitions.keys") }}</p>
  </section>
  <p v-else class="step-empty">{{ clues.length ? $t("definitions.pick") : $t("definitions.noClue") }}</p>

  <section v-if="active" class="step-section">
    <h3>{{ $t("definitions.suggestionsFor", { word: active.word }) }}</h3>
    <p class="step-note">
      {{ cellClues.length > 1
        ? $t("definitions.suggestionsHint", {
          half: $t(active.line === 0 ? "definitions.top" : "definitions.bottom"), word: active.word })
        : $t("definitions.suggestionsHintSingle", { word: active.word }) }}
    </p>
    <div class="suggestions">
      <Definition :grid="grid" :focus="activeCell!" :dir="active.dir" :style="style" :paragraph="active.line"
        :letters="active.letters" @update="emit('update')" />
    </div>
  </section>

  <details v-if="clues.length" class="all-defs" open>
    <summary class="step-row">
      <h3>{{ $t("definitions.all") }}</h3>
      <span class="step-meta">{{ $t("definitions.toWrite", { n: toWrite }, toWrite) }}</span>
    </summary>
    <ul class="def-groups">
      <li v-for="g in groups" :key="g.key" class="def-group">
        <span class="def-pos mf-mono">{{ cellName(g.cell) }}</span>
        <div class="def-group-rows">
          <button v-for="c in g.clues" :key="c.key" type="button"
            :class="['def-row', active && c.key === active.key && 'def-row--active']" v-on="hoverOn(mentionsOf(c))"
            @click="select(c)">
            <svg class="clue-arrow" :viewBox="arrowViewBox(c.arrow)" :aria-label="$t(`fill.${c.dir}`)">
              <path :d="getD(c.arrow)" :transform="arrowTransform(c.arrow)" />
            </svg>
            <span class="def-word mf-mono">{{ c.word }}</span>
            <span :class="['def-clue', !c.text && 'def-clue--empty']">{{ c.text || $t("definitions.empty") }}</span>
          </button>
        </div>
      </li>
    </ul>
  </details>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import type { ComponentPublicInstance } from "vue";
import { Grid, isSplited } from "grid";
import type { ArrowDir, Bounds, Cell, Direction, GridStyle, Vec } from "grid";
import Definition from "../sidebars/Definition.vue";
import DefinitionCellPreview from "../svg-renderer/DefinitionCellPreview.vue";
import type { GridProgress } from "../../js/gridProgress";
import { gridSlots, slotFeeds } from "../../js/gridProgress";
import { cellName } from "../../js/slots";
import { getD } from "../../js/paths";
import { matches } from "../../js/shortcuts";
import preferences from "../../js/preferences";
import type { Preferences } from "../../js/preferences";
import { layoutDefinitionText, relayoutWhenFontReady } from "../../js/definitionLayout";
import { displayParagraph, getParagraph, setParagraph } from "../../js/definitionText";
import { cellMention, slotMention, useMentions } from "../../js/mentions";
import { history } from "../../js/history";
import "./steps.css";

type Clue = {
  key: string;
  cell: Vec;
  /** paragraph of the cell text holding this clue (0 = top, 1 = bottom) */
  line: 0 | 1;
  arrowIndex: number;
  arrow: ArrowDir;
  dir: Direction;
  word: string;
  /** first cell of the target word */
  start: Vec;
  /** letters of the target word ('' for an empty cell) */
  letters: string[];
  text: string;
};

const props = defineProps<{
  grid: Grid;
  focus: Cell;
  dir: Direction;
  style: GridStyle;
  progress: GridProgress;
  version: number;
  /**
   * Which clue of the focused cell to open (`0` top, `1` bottom). The check step
   * passes it so a wrong definition opens in the field that holds it, not in
   * whichever clue comes first.
   */
  focusLine?: number;
}>();
const emit = defineEmits<{
  (event: "update"): void;
  (event: "focus", cell: Cell, dir: Direction): void;
}>();
const { enter, leave, hoverOn } = useMentions();
const uid = Math.random().toString(36).slice(2, 8);

/** One clue per word fed by exactly one arrow, in reading order of their cell. */
const clues = computed<Clue[]>(() => {
  props.version;
  const res: Clue[] = [];
  for (const { bounds, dir } of gridSlots(props.grid)) {
    const feeds = slotFeeds(props.grid, bounds, dir);
    if (feeds.length !== 1) continue;
    const f = feeds[0];
    const letters = bounds.cells.map((c) => c.text || "");
    res.push({
      key: `${f.x}-${f.y}-${f.arrowIndex}`,
      cell: { x: f.x, y: f.y },
      line: f.line,
      arrowIndex: f.arrowIndex,
      arrow: props.grid.cells[f.y][f.x].arrows[f.arrowIndex],
      dir,
      start: bounds.start,
      word: letters.map((l) => l || "·").join(""),
      letters,
      text: f.text,
    });
  }
  return res.sort(
    (a, b) => a.cell.y - b.cell.y || a.cell.x - b.cell.x || a.line - b.line || a.arrowIndex - b.arrowIndex
  );
});
const toWrite = computed(() => clues.value.filter((c) => !c.text).length);
/** clues grouped by cell, so both halves of a split cell show together */
const groups = computed(() => {
  const res: { key: string; cell: Vec; clues: Clue[] }[] = [];
  for (const c of clues.value) {
    const last = res[res.length - 1];
    if (last && Grid.equal(last.cell, c.cell)) last.clues.push(c);
    else res.push({ key: `${c.cell.x}-${c.cell.y}`, cell: c.cell, clues: [c] });
  }
  return res;
});

const activeKey = ref("");
const activeIndex = computed(() => clues.value.findIndex((c) => c.key === activeKey.value));
const active = computed<Clue | undefined>(() => clues.value[activeIndex.value]);
const activeCell = computed(() => (active.value ? cellOf(active.value) : undefined));
/** every clue of the active cell (one field each) */
const cellClues = computed(() => (active.value ? clues.value.filter((c) => Grid.equal(c.cell, active.value!.cell)) : []));
const showHalves = computed(() => {
  props.version;
  return cellClues.value.length > 1 || (!!activeCell.value && isSplited(activeCell.value));
});
const previewClues = computed(() =>
  cellClues.value.map((c) => ({ line: c.line, label: c.word }))
);

// Clicking a definition cell on the grid selects its clue for the current
// direction (a mention elsewhere sets it), else its first clue.
watch(
  () => [props.focus.x, props.focus.y, props.focus.definition, props.dir, props.focusLine],
  () => {
    if (!props.focus.definition) return;
    const inCell = clues.value.filter((c) => Grid.equal(c.cell, props.focus));
    const sameDir = inCell.filter((c) => c.dir === props.dir);
    // an explicit paragraph (the check step's list) wins over the direction's
    // first clue: it names the field the wrong definition is written in
    const named = props.focusLine === undefined
      ? undefined
      : inCell.find((c) => c.line === props.focusLine);
    if (named) {
      activeKey.value = named.key;
      return;
    }
    if (active.value && (sameDir.length ? sameDir : inCell).includes(active.value)) return;
    const c = sameDir[0] ?? inCell[0];
    if (c) activeKey.value = c.key;
  },
  { immediate: true }
);

/** the definition cell and the word it is for, outlined on the grid */
function mentionsOf(c: Clue) {
  return [cellMention(c.cell, c.dir), slotMention({ start: c.start, length: c.letters.length } as Bounds, c.dir)];
}
function cellOf(c: Clue): Cell {
  return props.grid.cells[c.cell.y][c.cell.x];
}
function paragraphOf(c: Clue) {
  props.version;
  return getParagraph(cellOf(c).text || "", c.line);
}
/** viewBox centring the arrow path once oriented by arrowTransform */
/** what each field last typed (see displayParagraph), by clue key */
const drafts = ref<Record<string, string>>({});
watch(activeKey, () => (drafts.value = {}));
function fieldValue(c: Clue) {
  return displayParagraph(paragraphOf(c), drafts.value[c.key]);
}
function arrowViewBox(arrow: ArrowDir) {
  if (arrow === "right") return "-10 -50 110 100";
  if (arrow === "down") return "-50 -10 100 110";
  return "-10 -10 120 120";
}
function arrowTransform(arrow: ArrowDir) {
  // same orientation as on the grid (see definitionArrows)
  return arrow.startsWith("right") ? undefined : "scale(-1, 1)rotate(90)";
}

const fields = new Map<string, HTMLTextAreaElement>();
function setFieldRef(key: string, el: Element | ComponentPublicInstance | null) {
  if (el) fields.set(key, el as HTMLTextAreaElement);
  else fields.delete(key);
}
function fieldId(c: Clue) {
  return `def-${uid}-${c.key}`;
}

/** Makes `c` the active clue and moves the grid highlight to it. */
function activate(c: Clue) {
  if (activeKey.value === c.key) return;
  activeKey.value = c.key;
  emit("focus", cellOf(c), c.dir);
}
function select(c: Clue | undefined) {
  if (!c) return;
  activate(c);
  nextTick(() => fields.get(c.key)?.focus());
}
function selectLine(line: number) {
  select(cellClues.value.find((c) => c.line === line));
}
function move(delta: number) {
  const n = clues.value.length;
  if (!n) return;
  select(clues.value[((activeIndex.value < 0 ? -1 : activeIndex.value) + delta + n) % n]);
}
function onKeydown(evt: KeyboardEvent) {
  if (matches(evt, "nextDefinition")) {
    evt.preventDefault();
    move(1);
  } else if (matches(evt, "prevDefinition")) {
    evt.preventDefault();
    move(-1);
  }
}
function onInput(c: Clue, value: string) {
  const cell = cellOf(c);
  drafts.value[c.key] = value;
  props.grid.setText(cell, layoutDefinitionText(setParagraph(cell.text || "", c.line, value), props.style));
  labelDefinition(cell);
  emit("update");
  relayoutLater(cell);
}
/** Every keystroke in one definition is part of a single undo step. */
function labelDefinition(cell: Cell) {
  history.label("edit-definition", { mergeKey: `def:${cell.x},${cell.y}` });
}
/** lays the cell out again once the font is loaded, if it wasn't */
function relayoutLater(cell: Cell) {
  relayoutWhenFontReady(cell, props.style, (text) => {
    props.grid.setText(cell, text);
    labelDefinition(cell);
    emit("update");
  });
}

const activeText = computed(() => (active.value ? paragraphOf(active.value) : ""));
const lineCount = computed(() => (activeText.value ? activeText.value.split("\n").length : 0));

/* Auto line wrap: a global preference (also used by the on-grid input). */
const autoWrap = ref(!!preferences.get("editing.autoLayoutDefinitions"));
function onPreferences(p: Preferences) {
  autoWrap.value = !!p.editing.autoLayoutDefinitions;
}
preferences.on("update", onPreferences);
onBeforeUnmount(() => preferences.off("update", onPreferences));
function toggleAutoWrap() {
  preferences.set("editing.autoLayoutDefinitions", !autoWrap.value);
  const cell = activeCell.value;
  if (autoWrap.value && cell) {
    props.grid.setText(cell, layoutDefinitionText(cell.text || "", props.style));
    history.label("auto-wrap");
    emit("update");
    relayoutLater(cell);
  }
}
</script>

<style scoped>
.pager {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.pager-btn {
  height: 34px;
  padding: 0 12px;
  font-size: 13px;
}

.pager-count {
  text-align: center;
}

.editor-block {
  border-top: 1px solid var(--mf-line);
  padding-top: 14px;
}

.preview {
  align-self: center;
}

.clue-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px 10px;
  border: 1px solid var(--mf-line-strong);
  border-radius: var(--mf-radius-md);
  background: var(--mf-surface);
}

.clue-field--active {
  border-color: var(--mf-primary);
  box-shadow: 0 0 0 1px var(--mf-primary);
}

.clue-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  cursor: text;
}

.clue-half {
  font-weight: 700;
  min-width: 34px;
}

.clue-field--active .clue-half {
  color: var(--mf-primary);
}

.clue-arrow {
  width: 16px;
  height: 16px;
  flex: 0 0 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 12;
  stroke-linecap: round;
}

.clue-dir {
  color: var(--mf-ink-2);
}

.mini-letters {
  margin-left: auto;
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
}

.mini-letters span {
  width: 20px;
  height: 20px;
  border: 1px solid var(--mf-line-strong);
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--mf-font-mono);
  font-size: 11.5px;
  font-weight: 600;
  background: var(--mf-surface);
}

.def-text {
  font: inherit;
  font-size: 15px;
  width: 100%;
  box-sizing: border-box;
  padding: 8px 10px;
  border: 1px solid var(--mf-line);
  border-radius: var(--mf-radius-sm);
  resize: vertical;
  color: var(--mf-ink);
  background: var(--mf-surface);
}

.def-text:focus {
  outline: none;
  border-color: var(--mf-primary);
}

.keys-hint {
  font-size: 12px;
}

.suggestions {
  max-height: 260px;
  overflow-y: auto;
  border: 1px solid var(--mf-line);
  border-radius: var(--mf-radius-md);
  padding: 0 10px;
}

.all-defs {
  border-top: 1px solid var(--mf-line);
  padding-top: 14px;
}

.all-defs summary {
  cursor: pointer;
  list-style: none;
  margin-bottom: 8px;
}

.all-defs summary::-webkit-details-marker {
  display: none;
}

.all-defs summary h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.all-defs summary h3::before {
  content: "▸ ";
  color: var(--mf-ink-2);
}

.all-defs[open] summary h3::before {
  content: "▾ ";
}

.def-groups {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.def-group {
  display: grid;
  grid-template-columns: 32px 1fr;
  align-items: start;
  gap: 4px;
}

.def-group+.def-group {
  border-top: 1px solid var(--mf-line);
  padding-top: 4px;
}

.def-pos {
  font-size: 11.5px;
  color: var(--mf-ink-2);
  padding-top: 8px;
}

.def-group-rows {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.def-row {
  font: inherit;
  cursor: pointer;
  width: 100%;
  display: grid;
  grid-template-columns: 16px 84px 1fr;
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
  color: var(--mf-blocked);
  font-style: italic;
}
</style>
