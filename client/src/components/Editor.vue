<template>
  <EditorLayout :title="grid.title || $t('buttons.newGrid')" :size="`${grid.cols} × ${grid.rows}`" :step="step"
    :back="back" :info="stepInfo" :collab-status="collabStatus" :remote-users="remoteUsers" :collab-line="collabLine"
    :save-text="saveText" @scroll="onScroll">
    <template #title-actions>
      <GridModal v-model:grid="grid" dark @open="focus = nullCell" />
    </template>

    <template #main>
      <div class="editor-canvas" ref="container">
        <div v-if="step === 'export'" class="export-preview">
          <SVGGrid v-if="exportPreview" :grid="grid" dir="horizontal" :focus="nullCell" :style="exportPreview.style"
            :export-options="exportPreview.options" class="svg-grid" />
        </div>
        <template v-else>
          <div ref="gridFrame" class="superpose grid-frame">
            <SVGGrid @focus="onGridFocus" @hover="onGridHover" @toggle-direction="toggleDirection"
              :grid="grid" :focus="focus" :dir="dir" :style="style" :zoom="1 / zoom" :forced="forced" class="svg-grid" :export-options="{
                ...defaultExportOptions,
                texts: true,
                highlight: true,
              }"></SVGGrid>
            <GridHighlight :grid="grid" :style="style" :cell="hoveredCell" :pointer="pointer" :analysis="analysis" :blocked="dead"
              :outline-blocked="step === 'fill' && fillMode === 'auto'" :zoom="zoom"
              :mode="highlightMode" :offset="offset" :dir="dir" :theme-heat="themeHeat"
              :recommended-slot="recommendedSlot" :mentions="mentions" @update="onGridUpdate" />
            <CollabCursors v-if="remoteUsers && remoteUsers.length" :style="style" :zoom="zoom"
              :remote-users="remoteUsers" />
            <GridInput :class="{ 'grid-input--idle': Grid.equal(focus, nullCell) }" :grid="grid" :dir="dir" :style="style" :cell="focus" :offset="offset" :zoom="zoom"
              @focus="onGridFocus" @update="onGridUpdate" @keyup="onKeyUp">
            </GridInput>
          </div>
          <div class="below-grid">
            <div v-if="highlightMode === 'heatmap'" class="legend">
              <span class="legend-title">{{ $t("editor.legend") }}</span>
              <span v-for="b in legend" :key="b.key" class="legend-item">
                <span aria-hidden="true" class="legend-swatch" :style="{ background: b.color }"></span>{{ $t(`editor.heat.${b.key}`) }}
              </span>
            </div>
            <div v-else-if="highlightMode === 'check'" class="legend">
              <span v-for="p in checkLegend" :key="p" class="legend-item">
                <span aria-hidden="true" class="legend-swatch" :style="{ background: problemColors[p] }"></span>{{ $t(`check.legend.${p}`) }}
              </span>
            </div>
            <div class="below-row">
              <div class="hints">
                <span class="hint"><kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd><span>{{ $t("shortcuts.moveAround") }}</span></span>
                <span class="hint"><kbd>Esc</kbd><span>{{ $t("shortcuts.toggleDefinition") }}</span></span>
              </div>
              <div class="history-btns">
                <button type="button" class="zoom-btn history-btn" :disabled="!history.canUndo.value"
                  :title="undoTitle" :aria-label="undoTitle" @click="onUndo">
                  <n-icon size="17"><ArrowUndoOutline /></n-icon>
                </button>
                <button type="button" class="zoom-btn history-btn" :disabled="!history.canRedo.value"
                  :title="redoTitle" :aria-label="redoTitle" @click="onRedo">
                  <n-icon size="17"><ArrowRedoOutline /></n-icon>
                </button>
              </div>
              <div class="zoom">
                <button type="button" class="zoom-btn" :aria-label="$t('tooltips.zoomOut')" @click="onZoomOut">−</button>
                <span class="mf-mono zoom-value">{{ Math.round(zoom * 100) }} %</span>
                <button type="button" class="zoom-btn" :aria-label="$t('tooltips.zoomIn')" @click="onZoomIn">+</button>
              </div>
            </div>
          </div>
        </template>
        <EditorToast :text="toast?.text ?? ''" @close="hideToast" />
      </div>
    </template>

    <template #aside>
      <FillStep v-if="step === 'fill'" v-model:fill-mode="fillMode" v-model:method="method"
        v-model:ordering="ordering" v-model:dir="dir" :grid="grid" :focus="focus" :analysis="analysis"
        :search-result="searchResult" :loading="isLoadingSuggestions" :progress="progress" :edits="edits"
        @hover="(w) => (w ? onHover(w) : onMouseOut())" @place="onClick" @focus="focusCell"
        @definition="makeDefinition" @go="setStep" @update="onGridUpdate" @analysis="onThemeAnalysis"
        @recommend="onRecommend" />
      <ArrowsStep v-else-if="step === 'arrows'" :grid="grid" :focus="focus" :progress="progress" :version="version"
        @update="onGridUpdate" @go="setStep" />
      <DefinitionsStep v-else-if="step === 'definitions'" :grid="grid" :focus="focus" :dir="dir" :style="style"
        :progress="progress" :version="version" :focus-line="focusLine" @update="onGridUpdate" @focus="focusCell" />
      <CheckStep v-else-if="step === 'check'" :grid="grid" :validity="validity" :analysis="analysis"
        :version="version" :agreements="agreements" @go="onCheckGo" @apply="onAgreementApply"
        @definition="makeDefinition" @update="onGridUpdate" />
      <ExportStep v-else :grid="grid" :style="style" :problems="problemCount" @go="setStep"
        @preview="(p) => (exportPreview = p)" />
    </template>
  </EditorLayout>
</template>

<script setup lang="ts">
import { ref, watchEffect, onMounted, onBeforeUnmount, computed, watch, unref, defineModel, nextTick } from "vue";
import type { CollabStatus, RemoteUser } from '../js/useCollab';
import throttle from "lodash.throttle";
import {
  Grid,
  Cell,
  Direction,
  nullCell,
  GridStyle,
  GridValidity,
  ProblemBound,
  SolutionStyle,
} from "grid";
import EditorLayout, { type StepInfo } from "../layouts/EditorLayout.vue";
import SVGGrid from "./svg-renderer/Grid.vue";
import GridInput from "./svg-renderer/GridInput.vue";
import { defaultExportOptions, ExportOptions, Method, Mode, Ordering, Step, steps } from "../types";
import GridModal from "./modals/GridModal.vue";
import GridHighlight from "./svg-renderer/GridHighlight.vue";
import CollabCursors from './svg-renderer/CollabCursors.vue';
import FillStep from "./steps/FillStep.vue";
import ArrowsStep from "./steps/ArrowsStep.vue";
import DefinitionsStep from "./steps/DefinitionsStep.vue";
import CheckStep from "./steps/CheckStep.vue";
import ExportStep from "./steps/ExportStep.vue";
import { workerController } from "../worker";
import { postEvent } from "../js/telemetry";
import { useRoute, useRouter } from "vue-router";
import { api } from "../api";
import { useI18n } from "vue-i18n";
import { matches } from "../js/shortcuts";
import { agreementRows, clueSlots, computeProgress, resumeStep, type AgreementRow, type ClueSlot } from "../js/gridProgress";
import { getParagraph, replaceHeadWord, setParagraph } from "../js/definitionText";
import { layoutDefinitionText, relayoutWhenFontReady } from "../js/definitionLayout";
import { blockedSlots, cellName } from "../js/slots";
import { forcedLetters } from "../js/forcedLetters";
import type { HandAnalysis } from "../worker/utils/hand";
import type { AgreementIssue } from "../worker/utils/definition-search";
import { heatColors } from "../theme/heat";
import { provideMentions, type Mention } from "../js/mentions";
import type { FillMode } from "../js/fillSession";
import { history, type HistoryLabel, type RestoreResult } from "../js/history";
import preferences from "../js/preferences";
import EditorToast from "./EditorToast.vue";
import { ArrowUndoOutline, ArrowRedoOutline } from "@vicons/ionicons5";
/**
 * Component to edit a grid, one step at a time:
 * Remplir › Flèches › Définitions › Vérifier › Exporter
 */
const props = defineProps<{
  style: GridStyle;
  collabStatus?: CollabStatus;
  remoteUsers?: RemoteUser[];
}>();
const emit = defineEmits<{
  (event: "update"): void;
  (event: "focus-change", x: number, y: number): void;
}>();
const { t } = useI18n();
const router = useRouter();
const route = useRoute();
const grid = defineModel<Grid>({ required: true });
const dir = ref<Direction>("horizontal");
const focus = ref<Cell>(nullCell);
/** Paragraph (0 = top, 1 = bottom) of `focus` a definition step should open. */
const focusLine = ref<number | undefined>();
const hoveredCell = ref<Cell>(nullCell);
/** Last mouse position over the grid (viewport px), for the highlight's tooltip. */
const pointer = ref({ x: 0, y: 0 });
function onGridHover(cell: Cell, evt: MouseEvent) {
  hoveredCell.value = cell;
  pointer.value = { x: evt.clientX, y: evt.clientY };
}
const container = ref(null as unknown as HTMLDivElement);
const offset = ref<[number, number]>([0, 0]);
const method = ref<Method>("accurate");
const ordering = ref<Ordering>("best");
/**
 * The orderings the current method offers; `frequent` is the worker's
 * knowability order, which only the simple method returns (the accurate one
 * ranks its own words and calls that `best`).
 */
const orderings = computed<Ordering[]>(() =>
  method.value === "accurate"
    ? ["best", "alpha", "inverse-alpha", "random"]
    : ["frequent", "alpha", "inverse-alpha", "random"]
);
// Switching method can leave the ordering outside the new method's list.
watch(method, () => {
  if (!orderings.value.includes(ordering.value)) ordering.value = orderings.value[0];
});
const zoom = ref(1);
// "Partir d’un thème" on the grids page opens the new grid with ?fill=theme.
const fillMode = ref<FillMode>(route.query.fill === "theme" ? "theme" : "hand");
/** AC-3 analysis of the grid: heatmap, blocked slots and ranked words. */
const analysis = ref<HandAnalysis | null>(null);
const themeHeat = ref<{ x: number; y: number; domain: number }[]>([]);
const recommendedSlot = ref<{ x: number; y: number }[]>([]);
const searchResult = ref<string[]>([]);
const refreshingRun = ref(false);
const refreshingSearch = ref(false);
const validity = ref<GridValidity>();
const version = ref(0);
/** Bumped on every grid edit only (`version` also moves on analysis results). */
const edits = ref(0);
const exportPreview = ref<{ style: GridStyle | SolutionStyle; options: ExportOptions }>();
const back = ref<{ to: string; text: string }>({ to: "/grids", text: t("list.myGrids") });

// ── Steps ────────────────────────────────────────────────────────────────
const step = computed<Step>(() => {
  const s = route.params.step as Step;
  return steps.includes(s) ? s : "fill";
});
function setStep(s: Step) {
  if (s === step.value) return;
  router.replace({ params: { ...route.params, step: s }, query: route.query });
}
/** Hand: words-per-cell heatmap; Assisté: the solver's heat and next slot. */
const fillHighlight: Record<FillMode, Mode> = { hand: "heatmap", theme: "normal", assisted: "theme", auto: "normal" };
const highlightMode = computed<Mode>(() =>
  step.value === "fill" ? fillHighlight[fillMode.value] : step.value === "check" ? "check" : "normal"
);
watch(fillMode, (m) => {
  themeHeat.value = [];
  recommendedSlot.value = [];
  // The solver picks the slot: a cell left focused would take over from it.
  if (m === "assisted" || m === "auto") focus.value = nullCell;
});
watch(step, (s) => postEvent("editor-step", { props: { step: s } }));

// ── Mentions: words / cells named in the aside ───────────────────────────
const mentions = ref<Mention[]>([]);
watch(step, () => (mentions.value = []));
provideMentions({
  hover: (m) => (mentions.value = m),
  go(m, s) {
    mentions.value = [];
    if (s) setStep(s);
    const cell = grid.value.cells[m.y]?.[m.x];
    if (!cell) return;
    if (m.focusDir) dir.value = m.focusDir;
    focus.value = cell;
  },
});

const progress = computed(() => {
  version.value;
  return computeProgress(grid.value);
});
/** Squares where the solver leaves one letter: shown faded while filling. */
const forced = computed(() => {
  version.value;
  return step.value === "fill" ? forcedLetters(grid.value, analysis.value) : new Map<string, string>();
});
const dead = computed(() => {
  version.value;
  return blockedSlots(grid.value, analysis.value);
});

// ── Définitions accordées (advisory) ─────────────────────────────────────
/**
 * The clues whose head word does not agree with its answer (the check step's
 * list, plan part D). Kept here rather than in `CheckStep` because the step bar
 * shows the count from *every* step: a grid that is otherwise valid but has
 * three clues to re-inflect must not read "rien à régler".
 */
const agreements = ref<AgreementRow[]>([]);
/** The pairs of the request in flight, to attach each answer to its slot. */
let asked: ClueSlot[] = [];
const slotSignature = (slots: ClueSlot[]) => slots.map((slot) => `${slot.word}|${slot.clue}`).join("\n");

function requestAgreement() {
  asked = clueSlots(grid.value);
  if (!asked.length) {
    agreements.value = [];
    return;
  }
  workerController.checkAgreement(asked.map(({ word, clue }) => ({ word, clue })));
}

function onAgreement(data: AgreementIssue[]) {
  agreements.value = agreementRows(asked, data);
  // The definition worker answers in order but the grid keeps moving; when the
  // answer is for older text, ask again instead of leaving the list empty.
  if (slotSignature(asked) !== slotSignature(clueSlots(grid.value))) requestAgreement();
}

/**
 * Write a row's rewrite into the clue it belongs to: the head word is replaced
 * (`saisit` → `SAISIR`) and the rest of the definition is kept, so the user sees
 * the correction land in the cell instead of being sent to the definitions step
 * to retype it.
 */
function onAgreementApply(row: AgreementRow) {
  const cell = row.cell;
  const text = cell.text || "";
  if (!row.expected) return;
  const fixed = replaceHeadWord(getParagraph(text, row.line), row.head, row.expected);
  if (fixed === getParagraph(text, row.line)) return;
  const mergeKey = `fix:${cell.x},${cell.y}:${Date.now()}`;
  grid.value.setText(cell, layoutDefinitionText(setParagraph(text, row.line, fixed), props.style));
  history.label("agreement-fix", { mergeKey });
  onGridUpdate();
  // the cell may have measured with a fallback font: lay it out again once loaded
  relayoutWhenFontReady(cell, props.style, (laid) => {
    grid.value.setText(cell, laid);
    history.label("agreement-fix", { mergeKey });
    onGridUpdate();
  });
}

const throttledAgreement = throttle(requestAgreement, 400);
workerController.on("checkagreement-result", onAgreement);
// A locale change gives the definition worker another morphology map (and
// another POS model), so the same clues can be judged differently.
workerController.on("locale-changed", throttledAgreement);
watch(() => [version.value, grid.value.id], () => throttledAgreement());
onBeforeUnmount(() => {
  throttledAgreement.cancel();
  workerController.off("checkagreement-result", onAgreement);
  workerController.off("locale-changed", throttledAgreement);
});
const problemCount = computed(() => {
  const v = validity.value;
  const n = v ? Object.keys(v.horizontal).length + Object.keys(v.vertical).length : 0;
  return n + dead.value.length;
});
watch(dead, (d) => {
  if (!analysis.value) return;
  const blocked = d.length > 0;
  if (grid.value.blocked !== blocked) {
    grid.value.blocked = blocked;
    // Saved, but not an edit: results computed for this grid still hold.
    emit("update");
  }
});

const stepInfo = computed<Partial<Record<Step, StepInfo>>>(() => {
  const p = progress.value;
  return {
    fill: {
      count: t("editor.count.letters", { done: p.letters, total: p.totalLetters }),
      badge: dead.value.length ? t("editor.impossible", { n: dead.value.length }, dead.value.length) : undefined,
    },
    arrows: { count: t("editor.count.arrows", { done: p.arrows, total: p.totalSlots }) },
    definitions: { count: t("editor.count.definitions", { done: p.definitions, total: p.clueSlots }) },
    check: validity.value
      ? problemCount.value
        ? { count: t("editor.count.points", { n: problemCount.value }, problemCount.value), tone: "error" }
        : agreements.value.length
          // advisory: the grid is valid, but some clue does not agree with its word
          ? { count: t("editor.count.agreements", { n: agreements.value.length }, agreements.value.length), tone: "warn" }
          : { count: t("editor.count.ok") }
      : { count: "…" },
    export: { count: "PDF · SVG" },
  };
});

const saveText = computed(() =>
  props.collabStatus === "connected" ? t("account.synced")
    : props.collabStatus === "connecting" ? t("collab.connecting")
      : api.mode === "idb" ? t("account.savedLocally") : t("editor.saved")
);
const collabLine = computed(() => {
  const u = props.remoteUsers?.find((u) => u.focus);
  return u ? t("editor.userAt", { name: u.name, cell: cellName(u.focus!) }) : "";
});

const legend = [
  { key: "high", color: heatColors.high },
  { key: "mid", color: heatColors.mid },
  { key: "low", color: heatColors.low },
  { key: "none", color: heatColors.none },
];
const checkLegend = ["unknown", "incomplete", "noarrow", "nodef"] as const;
/** Same colours as the `.problem.*` overlays in GridHighlight.vue. */
const problemColors: Record<string, string> = {
  unknown: "rgba(130, 9, 51, .42)",
  incomplete: "rgba(130, 9, 51, .16)",
  noarrow: "rgba(150, 186, 240, .7)",
  nodef: "rgba(47, 156, 149, .28)",
};

const throttledCheckGrid = throttle(
  () => workerController.checkGrid(grid.value),
  500
);
function refreshAnalysis() {
  refreshingRun.value = true;
  throttledAnalyze();
}
const throttledAnalyze = throttle(() => workerController.analyze(grid.value, focus.value, dir.value), 80);
function refreshSimpleSearch() {
  refreshingSearch.value = true;
  workerController.search(grid.value, focus.value, dir.value);
}
const throttledRefresSimpleSearch = throttle(refreshSimpleSearch, 60);
function onGridUpdate() {
  // what the action changed becomes one step (named by `history.label`)
  history.commit();
  version.value++;
  edits.value++;
  refreshAnalysis();
  throttledCheckGrid();
  emit("update");
}
function onThemeAnalysis({ heat }: { heat: { x: number; y: number; domain: number }[]; deadSlots: number[] }) {
  themeHeat.value = heat;
}
function onRecommend(cells: { x: number; y: number }[]) {
  recommendedSlot.value = cells;
  if (cells.length) nextTick(() => revealCells(cells));
}

// ── Keep the solver's slot in view ───────────────────────────────────────
const gridFrame = ref<HTMLElement | null>(null);
/**
 * Scroll the grid pane, as little as possible, so that `cells` (plus a cell of
 * margin) are visible: the slot the solver picks may be off-screen when the
 * grid is zoomed in or larger than the pane.
 */
function revealCells(cells: { x: number; y: number }[]) {
  const frame = gridFrame.value;
  const scroller = frame?.closest(".editor-main") as HTMLElement | null;
  if (!frame || !scroller) return;
  const fr = frame.getBoundingClientRect();
  const sr = scroller.getBoundingClientRect();
  const cw = fr.width / grid.value.cols;
  const ch = fr.height / grid.value.rows;
  const xs = cells.map((c) => c.x);
  const ys = cells.map((c) => c.y);
  const left = fr.left + Math.min(...xs) * cw - cw;
  const right = fr.left + (Math.max(...xs) + 1) * cw + cw;
  const top = fr.top + Math.min(...ys) * ch - ch;
  const bottom = fr.top + (Math.max(...ys) + 1) * ch + ch;
  const delta = (lo: number, hi: number, vlo: number, vhi: number) =>
    lo < vlo ? lo - vlo : hi > vhi ? Math.min(hi - vhi, lo - vlo) : 0;
  const dx = delta(left, right, sr.left, sr.right);
  const dy = delta(top, bottom, sr.top, sr.bottom);
  if (dx || dy) scroller.scrollBy({ left: dx, top: dy, behavior: "smooth" });
}

watch(focus, (cell) => {
  if (cell) {
    emit("focus-change", cell.x, cell.y);
  }
});
// Ranked words follow the edited slot; the worker keeps its solver per grid.
watch([() => focus.value.x, () => focus.value.y, dir], () => throttledAnalyze());
function onScroll(_e: Event) { }
watchEffect(() => {
  grid.value.highlight(grid.value.getBounds(focus.value, dir.value).cells);
});
watch(method, () => {
  if (method.value === "accurate") {
    return refreshAnalysis();
  }
  throttledRefresSimpleSearch();
});

function backFromHistory() {
  const prev = router.options.history.state.back as string | null;
  if (prev && prev.startsWith('/book/')) {
    const id = prev.split('/')[2];
    back.value = { to: `/book/${id}`, text: t("nav.book") };
    api.db.getBook(id).then((book) => {
      if (book) back.value = { to: `/book/${book.id}`, text: book.title };
    });
  }
}

onMounted(() => {
  workerController.checkGrid(grid.value);
  throttledAgreement();
  refreshAnalysis();
  backFromHistory();
  if (!route.params.step) {
    router.replace({ params: { ...route.params, step: resumeStep(progress.value) }, query: route.query });
  }
});

// ── Undo / redo ──────────────────────────────────────────────────────────
// The history follows this grid; opening another grid starts a new one.
history.attach(() => grid.value);
watch(() => grid.value.id, () => history.reset());
onBeforeUnmount(() => history.attach(() => undefined));

const undoTitle = computed(() => historyTitle("undo", history.undoLabel.value));
const redoTitle = computed(() => historyTitle("redo", history.redoLabel.value));
function historyTitle(kind: "undo" | "redo", label: HistoryLabel | null) {
  const keys = kind === "undo" ? "Ctrl+Z" : "Ctrl+Shift+Z";
  return label ? `${t(`history.${kind}.${label}`)} (${keys})` : t(`history.nothing.${kind}`);
}
function afterRestore(r: RestoreResult) {
  if (!r.done) return;
  onGridUpdate();
  if (r.skipped) showToast(t("history.partialRestore"));
}
function onUndo() {
  afterRestore(history.undo());
}
function onRedo() {
  afterRestore(history.redo());
}
/** A field where Ctrl+Z belongs to the text being typed (the browser's own undo). */
function ownsUndo(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const textEntry = el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
  if (!textEntry) return false;
  // the grid's letter field types one letter at a time: undo there is the grid's
  const gridLetter = el.tagName === "TEXTAREA" && !!el.closest(".grid-input") && !el.classList.contains("def-field");
  return !gridLetter;
}
function onWindowKeydown(evt: KeyboardEvent) {
  const undo = matches(evt, "undo");
  const redo = !undo && matches(evt, "redo");
  if (!undo && !redo) return;
  if (ownsUndo(evt.target as Element | null)) return;
  // a dialog is open over the editor
  if (document.querySelector('[aria-modal="true"]')) return;
  evt.preventDefault();
  if (undo) onUndo();
  else onRedo();
}
onMounted(() => window.addEventListener("keydown", onWindowKeydown));
onBeforeUnmount(() => window.removeEventListener("keydown", onWindowKeydown));

// ── Toast (first-time tip, partial restore) ──────────────────────────────
const toast = ref<{ text: string } | null>(null);
let toastTimer: ReturnType<typeof setTimeout> | undefined;
function showToast(text: string, ms = 6000) {
  toast.value = { text };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, ms);
}
function hideToast() {
  clearTimeout(toastTimer);
  toast.value = null;
}
onBeforeUnmount(() => clearTimeout(toastTimer));
onMounted(() => {
  if (preferences.get("tips.hasSeenUndoTip")) return;
  preferences.set("tips.hasSeenUndoTip", true);
  showToast(t("history.undoTip"), 10000);
});

function onZoomIn() {
  zoom.value = Math.round((zoom.value + 0.1) * 10) / 10;
}
function onZoomOut() {
  zoom.value = Math.max(0.5, Math.round((zoom.value - 0.1) * 10) / 10);
}
function onHover(value: string) {
  const cells = grid.value.getBounds(focus.value, dir.value).cells;
  if (!cells || !cells.length) return;
  grid.value.suggest([value], [cells[0]], [dir.value]);
}
function onMouseOut() {
  grid.value.suggest([], [], []);
}
function onClick(value: string) {
  const cells = grid.value.getBounds(focus.value, dir.value).cells;
  if (!cells || !cells.length) return;
  grid.value.suggest([], [], []);
  // A composed answer is written with the spaces that fold away, so the grid
  // draws the word wall between its parts (`workerController.spaced`).
  grid.value.setWord(workerController.spaced(value), cells[0], dir.value);
  postEvent("suggestion-click");
  history.label("apply-suggestion");
  onGridUpdate();
}
function toggleDirection() {
  dir.value = dir.value === "horizontal" ? "vertical" : "horizontal";
}
function focusCell(cell: Cell, d?: Direction, line?: number) {
  if (d) dir.value = d;
  // which clue of the cell to open (the check step knows the paragraph a wrong
  // definition is written in); a plain focus forgets it
  focusLine.value = line;
  focus.value = grid.value.cells[cell.y]?.[cell.x] ?? cell;
}
function makeDefinition(cell: Cell) {
  grid.value.setDefinition(cell, true);
  grid.value.setText(cell, "");
  history.label("make-definition");
  onGridUpdate();
}
function onCheckGo(s: Step, cell?: Cell, d?: Direction, line?: number) {
  if (cell) focusCell(cell, d, line);
  setStep(s);
}
function onGridFocus(cell: Cell) {
  focus.value = cell;
  focusLine.value = undefined;
  if (cell.definition) return;
  // If the cell is a single-letter slot in the current direction (boxed
  // between definition cells), switch to the perpendicular direction.
  if (grid.value.getBounds(cell, dir.value).length === 1) {
    const perp = Grid.perpendicular(dir.value);
    if (grid.value.getBounds(cell, perp).length > 1) {
      dir.value = perp;
    }
  }
}
function onKeyUp(evt: KeyboardEvent) {
  let consumed = false;
  if (matches(evt, "setDirection")) {
    dir.value = evt.key === "ArrowUp" || evt.key === "ArrowDown"
      ? "vertical"
      : "horizontal";
    consumed = true;
  }
  // Only cycle ordering / method when not editing a definition,
  // otherwise typing a space or < > would trigger them.
  if (!focus.value.definition) {
    if (matches(evt, "cycleOrdering")) {
      const ords = orderings.value;
      ordering.value =
        ords[(ords.findIndex((o) => o === ordering.value) + 1) % ords.length];
      consumed = true;
    }
    if (matches(evt, "switchMethod")) {
      method.value = method.value === "simple" ? "accurate" : "simple";
      consumed = true;
    }
  }
  // @ts-ignore
  evt.canceled = consumed;
}
workerController.on("analyze-result", (data) => {
  analysis.value = data;
  refreshingRun.value = false;
  version.value++;
});
workerController.on("search-result", (data) => {
  refreshingSearch.value = false;
  searchResult.value = data;
});

workerController.on("locale-changed", () => {
  refreshAnalysis();
  throttledRefresSimpleSearch();
  throttledCheckGrid();
});
workerController.on("start-locale-change", () => {
  refreshingRun.value = true;
  refreshingSearch.value = true;
});

// ── Telemetry: stages reached ────────────────────────────────────────────
const stageEvents = [
  { key: "filled", event: "grid-filled", check: (problems: Set<string>) => !problems.has("incomplete") },
  { key: "arrows", event: "grid-arrows", check: (problems: Set<string>) => !problems.has("noarrow") && !problems.has("too-many-arrows") },
  { key: "definitions", event: "grid-definitions", check: (problems: Set<string>) => !problems.has("nodef") },
  { key: "valid", event: "grid-valid", check: (problems: Set<string>) => !problems.has("unknown") },
];

const reached: Record<string, boolean> = {
  filled: false,
  arrows: false,
  definitions: false,
  valid: false,
};

function problemsOf(data: GridValidity): Set<string> {
  const problems = new Set<string>();
  const scan = (rec: Record<string, ProblemBound>) =>
    Object.values(rec).forEach((b) => problems.add(b.problem));
  scan(data.horizontal);
  scan(data.vertical);
  return problems;
}

let checkedOnce = false;
let gridComplete = false;
workerController.on("check-result", (data: GridValidity) => {
  validity.value = data;
  const problems = problemsOf(data);
  if (checkedOnce) {
    for (const stage of stageEvents) {
      const isReached = stage.check(problems);
      if (isReached && !reached[stage.key]) {
        reached[stage.key] = true;
        postEvent(stage.event);
      } else if (!isReached) {
        reached[stage.key] = false;
      }
    }
  }
  const complete = problems.size === 0;
  if (complete && !gridComplete && checkedOnce) {
    postEvent("grid-completed");
  }
  gridComplete = complete;
  checkedOnce = true;
});

watch(
  () => grid.value?.id,
  () => {
    checkedOnce = false;
    for (const key in reached) reached[key] = false;
  }
);

watch([focus, dir], () => {
  throttledRefresSimpleSearch();
});

const isLoadingSuggestions = computed(() => {
  return method.value === "accurate"
    ? refreshingRun.value
    : refreshingSearch.value;
});
</script>
<style>
.editor-canvas {
  min-height: 100%;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 22px;
  padding: 24px;
  width: max-content;
  min-width: 100%;
}

.grid-frame {
  box-shadow: var(--mf-shadow-grid);
  /* own stacking context: the check overlays (z-index: -1) sit between
     this white background and the grid drawing */
  isolation: isolate;
  background: #fff;
}

.svg-grid {
  display: block;
}

.export-preview {
  background: #fff;
  box-shadow: var(--mf-shadow-grid);
  padding: 24px;
  max-width: 100%;
  overflow: auto;
}

.below-grid {
  display: flex;
  flex-direction: column;
  gap: 12px;
  align-items: center;
  min-width: min(587px, 100%);
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  align-items: center;
  font-size: 12.5px;
  color: var(--mf-ink-2);
}

.legend-title {
  font-weight: 600;
  color: var(--mf-ink);
}

.legend-item {
  display: flex;
  align-items: center;
  gap: 6px;
}

.legend-swatch {
  width: 14px;
  height: 14px;
  border-radius: 3px;
  border: 1px solid rgba(14, 47, 49, .18);
  box-sizing: border-box;
}

.below-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  gap: 16px;
  flex-wrap: wrap;
}

.hints {
  display: flex;
  gap: 16px;
  align-items: center;
  font-size: 12.5px;
  color: var(--mf-ink-2);
}

.hint {
  display: flex;
  align-items: center;
  gap: 4px;
}

.hint>span {
  margin-left: 2px;
}

.zoom {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--mf-ink-2);
}

.zoom-btn {
  font: inherit;
  cursor: pointer;
  width: 30px;
  height: 30px;
  border-radius: 7px;
  border: 1px solid var(--mf-line-strong);
  background: var(--mf-surface);
  color: var(--mf-ink);
  font-size: 16px;
  line-height: 1;
}

.history-btns {
  display: flex;
  gap: 6px;
  margin-left: auto;
}

.history-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.history-btn:disabled {
  cursor: default;
  opacity: .4;
}

.zoom-value {
  min-width: 44px;
  text-align: center;
}

text.highlighted {
  fill: #000;
}

.text.suggested {
  fill: var(--mf-primary);
}

.text.highlighted>rect {
  fill: rgba(150, 186, 240, .7);
}

.superpose {
  display: grid;
}

.grid-input--idle textarea {
  opacity: 0;
}

.superpose>* {
  grid-area: 1 / 1 / 1 / 1;
}
</style>
