<template>
  <div :class="['tb', s.themeStep === 'theme' && 'aside-wide']">
    <!-- Thème › Construire -->
    <nav :aria-label="$t('theme.trackLabel')">
      <ol class="tb-track">
        <li v-for="(seg, i) in segments" :key="seg.key" class="tb-track-item">
          <button type="button" class="tb-track-btn" :class="{ 'is-active': s.themeStep === seg.key }"
            :aria-current="s.themeStep === seg.key ? 'step' : undefined" :disabled="seg.disabled" @click="go(seg.key)">
            <span class="tb-track-num" :class="{ 'is-done': seg.done }">
              <svg v-if="seg.done" aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
                <path d="M2 6.5l2.5 2.5L10 3.5" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" />
              </svg>
              <template v-else>{{ i + 1 }}</template>
            </span>
            <span class="tb-track-body">
              <span class="tb-track-name">{{ $t(`theme.steps.${seg.key}`) }}</span>
              <span class="tb-track-sub">{{ seg.sub }}</span>
            </span>
          </button>
          <span v-if="i < segments.length - 1" aria-hidden="true" class="tb-track-sep">›</span>
        </li>
      </ol>
    </nav>

    <!-- ── 1. Thème ─────────────────────────────────────────────────────── -->
    <template v-if="s.themeStep === 'theme'">
      <div class="tb-field">
        <div class="tb-field-head">
          <label for="tb-seeds" class="tb-label">{{ $t("theme.pick.seeds") }}</label>
          <span class="tb-aside-note">{{ $t("theme.pick.seedsNote") }}</span>
        </div>
        <div class="tb-seeds">
          <span v-for="w in s.seeds" :key="w" class="tb-seed">
            {{ w }}
            <button type="button" class="tb-seed-x" :aria-label="$t('theme.pick.removeSeed', { word: w })" @click="removeSeed(w)">×</button>
          </span>
          <input id="tb-seeds" v-model="seedInput" class="tb-seed-input" type="text" :placeholder="$t('theme.pick.addSeed')"
            @keydown.enter.prevent="addSeed" @keydown.,.prevent="addSeed"
            @keydown.backspace="!seedInput && s.seeds.length && removeSeed(s.seeds[s.seeds.length - 1])" />
        </div>
      </div>

      <section class="tb-selection" :aria-label="$t('theme.pick.selection')">
        <div class="tb-row">
          <span class="tb-label">{{ $t("theme.pick.selection") }} · <span class="mf-mono">{{ s.picks.length }}</span></span>
          <span class="tb-aside-note">{{ $t("theme.pick.priority") }}</span>
        </div>
        <p v-if="!s.picks.length" class="tb-empty">{{ $t("theme.pick.selectionEmpty") }}</p>
        <div v-else class="tb-picks">
          <span v-for="(w, i) in ordered" :key="w" class="tb-pick">
            <span class="tb-pick-rank mf-mono">{{ i + 1 }}</span>
            <span class="tb-pick-word mf-mono">{{ displayWord(w) }}</span>
            <span v-if="s.custom.includes(w)" class="tb-mine">{{ $t("theme.pick.mine") }}</span>
            <button type="button" class="tb-pick-x" :aria-label="$t('theme.pick.remove', { word: w })" @click="togglePick(w)">×</button>
          </span>
        </div>
        <div class="tb-bands">
          <div v-for="(b, i) in bands" :key="b.key" :class="['tb-band', counts[i] < minimums[i] && 'is-short']">
            <span class="tb-band-label">{{ bandLabel(i) }}</span>
            <span class="tb-band-count">
              <b class="mf-mono">{{ counts[i] }}</b>
              <span> {{ $t("theme.pick.minimum", { n: minimums[i] }) }}</span>
            </span>
          </div>
        </div>
        <p class="tb-note">{{ $t("theme.pick.selectionNote") }}</p>
      </section>

      <section class="tb-near" :aria-label="$t('theme.pick.near')">
        <div class="tb-row">
          <span class="tb-label">{{ $t("theme.pick.near") }}</span>
          <span v-if="vocabLoading" class="tb-aside-note">{{ $t("theme.pick.searching") }}</span>
          <span v-else-if="freshWords.size && freshFrom.length" class="tb-fresh-note">
            {{ $t("theme.pick.fresh", { n: freshWords.size, words: freshFrom.map(displayWord).join(", ") }) }}
          </span>
        </div>
        <label class="tb-search">
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6">
            <circle cx="7" cy="7" r="4.5" />
            <path d="M10.5 10.5L14 14" />
          </svg>
          <input v-model="query" type="text" :aria-label="$t('theme.pick.searchLabel')" :placeholder="$t('theme.pick.search')"
            @keydown.enter.prevent="addOwn" />
        </label>
        <div class="tb-tabs" role="tablist" :aria-label="$t('theme.pick.lengthTabs')">
          <button v-for="t in tabs" :key="t.key" type="button" role="tab" class="tb-tab" :aria-selected="tab === t.key"
            @click="tab = t.key">
            {{ t.label }}<span class="mf-mono tb-tab-n">{{ t.n }}</span>
          </button>
        </div>
        <div class="tb-list">
          <button v-if="canAdd" type="button" class="tb-add" @click="addOwn">
            {{ $t("theme.pick.addOwn", { word: q }) }}
            <span class="mf-mono tb-add-len">{{ $t("fill.letters", { n: q.length }) }}</span>
          </button>
          <p v-else-if="qError" class="tb-error" role="status">{{ qError }}</p>
          <p v-if="!rows.length && !canAdd && !qError" class="tb-empty">
            {{ !s.seeds.length && !s.picks.length ? $t("theme.pick.noSeeds") : vocabLoading ? $t("theme.pick.searching") : $t("theme.pick.noMatch") }}
          </p>
          <button v-for="r in rows" :key="r.word" type="button" :class="['tb-word', r.on && 'is-on']" :aria-pressed="r.on"
            @click="togglePick(r.word)">
            <span class="tb-word-text mf-mono">{{ displayWord(r.word) }}</span>
            <span v-if="r.mine" class="tb-mine">{{ $t("theme.pick.mine") }}</span>
            <span v-else-if="r.fresh && !r.on" class="tb-fresh">{{ $t("theme.pick.new") }}</span>
            <span class="tb-word-len mf-mono">{{ r.word.length }}</span>
            <span class="tb-dots" role="img" :aria-label="r.mine ? $t('theme.pick.mineLabel') : $t('theme.pick.proximity', { n: r.p })">
              <span v-for="d in 3" :key="d" :class="['tb-dot', (r.mine || d <= r.p) && 'is-on']"></span>
            </span>
            <span aria-hidden="true" class="tb-word-icon">{{ r.on ? "✓" : "+" }}</span>
          </button>
        </div>
        <div class="tb-legend">
          <span>{{ $t("theme.pick.legendDots") }}</span>
          <span>{{ $t("theme.pick.legendClick") }}</span>
        </div>
      </section>

      <div class="tb-cta">
        <p v-if="gridHasLetters" class="tb-note">{{ $t("theme.pick.replaces") }}</p>
        <button type="button" class="mf-btn mf-btn--primary tb-cta-btn" :disabled="!ready" @click="startBuild">
          {{ ready ? $t("theme.pick.build", { n: s.picks.length }) : $t("theme.build.cta") }}
        </button>
        <p v-if="!ready" class="tb-missing" role="status">{{ missing }}</p>
      </div>
    </template>

    <!-- ── 2. Construire ────────────────────────────────────────────────── -->
    <template v-else>
      <div v-if="building" class="tb-building" role="status">
        <n-spin :size="16" />
        <span>{{ $t("theme.construct.building") }}</span>
      </div>

      <template v-else-if="s.build?.status === 'solved'">
        <section class="tb-placed">
          <h3>{{ $t("theme.construct.placed", { n: placed.length }, placed.length) }}</h3>
          <div class="tb-picks">
            <span v-for="w in placed" :key="w" class="tb-placed-chip mf-mono">{{ displayWord(w) }}</span>
          </div>
          <p v-if="dropped.length" class="tb-note">
            {{ $t("theme.construct.dropped") }}
            <template v-for="(d, i) in dropped" :key="d.word">
              <b>{{ displayWord(d.word) }}</b>{{ i < dropped.length - 1 ? ", " : "" }}
            </template>
            ({{ $t("theme.construct.droppedRanks", { ranks: dropped.map((d) => ordinal(d.rank)).join(", ") }, dropped.length) }}).
            <button type="button" class="link-btn tb-inline-link" @click="go('theme')">{{ $t("theme.construct.review") }}</button>
          </p>
        </section>
        <section class="tb-feasible" role="status">
          <span aria-hidden="true" class="tb-feasible-icon">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
              <path d="M3 8.5l3 3 7-7" />
            </svg>
          </span>
          <span class="tb-feasible-text">
            <span class="tb-feasible-title">{{ $t("theme.construct.feasible") }}</span>
            <span>{{ $t("theme.construct.feasibleText", { n: s.build.fill.length }, s.build.fill.length) }}</span>
          </span>
        </section>

        <div class="tb-spacer"></div>
        <section class="tb-next" :aria-label="$t('theme.construct.next')">
          <span class="tb-label">{{ $t("theme.construct.keep") }}</span>
          <div class="tb-next-btns">
            <button type="button" class="mf-btn" @click="emit('mode', 'hand')">{{ $t("fill.modes.hand") }}</button>
            <button type="button" class="mf-btn mf-btn--primary" @click="emit('mode', 'assisted')">{{ $t("fill.modes.assisted") }}</button>
            <button type="button" class="mf-btn" @click="emit('mode', 'auto')">{{ $t("fill.modes.auto") }}</button>
          </div>
          <span class="tb-note">{{ $t("theme.construct.nextNote") }}</span>
          <button type="button" class="mf-btn tb-again" @click="build">{{ $t("theme.construct.again") }}</button>
        </section>
      </template>

      <template v-else-if="s.build">
        <div class="callout callout--error" role="alert">
          <h3>{{ $t("theme.construct.failedTitle") }}</h3>
          <p class="step-note">{{ $t("theme.build.failed") }}</p>
        </div>
        <div class="tb-next-btns">
          <button type="button" class="mf-btn mf-btn--primary" @click="build">{{ $t("theme.construct.retry") }}</button>
          <button type="button" class="mf-btn" @click="go('theme')">{{ $t("theme.construct.review") }}</button>
        </div>
      </template>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { Grid } from "grid";
import { workerController } from "../../worker";
import { postEvent, trackFillResult, trackFillRun } from "../../js/telemetry";
import { displayWord } from "../../js/wordDisplay";
import { history } from "../../js/history";
import {
  clearPreview,
  commitWord,
  normalizePick,
  orderedPicks,
  picksPerBand,
  themeQuery,
  useFillSession,
  type FillMode,
} from "../../js/fillSession";
import { bandIndex, bandMinimums, lengthBands, maxThemeLength } from "../../worker/utils/length-bands";
import type { ConstructThemeResult, VocabularyWord } from "../../worker/utils/theme-construct";

const props = defineProps<{
  grid: Grid;
  /** Grid edit counter from the editor. */
  edits: number;
}>();
const emit = defineEmits<{
  (event: "place"): void;
  (event: "mode", mode: FillMode): void;
  (event: "recommend", cells: { x: number; y: number }[]): void;
}>();
const { t } = useI18n();
const s = useFillSession(props.grid.id);

const bands = computed(() => lengthBands(props.grid.rows, props.grid.cols));
const maxLen = computed(() => maxThemeLength(props.grid.rows, props.grid.cols));
const ordered = computed(() => orderedPicks(s.picks, bands.value));
const counts = computed(() => picksPerBand(s.picks, bands.value));
const minimums = computed(() => bandMinimums(bands.value, props.grid.rows, props.grid.cols));
const ready = computed(() => counts.value.every((n, i) => n >= minimums.value[i]));
const gridHasLetters = computed(() => props.grid.cells.some((row) => row.some((c) => !c.definition && c.text)));

function bandRange(i: number) {
  const b = bands.value[i];
  return b.min === b.max ? t("theme.build.lettersOne", { n: b.min }) : t("theme.build.letters", { min: b.min, max: b.max });
}
function bandLabel(i: number) {
  return `${t(`theme.build.bands.${bands.value[i].key}`)} · ${bandRange(i)}`;
}
const missing = computed(() => {
  const parts = bands.value
    .map((b, i) => ({ key: b.key, n: minimums.value[i] - counts.value[i], range: bandRange(i) }))
    .filter((m) => m.n > 0)
    .map((m) => t(`theme.pick.missing.${m.key}`, { n: m.n, range: m.range }, m.n));
  return parts.length ? t("theme.pick.missingLead", { parts: parts.join(", ") }) : "";
});

// ── Track ────────────────────────────────────────────────────────────────
const segments = computed(() => [
  {
    key: "theme" as const,
    sub: s.seeds.length ? s.seeds.join(", ") : "—",
    done: s.themeStep === "build",
    disabled: false,
  },
  {
    key: "build" as const,
    sub: s.build?.status === "solved"
      ? t("theme.construct.placedShort", { n: s.build.themeWords.length }, s.build.themeWords.length)
      : t("theme.construct.todo"),
    done: false,
    disabled: !ready.value && !s.build,
  },
]);
function go(key: "theme" | "build") {
  if (key === "build" && !s.build) return startBuild();
  s.themeStep = key;
}

// ── Seeds ────────────────────────────────────────────────────────────────
const seedInput = ref("");
function addSeed() {
  const words = seedInput.value.split(/[,;]/).map((w) => w.trim()).filter(Boolean);
  seedInput.value = "";
  for (const w of words) {
    if (s.seeds.some((x) => x.toLowerCase() === w.toLowerCase())) continue;
    s.seeds.push(w);
  }
  if (words.length) postEvent("theme-seed");
}
function removeSeed(w: string) {
  s.seeds = s.seeds.filter((x) => x !== w);
}

// ── Vocabulary: the live "Mots proches" list ─────────────────────────────
const vocabulary = ref<VocabularyWord[]>([]);
const vocabLoading = ref(false);
/** Relevance of every word seen, so a pick keeps its dots once off the list. */
const seen = new Map<string, number>();
/** Words that appeared with the last additions to the selection. */
const freshWords = ref<Set<string>>(new Set());
/** The picks added since the previous list, named in "+N nouveaux depuis…". */
const freshFrom = ref<string[]>([]);
let askedPicks: string[] = [];
let askedQuery = "";
let pendingPicks: string[] = [];

let vocabTimer: ReturnType<typeof setTimeout> | undefined;
function requestVocabulary() {
  clearTimeout(vocabTimer);
  vocabTimer = setTimeout(() => {
    if (!s.seeds.length && !s.picks.length) {
      vocabulary.value = [];
      vocabLoading.value = false;
      return;
    }
    const asked = JSON.stringify([s.seeds, s.picks]);
    if (asked === askedQuery && vocabulary.value.length) return;
    askedQuery = asked;
    pendingPicks = s.picks.filter((w) => !askedPicks.includes(w));
    askedPicks = [...s.picks];
    vocabLoading.value = true;
    workerController.themeVocabulary(s.seeds, s.picks, props.grid.rows, props.grid.cols, 40, 40);
  }, 250);
}

function onVocabResult(words: VocabularyWord[]) {
  vocabLoading.value = false;
  const before = new Set(vocabulary.value.map((v) => v.word));
  // Only additions to the selection make words "new"; a first list or a new
  // seed is simply the list.
  const grew = vocabulary.value.length > 0 && pendingPicks.length > 0;
  freshWords.value = grew ? new Set(words.map((v) => v.word).filter((w) => !before.has(w))) : new Set();
  freshFrom.value = grew ? pendingPicks.slice(-2) : [];
  vocabulary.value = words;
  for (const v of words) seen.set(v.word, v.relevance);
}

watch(() => [s.seeds.length, s.seeds.join(" "), s.picks.join(" ")], requestVocabulary);

/** Proximity in thirds of the list's relevance ranking (3 = closest). */
const proximity = computed(() => {
  const sorted = [...vocabulary.value].sort((a, b) => b.relevance - a.relevance);
  const out = new Map<string, number>();
  sorted.forEach((v, i) => out.set(v.word, 3 - Math.floor((3 * i) / Math.max(1, sorted.length))));
  return out;
});

type Row = { word: string; on: boolean; mine: boolean; fresh: boolean; p: number };
const allRows = computed<Row[]>(() => {
  // Closest first: the vocabulary comes grouped by length band.
  const ranked = [...vocabulary.value].sort((a, b) => b.relevance - a.relevance);
  const words = [...s.custom, ...ranked.map((v) => v.word)];
  // A pick from an older list stays visible, so it can be removed here too.
  for (const w of s.picks) if (!words.includes(w)) words.push(w);
  const unique = [...new Set(words)];
  return unique.map((w) => ({
    word: w,
    on: s.picks.includes(w),
    mine: s.custom.includes(w),
    fresh: freshWords.value.has(w),
    p: proximity.value.get(w) ?? (seen.has(w) ? 1 : 0),
  }));
});

type Tab = "all" | number;
const tab = ref<Tab>("all");
const query = ref("");
const q = computed(() => normalizePick(query.value));
const tabs = computed(() => [
  { key: "all" as Tab, label: t("theme.pick.all"), n: allRows.value.length },
  ...bands.value.map((b, i) => ({
    key: i as Tab,
    label: b.min === b.max ? String(b.min) : t("theme.pick.range", { min: b.min, max: b.max }),
    n: allRows.value.filter((r) => bandIndex(bands.value, r.word) === i).length,
  })),
]);
const rows = computed(() =>
  allRows.value.filter(
    (r) => (tab.value === "all" || bandIndex(bands.value, r.word) === tab.value) && (!q.value || r.word.includes(q.value))
  )
);

const qError = computed(() => {
  const w = q.value;
  if (!w || allRows.value.some((r) => r.word === w)) return "";
  if (w.length > maxLen.value) return t("theme.pick.tooLong", { word: w, n: w.length, max: maxLen.value });
  if (bandIndex(bands.value, w) < 0) return t("theme.pick.tooShort", { word: w, min: bands.value[bands.value.length - 1].min });
  return "";
});
const canAdd = computed(() => !!q.value && !qError.value && !allRows.value.some((r) => r.word === q.value));

function addOwn() {
  const w = q.value;
  if (!w) return;
  if (allRows.value.some((r) => r.word === w)) {
    if (!s.picks.includes(w)) togglePick(w);
    query.value = "";
    return;
  }
  if (!canAdd.value) return;
  s.custom = [w, ...s.custom];
  s.picks = [...s.picks, w];
  query.value = "";
  postEvent("theme-own-word");
}

function togglePick(word: string) {
  if (s.picks.includes(word)) {
    s.picks = s.picks.filter((w) => w !== word);
    // A word of the user's own leaves the list with the selection.
    if (s.custom.includes(word)) s.custom = s.custom.filter((w) => w !== word);
  } else s.picks = [...s.picks, word];
}

// ── Build ────────────────────────────────────────────────────────────────
const building = ref(false);
let buildSeed = 1;

function startBuild() {
  if (!ready.value) return;
  s.themeStep = "build";
  build();
}

function build() {
  if (building.value) return;
  building.value = true;
  clearPreview(props.grid);
  trackFillRun("theme");
  workerController.constructTheme({
    rows: props.grid.rows,
    cols: props.grid.cols,
    theme: themeQuery(s) || ordered.value.join(" "),
    picks: ordered.value,
    seed: buildSeed++,
  });
}

function onConstructResult(result: ConstructThemeResult) {
  if (!building.value) return;
  building.value = false;
  trackFillResult("theme", result.status);
  s.build = result;
  if (result.status !== "solved") return;
  if (result.rows !== props.grid.rows || result.cols !== props.grid.cols) return;
  // Redraw the whole grid: the Definition pattern follows the theme words.
  props.grid.cells.forEach((row, y) =>
    row.forEach((cell, x) => {
      props.grid.setDefinition({ x, y }, result.definitions[y][x]);
      cell.spaceH = false;
      cell.spaceV = false;
    })
  );
  s.themeWords = [];
  for (const p of result.themeWords) commitWord(s, props.grid, p.word, { x: p.x, y: p.y }, p.direction, true);
  // Only the theme letters are written; the solver's completion is kept for Auto.
  s.buildEdits = props.edits + 1;
  history.label("theme-build");
  emit("place");
}

const placed = computed(() => (s.build?.themeWords ?? []).map((p) => p.source ?? p.word));
const dropped = computed(() =>
  (s.build?.picksDropped ?? []).map((w) => ({ word: w, rank: ordered.value.indexOf(w) + 1 })).filter((d) => d.rank > 0)
);
function ordinal(n: number) {
  return t("theme.construct.ordinal", { n }, n);
}

onMounted(() => {
  workerController.on("vocab-result", onVocabResult);
  workerController.on("construct-result", onConstructResult);
  clearPreview(props.grid);
  emit("recommend", []);
  requestVocabulary();
});
onBeforeUnmount(() => {
  clearTimeout(vocabTimer);
  workerController.off("vocab-result", onVocabResult);
  workerController.off("construct-result", onConstructResult);
});
</script>

<style scoped>
.tb {
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
  min-height: 0;
  flex: 1;
}

.tb-spacer {
  flex: 1;
}

.tb-label {
  font-size: 14px;
  font-weight: 700;
}

.tb-aside-note {
  font-size: 12px;
  color: var(--mf-ink-2);
}

.tb-note {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.4;
  color: var(--mf-ink-2);
}

.tb-note b {
  font-family: var(--mf-font-mono);
  font-weight: 600;
  color: var(--mf-ink);
}

.tb-empty {
  margin: 0;
  padding: 6px 2px;
  font-size: 13px;
  color: var(--mf-ink-2);
}

.tb-row,
.tb-field-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
}

/* Track */
.tb-track {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  gap: 4px;
}

.tb-track-item {
  flex: 1;
  min-width: 0;
  display: flex;
  gap: 4px;
}

.tb-track-btn {
  font: inherit;
  cursor: pointer;
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: 9px;
  text-align: left;
  color: var(--mf-ink);
  background: transparent;
  border: 1px solid var(--mf-line);
}

.tb-track-btn:disabled {
  cursor: not-allowed;
  opacity: .6;
}

.tb-track-btn.is-active {
  background: var(--mf-magenta-soft);
  border-color: var(--mf-magenta-strong);
}

.tb-track-num {
  flex: 0 0 20px;
  height: 20px;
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

.tb-track-btn.is-active .tb-track-num,
.tb-track-num.is-done {
  background: var(--mf-magenta-strong);
  border-color: var(--mf-magenta-strong);
  color: #fff;
}

.tb-track-body {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.tb-track-name {
  font-size: 13.5px;
  font-weight: 600;
}

.tb-track-btn.is-active .tb-track-name {
  font-weight: 700;
}

.tb-track-sub {
  font-size: 11.5px;
  color: var(--mf-ink-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tb-track-sep {
  display: flex;
  align-items: center;
  color: var(--mf-line-strong);
}

/* Seeds */
.tb-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.tb-seeds {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  padding: 8px;
  border-radius: 10px;
  border: 1px solid var(--mf-line-strong);
  background: var(--mf-surface);
}

.tb-seeds:focus-within {
  border-color: var(--mf-primary);
}

.tb-seed {
  height: 30px;
  padding: 0 4px 0 11px;
  border-radius: 15px;
  background: var(--mf-magenta-soft);
  border: 1px solid var(--mf-magenta-strong);
  color: var(--mf-magenta-strong);
  font-size: 13.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.tb-seed-x,
.tb-pick-x {
  font: inherit;
  cursor: pointer;
  width: 22px;
  height: 22px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: inherit;
  font-size: 15px;
  line-height: 1;
  padding: 0;
}

.tb-seed-input {
  flex: 1;
  min-width: 140px;
  height: 30px;
  border: 0;
  font: inherit;
  font-size: 14px;
  color: var(--mf-ink);
  background: transparent;
}

.tb-seed-input:focus-visible {
  outline: none;
}

/* Selection */
.tb-selection {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: 12px;
  background: var(--mf-paper);
  border: 1px solid var(--mf-line);
}

.tb-picks {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.tb-pick {
  height: 28px;
  padding: 0 4px 0 6px;
  border-radius: 14px;
  background: var(--mf-surface);
  border: 1px solid var(--mf-magenta-strong);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--mf-ink-2);
}

.tb-pick-rank {
  min-width: 18px;
  height: 18px;
  border-radius: 9px;
  background: var(--mf-magenta-strong);
  color: #fff;
  font-size: 10.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.tb-pick-word {
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: .03em;
  color: var(--mf-ink);
}

.tb-mine {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--mf-magenta-strong);
}

.tb-bands {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.tb-band {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 6px 8px;
  border-radius: 8px;
  background: var(--mf-surface);
  border: 1px solid var(--mf-line);
}

.tb-band-label {
  font-size: 11.5px;
  color: var(--mf-ink-2);
}

.tb-band-count {
  font-size: 13px;
  color: var(--mf-ink-2);
}

.tb-band-count b {
  color: var(--mf-ink);
}

.tb-band.is-short {
  background: var(--mf-blocked-soft);
  border-color: var(--mf-blocked);
}

.tb-band.is-short .tb-band-count b {
  color: var(--mf-blocked);
}

/* Near words */
.tb-near {
  flex: 1;
  min-height: 280px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.tb-fresh-note {
  font-size: 12px;
  color: var(--mf-magenta-strong);
  text-align: right;
}

.tb-search {
  height: 38px;
  border-radius: 9px;
  border: 2px solid var(--mf-primary);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  color: var(--mf-ink-2);
  box-sizing: border-box;
}

.tb-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  font: inherit;
  font-size: 14px;
  background: transparent;
  color: var(--mf-ink);
  text-transform: uppercase;
}

.tb-search input::placeholder {
  text-transform: none;
}

.tb-search input:focus-visible {
  outline: none;
}

.tb-tabs {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}

.tb-tab {
  font: inherit;
  cursor: pointer;
  height: 30px;
  padding: 0 10px;
  border-radius: 15px;
  font-size: 12.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--mf-surface);
  color: var(--mf-ink);
  border: 1px solid var(--mf-line-strong);
}

.tb-tab[aria-selected="true"] {
  background: var(--mf-ink);
  color: var(--mf-paper);
  border-color: var(--mf-ink);
}

.tb-tab-n {
  font-size: 11px;
  opacity: .8;
}

.tb-list {
  flex: 1;
  min-height: 160px;
  max-height: 420px;
  overflow-y: auto;
  border: 1px solid var(--mf-line);
  border-radius: 10px;
  padding: 4px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.tb-add {
  font: inherit;
  cursor: pointer;
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 40px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px dashed var(--mf-magenta-strong);
  background: var(--mf-magenta-soft);
  color: var(--mf-magenta-strong);
  font-size: 13.5px;
  font-weight: 600;
  text-align: left;
  flex-shrink: 0;
}

.tb-add-len {
  margin-left: auto;
  font-size: 11.5px;
}

.tb-error {
  margin: 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--mf-error-soft);
  color: var(--mf-error);
  font-size: 13px;
}

.tb-word {
  font: inherit;
  cursor: pointer;
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 38px;
  padding: 0 10px;
  border: 0;
  border-radius: 8px;
  text-align: left;
  color: var(--mf-ink);
  background: transparent;
  flex-shrink: 0;
}

.tb-word:hover {
  background: var(--mf-paper);
}

.tb-word.is-on {
  background: var(--mf-magenta-soft);
}

.tb-word-text {
  flex: 1;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: .04em;
}

.tb-fresh {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--mf-magenta-strong);
  border: 1px solid var(--mf-magenta-strong);
  border-radius: 9px;
  padding: 1px 6px;
}

.tb-word-len {
  width: 20px;
  text-align: right;
  font-size: 11.5px;
  color: var(--mf-ink-2);
}

.tb-dots {
  display: flex;
  gap: 2px;
  width: 28px;
}

.tb-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--mf-line);
}

.tb-dot.is-on {
  background: var(--mf-magenta);
}

.tb-word-icon {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 15px;
  font-weight: 700;
  background: var(--mf-paper);
  color: var(--mf-primary);
}

.tb-word.is-on .tb-word-icon {
  background: var(--mf-magenta-strong);
  color: #fff;
}

.tb-legend {
  display: flex;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--mf-ink-2);
}

/* CTA */
.tb-cta {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.tb-cta-btn {
  width: 100%;
  height: 46px;
  font-size: 15px;
}

.tb-missing {
  margin: 0;
  font-size: 13px;
  color: var(--mf-blocked);
  text-align: center;
}

/* Construire */
.tb-building {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 14px;
  color: var(--mf-ink-2);
  padding: 12px 0;
}

.tb-placed {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.tb-placed h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
}

.tb-placed-chip {
  height: 28px;
  padding: 0 10px;
  border-radius: 14px;
  background: var(--mf-magenta-soft);
  border: 1px solid var(--mf-magenta-strong);
  color: var(--mf-magenta-strong);
  font-size: 13px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
}

.tb-inline-link {
  display: inline;
  padding: 0;
}

.tb-feasible {
  display: flex;
  gap: 10px;
  padding: 12px;
  border-radius: 10px;
  background: var(--mf-ok-soft);
  border: 1px solid var(--mf-ok);
}

.tb-feasible-icon {
  flex: 0 0 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--mf-ok);
  color: var(--mf-on-ok);
  display: flex;
  align-items: center;
  justify-content: center;
}

.tb-feasible-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 13px;
  line-height: 1.4;
  color: var(--mf-ink);
}

.tb-feasible-title {
  font-weight: 700;
  font-size: 14px;
}

.tb-next {
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-top: 1px solid var(--mf-line);
  padding-top: 14px;
}

.tb-next-btns {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.tb-next-btns .mf-btn {
  height: 42px;
}

.tb-again {
  align-self: stretch;
}
</style>
