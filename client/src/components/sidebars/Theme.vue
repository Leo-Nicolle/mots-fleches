<template>
  <div class="theme">
    <div class="input-row">
      <n-input
        v-model:value="theme"
        class="theme-input"
        :placeholder="$t('theme.placeholder')"
        @keyup.enter="onAutocomplete"
      />
      <n-button :loading="loading" @click="onAutocomplete">
        {{ $t("theme.autocomplete") }}
      </n-button>
    </div>

    <p class="heat-hint">{{ $t("theme.heatHint") }}</p>

    <div class="mode-toggle">
      <n-button :type="mode === 'step' ? 'primary' : 'default'" size="small" @click="setMode('step')">
        {{ $t("theme.step") }}
      </n-button>
      <n-button :type="mode === 'deepen' ? 'primary' : 'default'" size="small" @click="setMode('deepen')">
        {{ $t("theme.deepen") }}
      </n-button>
    </div>

    <!-- ── Step mode: one slot at a time ─────────────────────────────── -->
    <template v-if="mode === 'step'">
      <div v-if="stepResult && stepResult.slot" class="step">
        <div class="slot-line">
          {{ $t("theme.recommended") }}
          <span class="slot-badge">
            {{ stepResult.slot.direction === "horizontal" ? "—" : "|" }}
            {{ stepResult.slot.pattern }}
          </span>
        </div>

        <div class="candidates">
          <div
            v-for="(c, i) in stepResult.candidates"
            :key="c.word"
            class="candidate"
            :class="{ active: i === candidateIndex, unsafe: !c.safe }"
            :title="!c.safe ? $t('theme.deadEndWord') : ''"
            @click="place(c)"
            @mouseenter="preview(c)"
            @mouseleave="clearPreview"
          >
            <span class="word">{{ c.word }}</span>
            <span class="meta">
              <span v-if="!c.safe" class="dead-mark">✕</span>
              <span class="possibilities" :title="$t('theme.possibilities')">{{ fmt(c.possibilities) }}</span>
              <span class="rel">{{ c.relevance.toFixed(2) }}</span>
            </span>
          </div>
        </div>

        <div class="step-actions">
          <n-button size="small" @click="regenerate">{{ $t("theme.regenerate") }}</n-button>
          <n-button size="small" @click="skip">{{ $t("theme.skip") }}</n-button>
          <n-button size="small" type="warning" @click="lock">{{ $t("theme.lock") }}</n-button>
        </div>
      </div>
      <p v-else-if="stepResult" class="hint">{{ $t("theme.noMoreSlots") }}</p>
      <p v-if="stepResult?.themeExhausted" class="hint">
        {{ $t("theme.themeExhausted") }}
      </p>
    </template>

    <!-- ── Deepen mode: whole grid, anytime ──────────────────────────── -->
    <template v-else>
      <div class="deepen">
        <div class="deepen-actions">
          <n-button :loading="deepening" @click="completeRest">{{ $t("theme.completeRest") }}</n-button>
          <n-button :disabled="deepening || !deepenBest" @click="findBetter">{{ $t("theme.findBetter") }}</n-button>
        </div>
        <div class="deepen-actions">
          <n-button :disabled="!deepenBest" @click="accept">{{ $t("theme.accept") }}</n-button>
          <n-button :disabled="!deepenBest" @click="acceptOne">{{ $t("theme.acceptOne") }}</n-button>
          <n-button :disabled="!placementLog.length" @click="undo">{{ $t("theme.undo") }}</n-button>
        </div>

        <div class="budget">
          <span class="budget-label">{{ $t("theme.searchHarder") }}</span>
          <n-slider v-model:value="searchBudget" :min="500" :max="15000" :step="500" />
          <span class="budget-value">{{ (searchBudget / 1000).toFixed(1) }}s</span>
        </div>

        <div class="status">
          <n-spin v-if="deepening" :size="14" />
          <span class="status-line">
            {{ $t("theme.depth") }} {{ deepenProgress?.depth ?? 0 }} ·
            {{ $t("theme.solutionsFound") }} {{ deepenProgress?.solutions ?? 0 }} ·
            {{ $t("theme.bestQuality") }}
            {{ deepenBest ? deepenBest.quality.toFixed(2) : "—" }}
          </span>
        </div>
      </div>
    </template>

    <p v-if="placing" class="hint">{{ $t("theme.checking") }}</p>
    <p v-if="placeError" class="deadend">{{ $t("theme.placeDeadEnd") }}</p>
    <p v-if="deepenResult && deepenResult.status === 'unsolved'" class="deadend">
      {{ $t("theme.deadEnd") }} ({{ deepenResult.deadSlots.length }})
    </p>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from "vue";
import { Grid, Cell, Direction, Vec } from "grid";
import { workerController } from "../../worker";
import { postEvent } from "../../js/telemetry";
import type {
  StepCandidate,
  StepResult,
  PlaceResult,
  DeepenProgress,
  DeepenSolution,
  DeepenResult,
  ThemeHeat,
} from "../../worker/utils/theme";

const props = defineProps<{
  grid: Grid;
  focus: Cell;
  dir: Direction;
}>();
const emit = defineEmits<{
  (event: "place"): void;
  (event: "analysis", value: { heat: ThemeHeat[]; deadSlots: number[] }): void;
  (event: "recommend", cells: { x: number; y: number }[]): void;
}>();

type Mode = "step" | "deepen";

const theme = ref("");
const loading = ref(false);
const mode = ref<Mode>("step");
const placing = ref(false);
const placeError = ref(false);
const pending = ref<{ word: string; start: Vec; direction: Direction } | null>(null);
const stepResult = ref<StepResult | null>(null);
const candidateIndex = ref(0);
const skipped = ref<number[]>([]);
const placementLog = ref<
  { start: Vec; direction: Direction; word: string; prev: { x: number; y: number; prev: string }[]; locked: boolean }[]
>([]);
const deepening = ref(false);
const deepenProgress = ref<DeepenProgress | null>(null);
const deepenBest = ref<DeepenSolution | null>(null);
const deepenResult = ref<DeepenResult | null>(null);
const searchBudget = ref(5000);

const activeCandidate = computed<StepCandidate | null>(
  () => stepResult.value?.candidates[candidateIndex.value] ?? null
);
const recommendedSlot = computed(() => stepResult.value?.slot ?? null);

function fmt(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function clearPreview() {
  props.grid.suggest([], [], []);
}

function previewActive() {
  const slot = recommendedSlot.value;
  const cand = activeCandidate.value;
  if (slot && cand) {
    props.grid.suggest([cand.word], [slot.start], [slot.direction]);
  } else {
    clearPreview();
  }
}

function setMode(m: Mode) {
  if (mode.value === m) return;
  mode.value = m;
  if (m === "step") requestNext();
  else clearPreview();
}

function onAutocomplete() {
  if (!theme.value.trim()) return;
  postEvent("theme-autocomplete");
  requestNext();
}

function requestNext() {
  loading.value = true;
  placeError.value = false;
  clearPreview();
  workerController.nextPlacement(theme.value, props.grid, 50, skipped.value);
}

function onNextResult(result: StepResult) {
  loading.value = false;
  stepResult.value = result;
  candidateIndex.value = 0;
  emit("analysis", { heat: result.heat, deadSlots: result.deadSlots });
  emit("recommend", result.slot ? result.slot.cells : []);
  previewActive();
}

function preview(c: StepCandidate) {
  const slot = recommendedSlot.value;
  if (!slot) return;
  props.grid.suggest([c.word], [slot.start], [slot.direction]);
}

function place(c: StepCandidate) {
  if (placing.value) return;
  const slot = recommendedSlot.value;
  if (!slot) return;
  pending.value = { word: c.word, start: slot.start, direction: slot.direction };
  placeError.value = false;
  placing.value = true;
  props.grid.suggest([c.word], [slot.start], [slot.direction]);
  postEvent("theme-place");
  workerController.verifyPlace(theme.value, props.grid, c.word, slot.start, slot.direction);
}

function onPlaceResult(result: PlaceResult) {
  placing.value = false;
  const p = pending.value;
  pending.value = null;
  if (result.solved && p) {
    commitWord(p.word, p.start, p.direction, false);
    emit("place");
    skipped.value = [];
    requestNext();
  } else {
    placeError.value = true;
    clearPreview();
  }
}

function regenerate() {
  const n = stepResult.value?.candidates.length ?? 0;
  if (n === 0) return;
  candidateIndex.value = (candidateIndex.value + 1) % n;
  previewActive();
}

function skip() {
  const slot = recommendedSlot.value;
  if (!slot) return;
  if (!skipped.value.includes(slot.id)) skipped.value.push(slot.id);
  requestNext();
}

function lock() {
  const slot = recommendedSlot.value;
  const cand = activeCandidate.value;
  if (!slot || !cand) return;
  commitWord(cand.word, slot.start, slot.direction, true);
  emit("place");
  skipped.value = [];
  postEvent("theme-lock");
  requestNext();
}

function commitWord(
  word: string,
  start: Vec,
  direction: Direction,
  locked: boolean
) {
  const bounds = props.grid.getBounds(start, direction);
  if (bounds.length < 2) return;
  const prev = bounds.cells.map((c) => ({ x: c.x, y: c.y, prev: c.text }));
  props.grid.setWord(word, start, direction);
  placementLog.value.push({ start, direction, word, prev, locked });
}

function undo() {
  const idx = placementLog.value.map((p) => p.locked).lastIndexOf(false);
  if (idx < 0) return;
  const [p] = placementLog.value.splice(idx, 1);
  for (const { x, y, prev } of p.prev) props.grid.setText({ x, y }, prev);
  emit("place");
  requestNext();
}

// ── Deepen mode ──────────────────────────────────────────────────────────
function completeRest() {
  startDeepen();
}

function findBetter() {
  startDeepen();
}

function startDeepen() {
  if (deepening.value) return;
  deepening.value = true;
  deepenProgress.value = null;
  deepenResult.value = null;
  deepenBest.value = null;
  clearPreview();
  postEvent("theme-deepen");
  workerController.deepenGrid(theme.value, props.grid, 50, searchBudget.value);
}

function onDeepenSolution(sol: DeepenSolution) {
  deepenBest.value = sol;
  previewBest();
}

function onDeepenProgress(p: DeepenProgress) {
  deepenProgress.value = p;
}

function onDeepenResult(r: DeepenResult) {
  deepening.value = false;
  deepenResult.value = r;
  deepenBest.value = { placements: r.placements, quality: r.quality };
  if (r.status === "solved") previewBest();
}

function previewBest() {
  const ps = deepenBest.value?.placements ?? [];
  props.grid.suggest(
    ps.map((p) => p.word),
    ps.map((p) => ({ x: p.cells[0].x, y: p.cells[0].y })),
    ps.map((p) => p.direction)
  );
}

function accept() {
  const ps = deepenBest.value?.placements ?? [];
  if (ps.length === 0) return;
  for (const p of ps) {
    commitWord(p.word, { x: p.cells[0].x, y: p.cells[0].y }, p.direction, false);
  }
  clearPreview();
  emit("place");
  deepenBest.value = null;
  requestNext();
}

function acceptOne() {
  const p = deepenBest.value?.placements[0];
  if (!p) return;
  commitWord(p.word, { x: p.cells[0].x, y: p.cells[0].y }, p.direction, false);
  clearPreview();
  emit("place");
  requestNext();
}

onMounted(() => {
  workerController.on("next-result", onNextResult);
  workerController.on("place-result", onPlaceResult);
  workerController.on("deepen-solution", onDeepenSolution);
  workerController.on("deepen-progress", onDeepenProgress);
  workerController.on("deepen-result", onDeepenResult);
  // Initial analysis so the constraint heatmap shows even before a theme is entered.
  requestNext();
});
onBeforeUnmount(() => {
  workerController.off("next-result", onNextResult);
  workerController.off("place-result", onPlaceResult);
  workerController.off("deepen-solution", onDeepenSolution);
  workerController.off("deepen-progress", onDeepenProgress);
  workerController.off("deepen-result", onDeepenResult);
});

/** Switch to the whole-grid mode and start the solver ("Compléter le reste"). */
function startCompletion() {
  mode.value = "deepen";
  clearPreview();
  startDeepen();
}
defineExpose({ startCompletion });
</script>

<style scoped>
.theme {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
}
.input-row {
  display: flex;
  gap: 6px;
  width: 100%;
}
.theme-input {
  flex: 1;
  min-width: 0;
}
.heat-hint {
  font-size: 0.75rem;
  color: #999;
  margin: 0;
}
.mode-toggle {
  display: flex;
  gap: 6px;
}
.slot-line {
  font-size: 0.8rem;
  color: #666;
  display: flex;
  align-items: center;
  gap: 6px;
}
.slot-badge {
  font-family: monospace;
  letter-spacing: 0.15em;
  background: #eef3ff;
  border-radius: 4px;
  padding: 1px 6px;
  color: #3056b5;
}
.candidates {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: min(400px, calc(100vh - 420px));
  overflow-y: auto;
}
.candidate {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 4px 8px;
  border-radius: 6px;
  cursor: pointer;
  background: #f5f5f5;
}
.candidate:hover {
  background: #e8f0fe;
}
.candidate.active {
  outline: 2px solid #4d7cfe;
}
.candidate.unsafe {
  opacity: 0.45;
}
.candidate.unsafe:hover {
  background: #fdecea;
}
.word {
  font-family: monospace;
  font-weight: 600;
  letter-spacing: 0.12em;
}
.meta {
  display: flex;
  gap: 8px;
  font-size: 0.75rem;
  color: #999;
  align-items: center;
}
.dead-mark {
  color: #c62828;
  font-weight: 700;
}
.possibilities {
  color: #2e7d32;
  font-weight: 600;
}
.step-actions {
  display: flex;
  gap: 6px;
}
.deepen {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.deepen-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.budget {
  display: flex;
  align-items: center;
  gap: 8px;
}
.budget-label {
  font-size: 0.75rem;
  color: #666;
  white-space: nowrap;
}
.budget-value {
  font-size: 0.75rem;
  color: #999;
  min-width: 2.6em;
  text-align: right;
}
.status {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.78rem;
  color: #666;
  min-height: 1.2em;
}
.hint,
.deadend {
  font-size: 0.85rem;
  color: #888;
}
.deadend {
  color: #c62828;
}
</style>
