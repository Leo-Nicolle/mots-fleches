<template>
  <div class="step-head">
    <div class="step-head-text">
      <span class="step-eyebrow">{{ total ? $t("check.eyebrow", { n: total }, total) : $t("check.allGood") }}</span>
      <h2>{{ $t("steps.check") }}</h2>
    </div>
  </div>

  <p v-if="!validity" class="step-empty">{{ $t("check.running") }}</p>

  <template v-else>
    <p v-if="!total" class="callout step-note">{{ $t("check.nothing") }}</p>

    <!-- Bloquant: mot impossible -->
    <template v-for="(d, i) in dead" :key="`dead-${i}`">
      <div v-if="i === 0" class="callout callout--error">
        <div class="step-row">
          <h3>{{ $t("check.impossible", { slot: slotLabel(d.bounds, d.dir) }) }}</h3>
          <span class="tag tag--error">{{ $t("check.blocking") }}</span>
        </div>
      </div>
      <BlockedSlot v-if="i === 0" :grid="grid" :bounds="d.bounds" :dir="d.dir" :cell-probas="cellProbas"
        @solve="emit('solve')" @focus="(c, dir) => goTo('fill', c, dir)" @definition="(c) => emit('definition', c)" />
      <button v-else type="button" class="issue" @click="goTo('fill', d.bounds.cells[0], d.dir)">
        <span class="issue-title">{{ $t("check.impossible", { slot: slotLabel(d.bounds, d.dir) }) }}</span>
        <span class="tag tag--error">{{ $t("check.blocking") }}</span>
      </button>
    </template>

    <section v-if="groups.length" class="step-section">
      <button v-for="g in groups" :key="g.problem" type="button" class="issue" @click="goTo(g.step, g.first.cell, g.first.dir)">
        <span class="issue-title">{{ $t(`check.problems.${g.problem}`, { n: g.items.length }, g.items.length) }}</span>
        <span class="step-meta">{{ g.items.slice(0, 3).map((x) => x.label).join(" · ") }}{{ g.items.length > 3 ? " …" : "" }}</span>
      </button>
    </section>
    <section v-if="unknownWords.length" class="step-section">
      <h3>{{ $t("check.unknownTitle") }}</h3>
      <div class="toggle-chips">
        <button v-for="w in unknownWords" :key="w" type="button" class="toggle-chip" @click="addWord(w)">
          + {{ w }}
        </button>
      </div>
      <p class="step-note">{{ $t("check.unknownHint") }}</p>
    </section>
  </template>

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
import type { Bounds, Cell, CellProba, Direction, GridValidity } from "grid";
import BlockedSlot from "./BlockedSlot.vue";
import type { Step } from "../../types";
import { cellName, deadSlots, slotIndex, slotPattern } from "../../js/slots";
import { api } from "../../api";
import "./steps.css";

const props = defineProps<{
  grid: Grid;
  validity?: GridValidity;
  cellProbas: CellProba[][];
  version: number;
}>();
const emit = defineEmits<{
  (event: "go", step: Step, cell?: Cell, dir?: Direction): void;
  (event: "solve"): void;
  (event: "definition", cell: Cell): void;
  (event: "update"): void;
}>();
const { t } = useI18n();

function slotLabel(b: Bounds, dir: Direction) {
  return t(dir === "vertical" ? "fill.column" : "fill.row", { n: slotIndex(b, dir) });
}

const dead = computed(() => {
  props.version;
  return deadSlots(props.grid, props.cellProbas);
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
const total = computed(() => issues.value.length + dead.value.length);

function goTo(step: Step, cell?: Cell, dir?: Direction) {
  emit("go", step, cell, dir);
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
}

.tag {
  font-size: 11.5px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 10px;
  align-self: flex-start;
}

.tag--error {
  background: var(--mf-error);
  color: #fff;
}

.step-footer .step-note {
  flex-basis: 100%;
}
</style>
