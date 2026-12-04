<template>
  <section class="step-section" :aria-label="title">
    <div class="step-row">
      <span class="step-title">{{ title }}</span>
      <span class="step-meta">{{ $t(`fill.${dir}`) }} · {{ $t("fill.letters", { n: bounds.length }) }}</span>
    </div>
    <div class="letter-boxes">
      <div v-for="c in bounds.cells" :key="`${c.x}-${c.y}`"
        :class="['letter-box', c.text && 'letter-box--imposed', isDead(c) && 'letter-box--dead']">
        <span>{{ c.text }}</span>
        <span class="letter-box-count">{{ c.text ? "–" : countOf(c) }}</span>
      </div>
    </div>
    <p class="step-note">{{ $t("fill.playableHint") }}</p>
  </section>

  <div class="callout callout--error">
    <h3>{{ $t("fill.noLetter", { n: firstDeadIndex + 1 }) }}</h3>
    <p v-if="imposers.length" class="step-note">
      <template v-for="(w, i) in imposers" :key="w.word">
        <b>{{ w.word }}</b> {{ $t("fill.imposes", { letter: w.letter }) }}{{ i < imposers.length - 1 ? ", " : ". " }}
      </template>
      {{ $t("fill.noWordFits", { n: bounds.length }) }}
    </p>
  </div>

  <section class="step-section">
    <h3>{{ $t("fill.waysOut") }}</h3>
    <div class="option-list">
      <button type="button" class="option" @click="emit('solve')">
        <span class="option-title">{{ $t("fill.letSolver") }}</span>
        <span class="option-desc">{{ $t("fill.letSolverDesc") }}</span>
      </button>
      <button v-if="crossing" type="button" class="option" @click="emit('focus', crossing.cell, crossing.dir)">
        <span class="option-title">{{ $t("fill.changeWord") }}</span>
        <span class="option-desc">{{ $t("fill.changeWordDesc", { word: crossing.word }) }}</span>
      </button>
      <button v-if="firstDead" type="button" class="option" @click="emit('definition', firstDead)">
        <span class="option-title">{{ $t("fill.putDefinition", { cell: cellName(firstDead) }) }}</span>
        <span class="option-desc">{{ $t("fill.putDefinitionDesc") }}</span>
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { Grid } from "grid";
import type { Bounds, Cell, CellProba, Direction } from "grid";
import { cellName, crossingBounds, playableLetters, slotIndex } from "../../js/slots";
import "./steps.css";

const props = defineProps<{
  grid: Grid;
  bounds: Bounds;
  dir: Direction;
  cellProbas: CellProba[][];
}>();
const emit = defineEmits<{
  (event: "solve"): void;
  (event: "focus", cell: Cell, dir: Direction): void;
  (event: "definition", cell: Cell): void;
}>();
const { t } = useI18n();

const title = computed(() =>
  t(props.dir === "vertical" ? "fill.column" : "fill.row", { n: slotIndex(props.bounds, props.dir) })
);
function countOf(c: Cell) {
  const n = playableLetters(props.cellProbas, c);
  return n < 0 ? "?" : String(n);
}
function isDead(c: Cell) {
  return !c.text && playableLetters(props.cellProbas, c) === 0;
}
const firstDeadIndex = computed(() => Math.max(0, props.bounds.cells.findIndex(isDead)));
const firstDead = computed(() => props.bounds.cells.find(isDead));

/** Crossing words that fix a letter of this slot. */
const imposers = computed(() =>
  props.bounds.cells
    .filter((c) => c.text)
    .map((c) => {
      const b = crossingBounds(props.grid, c, props.dir);
      if (!b || b.cells.some((x) => !x.text)) return null;
      return { word: b.cells.map((x) => x.text).join(""), letter: c.text };
    })
    .filter((x): x is { word: string; letter: string } => !!x)
    .slice(0, 3)
);

/** The crossing word to reopen: the one nearest to the dead cell. */
const crossing = computed(() => {
  const dead = firstDead.value;
  if (!dead) return null;
  const idx = props.bounds.cells.indexOf(dead);
  const filled = props.bounds.cells
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.text && crossingBounds(props.grid, c, props.dir))
    .sort((a, b) => Math.abs(a.i - idx) - Math.abs(b.i - idx))[0];
  if (!filled) return null;
  const b = crossingBounds(props.grid, filled.c, props.dir)!;
  return {
    cell: b.cells[0],
    dir: Grid.perpendicular(props.dir),
    word: b.cells.map((x) => x.text || "·").join(""),
  };
});
</script>
