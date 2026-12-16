<template>
  <div class="au">
    <p v-if="!slotsRemaining && !best" class="callout">
      <span class="step-title">{{ $t("assisted.doneTitle") }}</span>
      <span class="step-note">{{ $t("assisted.doneText") }}</span>
    </p>

    <template v-else>
      <p class="au-intro">
        <i18n-t keypath="auto.intro" tag="span">
          <template #n><b>{{ $t("auto.slots", { n: slotsRemaining }, slotsRemaining) }}</b></template>
        </i18n-t>
        <template v-if="locked.length">{{ " " + $t("auto.locked", { n: locked.length }, locked.length) }}</template>
      </p>

      <div class="toggle-chips" role="group" :aria-label="$t('fill.options')">
        <button type="button" class="toggle-chip" :aria-pressed="avoidRare" @click="avoidRare = !avoidRare">
          <svg v-if="avoidRare" aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
            <path d="M2 6.5l2.5 2.5L10 3.5" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" />
          </svg>
          {{ $t("theme.avoidRare") }}
        </button>
        <button type="button" class="toggle-chip" :aria-pressed="frenchCommon" @click="frenchCommon = !frenchCommon">
          <svg v-if="frenchCommon" aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
            <path d="M2 6.5l2.5 2.5L10 3.5" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" />
          </svg>
          {{ $t("theme.frenchCommon") }}
        </button>
      </div>

      <UnblockSolutions v-if="blocked || result?.status === 'unsolved'" :grid="grid" :search-key="grid.id"
        @update="emit('place')" @applied="offerFill" />

      <div class="au-run">
        <button v-if="!best || deepening" type="button" class="mf-btn mf-btn--primary au-btn" :disabled="deepening" @click="start">
          <n-spin v-if="deepening" :size="14" />
          {{ $t("theme.completeN", { n: slotsRemaining }) }}
        </button>
        <template v-else>
          <button type="button" class="mf-btn mf-btn--primary au-btn" @mouseenter="previewBest" @focus="previewBest" @click="accept">
            {{ $t("auto.acceptAll", { n: best.placements.length }) }}
          </button>
          <div class="au-row">
            <button type="button" class="mf-btn" @click="acceptOne">{{ $t("auto.acceptOne") }}</button>
            <button type="button" class="mf-btn" @click="another">{{ $t("auto.another") }}</button>
          </div>
        </template>
        <p class="au-hint">{{ $t("auto.hint") }}</p>
      </div>

      <div class="au-status" role="status">
        <template v-if="deepening">
          {{ $t("theme.depth") }} {{ progress?.depth ?? 0 }} · {{ $t("theme.solutionsFound") }} {{ progress?.solutions ?? 0 }}
        </template>
        <template v-else-if="noOther">{{ $t("auto.noOther") }}</template>
        <template v-else-if="best">{{ $t("auto.ready", { n: best.placements.length }, best.placements.length) }}</template>
      </div>

      <!-- A cut ladder is not a dead end: `budget` must never claim impossibility. -->
      <p v-if="cut" class="au-unverified">{{ $t("theme.deepenCut") }}</p>
      <p v-else-if="result && result.status === 'unsolved'" class="au-deadend" role="alert">
        {{ $t("theme.deadEnd") }}
      </p>
    </template>

    <div class="au-spacer"></div>
    <div class="au-foot">
      <span>{{ $t("auto.stepByStep") }} <button type="button" class="link-btn au-inline-link" @click="emit('mode', 'assisted')">{{ $t("fill.modes.assisted") }}</button></span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { Placement, UnblockSolution } from "auto-fill";
import type { Grid } from "grid";
import { workerController } from "../../worker";
import { trackFillResult, trackFillRun } from "../../js/telemetry";
import { gridSlots } from "../../js/gridProgress";
import {
  clearPreview,
  commitWord,
  lockedWords,
  previewPlacements,
  themeQuery,
  useFillSession,
  type FillMode,
} from "../../js/fillSession";
import { history } from "../../js/history";
import UnblockSolutions from "../steps/UnblockSolutions.vue";
import { deepenPresentation } from "../../worker/utils/deepen";
import type { DeepenProgress, DeepenResult, DeepenSolution, ThemeHeat } from "../../worker/utils/theme";

const props = defineProps<{
  grid: Grid;
  /** Grid edit counter from the editor. */
  edits: number;
  /** Some slots have no word left: the solver cannot finish as is. */
  blocked: boolean;
}>();
const emit = defineEmits<{
  (event: "place"): void;
  (event: "analysis", value: { heat: ThemeHeat[]; deadSlots: number[] }): void;
  (event: "recommend", cells: { x: number; y: number }[]): void;
  (event: "mode", mode: FillMode): void;
}>();
const s = useFillSession(props.grid.id);

const deepening = ref(false);
const progress = ref<DeepenProgress | null>(null);
const best = ref<DeepenSolution | null>(null);
const result = ref<DeepenResult | null>(null);
/** The grid's edit counter when `best` was found: it is stale after any edit. */
let bestEdits = -1;
/** Proposals already shown for the grid as it is: "another one" avoids them. */
let seen: Placement[][] = [];
/** The proposal to come back to when the search finds no other one. */
let previous: DeepenSolution | null = null;
/** The grid's edit counter when the running search started. */
let searchEdits = -1;
const noOther = ref(false);
/**
 * True when the deepen ladder was **cut** rather than reaching a verdict, so the
 * UI says "search cut short" instead of "this grid cannot be finished"
 * (see `worker/utils/deepen.ts`).
 */
const cut = computed(() => !!result.value && deepenPresentation(result.value) === "cut");
// UI-only filters for now: the solver does not consume them yet.
const avoidRare = ref(true);
const frenchCommon = ref(true);

const slotsRemaining = computed(() => {
  props.edits;
  return gridSlots(props.grid).filter(({ bounds }) => bounds.cells.some((c) => !c.text)).length;
});
const locked = computed(() => {
  props.edits;
  return lockedWords(s, props.grid);
});

function start() {
  if (deepening.value) return;
  seen = [];
  previous = null;
  search();
}

function another() {
  if (deepening.value) return;
  if (!best.value || bestEdits !== props.edits) return start();
  previous = best.value;
  if (!seen.includes(previous.placements)) seen.push(previous.placements);
  search();
}

function search() {
  searchEdits = props.edits;
  deepening.value = true;
  progress.value = null;
  result.value = null;
  best.value = null;
  noOther.value = false;
  clearPreview(props.grid);
  trackFillRun("auto");
  workerController.deepenGrid(themeQuery(s), props.grid, 50, 5000, seen);
}

function onSolution(sol: DeepenSolution) {
  if (!deepening.value) return;
  best.value = sol;
  bestEdits = props.edits;
  previewBest();
}
function onProgress(p: DeepenProgress) {
  progress.value = p;
}
function onResult(r: DeepenResult) {
  if (!deepening.value) return;
  deepening.value = false;
  if (r.status === "unsolved" && previous) {
    trackFillResult("auto", "no-other");
    // No *other* fill: the grid is not blocked, the last proposal still holds.
    // It was made for the grid as it was when the search started.
    if (searchEdits === props.edits) {
      best.value = previous;
      bestEdits = props.edits;
      noOther.value = true;
      previewBest();
    }
    return;
  }
  result.value = r;
  trackFillResult("auto", cut.value ? "cut" : r.status);
  best.value = r.placements.length ? { placements: r.placements, quality: r.quality } : null;
  bestEdits = props.edits;
  if (r.status === "solved") previewBest();
}

// A verdict is about the grid it was reached on.
watch(
  () => props.edits,
  () => {
    result.value = null;
    noOther.value = false;
    seen = [];
  }
);

/** The fix came with a complete fill of the fixed grid: offer it right away. */
async function offerFill({ placements }: UnblockSolution) {
  await nextTick(); // `edits` counts the fix
  if (deepening.value || !placements.length) return;
  result.value = null;
  best.value = { placements, quality: 0 };
  bestEdits = props.edits;
  previewBest();
}

function previewBest() {
  if (best.value && bestEdits === props.edits) previewPlacements(props.grid, best.value.placements);
}

function accept() {
  const ps = best.value?.placements ?? [];
  if (!ps.length || bestEdits !== props.edits) return start();
  for (const p of ps) commitWord(s, props.grid, p.word, { x: p.cells[0].x, y: p.cells[0].y }, p.direction, false);
  clearPreview(props.grid);
  best.value = null;
  history.label("auto-fill");
  emit("place");
}

function acceptOne() {
  const [p, ...rest] = best.value?.placements ?? [];
  if (!p || bestEdits !== props.edits) return start();
  commitWord(s, props.grid, p.word, { x: p.cells[0].x, y: p.cells[0].y }, p.direction, false);
  // The rest of the same completion still fits: keep offering it.
  best.value = rest.length ? { placements: rest, quality: best.value!.quality } : null;
  bestEdits = props.edits + 1;
  history.label("auto-fill");
  emit("place");
  previewBestSoon();
}

/** The preview is redrawn after the editor has taken the placement in. */
function previewBestSoon() {
  setTimeout(previewBest, 0);
}

onMounted(() => {
  workerController.on("deepen-solution", onSolution);
  workerController.on("deepen-progress", onProgress);
  workerController.on("deepen-result", onResult);
  emit("recommend", []);
  // A fresh theme build carries a proven completion: offer it right away.
  if (s.build?.status === "solved" && s.buildEdits === props.edits && s.build.fill.length) {
    best.value = { placements: s.build.fill, quality: 0 };
    bestEdits = props.edits;
    previewBest();
  }
});
onBeforeUnmount(() => {
  workerController.off("deepen-solution", onSolution);
  workerController.off("deepen-progress", onProgress);
  workerController.off("deepen-result", onResult);
  clearPreview(props.grid);
});

/** "Remplir toute la grille" from elsewhere: run the solver at once. */
defineExpose({ start });
</script>

<style scoped>
.au {
  display: flex;
  flex-direction: column;
  gap: 14px;
  width: 100%;
  min-height: 0;
  flex: 1;
}

.au-spacer {
  flex: 1;
}

.au-intro {
  margin: 0;
  font-size: 14px;
  line-height: 1.5;
}

.au-intro b {
  font-weight: 700;
}

.au-run {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.au-btn {
  width: 100%;
  height: 48px;
  font-size: 15px;
}

.au-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.au-hint {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--mf-ink-2);
}

.au-status {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  color: var(--mf-ink-2);
  min-height: 1.2em;
}

.au-deadend {
  margin: 0;
  font-size: 13px;
  color: var(--mf-error);
}

.au-unverified {
  margin: 0;
  font-size: 13px;
  color: var(--mf-ink-2);
}

.au-foot {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--mf-ink-2);
  border-top: 1px solid var(--mf-line);
  padding-top: 12px;
}

.au-inline-link {
  display: inline;
  padding: 0;
  font-size: inherit;
}
</style>
