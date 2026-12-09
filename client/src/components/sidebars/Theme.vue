<template>
  <div class="theme">
    <!-- Fil du thème : Thème › Suggestions › Compléter -->
    <nav class="theme-track" :aria-label="$t('theme.trackLabel')">
      <ol>
        <li v-for="(seg, i) in segments" :key="seg.key" class="theme-track-item">
          <button
            type="button"
            class="theme-track-btn"
            :class="{ 'is-active': themeStep === seg.key }"
            :aria-current="themeStep === seg.key ? 'step' : undefined"
            @click="go(seg.key)"
          >
            <span class="track-num" :class="{ 'is-done': isDone(seg.key) }">
              <svg v-if="isDone(seg.key)" aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
                <path d="M2 6.5l2.5 2.5L10 3.5" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" />
              </svg>
              <template v-else>{{ i + 1 }}</template>
            </span>
            <span class="track-body">
              <span class="track-name">{{ $t(`theme.steps.${seg.key}`) }}</span>
              <span class="track-sub">{{ seg.sub }}</span>
            </span>
          </button>
          <span v-if="i < segments.length - 1" aria-hidden="true" class="track-sep">›</span>
        </li>
      </ol>
    </nav>

    <!-- ── 1. Thème ─────────────────────────────────────────────────────── -->
    <template v-if="themeStep === 'theme'">
      <div class="theme-input-group">
        <label for="theme-words" class="theme-label">{{ $t("theme.themeWords") }}</label>
        <div class="theme-chips-box">
          <span v-for="w in themeWords" :key="w" class="theme-chip">
            {{ w }}
            <button type="button" class="theme-chip-x" :aria-label="$t('theme.removeWord', { word: w })" @click="removeWord(w)">×</button>
          </span>
          <input
            id="theme-words"
            v-model="wordInput"
            class="theme-word-input"
            type="text"
            :placeholder="$t('theme.addWord')"
            @keyup.enter="addWord"
          />
        </div>
      </div>

      <p v-if="examples.length" class="theme-examples">
        <span class="theme-examples-label">{{ $t("theme.examplesLabel") }}</span>
        <span class="theme-example-chips">
          <span v-for="w in examples" :key="w" class="theme-example-chip">{{ w }}</span>
        </span>
      </p>

      <p class="theme-lock-note">
        <svg aria-hidden="true" width="12" height="14" viewBox="0 0 11 12">
          <rect x="1" y="5" width="9" height="6.5" rx="1.2" fill="currentColor" />
          <path d="M3 5V3.6a2.5 2.5 0 0 1 5 0V5" stroke="currentColor" stroke-width="1.4" fill="none" />
        </svg>
        <span>{{ lockNote }}</span>
      </p>

      <div class="theme-spacer"></div>
      <button type="button" class="mf-btn mf-btn--primary theme-cta" :disabled="!themeWords.length" @click="seeSuggestions">
        {{ $t("theme.seeSuggestions") }}
      </button>
    </template>

    <!-- ── 2. Suggestions ───────────────────────────────────────────────── -->
    <template v-else-if="themeStep === 'suggestions'">
      <!-- Empty grid: pick theme words, the grid is drawn around them. -->
      <template v-if="constructMode">
        <section class="theme-build" :aria-label="$t('theme.build.title')">
          <h3 class="theme-build-title">{{ $t("theme.build.title") }}</h3>
          <p class="step-note">{{ $t("theme.build.intro", { n: capacity }) }}</p>

          <!-- Longest words first: they structure the grid. -->
          <nav class="theme-bands" :aria-label="$t('theme.build.pick')">
            <button
              v-for="(b, i) in bands"
              :key="b.key"
              type="button"
              class="theme-band"
              :class="{ active: i === bandStep }"
              :aria-current="i === bandStep ? 'step' : undefined"
              @click="bandStep = i"
            >
              <span class="theme-band-num">{{ i + 1 }}</span>
              <span class="theme-band-label">
                {{ $t(`theme.build.bands.${b.key}`) }}
                <small>{{ b.min === b.max ? $t("theme.build.lettersOne", { n: b.min }) : $t("theme.build.letters", { min: b.min, max: b.max }) }}</small>
              </span>
              <span v-if="picksPerBand[i]" class="theme-band-picked">{{ picksPerBand[i] }}</span>
            </button>
          </nav>

          <p class="step-note theme-band-hint">{{ $t(`theme.build.hints.${currentBand.key}`, { k: quotas[currentBand.key] }) }}</p>
          <p v-if="vocabLoading" class="step-empty">{{ $t("theme.checking") }}</p>
          <p v-else-if="!bandWords.length" class="step-empty">{{ $t("theme.build.bandEmpty") }}</p>
          <div v-else class="theme-build-chips" role="group" :aria-label="$t(`theme.build.bands.${currentBand.key}`)">
            <button
              v-for="v in bandWords"
              :key="v.word"
              type="button"
              class="theme-build-chip"
              :class="{ picked: picks.includes(v.word), placed: placedSet.has(v.word) }"
              :aria-pressed="picks.includes(v.word)"
              @click="togglePick(v.word)"
            >
              <span v-if="picks.includes(v.word)" class="theme-build-rank">{{ orderedPicks.indexOf(v.word) + 1 }}</span>
              {{ displayWord(v.word) }}
            </button>
          </div>
          <p class="theme-build-count">{{ $t("theme.build.count", { n: picks.length, k: capacity }, picks.length) }}</p>
          <button v-if="bandStep < bands.length - 1" type="button" class="mf-btn theme-band-next" @click="bandStep++">
            {{ $t("theme.build.next", { band: $t(`theme.build.bands.${bands[bandStep + 1].key}`) }) }} →
          </button>
        </section>

        <template v-if="buildResult">
          <p v-if="buildResult.status === 'solved'" class="theme-build-summary" role="status">
            {{ $t("theme.build.placed", { n: buildResult.themeWords.length }, buildResult.themeWords.length) }}
            <template v-if="buildResult.picksDropped.length">
              · {{ $t("theme.build.dropped", { words: buildResult.picksDropped.map(displayWord).join(", ") }) }}
            </template>
          </p>
          <p v-else class="theme-deadend" role="alert">{{ $t("theme.build.failed") }}</p>
        </template>

        <div class="theme-spacer"></div>
        <div class="theme-actions">
          <button type="button" class="mf-btn mf-btn--primary theme-cta" :disabled="building || vocabLoading" @click="build">
            <n-spin v-if="building" :size="14" />
            {{ buildResult?.status === "solved" ? $t("theme.build.again") : $t("theme.build.cta") }}
          </button>
          <button v-if="buildResult?.status === 'solved'" type="button" class="mf-btn" :disabled="building" @click="keepBuild">
            {{ $t("theme.build.keep") }}
          </button>
        </div>
        <button type="button" class="link-btn theme-build-manual" @click="leaveConstruct">{{ $t("theme.build.manual") }}</button>
      </template>

      <p v-else-if="loading" class="step-empty">{{ $t("theme.checking") }}</p>

      <!-- Nothing from the previous list while the next one is computed. -->
      <template v-else>
        <template v-if="recommendedSlot">
          <section class="theme-rec" :aria-label="$t('theme.recommendedCell')">
            <div class="theme-rec-boxes">
              <span v-for="(c, i) in recommendedCells" :key="i" class="theme-rec-box" :class="{ imposed: c.imposed }">
                {{ c.letter }}
              </span>
            </div>
            <span class="theme-rec-side">
              <span class="theme-rec-slot">{{ slotLabel }}</span>
              <span v-if="imposedInfo" class="theme-rec-imposed">
                {{ imposedInfo.letter }} {{ $t("theme.imposedBy") }} <b>{{ imposedInfo.word }}</b>
              </span>
            </span>
          </section>
          <p class="theme-rec-note">{{ $t("theme.mostConstrained") }}</p>
        </template>

        <section v-if="candidates.length" class="theme-cands" :aria-label="$t('fill.candidates')"
          @keydown="onCandKeydown">
          <button
            v-for="(c, i) in candidates"
            :key="c.word"
            type="button"
            class="theme-cand"
            :class="{ active: i === candidateIndex }"
            @click="place(c)"
            @mouseenter="preview(c)"
            @focus="preview(c)"
            @mouseleave="clearPreview"
            @blur="clearPreview"
          >
            <span class="theme-cand-top">
              <span class="theme-cand-word">{{ displayWord(c.word) }}</span>
              <span class="theme-cand-suites">{{ $t("theme.suites", { n: c.possibilities }, c.possibilities) }}</span>
            </span>
            <span class="theme-cand-sub">{{ relevanceLabel(c) }}</span>
          </button>
          <p v-if="offThemeWords.length" class="theme-offtheme">
            {{ $t("theme.offTheme") }}
            <button type="button" class="link-btn" @click="focusOffTheme">{{ offThemeWords.join(", ") }}</button>
          </p>
        </section>

        <!-- Every word of the slot blocks the grid: the solver looks for a way out. -->
        <template v-else-if="stepResult?.stuck && recommendedSlot">
          <div class="callout callout--error" role="alert">
            <h3>{{ $t("theme.stuckTitle", { slot: slotLabel }) }}</h3>
            <p class="step-note">{{ $t("theme.stuckText") }}</p>
          </div>
          <UnblockSolutions :grid="grid" :search-key="stuckKey" @update="onUnblocked" />
        </template>

        <p v-else-if="stepResult?.themeExhausted" class="theme-exhausted">
          {{ $t("theme.themeExhausted") }}
        </p>

        <p v-if="placeError" class="theme-deadend">{{ $t("theme.placeDeadEnd") }}</p>
        <!-- Bounded search was cut before a verdict: NOT a dead end. -->
        <p v-else-if="placeUnknown" class="theme-unverified">{{ $t("theme.placeUnverified") }}</p>

        <div class="theme-spacer"></div>
        <div v-if="recommendedSlot" class="theme-actions">
          <button v-if="activeCandidate" type="button" class="mf-btn mf-btn--primary theme-cta" @click="place(activeCandidate)">
            {{ $t("theme.place") }} <span class="theme-cur">{{ activeCandidate.word }}</span>
          </button>
          <button type="button" class="mf-btn" @click="pass">{{ $t("theme.pass") }}</button>
        </div>
        <button v-else-if="stepResult" type="button" class="mf-btn mf-btn--primary theme-cta" @click="go('complete')">
          {{ $t("theme.completeN", { n: slotsRemaining }) }}
        </button>
      </template>
    </template>

    <!-- ── 3. Compléter ─────────────────────────────────────────────────── -->
    <template v-else>
      <section class="theme-done">
        <h3>{{ $t("theme.noThemeWordFits") }}</h3>
        <p>{{ $t("theme.placedSummary", { count: placedCount, slots: slotsRemaining, cells: remainingCells }) }}</p>
        <div v-if="placedThemeWords.length" class="theme-placed-chips">
          <span v-for="w in placedThemeWords" :key="w" class="theme-placed-chip">
            <svg aria-hidden="true" width="10" height="11" viewBox="0 0 11 12">
              <rect x="1" y="5" width="9" height="6.5" rx="1.2" fill="currentColor" />
              <path d="M3 5V3.6a2.5 2.5 0 0 1 5 0V5" stroke="currentColor" stroke-width="1.4" fill="none" />
            </svg>
            {{ displayWord(w) }}
          </span>
        </div>
      </section>

      <div class="theme-filters">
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

      <div class="theme-complete">
        <button type="button" class="mf-btn mf-btn--primary theme-complete-btn" :disabled="deepening" @click="startDeepen" @mouseenter="previewBest" @focus="previewBest" @mouseleave="clearPreview" @blur="clearPreview">
          {{ $t("theme.completeN", { n: slotsRemaining }) }}
        </button>
        <p class="theme-complete-hint">{{ $t("theme.completeHint") }}</p>
      </div>

      <div class="theme-status">
        <n-spin v-if="deepening" :size="14" />
        <span v-if="deepening" class="theme-status-line">
          {{ $t("theme.depth") }} {{ deepenProgress?.depth ?? 0 }} ·
          {{ $t("theme.solutionsFound") }} {{ deepenProgress?.solutions ?? 0 }}
        </span>
        <span v-else-if="deepenBest" class="theme-status-line">
          {{ $t("theme.bestQuality") }} {{ deepenBest.quality.toFixed(2) }}
        </span>
      </div>

      <!-- A cut ladder is not a dead end: `budget` must never claim impossibility. -->
      <p v-if="deepenCut" class="theme-unverified">{{ $t("theme.deepenCut") }}</p>
      <p v-else-if="deepenResult && deepenResult.status === 'unsolved'" class="theme-deadend">
        {{ $t("theme.deadEnd") }} ({{ deepenResult.deadSlots.length }})
      </p>

      <div v-if="deepenBest" class="theme-actions">
        <button type="button" class="mf-btn mf-btn--primary theme-cta" @click="accept">{{ $t("theme.accept") }}</button>
        <button type="button" class="mf-btn" @click="acceptOne">{{ $t("theme.acceptOne") }}</button>
        <button type="button" class="mf-btn" :disabled="!placementLog.length" @click="undo">{{ $t("theme.undo") }}</button>
      </div>

      <div class="theme-spacer"></div>
      <div class="theme-foot-links">
        <button type="button" class="link-btn theme-broaden" @click="go('theme')">{{ $t("theme.broaden") }}</button>
        <button type="button" class="link-btn" @click="emit('finish-manual')">{{ $t("theme.finishManual") }}</button>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount } from "vue";
import { useI18n } from "vue-i18n";
import { Grid, Cell, Direction, Vec } from "grid";
import { workerController } from "../../worker";
import { postEvent } from "../../js/telemetry";
import { displayWord } from "../../js/wordDisplay";
import { gridSlots } from "../../js/gridProgress";
import { crossingBounds } from "../../js/slots";
import { deepenPresentation } from "../../worker/utils/deepen";
import UnblockSolutions from "../steps/UnblockSolutions.vue";
import type {
  StepCandidate,
  StepResult,
  PlaceResult,
  DeepenProgress,
  DeepenSolution,
  DeepenResult,
  ThemeHeat,
} from "../../worker/utils/theme";
import type { VocabularyWord, ConstructThemeResult } from "../../worker/utils/theme-construct";
import { lengthBands, bandIndex, bandQuotas } from "../../worker/utils/length-bands";

const props = defineProps<{
  grid: Grid;
  focus: Cell;
  dir: Direction;
  /** Grid edit counter from the editor: bumps on every edit, ours included. */
  edits: number;
}>();
const emit = defineEmits<{
  (event: "place"): void;
  (event: "analysis", value: { heat: ThemeHeat[]; deadSlots: number[] }): void;
  (event: "recommend", cells: { x: number; y: number }[]): void;
  /** Return to the "À la main" fill mode (handled by FillStep). */
  (event: "finish-manual"): void;
}>();

const { t } = useI18n();

type ThemeStep = "theme" | "suggestions" | "complete";
const STEP_ORDER: ThemeStep[] = ["theme", "suggestions", "complete"];

const themeStep = ref<ThemeStep>("theme");
const themeWords = ref<string[]>([]);
const wordInput = ref("");
const loading = ref(false);
const placing = ref(false);
const placeError = ref(false);
/**
 * The bounded click-path search was cut before a verdict (`status: "unknown"`).
 * Kept apart from {@link placeError} so "couldn't verify in time" is never
 * shown as "this word breaks the grid".
 */
const placeUnknown = ref(false);
const pending = ref<{ word: string; start: Vec; direction: Direction } | null>(null);
const stepResult = ref<StepResult | null>(null);
const candidateIndex = ref(0);
const skipped = ref<number[]>([]);
const placementLog = ref<
  {
    start: Vec;
    direction: Direction;
    word: string;
    prev: { x: number; y: number; prev: string; wall: boolean }[];
    locked: boolean;
  }[]
>([]);
const deepening = ref(false);
const deepenProgress = ref<DeepenProgress | null>(null);
const deepenBest = ref<DeepenSolution | null>(null);
const deepenResult = ref<DeepenResult | null>(null);
/**
 * True when the deepen ladder was **cut** rather than reaching a verdict, so the
 * UI says "search cut short" instead of "this grid cannot be finished"
 * (see `worker/utils/deepen.ts`).
 */
const deepenCut = computed(
  () => !!deepenResult.value && deepenPresentation(deepenResult.value) === "cut"
);
// UI-only filters for now: the solver does not consume them yet.
const avoidRare = ref(true);
const frenchCommon = ref(true);

const theme = computed(() => themeWords.value.join(" "));
const recommendedSlot = computed(() => stepResult.value?.slot ?? null);
/** Restarts the unblock search when another stuck slot is recommended. */
const stuckKey = computed(() => {
  const slot = recommendedSlot.value;
  return slot ? `${slot.start.x},${slot.start.y},${slot.direction}` : "";
});
/**
 * The worker's candidates (already free of the words it proved would block),
 * minus any word a click's own search refused for this list.
 */
const refused = ref<Set<string>>(new Set());
const candidates = computed<StepCandidate[]>(() =>
  (stepResult.value?.candidates ?? []).filter((c) => !refused.value.has(c.word))
);
const activeCandidate = computed<StepCandidate | null>(
  () => candidates.value[candidateIndex.value] ?? null
);

/** Words of the theme already fully written in the grid. */
const placedThemeWords = computed(() => {
  // The theme's own words, plus every word a build placed (locked).
  const wanted = new Set([
    ...themeWords.value.map((w) => w.toUpperCase()),
    ...placementLog.value.filter((p) => p.locked).map((p) => p.word.toUpperCase()),
  ]);
  if (!wanted.size) return [] as string[];
  const found = new Set<string>();
  for (const dir of (["horizontal", "vertical"] as Direction[])) {
    for (const b of props.grid.getWords(dir)) {
      if (b.length < 2 || !b.cells.every((c) => c.text)) continue;
      const w = b.cells.map((c) => c.text).join("").toUpperCase();
      if (wanted.has(w)) found.add(w);
    }
  }
  return [...found];
});
const placedCount = computed(() => placedThemeWords.value.length);

const slotsRemaining = computed(() =>
  gridSlots(props.grid).filter(({ bounds }) => bounds.cells.some((c) => !c.text)).length
);
const remainingCells = computed(() => {
  let n = 0;
  props.grid.cells.forEach((row) => row.forEach((c) => { if (!c.definition && !c.text) n++; }));
  return n;
});

const recommendedCells = computed(() => {
  const slot = recommendedSlot.value;
  if (!slot) return [] as { letter: string; imposed: boolean }[];
  return slot.cells.map((c) => {
    const letter = props.grid.cells[c.y][c.x].text || "";
    return { letter, imposed: !!letter };
  });
});
const imposedInfo = computed(() => {
  const slot = recommendedSlot.value;
  if (!slot) return null;
  for (const c of slot.cells) {
    const letter = props.grid.cells[c.y][c.x].text;
    if (!letter) continue;
    const b = crossingBounds(props.grid, c, slot.direction);
    if (b && b.cells.every((x) => x.text)) {
      return { letter, word: b.cells.map((x) => x.text).join("") };
    }
  }
  return null;
});
const slotLabel = computed(() => {
  const s = recommendedSlot.value;
  if (!s) return "";
  const n = s.direction === "vertical" ? s.start.x : s.start.y;
  return t(s.direction === "vertical" ? "fill.column" : "fill.row", { n });
});

/** Theme words (still fitting somewhere) shown as examples in the Thème step. */
const examples = computed(() => {
  if (themeStep.value !== "theme") return [] as string[];
  // Reuse the theme words that the solver kept in the recommended slot, when available.
  const placed = new Set(placedThemeWords.value);
  const source = gridIsEmpty.value ? vocabulary.value : candidates.value;
  const words = source.map((c) => c.word).filter((w) => !placed.has(w.toUpperCase()));
  return words.slice(0, 7);
});
const offThemeWords = computed(() =>
  candidates.value.filter((c) => c.relevance === 0).map((c) => c.word).slice(0, 5)
);
const lockNote = computed(() => {
  if (!placedThemeWords.value.length) return t("theme.lockedNone");
  return t("theme.lockedNote", { words: placedThemeWords.value.join(" et ") });
});

const segments = computed(() => [
  { key: "theme" as const, sub: themeWords.value.length ? themeWords.value.join(", ") : "—" },
  { key: "suggestions" as const, sub: t("theme.placed", { n: placedCount.value }, placedCount.value) },
  { key: "complete" as const, sub: t("theme.remaining", { n: slotsRemaining.value }, slotsRemaining.value) },
]);

function isDone(key: ThemeStep): boolean {
  return STEP_ORDER.indexOf(key) < STEP_ORDER.indexOf(themeStep.value);
}

function go(key: ThemeStep) {
  themeStep.value = key;
  if (key === "suggestions" && (constructMode.value || gridIsEmpty.value)) {
    constructMode.value = true;
    requestVocabulary();
  } else if (key === "suggestions") requestNext();
  else if (key === "theme") clearPreview();
  else if (key === "complete" && !deepening.value) clearPreview();
}

function addWord() {
  const w = wordInput.value.trim();
  wordInput.value = "";
  if (!w) return;
  if (themeWords.value.some((x) => x.toUpperCase() === w.toUpperCase())) return;
  themeWords.value.push(w);
  postEvent("theme-autocomplete");
  refreshSuggestions();
}
function removeWord(w: string) {
  themeWords.value = themeWords.value.filter((x) => x !== w);
  refreshSuggestions();
}

/**
 * An empty grid will be built around the theme: fetch its vocabulary (fast)
 * rather than the slot analysis, which would queue ahead of it in the worker.
 */
function refreshSuggestions() {
  if (gridIsEmpty.value) requestVocabulary();
  else requestNext();
}

function seeSuggestions() {
  if (!themeWords.value.length) return;
  themeStep.value = "suggestions";
  // An empty grid is drawn around the chosen words; otherwise fill its shape.
  if (gridIsEmpty.value || constructMode.value) {
    constructMode.value = true;
    requestVocabulary();
    return;
  }
  requestNext();
}

function relevanceLabel(c: StepCandidate): string {
  const base =
    c.relevance > 0.5 ? t("theme.relevanceHigh")
      : c.relevance > 0 ? t("theme.relevanceMid")
        : t("theme.relevanceNone");
  const extra = c.relevance > 0 ? t("theme.suitePlus") : "";
  return extra ? `${base} · ${extra}` : base;
}

function clearPreview() {
  props.grid.suggest([], [], []);
}

function previewActive() {
  const slot = recommendedSlot.value;
  const cand = activeCandidate.value;
  if (slot && cand) props.grid.suggest([cand.word], [slot.start], [slot.direction]);
  else clearPreview();
}

/** ↑/↓ preview, Entrée place, ⌘/Ctrl Entrée completes the rest. */
function onCandKeydown(evt: KeyboardEvent) {
  if (themeStep.value !== "suggestions") return;
  const n = candidates.value.length;
  if (!n) return;
  if (evt.key === "ArrowDown") {
    evt.preventDefault();
    candidateIndex.value = (candidateIndex.value + 1) % n;
    previewActive();
  } else if (evt.key === "ArrowUp") {
    evt.preventDefault();
    candidateIndex.value = (candidateIndex.value - 1 + n) % n;
    previewActive();
  } else if (evt.key === "Enter") {
    evt.preventDefault();
    if (evt.ctrlKey || evt.metaKey) {
      startCompletion();
    } else if (activeCandidate.value) {
      place(activeCandidate.value);
    }
  }
}

/** A fix from the solver was applied: save, then ask for the next placement. */
function onUnblocked() {
  emitPlace();
  skipped.value = [];
  requestNext();
}

// A hidden word may have been the selected one: keep the selection in range
// and the grid preview on what is actually selected.
watch(
  () => candidates.value.length,
  (n) => {
    if (candidateIndex.value >= n) candidateIndex.value = 0;
    if (themeStep.value === "suggestions" && !placing.value) previewActive();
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

// A manual edit in the grid changes what fits: ask for the next placement
// again, once typing settles. Not while a placement or the solver is running.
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
      if (placing.value || deepening.value) return;
      requestNext();
    }, 200);
  }
);

function requestNext() {
  loading.value = true;
  placeError.value = false;
  placeUnknown.value = false;
  clearPreview();
  workerController.nextPlacement(theme.value, props.grid, 50, skipped.value);
}

function onNextResult(result: StepResult) {
  loading.value = false;
  stepResult.value = result;
  candidateIndex.value = 0;
  refused.value = new Set();
  emit("analysis", { heat: result.heat, deadSlots: result.deadSlots });
  emit("recommend", result.slot ? result.slot.cells : []);
  if (themeStep.value === "suggestions") previewActive();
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
  placeUnknown.value = false;
  placing.value = true;
  props.grid.suggest([c.word], [slot.start], [slot.direction]);
  postEvent("theme-place");
  workerController.verifyPlace(theme.value, props.grid, c.word, slot.start, slot.direction);
}

/**
 * Tri-state answer of the bounded click-path search: `solved` commits,
 * `unsolved` is the dead-end copy, and `unknown` (search cut before a verdict)
 * gets its own "couldn't verify in time" message — never the dead-end one.
 */
function onPlaceResult(result: PlaceResult) {
  placing.value = false;
  const p = pending.value;
  pending.value = null;
  if (result.status === "solved" && p) {
    commitWord(p.word, p.start, p.direction, false);
    emitPlace();
    skipped.value = [];
    requestNext();
    return;
  }
  // A proven dead end is not offered again for this slot.
  if (result.status === "unsolved" && p) refused.value = new Set([...refused.value, p.word]);
  placeError.value = result.status === "unsolved";
  placeUnknown.value = result.status === "unknown";
  clearPreview();
}

function pass() {
  const slot = recommendedSlot.value;
  if (!slot) return;
  if (!skipped.value.includes(slot.id)) skipped.value.push(slot.id);
  requestNext();
}

function focusOffTheme() {
  const idx = candidates.value.findIndex((c) => c.relevance === 0);
  if (idx >= 0) candidateIndex.value = idx;
}

function commitWord(word: string, start: Vec, direction: Direction, locked: boolean) {
  const bounds = props.grid.getBounds(start, direction);
  if (bounds.length < 2) return;
  // The walls of the direction are part of what the placement changed (a
  // composed answer writes them), so undo has to restore them too.
  const wall = direction === "horizontal" ? "spaceH" : "spaceV";
  const prev = bounds.cells.map((c) => ({ x: c.x, y: c.y, prev: c.text, wall: c[wall] }));
  // A composed answer keeps its spaces so the grid draws the word wall.
  props.grid.setWord(workerController.spaced(word), start, direction);
  placementLog.value.push({ start, direction, word, prev, locked });
}

function undo() {
  const idx = placementLog.value.map((p) => p.locked).lastIndexOf(false);
  if (idx < 0) return;
  const [p] = placementLog.value.splice(idx, 1);
  const wall = p.direction === "horizontal" ? "spaceH" : "spaceV";
  for (const { x, y, prev, wall: wasWall } of p.prev) {
    props.grid.setText({ x, y }, prev);
    props.grid.getCell({ x, y })[wall] = wasWall;
  }
  emitPlace();
  requestNext();
}

// ── Construire autour du thème (empty grid) ──────────────────────────────
/**
 * On an empty grid the user picks theme words and the grid is drawn around
 * them (`worker/utils/theme-construct.ts`): the Definition pattern follows the
 * words, and the worker proves the rest can be filled.
 */
const constructMode = ref(false);
const vocabulary = ref<VocabularyWord[]>([]);
const vocabLoading = ref(false);
const picks = ref<string[]>([]);
const building = ref(false);
const buildResult = ref<ConstructThemeResult | null>(null);
let buildSeed = 1;

const gridIsEmpty = computed(() => props.grid.cells.every((row) => row.every((c) => c.definition || !c.text)));
/** How many theme words a grid this size holds, roughly (~6 % of its cells). */
const capacity = computed(() => Math.max(3, Math.round((props.grid.rows * props.grid.cols) / 16)));
const placedSet = computed(() => new Set(buildResult.value?.themeWords.map((p) => p.source ?? p.word) ?? []));

/** Picking goes by word length, longest first (`worker/utils/length-bands.ts`). */
const bands = computed(() => lengthBands(props.grid.rows, props.grid.cols));
const bandStep = ref(0);
const currentBand = computed(() => bands.value[bandStep.value]);
const quotas = computed(() => bandQuotas(capacity.value));
const bandWords = computed(() => {
  const { min, max } = currentBand.value;
  return vocabulary.value.filter((v) => v.word.length >= min && v.word.length <= max);
});
/** Picks sent to the packer: longest band first (placed first), then pick order. */
const orderedPicks = computed(() =>
  bands.value.flatMap((_, i) => picks.value.filter((w) => bandIndex(bands.value, w) === i))
);
const picksPerBand = computed(() => bands.value.map((_, i) => picks.value.filter((w) => bandIndex(bands.value, w) === i).length));

let vocabularyKey = "";
function requestVocabulary() {
  const key = `${theme.value}|${props.grid.rows}x${props.grid.cols}`;
  if (key === vocabularyKey && (vocabLoading.value || vocabulary.value.length)) return;
  vocabularyKey = key;
  vocabLoading.value = true;
  bandStep.value = 0;
  workerController.themeVocabulary(theme.value, props.grid.rows, props.grid.cols, 40, 15);
}

function onVocabResult(words: VocabularyWord[]) {
  vocabLoading.value = false;
  vocabulary.value = words;
  // Keep the picks that still belong to the (possibly broadened) theme.
  const known = new Set(words.map((w) => w.word));
  picks.value = picks.value.filter((w) => known.has(w));
}

function togglePick(word: string) {
  picks.value = picks.value.includes(word) ? picks.value.filter((w) => w !== word) : [...picks.value, word];
}

function build() {
  if (building.value) return;
  building.value = true;
  postEvent("theme-construct");
  workerController.constructTheme({
    rows: props.grid.rows,
    cols: props.grid.cols,
    theme: theme.value,
    picks: orderedPicks.value,
    seed: buildSeed++,
  });
}

function onConstructResult(result: ConstructThemeResult) {
  building.value = false;
  buildResult.value = result;
  if (result.status !== "solved") return;
  if (result.rows !== props.grid.rows || result.cols !== props.grid.cols) return;
  // Redraw the whole grid: the Definition pattern follows the theme words.
  clearPreview();
  emit("recommend", []);
  props.grid.cells.forEach((row, y) =>
    row.forEach((cell, x) => {
      props.grid.setDefinition({ x, y }, result.definitions[y][x]);
      cell.spaceH = false;
      cell.spaceV = false;
    })
  );
  placementLog.value = [];
  for (const p of result.themeWords) commitWord(p.word, { x: p.x, y: p.y }, p.direction, true);
  emitPlace();
  // The worker's proof of fillability is the first completion on offer.
  deepenResult.value = null;
  deepenBest.value = { placements: result.fill, quality: 0 };
  previewBest();
}

/** Keep the built grid: its theme words stay locked, the rest is offered as a completion. */
function keepBuild() {
  constructMode.value = false;
  themeStep.value = "complete";
  previewBest();
}

/** Back to placing theme words one at a time in the current shape. */
function leaveConstruct() {
  constructMode.value = false;
  clearPreview();
  requestNext();
}

// ── Compléter (whole-grid deepen solver) ─────────────────────────────────
function startDeepen() {
  if (deepening.value) return;
  deepening.value = true;
  deepenProgress.value = null;
  deepenResult.value = null;
  deepenBest.value = null;
  clearPreview();
  postEvent("theme-deepen");
  workerController.deepenGrid(theme.value, props.grid, 50, 5000);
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
  if (!ps.length) return;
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
  emitPlace();
  deepenBest.value = null;
  requestNext();
}

function acceptOne() {
  const p = deepenBest.value?.placements[0];
  if (!p) return;
  commitWord(p.word, { x: p.cells[0].x, y: p.cells[0].y }, p.direction, false);
  clearPreview();
  emitPlace();
  requestNext();
}

onMounted(() => {
  workerController.on("next-result", onNextResult);
  workerController.on("place-result", onPlaceResult);
  workerController.on("deepen-solution", onDeepenSolution);
  workerController.on("deepen-progress", onDeepenProgress);
  workerController.on("deepen-result", onDeepenResult);
  workerController.on("vocab-result", onVocabResult);
  workerController.on("construct-result", onConstructResult);
  // Initial analysis so the constraint heatmap shows even before a theme is entered.
  requestNext();
});
onBeforeUnmount(() => {
  clearTimeout(editTimer);
  workerController.off("next-result", onNextResult);
  workerController.off("place-result", onPlaceResult);
  workerController.off("deepen-solution", onDeepenSolution);
  workerController.off("deepen-progress", onDeepenProgress);
  workerController.off("deepen-result", onDeepenResult);
  workerController.off("vocab-result", onVocabResult);
  workerController.off("construct-result", onConstructResult);
});

/** "Compléter le reste" from FillStep: land on Compléter and run the solver. */
function startCompletion() {
  themeStep.value = "complete";
  clearPreview();
  startDeepen();
}
defineExpose({ startCompletion });
</script>

<style scoped>
.theme {
  display: flex;
  flex-direction: column;
  gap: 14px;
  width: 100%;
  min-height: 0;
}

.theme-spacer {
  flex: 1;
}

/* Fil du thème */
.theme-track ol {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  gap: 2px;
}

.theme-track-item {
  flex: 1;
  min-width: 0;
  display: flex;
}

.theme-track-btn {
  font: inherit;
  cursor: pointer;
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 8px 9px;
  border-radius: var(--mf-radius-md);
  text-align: left;
  color: var(--mf-ink);
  background: transparent;
  border: 1px solid transparent;
}

.theme-track-btn.is-active {
  background: var(--mf-magenta-soft);
  border-color: var(--mf-magenta-strong);
}

.track-num {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--mf-surface);
  border: 1px solid var(--mf-line-strong);
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--mf-font-mono);
  font-size: 11px;
  font-weight: 600;
  color: var(--mf-ink-2);
}

.theme-track-btn.is-active .track-num {
  background: var(--mf-magenta-strong);
  border-color: var(--mf-magenta-strong);
  color: #fff;
}

.track-num.is-done {
  background: var(--mf-magenta-soft);
  border-color: var(--mf-magenta-strong);
  color: var(--mf-magenta-strong);
}

.track-body {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.track-name {
  font-size: 13.5px;
  font-weight: 600;
}

.theme-track-btn.is-active .track-name {
  font-weight: 700;
}

.track-sub {
  font-size: 11.5px;
  color: var(--mf-ink-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.track-sep {
  display: flex;
  align-items: center;
  color: var(--mf-line-strong);
  font-size: 14px;
}

/* Thème : chips input */
.theme-input-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.theme-label {
  font-size: 16px;
  font-weight: 700;
}

.theme-chips-box {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  padding: 12px;
  min-height: 104px;
  box-sizing: border-box;
  border-radius: 12px;
  border: 2px solid var(--mf-primary);
  background: var(--mf-surface);
  align-content: flex-start;
}

.theme-chip {
  height: 32px;
  padding: 0 6px 0 12px;
  border-radius: 16px;
  background: var(--mf-magenta-soft);
  border: 1px solid var(--mf-magenta-strong);
  color: var(--mf-magenta-strong);
  font-size: 14px;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 4px;
}

.theme-chip-x {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 0;
  background: transparent;
  color: var(--mf-magenta-strong);
  font-size: 15px;
  line-height: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
}

.theme-word-input {
  flex: 1;
  min-width: 120px;
  height: 32px;
  border: 0;
  font: inherit;
  font-size: 15px;
  color: var(--mf-ink);
  background: transparent;
}

.theme-word-input:focus-visible {
  outline: none;
}

.theme-examples {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.theme-examples-label {
  font-size: 13px;
  color: var(--mf-ink-2);
}

.theme-example-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}

.theme-example-chip {
  font-family: var(--mf-font-mono);
  font-size: 12.5px;
  font-weight: 500;
  padding: 4px 8px;
  border-radius: 5px;
  background: var(--mf-paper);
  border: 1px solid var(--mf-line);
}

.theme-lock-note {
  margin: 0;
  font-size: 13px;
  line-height: 1.45;
  color: var(--mf-ink-2);
  display: flex;
  gap: 8px;
  align-items: flex-start;
}

.theme-lock-note svg {
  flex: 0 0 12px;
  margin-top: 2px;
  color: var(--mf-magenta-strong);
}

.theme-cta {
  width: 100%;
  height: 44px;
  font-size: 15px;
}

/* Suggestions */
.theme-rec {
  display: flex;
  align-items: center;
  gap: 14px;
}

.theme-rec-boxes {
  display: flex;
  gap: 4px;
}

.theme-rec-box {
  width: 34px;
  height: 34px;
  box-sizing: border-box;
  border: 1.5px solid var(--mf-ink);
  background: var(--mf-surface);
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--mf-font-mono);
  font-size: 17px;
  font-weight: 600;
  color: var(--mf-ink);
}

.theme-rec-box.imposed {
  background: var(--mf-magenta-soft);
}

.theme-rec-side {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.theme-rec-slot {
  font-size: 14px;
  font-weight: 600;
}

.theme-rec-imposed {
  font-size: 12.5px;
  color: var(--mf-ink-2);
}

.theme-rec-imposed b {
  font-weight: 600;
  color: var(--mf-ink);
}

.theme-rec-note {
  margin: -6px 0 0;
  font-size: 12.5px;
  line-height: 1.4;
  color: var(--mf-ink-2);
}

.theme-cands {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.theme-cand {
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

.theme-cand:hover,
.theme-cand:focus-visible,
.theme-cand.active {
  background: var(--mf-magenta-soft);
  border-color: var(--mf-magenta-strong);
}

.theme-cand-top {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  width: 100%;
}

.theme-cand-word {
  font-family: var(--mf-font-mono);
  font-size: 17px;
  font-weight: 600;
  letter-spacing: .05em;
  color: var(--mf-magenta-strong);
}

.theme-cand-suites {
  font-family: var(--mf-font-mono);
  font-size: 12.5px;
  color: var(--mf-ink);
}

.theme-cand-sub {
  font-size: 12.5px;
  color: var(--mf-ink-2);
}

.theme-offtheme {
  margin: 6px 0 0;
  font-size: 13px;
  color: var(--mf-ink-2);
}

.theme-offtheme .link-btn {
  display: inline;
  padding: 0;
}

.theme-exhausted {
  margin: 0;
  font-size: 13px;
  color: var(--mf-ink-2);
}

.theme-deadend {
  margin: 0;
  font-size: 13px;
  color: var(--mf-error);
}

/* Inconclusive, not an error: the search ran out of time, the word may be fine. */
.theme-unverified {
  margin: 0;
  font-size: 13px;
  color: var(--mf-ink-2);
}

.theme-actions {
  display: flex;
  gap: 10px;
}

.theme-actions .theme-cta {
  flex: 1;
}

.theme-cur {
  font-family: var(--mf-font-mono);
  letter-spacing: .05em;
}

/* Compléter */
.theme-done {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  border-radius: 12px;
  background: var(--mf-paper);
  border: 1px solid var(--mf-line);
}

.theme-done h3 {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
}

.theme-done p {
  margin: 0;
  font-size: 14px;
  line-height: 1.5;
  color: var(--mf-ink);
}

.theme-done p b {
  font-family: var(--mf-font-mono);
  font-weight: 600;
}

/* Construire autour du thème */
.theme-build {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.theme-build-title {
  margin: 0;
  font-size: 15px;
}

.theme-build-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.theme-build-chip {
  font: inherit;
  cursor: pointer;
  font-family: var(--mf-font-mono);
  font-size: 12.5px;
  font-weight: 500;
  padding: 4px 9px;
  border-radius: 14px;
  background: var(--mf-paper);
  border: 1px solid var(--mf-line);
  color: var(--mf-ink);
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.theme-build-chip:hover {
  border-color: var(--mf-magenta-strong);
}

.theme-build-chip.picked {
  background: var(--mf-magenta-soft);
  border-color: var(--mf-magenta-strong);
  color: var(--mf-magenta-strong);
  font-weight: 600;
}

.theme-build-chip.placed:not(.picked) {
  border-style: dashed;
  border-color: var(--mf-magenta-strong);
}

.theme-build-rank {
  min-width: 16px;
  height: 16px;
  border-radius: 8px;
  background: var(--mf-magenta-strong);
  color: #fff;
  font-size: 10.5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.theme-build-count,
.theme-build-summary {
  margin: 0;
  font-size: 13px;
  color: var(--mf-ink-2);
}

.theme-build-manual {
  align-self: flex-start;
}

.theme-bands {
  display: flex;
  gap: 4px;
}

.theme-band {
  font: inherit;
  cursor: pointer;
  flex: 1;
  min-width: 0;
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 7px;
  border-radius: 8px;
  border: 1px solid var(--mf-line);
  background: var(--mf-paper);
  color: var(--mf-ink-2);
  font-size: 12.5px;
  text-align: left;
}

.theme-band.active {
  border-color: var(--mf-magenta-strong);
  color: var(--mf-ink);
  font-weight: 600;
}

.theme-band-num {
  width: 18px;
  height: 18px;
  flex: none;
  border-radius: 9px;
  border: 1px solid currentColor;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
}

.theme-band.active .theme-band-num {
  background: var(--mf-magenta-strong);
  border-color: var(--mf-magenta-strong);
  color: #fff;
}

.theme-band-label {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.theme-band-label small {
  white-space: nowrap;
  font-weight: 400;
  color: var(--mf-ink-2);
  font-size: 11px;
}

.theme-band-picked {
  position: absolute;
  top: -6px;
  right: -4px;
  min-width: 16px;
  height: 16px;
  border-radius: 8px;
  background: var(--mf-magenta-soft);
  color: var(--mf-magenta-strong);
  font-size: 10.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.theme-band-hint {
  margin: 0;
}

.theme-band-next {
  align-self: stretch;
}

.theme-placed-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.theme-placed-chip {
  height: 28px;
  padding: 0 10px;
  border-radius: 14px;
  background: var(--mf-magenta-soft);
  border: 1px solid var(--mf-magenta-strong);
  color: var(--mf-magenta-strong);
  font-family: var(--mf-font-mono);
  font-size: 13px;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 6px;
}

.theme-filters {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.theme-complete {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.theme-complete-btn {
  width: 100%;
  height: 48px;
  font-size: 16px;
}

.theme-complete-hint {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--mf-ink-2);
}

.theme-status {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  color: var(--mf-ink-2);
  min-height: 1.2em;
}

.theme-foot-links {
  display: flex;
  justify-content: space-between;
  border-top: 1px solid var(--mf-line);
  padding-top: 14px;
}

.theme-broaden {
  color: var(--mf-magenta-strong);
}
</style>
