<template>
  <div class="as">
    <p v-if="loading && !slot" class="step-empty">{{ $t("assisted.searching") }}</p>

    <template v-else-if="slot">
      <section class="as-slot" :aria-label="$t('assisted.slotLabel')">
        <div class="as-boxes">
          <span v-for="(c, i) in slotCells" :key="i" :class="['as-box', c.letter && 'is-set', !c.letter && c.preview && 'is-preview']">
            {{ c.letter || c.preview }}
          </span>
        </div>
        <span class="as-slot-side">
          <span class="as-slot-name">{{ slotLabel }} · {{ $t("fill.letters", { n: slot.length }) }}</span>
          <span class="as-slot-why">{{ $t("assisted.mostConstrained", { n: slot.domainSize }, slot.domainSize) }}</span>
          <span v-if="imposedInfo" class="as-slot-why">
            {{ imposedInfo.letter }} {{ $t("theme.imposedBy") }} <b>{{ imposedInfo.word }}</b>
          </span>
        </span>
      </section>

      <section v-if="candidates.length" class="as-cands" :aria-label="$t('fill.candidates')" @keydown="onCandKeydown"
        @mouseleave="previewActive">
        <button v-for="(c, i) in shown" :key="c.word" type="button" :class="['as-cand', i === candidateIndex && 'is-active']"
          :aria-pressed="i === candidateIndex" @click="choose(i)" @dblclick="place(c)" @mouseenter="preview(c)" @focus="choose(i)">
          <span class="as-cand-top">
            <span class="as-cand-word mf-mono">{{ displayWord(c.word) }}</span>
            <span class="as-cand-suites mf-mono">{{ $t("theme.suites", { n: c.possibilities }, c.possibilities) }}</span>
          </span>
          <span class="as-cand-sub">{{ relevanceLabel(c) }}</span>
        </button>
        <button v-if="candidates.length > shown.length" type="button" class="link-btn" @click="limit += PAGE">
          {{ $t("fill.seeMore", { n: candidates.length - shown.length }) }}
        </button>
      </section>

      <!-- Every word of the slot blocks the grid: the solver looks for a way out. -->
      <template v-else-if="stepResult?.stuck">
        <div class="callout callout--error" role="alert">
          <h3>{{ $t("theme.stuckTitle", { slot: slotLabel }) }}</h3>
          <p class="step-note">{{ $t("theme.stuckText") }}</p>
        </div>
        <UnblockSolutions :grid="grid" :search-key="stuckKey" @update="onUnblocked" />
      </template>
      <p v-else-if="loading" class="step-empty">{{ $t("assisted.searching") }}</p>

      <p v-if="placeError" class="as-deadend" role="alert">{{ $t("theme.placeDeadEnd") }}</p>
      <!-- Bounded search was cut before a verdict: NOT a dead end. -->
      <p v-else-if="placeUnknown" class="as-unverified">{{ $t("theme.placeUnverified") }}</p>

      <p class="step-note">{{ $t("assisted.otherCell") }}</p>

      <div class="as-spacer"></div>
      <div class="as-actions">
        <button v-if="activeCandidate" type="button" class="mf-btn mf-btn--primary as-place" :disabled="placing"
          @click="place(activeCandidate)">
          <n-spin v-if="placing" :size="14" />
          {{ $t("theme.place") }} <span class="mf-mono as-cur">{{ displayWord(activeCandidate.word) }}</span>
        </button>
        <button type="button" class="mf-btn" :disabled="placing" @click="pass">{{ $t("assisted.otherSlot") }}</button>
      </div>
      <div class="as-foot">
        <span>
          {{ $t("assisted.progress", { k: placedHere + 1, n: placedHere + slotsRemaining }) }} ·
          <button type="button" class="link-btn as-inline-link" @click="emit('mode', 'auto')">{{ $t("assisted.finishAuto") }}</button>
        </span>
        <button type="button" class="link-btn as-inline-link" :disabled="!canUndo" @click="undo">{{ $t("theme.undo") }}</button>
      </div>
    </template>

    <template v-else-if="stepResult">
      <section class="callout">
        <h3>{{ $t("assisted.doneTitle") }}</h3>
        <p class="step-note">{{ $t("assisted.doneText") }}</p>
      </section>
      <button type="button" class="link-btn as-inline-link" :disabled="!canUndo" @click="undo">{{ $t("theme.undo") }}</button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { Grid } from "grid";
import { workerController } from "../../worker";
import { postEvent } from "../../js/telemetry";
import { displayWord } from "../../js/wordDisplay";
import { crossingBounds } from "../../js/slots";
import { gridSlots } from "../../js/gridProgress";
import { clearPreview, commitWord, themeQuery, undoLast, useFillSession, type FillMode } from "../../js/fillSession";
import UnblockSolutions from "../steps/UnblockSolutions.vue";
import type { PlaceResult, StepCandidate, StepResult, ThemeHeat } from "../../worker/utils/theme";

const props = defineProps<{
  grid: Grid;
  /** Grid edit counter from the editor: bumps on every edit, ours included. */
  edits: number;
}>();
const emit = defineEmits<{
  (event: "place"): void;
  (event: "analysis", value: { heat: ThemeHeat[]; deadSlots: number[] }): void;
  (event: "recommend", cells: { x: number; y: number }[]): void;
  (event: "mode", mode: FillMode): void;
}>();
const { t } = useI18n();
const s = useFillSession(props.grid.id);

const loading = ref(false);
const placing = ref(false);
const placeError = ref(false);
/**
 * The bounded click-path search was cut before a verdict (`status: "unknown"`).
 * Kept apart from {@link placeError} so "couldn't verify in time" is never
 * shown as "this word breaks the grid".
 */
const placeUnknown = ref(false);
const pending = ref<{ word: string; start: { x: number; y: number }; direction: "horizontal" | "vertical" } | null>(null);
const stepResult = ref<StepResult | null>(null);
const candidateIndex = ref(0);
const skipped = ref<number[]>([]);
/** Words placed in this mode, for "Mot k sur n". */
const placedHere = ref(0);
/** Words a click's own search refused for this list. */
const refused = ref<Set<string>>(new Set());

const slot = computed(() => stepResult.value?.slot ?? null);
const candidates = computed<StepCandidate[]>(() =>
  (stepResult.value?.candidates ?? []).filter((c) => !refused.value.has(c.word))
);
const PAGE = 6;
const limit = ref(PAGE);
const shown = computed(() => candidates.value.slice(0, Math.max(limit.value, candidateIndex.value + 1)));
const activeCandidate = computed<StepCandidate | null>(() => candidates.value[candidateIndex.value] ?? null);
const canUndo = computed(() => s.log.some((p) => !p.locked));

const slotsRemaining = computed(() => {
  props.edits;
  return gridSlots(props.grid).filter(({ bounds }) => bounds.cells.some((c) => !c.text)).length;
});
const slotCells = computed(() => {
  const sl = slot.value;
  if (!sl) return [];
  const word = activeCandidate.value?.word ?? "";
  return sl.cells.map((c, i) => ({ letter: props.grid.cells[c.y][c.x].text || "", preview: word[i] ?? "" }));
});
const slotLabel = computed(() => {
  const sl = slot.value;
  if (!sl) return "";
  const n = sl.direction === "vertical" ? sl.start.x : sl.start.y;
  return t(sl.direction === "vertical" ? "fill.column" : "fill.row", { n });
});
const imposedInfo = computed(() => {
  const sl = slot.value;
  if (!sl) return null;
  for (const c of sl.cells) {
    const letter = props.grid.cells[c.y][c.x].text;
    if (!letter) continue;
    const b = crossingBounds(props.grid, c, sl.direction);
    if (b && b.cells.every((x) => x.text)) return { letter, word: b.cells.map((x) => x.text).join("") };
  }
  return null;
});
/** Restarts the unblock search when another stuck slot is recommended. */
const stuckKey = computed(() => {
  const sl = slot.value;
  return sl ? `${sl.start.x},${sl.start.y},${sl.direction}` : "";
});

function relevanceLabel(c: StepCandidate): string {
  const base = c.relevance > 0.5 ? t("theme.relevanceHigh") : c.relevance > 0 ? t("theme.relevanceMid") : t("theme.relevanceNone");
  return c.relevance > 0 ? `${base} · ${t("theme.suitePlus")}` : base;
}

function preview(c: StepCandidate) {
  const sl = slot.value;
  if (sl) props.grid.suggest([c.word], [sl.start], [sl.direction]);
}
function previewActive() {
  if (activeCandidate.value) preview(activeCandidate.value);
  else clearPreview(props.grid);
}
function choose(i: number) {
  candidateIndex.value = i;
  previewActive();
}

/** ↑/↓ choose, Entrée place. */
function onCandKeydown(evt: KeyboardEvent) {
  const n = candidates.value.length;
  if (!n) return;
  if (evt.key === "ArrowDown" || evt.key === "ArrowUp") {
    evt.preventDefault();
    choose((candidateIndex.value + (evt.key === "ArrowDown" ? 1 : n - 1)) % n);
  } else if (evt.key === "Enter" && activeCandidate.value) {
    evt.preventDefault();
    place(activeCandidate.value);
  }
}

// A hidden word may have been the selected one: keep the selection in range.
watch(
  () => candidates.value.length,
  (n) => {
    if (candidateIndex.value >= n) candidateIndex.value = 0;
    if (!placing.value) previewActive();
  }
);

/**
 * Our own placements reach the editor as a grid update, which bumps `edits`
 * once each: count them so the watcher below only reacts to manual edits.
 */
let ownEdits = 0;
function emitPlace() {
  ownEdits++;
  emit("place");
}
let editTimer: ReturnType<typeof setTimeout> | undefined;
watch(
  () => props.edits,
  (now, before) => {
    const delta = now - before;
    const external = delta - ownEdits;
    ownEdits = Math.max(0, ownEdits - delta);
    if (external <= 0) return;
    clearTimeout(editTimer);
    editTimer = setTimeout(() => {
      if (!placing.value) requestNext();
    }, 200);
  }
);

function requestNext() {
  loading.value = true;
  placeError.value = false;
  placeUnknown.value = false;
  clearPreview(props.grid);
  workerController.nextPlacement(themeQuery(s), props.grid, 50, skipped.value);
}

function onNextResult(result: StepResult) {
  loading.value = false;
  stepResult.value = result;
  candidateIndex.value = 0;
  limit.value = PAGE;
  refused.value = new Set();
  emit("analysis", { heat: result.heat, deadSlots: result.deadSlots });
  emit("recommend", result.slot ? result.slot.cells : []);
  previewActive();
}

function place(c: StepCandidate) {
  const sl = slot.value;
  if (placing.value || !sl) return;
  pending.value = { word: c.word, start: sl.start, direction: sl.direction };
  placeError.value = false;
  placeUnknown.value = false;
  placing.value = true;
  preview(c);
  postEvent("theme-place");
  workerController.verifyPlace(themeQuery(s), props.grid, c.word, sl.start, sl.direction);
}

/**
 * Tri-state answer of the bounded click-path search: `solved` commits,
 * `unsolved` is the dead-end copy, and `unknown` (search cut before a verdict)
 * gets its own "couldn't verify in time" message — never the dead-end one.
 */
function onPlaceResult(result: PlaceResult) {
  if (!placing.value) return;
  placing.value = false;
  const p = pending.value;
  pending.value = null;
  if (result.status === "solved" && p) {
    clearPreview(props.grid);
    commitWord(s, props.grid, p.word, p.start, p.direction, false);
    placedHere.value++;
    emitPlace();
    skipped.value = [];
    requestNext();
    return;
  }
  // A proven dead end is not offered again for this slot.
  if (result.status === "unsolved" && p) refused.value = new Set([...refused.value, p.word]);
  placeError.value = result.status === "unsolved";
  placeUnknown.value = result.status === "unknown";
  previewActive();
}

/** "Autre emplacement": skip this slot for now, the solver picks the next one. */
function pass() {
  const sl = slot.value;
  if (!sl) return;
  if (!skipped.value.includes(sl.id)) skipped.value.push(sl.id);
  requestNext();
}

function undo() {
  if (!undoLast(s, props.grid)) return;
  placedHere.value = Math.max(0, placedHere.value - 1);
  emitPlace();
  requestNext();
}

/** A fix from the solver was applied: save, then ask for the next placement. */
function onUnblocked() {
  emitPlace();
  skipped.value = [];
  requestNext();
}

onMounted(() => {
  workerController.on("next-result", onNextResult);
  workerController.on("place-result", onPlaceResult);
  requestNext();
});
onBeforeUnmount(() => {
  clearTimeout(editTimer);
  workerController.off("next-result", onNextResult);
  workerController.off("place-result", onPlaceResult);
  clearPreview(props.grid);
  emit("recommend", []);
});
</script>

<style scoped>
.as {
  display: flex;
  flex-direction: column;
  gap: 14px;
  width: 100%;
  min-height: 0;
  flex: 1;
}

.as-spacer {
  flex: 1;
}

.as-slot {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  padding: 12px;
  border-radius: 12px;
  background: var(--mf-magenta-soft);
  border: 1px solid var(--mf-magenta-strong);
}

.as-boxes {
  display: flex;
  gap: 3px;
}

.as-box {
  width: 32px;
  height: 32px;
  box-sizing: border-box;
  border: 1.5px solid var(--mf-ink);
  background: var(--mf-surface);
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--mf-font-mono);
  font-size: 16px;
  font-weight: 600;
  color: var(--mf-ink);
}

.as-box.is-set {
  background: var(--mf-info-soft);
}

.as-box.is-preview {
  color: var(--mf-ink-3);
}

.as-slot-side {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.as-slot-name {
  font-size: 14px;
  font-weight: 700;
}

.as-slot-why {
  font-size: 12.5px;
  color: var(--mf-ink-2);
}

.as-slot-why b {
  color: var(--mf-ink);
}

.as-cands {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.as-cand {
  font: inherit;
  cursor: pointer;
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 12px;
  border-radius: 9px;
  text-align: left;
  color: var(--mf-ink);
  background: var(--mf-surface);
  border: 1px solid var(--mf-line);
}

.as-cand:hover {
  border-color: var(--mf-line-strong);
}

.as-cand.is-active {
  background: var(--mf-magenta-soft);
  border-color: var(--mf-magenta-strong);
}

.as-cand-top {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}

.as-cand-word {
  font-size: 16px;
  font-weight: 600;
  letter-spacing: .05em;
  color: var(--mf-magenta-strong);
}

.as-cand-suites {
  font-size: 12.5px;
}

.as-cand-sub {
  font-size: 12.5px;
  color: var(--mf-ink-2);
}

.as-deadend {
  margin: 0;
  font-size: 13px;
  color: var(--mf-error);
}

.as-unverified {
  margin: 0;
  font-size: 13px;
  color: var(--mf-ink-2);
}

.as-actions {
  display: flex;
  gap: 8px;
}

.as-place {
  flex: 1;
  height: 44px;
}

.as-cur {
  letter-spacing: .05em;
}

.as-foot {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--mf-ink-2);
}

.as-inline-link {
  display: inline;
  padding: 0;
  font-size: inherit;
}
</style>
