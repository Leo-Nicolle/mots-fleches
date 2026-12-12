<template>
  <div class="step-head">
    <div class="step-head-text">
      <span class="step-eyebrow">{{ $t("arrows.eyebrow", { done: progress.arrows, total: progress.totalSlots }) }}</span>
      <h2>{{ $t("steps.arrows") }}</h2>
    </div>
  </div>

  <template v-if="isDefinition">
    <div class="step-row">
      <span class="step-title">{{ $t("arrows.cell", { cell: cellName(focus) }) }}</span>
      <span class="step-meta">{{ $t("arrows.clues", { n: usedExits }) }}</span>
    </div>

    <section v-for="exit in exits" :key="exit.index" class="step-section exit">
      <div class="step-row">
        <h3>{{ $t(`arrows.${exit.side}`) }}{{ exits.length > 2 && exit.side === "right" ? ` ${exit.index + 1}` : "" }}</h3>
        <span class="step-meta">{{ current(exit) === "none" ? $t("arrows.none") : $t("arrows.set") }}</span>
      </div>
      <div class="segmented segmented--small" role="group" :aria-label="$t(`arrows.${exit.side}`)">
        <button v-for="opt in optionsOf(exit)" :key="opt.arrow" type="button" :aria-pressed="current(exit) === opt.arrow"
          :disabled="opt.disabled" :title="opt.disabled ? $t('arrows.nowhere') : undefined"
          @click="setArrow(exit, opt.arrow)">{{ $t(`arrows.${opt.kind}`) }}</button>
      </div>
      <div v-if="fed(exit)" class="feeds">
        <MentionLink class="step-note" :targets="[slotMention(fed(exit)!.bounds, fed(exit)!.dir)]">
          {{ $t("arrows.feeds", { slot: slotLabel(fed(exit)!), n: fed(exit)!.bounds.length }) }}
        </MentionLink>
        <span class="mini-letters">
          <span v-for="c in fed(exit)!.bounds.cells" :key="`${c.x}-${c.y}`">{{ c.text || "·" }}</span>
        </span>
      </div>
      <p v-else-if="optionsOf(exit).every((o) => o.disabled || o.arrow === 'none')" class="step-note">
        {{ $t("arrows.noExit") }}
      </p>
    </section>
  </template>
  <p v-else class="step-empty">{{ $t("arrows.pickDefinition") }}</p>

  <div v-if="missing.length" class="callout callout--warn">
    <div class="missing-head">
      <h3>
        <MentionLink :targets="missingMentions" :go-to="missingFeeders[0]">{{ $t("arrows.missing", { n: missing.length }, missing.length) }}</MentionLink>
      </h3>
      <span class="step-meta">
        <template v-for="(m, i) in missing.slice(0, MAX_LISTED)" :key="i">
          <MentionLink :targets="[missingMentions[i]]" :go-to="missingFeeders[i]">{{ cellName(m.bounds.start) }} {{ m.dir === "vertical" ? "↓" : "→" }}</MentionLink>{{ i < Math.min(missing.length, MAX_LISTED) - 1 ? " · " : "" }}
        </template>{{ missing.length > MAX_LISTED ? " …" : "" }}
      </span>
    </div>
    <p v-if="proposals.length" class="step-note">{{ $t("arrows.proposeHint", { n: proposals.length }, proposals.length) }}</p>
    <p v-else class="step-note">{{ $t("arrows.noProposal") }}</p>
    <button v-if="proposals.length" type="button" class="mf-btn mf-btn--primary"
      v-on="hoverOn(proposals.map((p) => cellMention(p.cell)))" @click="propose">
      {{ $t("arrows.propose", { n: proposals.length }, proposals.length) }}
    </button>
  </div>
  <div v-if="progress.extraArrows" class="callout callout--error">
    <h3>{{ $t("arrows.extra", { n: progress.extraArrows }, progress.extraArrows) }}</h3>
  </div>

  <div class="step-footer">
    <button type="button" class="mf-btn" @click="emit('go', 'definitions')">{{ $t("arrows.next") }}</button>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { Grid, nullCell } from "grid";
import type { ArrowDir, Bounds, Cell, Direction } from "grid";
import type { Step } from "../../types";
import type { GridProgress } from "../../js/gridProgress";
import { applyArrows, exitsOf, fedSlot, feederCell, proposeArrows, slotsWithoutArrow, type Exit } from "../../js/arrows";
import { cellName, slotIndex } from "../../js/slots";
import MentionLink from "./MentionLink.vue";
import { cellMention, slotMention, useMentions } from "../../js/mentions";
import { history } from "../../js/history";
import "./steps.css";

const props = defineProps<{
  grid: Grid;
  focus: Cell;
  progress: GridProgress;
  /** bumped by the editor on every grid change */
  version: number;
}>();
const emit = defineEmits<{
  (event: "update"): void;
  (event: "go", step: Step): void;
}>();
const { t } = useI18n();
const { hoverOn } = useMentions();
const MAX_LISTED = 6;

const isDefinition = computed(() => !Grid.equal(props.focus, nullCell) && props.focus.definition);
const exits = computed(() => (isDefinition.value ? exitsOf(props.focus) : []));
const usedExits = computed(() => exits.value.filter((e) => current(e) !== "none").length);

function current(exit: Exit): ArrowDir {
  return props.focus.arrows?.[exit.index] ?? "none";
}
function optionsOf(exit: Exit) {
  return [
    { arrow: exit.straight, kind: "straight", disabled: !fedSlot(props.grid, props.focus, exit.straight) },
    { arrow: exit.bent, kind: "bent", disabled: !fedSlot(props.grid, props.focus, exit.bent) },
    { arrow: "none" as ArrowDir, kind: "noneOption", disabled: false },
  ];
}
function fed(exit: Exit) {
  props.version;
  return fedSlot(props.grid, props.focus, current(exit));
}
function slotLabel({ bounds, dir }: { bounds: Bounds; dir: Direction }) {
  return t(dir === "vertical" ? "fill.column" : "fill.row", { n: slotIndex(bounds, dir) });
}
function setArrow(exit: Exit, arrow: ArrowDir) {
  props.grid.setArrow(props.focus, exit.index, arrow);
  history.label("set-arrow");
  emit("update");
}

const missing = computed(() => {
  props.version;
  return slotsWithoutArrow(props.grid);
});
const missingMentions = computed(() => missing.value.map((m) => slotMention(m.bounds, m.dir)));
/** Clicking a word without arrow selects the definition cell that can feed it, to set the arrow right away. */
const missingFeeders = computed(() =>
  missing.value.map((m) => {
    const cell = feederCell(props.grid, m.bounds, m.dir);
    return cell ? cellMention(cell, m.dir) : undefined;
  }),
);
const proposals = computed(() => {
  props.version;
  return proposeArrows(props.grid);
});
function propose() {
  applyArrows(props.grid, proposals.value);
  history.label("place-arrows");
  emit("update");
}
</script>

<style scoped>
.exit {
  padding-bottom: 6px;
}

.missing-head {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.missing-head h3 {
  margin: 0;
}

.feeds {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.mini-letters {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
}

.mini-letters span {
  width: 22px;
  height: 22px;
  border: 1px solid var(--mf-line-strong);
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--mf-font-mono);
  font-size: 12px;
  font-weight: 600;
  background: var(--mf-surface);
}
</style>
