<template>
  <div class="step-head">
    <div class="step-head-text">
      <span class="step-eyebrow">{{ $t("fill.eyebrow", { done: progress.letters, total: progress.totalLetters }) }}</span>
      <h2>{{ $t("steps.fill") }}</h2>
    </div>
  </div>

  <FillNoticeBar />

  <section class="fill-modes" :aria-label="$t('fill.modeLabel')">
    <div class="segmented fill-modes-switch" role="radiogroup" :aria-label="$t('fill.modeLabel')">
      <button v-for="m in fillModes" :key="m" type="button" role="radio" :aria-checked="fillMode === m"
        @click="setMode(m)">
        <span v-if="m === 'theme'" aria-hidden="true" class="theme-dot"></span>{{ $t(`fill.modes.${m}`) }}
      </button>
    </div>
    <p v-if="fillMode === 'theme'" class="step-note">{{ $t("fill.modeDesc.theme") }}</p>
    <div v-else class="fill-roles">
      <span>{{ $t("fill.roles.slot") }}</span>
      <span :class="['fill-role', slotBySolver && 'fill-role--solver']">{{ slotBySolver ? $t("fill.roles.solver") : $t("fill.roles.you") }}</span>
      <span>{{ $t("fill.roles.word") }}</span>
      <span :class="['fill-role', fillMode === 'auto' && 'fill-role--solver']">{{ fillMode === "auto" ? $t("fill.roles.solver") : $t("fill.roles.you") }}</span>
    </div>
  </section>

  <p v-if="fillMode !== 'theme' && locked.length" class="fill-theme-line">
    <span aria-hidden="true" class="theme-dot"></span>
    <span>
      {{ $t("fill.themeLine", { theme: session.seeds.join(", ") || "—", n: locked.length }, locked.length) }} ·
      <button type="button" class="link-btn fill-inline-link" @click="reviewTheme">{{ $t("fill.review") }}</button>
    </span>
  </p>

  <!-- Par thème -->
  <ThemeBuild v-if="fillMode === 'theme'" :grid="grid" :edits="edits" @place="emit('update')" @mode="setMode"
    @recommend="(c) => emit('recommend', c)" />

  <!-- Assisté: a cell clicked on the grid takes over from the solver for one word. -->
  <template v-else-if="fillMode === 'assisted' && !override">
    <Assisted :grid="grid" :edits="edits" @place="emit('update')" @mode="setMode"
      @analysis="(a) => emit('analysis', a)" @recommend="(c) => emit('recommend', c)" />
  </template>

  <!-- Auto -->
  <template v-else-if="fillMode === 'auto'">
    <!-- The solver cannot finish while these slots are blocked: name them. -->
    <button v-for="b in allBlocked" :key="`${b.dir}-${b.slot.id}`" type="button" class="callout callout--error blocked-elsewhere"
      v-on="hoverOn([slotMention(b.bounds, b.dir)])" @click="openBlocked(b)">
      <span class="step-title">{{ $t("fill.blockedElsewhere", { slot: slotLabel(b.bounds, b.dir) }) }}</span>
    </button>
    <AutoFill ref="autoRef" :grid="grid" :edits="edits" :blocked="allBlocked.length > 0" @place="emit('update')" @mode="setMode"
      @recommend="(c) => emit('recommend', c)" />
  </template>

  <!-- Grille vide -->
  <template v-else-if="progress.letters === 0 && !hasFocus">
    <section class="step-section">
      <h3>{{ $t("fill.emptyTitle") }}</h3>
      <p class="step-note">{{ $t("fill.emptyText", { n: progress.totalLetters }) }}</p>
    </section>
    <div class="option-list">
      <button type="button" class="option" @click="setMode('theme')">
        <span class="option-title">{{ $t("fill.startTheme") }}</span>
        <span class="option-desc">{{ $t("fill.startThemeDesc") }}</span>
      </button>
      <button v-if="longest" type="button" class="option" v-on="hoverOn([slotMention(longest.bounds, longest.dir)])"
        @click="emit('focus', longest.bounds.cells[0], longest.dir)">
        <span class="option-title">{{ $t("fill.startLongest", { slot: slotLabel(longest.bounds, longest.dir) }) }}</span>
        <span class="option-desc">{{ $t("fill.startLongestDesc", { n: longest.bounds.length }) }}</span>
      </button>
      <button type="button" class="option" @click="completeAll">
        <span class="option-title">{{ $t("fill.fillAll") }}</span>
        <span class="option-desc">{{ $t("fill.fillAllDesc") }}</span>
      </button>
    </div>
  </template>

  <!-- Case définition sélectionnée -->
  <div v-else-if="focus.definition" class="callout">
    <h3>{{ $t("fill.definitionCell", { cell: cellName(focus) }) }}</h3>
    <p class="step-note">{{ $t("fill.definitionCellHint") }}</p>
    <div class="toggle-chips">
      <button type="button" class="toggle-chip" @click="emit('go', 'arrows')">{{ $t("steps.arrows") }}</button>
      <button type="button" class="toggle-chip" @click="emit('go', 'definitions')">{{ $t("steps.definitions") }}</button>
    </div>
  </div>

  <p v-else-if="!bounds" class="step-empty">{{ $t("fill.pickCell") }}</p>

  <!-- Colonne bloquée -->
  <BlockedSlot v-else-if="blocked" :grid="grid" :blocked="blocked" :analysis="analysis"
    @focus="(c, d) => emit('focus', c, d)" @definition="(c) => emit('definition', c)"
    @update="emit('update')" />

  <!-- À la main -->
  <template v-else>
    <div v-if="override" class="callout fill-override">
      <span class="step-note">{{ $t("fill.override") }}</span>
      <button type="button" class="link-btn fill-inline-link" @click="release">{{ $t("fill.overrideBack") }}</button>
    </div>
    <button v-if="otherBlocked" type="button" class="callout callout--error blocked-elsewhere"
      v-on="hoverOn([slotMention(otherBlocked!.bounds, otherBlocked!.dir)])" @click="emit('focus', otherBlocked.bounds.cells[0], otherBlocked.dir)">
      <span class="step-title">{{ $t("fill.blockedElsewhere", { slot: slotLabel(otherBlocked.bounds, otherBlocked.dir) }) }}</span>
      <span class="step-note">{{ $t("fill.blockedElsewhereHint") }}</span>
    </button>
    <section class="step-section" :aria-label="$t('fill.currentWord')">
      <div class="step-row">
        <span class="step-title">{{ slotLabel(bounds, dir) }}</span>
        <span class="step-meta">{{ $t(`fill.${dir}`) }} · {{ $t("fill.letters", { n: bounds.length }) }}</span>
      </div>
      <div class="letter-boxes">
        <div v-for="c in bounds.cells" :key="`${c.x}-${c.y}`"
          :class="['letter-box', imposed(c) && 'letter-box--imposed', !c.text && c.suggestion && 'letter-box--preview']">
          <span>{{ c.text || c.suggestion }}</span>
        </div>
      </div>
      <p v-if="imposers.length" class="step-note imposed-line">
        <span aria-hidden="true" class="imposed-swatch"></span>
        <span>
          <template v-for="(w, i) in imposers" :key="i">
            {{ $t("fill.imposedBy", { letter: w.letter }) }} <MentionLink :targets="[w.mention]"><b>{{ w.word }}</b></MentionLink>{{ i < imposers.length - 1 ? ", " : "" }}
          </template>
        </span>
      </p>
    </section>

    <div class="toggle-chips" role="group" :aria-label="$t('fill.options')">
      <button type="button" class="toggle-chip" :aria-pressed="method === 'accurate'"
        @click="emit('update:method', method === 'accurate' ? 'simple' : 'accurate')">
        <svg v-if="method === 'accurate'" aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
          <path d="M2 6.5l2.5 2.5L10 3.5" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" />
        </svg>
        {{ $t("fill.crossings") }}
      </button>
      <button type="button" class="toggle-chip" @click="emit('update:ordering', nextOrdering)">
        {{ $t("fill.order") }} · {{ $t(`fill.orderings.${orderingLabel}`) }}
      </button>
      <button type="button" class="toggle-chip" @click="emit('update:dir', dir === 'horizontal' ? 'vertical' : 'horizontal')">
        {{ dir === "horizontal" ? "→" : "↓" }} {{ $t(`fill.${dir}`) }}
      </button>
    </div>

    <section class="step-section candidates" :aria-label="$t('fill.candidates')">
      <div class="step-row">
        <span class="step-title">{{ $t("fill.possibleWords", { n: candidateTotal }, candidateTotal) }}</span>
        <span class="step-note">{{ $t("fill.hoverPreview") }}</span>
      </div>
      <p v-if="loading" class="step-empty">{{ $t("fill.searching") }}</p>
      <p v-else-if="!candidates.length" class="step-empty">{{ $t("fill.noCandidates") }}</p>
      <div v-else class="word-list" @mouseleave="emit('hover', '')">
        <div v-for="w in shown" :key="w" class="word-line">
          <button type="button" class="word-row" @mouseenter="emit('hover', w)"
            @focus="emit('hover', w)" @blur="emit('hover', '')" @click="onPlace(w)">
            <span class="word-row-word">{{ displayWord(w) }}</span>
          </button>
          <MentionLink v-if="placedWords.has(fold(w))" class="word-row-meta word-row-dup"
            :targets="[placedWords.get(fold(w))!.mention]" @mouseenter="emit('hover', '')">
            {{ $t("fill.alreadyInGrid", { where: placedWords.get(fold(w))!.label }) }}
          </MentionLink>
        </div>
      </div>
      <button v-if="candidates.length > shown.length" type="button" class="link-btn" @click="limit += PAGE">
        {{ $t("fill.seeMore", { n: candidates.length - shown.length }) }}
      </button>
    </section>
  </template>

  <div v-if="fillMode === 'hand'" class="step-footer">
    <span class="step-note">{{ $t("fill.hesitate") }}
      <button type="button" class="link-btn fill-inline-link" @click="setMode('assisted')">{{ $t("fill.toAssisted") }}</button>
    </span>
    <button type="button" class="mf-btn" @click="completeAll">{{ $t("fill.completeRest") }}</button>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { displayWord } from "../../js/wordDisplay";
import { useI18n } from "vue-i18n";
import { Grid, nullCell } from "grid";
import type { Bounds, Cell, Direction } from "grid";
import ThemeBuild from "../sidebars/ThemeBuild.vue";
import Assisted from "../sidebars/Assisted.vue";
import AutoFill from "../sidebars/AutoFill.vue";
import { fillModes, lockedWords, useFillSession, type FillMode } from "../../js/fillSession";
import BlockedSlot from "./BlockedSlot.vue";
import FillNoticeBar from "./FillNoticeBar.vue";
import MentionLink from "./MentionLink.vue";
import { slotMention, useMentions, type Mention } from "../../js/mentions";
import type { Method, Ordering, Step } from "../../types";
import type { GridProgress } from "../../js/gridProgress";
import { gridSlots } from "../../js/gridProgress";
import { blockedSlotAt, blockedSlots, cellName, crossingBounds, slotIndex } from "../../js/slots";
import type { BlockedSlot as BlockedSlotInfo } from "../../js/slots";
import type { HandAnalysis } from "../../worker/utils/hand";
import "./steps.css";

const PAGE = 8;
const props = defineProps<{
  grid: Grid;
  focus: Cell;
  dir: Direction;
  fillMode: FillMode;
  method: Method;
  ordering: Ordering;
  analysis: HandAnalysis | null;
  searchResult: string[];
  loading: boolean;
  progress: GridProgress;
  /** Grid edit counter from the editor, so the theme panel follows manual edits. */
  edits: number;
}>();
const emit = defineEmits<{
  (event: "update:fillMode", value: FillMode): void;
  (event: "update:method", value: Method): void;
  (event: "update:ordering", value: Ordering): void;
  (event: "update:dir", value: Direction): void;
  (event: "hover", word: string): void;
  (event: "place", word: string): void;
  (event: "focus", cell: Cell, dir: Direction): void;
  (event: "definition", cell: Cell): void;
  (event: "go", step: Step): void;
  (event: "update"): void;
  (event: "analysis", value: any): void;
  (event: "recommend", value: { x: number; y: number }[]): void;
}>();
const { t } = useI18n();
const { hoverOn } = useMentions();
const autoRef = ref<InstanceType<typeof AutoFill> | null>(null);
const session = computed(() => {
  props.grid.id;
  return useFillSession(props.grid.id);
});
/** Theme words of the last build still in the grid. */
const locked = computed(() => {
  props.edits;
  return lockedWords(session.value, props.grid);
});
const slotBySolver = computed(() => (props.fillMode === "assisted" && !override.value) || props.fillMode === "auto");

function setMode(m: FillMode) {
  if (m !== props.fillMode) emit("update:fillMode", m);
}
function reviewTheme() {
  session.value.themeStep = "build";
  setMode("theme");
}
const limit = ref(PAGE);

const hasFocus = computed(() => !Grid.equal(props.focus, nullCell));
/** Assisté, but the user clicked a cell: they pick this slot, then the solver resumes. */
const override = computed(() => props.fillMode === "assisted" && hasFocus.value);
function release() {
  emit("focus", nullCell, props.dir);
}
function onPlace(w: string) {
  emit("place", w);
  if (override.value) release();
}
const bounds = computed<Bounds | null>(() => {
  if (!hasFocus.value || props.focus.definition) return null;
  const b = props.grid.getBounds(props.focus, props.dir);
  return b && b.length >= 2 ? b : null;
});
const allBlocked = computed(() => blockedSlots(props.grid, props.analysis));
const blocked = computed(() => blockedSlotAt(allBlocked.value, bounds.value, props.dir));
/** A blocked slot elsewhere in the grid, to point at from the normal panel. */
const otherBlocked = computed(() => (blocked.value ? null : allBlocked.value[0] ?? null));

/** Leave Auto for the blocked slot's own panel, which explains it and looks for fixes. */
function openBlocked(b: BlockedSlotInfo) {
  setMode("hand");
  emit("focus", b.bounds.cells[0], b.dir);
}

function slotLabel(b: Bounds, dir: Direction) {
  return t(dir === "vertical" ? "fill.column" : "fill.row", { n: slotIndex(b, dir) });
}
/** Crossing word through `c`, when it is complete: it then fixes the letter. */
function completeCrossing(c: Cell) {
  const b = crossingBounds(props.grid, c, props.dir);
  return b && b.cells.every((x) => x.text) ? b : null;
}
function imposed(c: Cell) {
  return !!c.text && !!completeCrossing(c);
}
const imposers = computed(() => {
  if (!bounds.value) return [];
  return bounds.value.cells
    .filter((c) => c.text)
    .map((c) => {
      const b = completeCrossing(c);
      if (!b) return null;
      return {
        letter: c.text,
        word: b.cells.map((x) => x.text).join(""),
        mention: slotMention(b, Grid.perpendicular(props.dir)),
      };
    })
    .filter((x): x is { letter: string; word: string; mention: Mention } => !!x)
    .slice(0, 3);
});

const longest = computed(() =>
  gridSlots(props.grid).sort((a, b) => b.bounds.length - a.bounds.length)[0]
);

const candidates = computed<string[]>(() => {
  let words: string[];
  if (props.method === "simple") {
    words = [...props.searchResult];
  } else {
    // AC-3 ranked words, only once the worker answered for this very slot.
    const s = props.analysis?.suggestions;
    const b = bounds.value;
    const slot = s && props.analysis!.slots[s.slotId];
    const same = !!slot && !!b && slot.direction === props.dir && Grid.equal(slot.start, b.start);
    words = same ? [...s!.words] : [];
  }
  if (props.ordering === "alpha") words.sort((a, b) => a.localeCompare(b));
  else if (props.ordering === "inverse-alpha") words.sort((a, b) => b.localeCompare(a));
  else if (props.ordering === "random") words.sort(() => Math.random() - 0.5);
  return words;
});
const shown = computed(() => candidates.value.slice(0, limit.value));

function fold(w: string) {
  return w.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}]/gu, "").toLowerCase();
}
/** Complete words already in the grid (outside the focused slot), folded → location. */
const placedWords = computed(() => {
  const out = new Map<string, { label: string; mention: Mention }>();
  const b = bounds.value;
  for (const { bounds: sb, dir } of gridSlots(props.grid)) {
    if (b && dir === props.dir && Grid.equal(sb.start, b.start)) continue;
    if (!sb.cells.every((c) => c.text)) continue;
    const word = fold(sb.cells.map((c) => c.text).join(""));
    if (!out.has(word)) out.set(word, { label: slotLabel(sb, dir), mention: slotMention(sb, dir) });
  }
  return out;
});
/** AC-3 ranks a capped list; the count shown is the whole domain. */
const candidateTotal = computed(() =>
  props.method === "accurate" && candidates.value.length
    ? Math.max(candidates.value.length, props.analysis?.suggestions?.total ?? 0)
    : candidates.value.length
);
watch(() => [props.focus.x, props.focus.y, props.dir], () => (limit.value = PAGE));

/**
 * The orderings that make sense for the current method. `frequent` is the
 * worker's knowability order (see `worker/utils/search.ts`), so it only exists
 * where that list is what the worker returns; the accurate method ranks its own
 * words and calls that order `best`.
 */
const orderings = computed<Ordering[]>(() =>
  props.method === "accurate"
    ? ["best", "alpha", "inverse-alpha", "random"]
    : ["frequent", "alpha", "inverse-alpha", "random"]
);
/** The ordering actually in force, for the chip label (`frequent` → `best`). */
const orderingLabel = computed<Ordering>(() =>
  props.method === "accurate" && props.ordering === "frequent" ? "best" : props.ordering
);
const nextOrdering = computed(() => {
  const ords = orderings.value;
  return ords[(ords.indexOf(props.ordering) + 1) % ords.length];
});

/** "Compléter le reste": switch to Auto and run the solver. */
async function completeAll() {
  setMode("auto");
  await nextTick();
  await nextTick();
  autoRef.value?.start();
}
defineExpose({ completeAll });
</script>

<style scoped>
.fill-modes {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.fill-modes-switch button {
  min-width: 0;
  white-space: nowrap;
  font-size: 13.5px;
}

.fill-roles {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  color: var(--mf-ink-2);
}

.fill-role {
  padding: 2px 8px;
  border-radius: 10px;
  font-weight: 600;
  background: var(--mf-paper);
  border: 1px solid var(--mf-line-strong);
  color: var(--mf-ink);
}

.fill-role + span {
  margin-left: 6px;
}

.fill-role--solver {
  background: var(--mf-magenta-soft);
  border-color: var(--mf-magenta-strong);
  color: var(--mf-magenta-strong);
}

.fill-theme-line {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--mf-ink-2);
}

.fill-inline-link {
  display: inline;
  padding: 0;
  font-size: inherit;
}

.fill-override {
  gap: 4px;
}

.imposed-line {
  display: flex;
  align-items: center;
  gap: 6px;
}

.imposed-swatch {
  width: 10px;
  height: 10px;
  flex: 0 0 10px;
  border-radius: 2px;
  background: var(--mf-info-soft);
}

.candidates {
  gap: 4px;
}

.word-line {
  display: flex;
  align-items: center;
  gap: 8px;
}

.word-line .word-row {
  flex: 1;
}

.word-line .word-row-dup {
  flex: 0 1 auto;
  padding: 4px 8px 4px 0;
}

.word-row-dup {
  color: var(--mf-error);
  font-style: italic;
}

.blocked-elsewhere {
  font: inherit;
  cursor: pointer;
  width: 100%;
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
</style>
