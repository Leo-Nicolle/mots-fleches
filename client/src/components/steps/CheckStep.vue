<template>
  <div class="step-head">
    <div class="step-head-text">
      <span class="step-eyebrow">{{ eyebrow }}</span>
      <h2>{{ $t("steps.check") }}</h2>
    </div>
  </div>

  <FillNoticeBar />

  <p v-if="!validity" class="step-empty">{{ $t("check.running") }}</p>

  <template v-else>
    <p v-if="!total && !agreements.length" class="callout step-note">{{ $t("check.nothing") }}</p>

    <!-- Bloquant: mot impossible -->
    <template v-for="(d, i) in dead" :key="`dead-${i}`">
      <div v-if="i === 0" class="callout callout--blocked">
        <div class="step-row blocked-head">
          <span class="blocked-dot" aria-hidden="true"></span>
          <h3>{{ $t("check.impossible", { slot: slotLabel(d.bounds, d.dir) }) }}</h3>
          <span class="tag-blocked">{{ $t("check.blocking") }}</span>
        </div>
      </div>
      <BlockedSlot v-if="i === 0" :grid="grid" :blocked="d" :analysis="analysis"
        @focus="(c, dir) => goTo('fill', c, dir)" @definition="(c) => emit('definition', c)"
        @update="emit('update')" />
      <button v-else type="button" class="issue" v-on="hoverOn([slotMention(d.bounds, d.dir)])"
        @click="goTo('fill', d.bounds.cells[0], d.dir)">
        <span class="issue-title">{{ $t("check.impossible", { slot: slotLabel(d.bounds, d.dir) }) }}</span>
        <span class="tag-blocked">{{ $t("check.blocking") }}</span>
      </button>
    </template>

    <section v-if="groups.length" class="step-section">
      <div v-for="g in groups" :key="g.problem" class="issue">
        <MentionLink class="issue-title" :targets="g.items.flatMap((x) => x.mentions)" :step="g.step">
          {{ $t(`check.problems.${g.problem}`, { n: g.items.length }, g.items.length) }}
        </MentionLink>
        <span class="step-meta">
          <template v-for="(x, i) in g.items.slice(0, MAX_LISTED)" :key="x.label">
            <MentionLink :targets="x.mentions" :step="g.step">{{ x.label }}</MentionLink>{{ i < Math.min(g.items.length, MAX_LISTED) - 1 ? " · " : "" }}
          </template>{{ g.items.length > MAX_LISTED ? ` +${g.items.length - MAX_LISTED}` : "" }}
        </span>
      </div>
    </section>
    <section v-if="unknownWords.length" class="step-section">
      <h3>{{ $t("check.unknownTitle") }}</h3>
      <div class="toggle-chips">
        <button v-for="w in unknownWords" :key="w" type="button" class="toggle-chip" v-on="hoverOn(unknownMentions(w))"
          @click="addWord(w)">
          + {{ w }}
        </button>
      </div>
      <p class="step-note">{{ $t("check.unknownHint") }}</p>
    </section>
  </template>

  <!-- Advisory: *définition accordée*, never a blocking point (see the note). -->
  <section v-if="agreements.length" class="step-section">
    <h3>{{ $t("check.agreement.title", { n: agreements.length }, agreements.length) }}</h3>
    <button v-for="a in agreements" :key="a.id" type="button" class="issue"
      v-on="hoverOn([cellMention(a.cell, a.dir), slotMention(a.bounds, a.dir)])" @click="onRow(a)">
      <span class="issue-title agreement-title">{{ $t("check.agreement.item", { word: a.word, clue: a.clue }) }}</span>
      <span class="step-meta agreement-morpho">
        {{ $t("check.agreement.morpho", { head: a.head, headLabel: a.headLabel, word: a.word, wordLabel: a.wordLabel }) }}
        <template v-if="a.expected"> · <strong>{{ $t("check.agreement.fix", { expected: a.expected }) }}</strong></template>
      </span>
      <span class="agreement-action">{{ $t(a.expected ? "check.agreement.apply" : "check.agreement.edit") }}</span>
    </button>
    <p class="step-note">{{ $t("check.agreement.hint") }}</p>
  </section>

  <div class="step-footer">
    <p v-if="total" class="step-note">{{ $t("check.exportAnyway") }}</p>
    <button type="button" :class="['mf-btn', !total && 'mf-btn--primary']" @click="emit('go', 'export')">
      {{ total ? $t("check.exportAnywayBtn") : $t("steps.export") }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { Grid } from "grid";
import type { Bounds, Cell, Direction, GridValidity } from "grid";
import BlockedSlot from "./BlockedSlot.vue";
import FillNoticeBar from "./FillNoticeBar.vue";
import type { Step } from "../../types";
import { blockedSlots, cellName, slotIndex, slotPattern } from "../../js/slots";
import type { HandAnalysis } from "../../worker/utils/hand";
import { api } from "../../api";
import MentionLink from "./MentionLink.vue";
import { cellMention, slotMention, useMentions, type Mention } from "../../js/mentions";
import { slotFeeds, type AgreementRow } from "../../js/gridProgress";
import "./steps.css";

const props = defineProps<{
  grid: Grid;
  validity?: GridValidity;
  analysis: HandAnalysis | null;
  version: number;
  /**
   * The clues whose head word does not agree with its answer, judged by the
   * editor (advisory, plan part D). The request lives there, not here: the step
   * bar shows the same count from every step.
   */
  agreements: AgreementRow[];
}>();
const emit = defineEmits<{
  (event: "go", step: Step, cell?: Cell, dir?: Direction, line?: number): void;
  (event: "definition", cell: Cell): void;
  (event: "update"): void;
  /** write the row's rewritten head word into its clue */
  (event: "apply", row: AgreementRow): void;
}>();
const { t } = useI18n();
const { hoverOn } = useMentions();
const MAX_LISTED = 8;

function slotLabel(b: Bounds, dir: Direction) {
  return t(dir === "vertical" ? "fill.column" : "fill.row", { n: slotIndex(b, dir) });
}

const dead = computed(() => {
  props.version;
  return blockedSlots(props.grid, props.analysis);
});

const STEP_OF: Record<string, Step> = {
  incomplete: "fill",
  unknown: "fill",
  noarrow: "arrows",
  "too-many-arrows": "arrows",
  nodef: "definitions",
};
const ORDER = ["unknown", "noarrow", "too-many-arrows", "nodef", "incomplete"];

const issues = computed(() => {
  if (!props.validity) return [];
  return (["horizontal", "vertical"] as Direction[]).flatMap((dir) =>
    Object.values(props.validity![dir]).map((b) => ({
      problem: b.problem,
      dir,
      cell: props.grid.cells[b.start.y][b.start.x],
      word: slotPattern(props.grid.getBounds(b.start, dir)),
      mentions: mentionsOf(b.problem, props.grid.getBounds(b.start, dir), dir),
      label: `${cellName(b.start)} ${dir === "vertical" ? "↓" : "→"}`,
    }))
  );
});
const groups = computed(() =>
  ORDER.map((problem) => {
    const items = issues.value.filter((i) => i.problem === problem);
    return { problem, items, first: items[0], step: STEP_OF[problem] };
  }).filter((g) => g.items.length)
);
const unknownWords = computed(() => [
  ...new Set(issues.value.filter((i) => i.problem === "unknown").map((i) => i.word)),
]);
/** The word; for a missing definition, first the definition cell(s) feeding it. */
function mentionsOf(problem: string, bounds: Bounds, dir: Direction): Mention[] {
  const word = slotMention(bounds, dir);
  if (problem !== "nodef") return [word];
  return [...slotFeeds(props.grid, bounds, dir).map((f) => cellMention(f, dir)), word];
}
function unknownMentions(word: string) {
  return issues.value.filter((i) => i.problem === "unknown" && i.word === word).flatMap((i) => i.mentions);
}
const total = computed(() => issues.value.length + dead.value.length);
/**
 * The step's own count: the blocking points, or — when the grid is clean — the
 * advisory agreement warnings, which are never counted as points to fix.
 */
const eyebrow = computed(() => {
  if (total.value) return t("check.eyebrow", { n: total.value }, total.value);
  if (props.agreements.length) {
    const n = props.agreements.length;
    return t("check.agreement.eyebrow", { n }, n);
  }
  return t("check.allGood");
});

function goTo(step: Step, cell?: Cell, dir?: Direction, line?: number) {
  emit("go", step, cell, dir, line);
}

/**
 * A row with a rewrite applies it; the others open the definitions step on the
 * exact paragraph (top or bottom) the wrong clue is in.
 */
function onRow(row: AgreementRow) {
  if (row.expected) {
    emit("apply", row);
    return;
  }
  goTo("definitions", row.cell, row.dir, row.line);
}
function addWord(word: string) {
  api.db.pushWord(word).then(() => emit("update"));
}

</script>

<style scoped>
.issue {
  font: inherit;
  cursor: pointer;
  width: 100%;
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 14px;
  border-radius: var(--mf-radius-lg);
  border: 1px solid var(--mf-line);
  background: var(--mf-surface);
  color: var(--mf-ink);
}

.issue:hover {
  border-color: var(--mf-primary);
}

.issue-title {
  font-size: 14px;
  font-weight: 600;
  text-align: left;
}

div.issue {
  cursor: default;
  box-sizing: border-box;
}

div.issue .issue-title {
  align-self: flex-start;
}

.tag {
  font-size: 11.5px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 10px;
  align-self: flex-start;
}

.callout--blocked {
  border: 2px solid var(--mf-blocked);
  background: var(--mf-blocked-soft);
  padding: 16px;
  border-radius: 12px;
}

.blocked-head {
  align-items: center;
  justify-content: flex-start;
}

.blocked-head h3 {
  flex: 1;
  font-size: 16px;
  color: var(--mf-ink);
}

.blocked-dot {
  flex: 0 0 12px;
  width: 12px;
  height: 12px;
  border-radius: 3px;
  background: var(--mf-blocked-dot);
  box-shadow: 0 0 0 1px var(--mf-blocked);
}

.tag-blocked {
  font-size: 12px;
  font-weight: 600;
  color: var(--mf-blocked);
  white-space: nowrap;
}

.step-footer .step-note {
  flex-basis: 100%;
}

/* Définitions accordées: a warning reads like an issue but is never blocking. */
.agreement-title {
  overflow: hidden;
  text-overflow: ellipsis;
}

.agreement-morpho {
  line-height: 1.5;
  white-space: normal;
}

.agreement-morpho strong {
  color: var(--mf-ink);
  font-weight: 600;
}

/* what a click does: apply the rewrite, or open the clue in the definitions step */
.agreement-action {
  align-self: flex-start;
  font-size: 12px;
  font-weight: 600;
  color: var(--mf-primary);
  border-bottom: 1px dashed currentColor;
}
</style>
