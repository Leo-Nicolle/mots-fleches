<template>
  <div class="step-head">
    <div class="step-head-text">
      <span class="step-eyebrow">{{ $t("export.eyebrow") }}</span>
      <h2>{{ $t("steps.export") }}</h2>
    </div>
  </div>

  <div v-if="problems" class="callout callout--warn">
    <h3>{{ $t("export.unresolved", { n: problems }, problems) }}</h3>
    <p class="step-note">{{ $t("export.unresolvedHint") }}</p>
    <button type="button" class="link-btn" @click="emit('go', 'check')">{{ $t("export.review") }}</button>
  </div>

  <fieldset class="export-fieldset">
    <legend>{{ $t("export.content") }}</legend>
    <label class="export-check">
      <input type="checkbox" checked disabled />
      {{ $t("export.emptyGrid") }}
    </label>
    <label class="export-check">
      <input type="checkbox" v-model="options.solutions" />
      {{ $t("export.solutionsPage") }}
    </label>
    <label class="export-check">
      <input type="checkbox" v-model="options.index" />
      {{ $t("export.indexWords") }}
      <span class="step-note">{{ $t("export.indexCount", { n: slotCount }, slotCount) }}</span>
    </label>
    <label class="export-check">
      <input type="checkbox" v-model="options.cutMarks" />
      {{ $t("export.cutMarks") }}
    </label>
  </fieldset>

  <fieldset class="export-fieldset">
    <legend>{{ $t("export.format") }}</legend>
    <label v-for="f in formats" :key="f.key" class="export-check">
      <input type="radio" name="paper" :value="f.key" :checked="options.paper === f.key" @change="options.paper = f.key" />
      {{ $t(`export.paper.${f.key}`) }}
      <span v-if="f.size" class="step-note">{{ f.size }}</span>
    </label>
    <div v-if="options.paper === 'custom'" class="export-custom">
      <span>{{ $t("export.customSize") }}</span>
      <input type="number" v-model.number="options.paperWidth" min="5" step="0.1" />
      <span aria-hidden="true">×</span>
      <input type="number" v-model.number="options.paperHeight" min="5" step="0.1" />
    </div>
  </fieldset>

  <section class="step-section">
    <n-collapse>
      <n-collapse-item :title="$t('export.advanced')" name="adv">
        <ExportOptionsForm v-model="options" />
      </n-collapse-item>
    </n-collapse>
  </section>

  <div class="step-footer export-actions">
    <ExportButton route="book-export" :query="printQuery" class="export-print" />
    <button type="button" class="mf-btn" @click="downloadSvg">SVG</button>
    <p class="step-note">{{ $t("export.printHint") }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import type { Grid, GridStyle, SolutionStyle } from "grid";
import ExportOptionsForm from "../forms/ExportOptions.vue";
import ExportButton from "../ExportButton.vue";
import { defaultExportOptions, type ExportOptions, type Step } from "../../types";
import { gridSlots } from "../../js/gridProgress";
import { api } from "../../api";
import { postEvent } from "../../js/telemetry";
import "./steps.css";

const props = defineProps<{
  grid: Grid;
  style: GridStyle;
  problems: number;
}>();
const emit = defineEmits<{
  (event: "go", step: Step): void;
  /** preview to draw in the main area */
  (event: "preview", value: { style: GridStyle | SolutionStyle; options: ExportOptions }): void;
}>();

const solutionsStyle = ref<SolutionStyle>();
const options = ref<ExportOptions>({ ...defaultExportOptions, texts: false });

const slotCount = computed(() => gridSlots(props.grid).length);

const formats: { key: "a4" | "a4-landscape" | "a5" | "custom"; size?: string }[] = [
  { key: "a4", size: "210 × 297 mm" },
  { key: "a4-landscape" },
  { key: "a5", size: "148 × 210 mm" },
  { key: "custom" },
];

watch(options, () => {
  emit("preview", { style: props.style, options: options.value });
}, { deep: true, immediate: true });

onMounted(() => {
  api.getStyle("solution").then((s) => (solutionsStyle.value = s as SolutionStyle));
});

const printQuery = computed(() => ({
  ids: props.grid.id,
  style: props.style.id,
  solution: "solution",
  paper: options.value.paper,
  paperWidth: options.value.paperWidth,
  paperHeight: options.value.paperHeight,
  index: options.value.index,
  solutions: options.value.solutions,
  cutMarks: options.value.cutMarks,
}));

function downloadSvg() {
  const svg = document.querySelector(".export-preview svg");
  if (!svg) return;
  postEvent("export-svg-grid");
  const blob = new Blob([(svg.cloneNode(true) as SVGSVGElement).outerHTML], { type: "image/svg+xml;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `grille-${props.grid.title || props.grid.id}.svg`;
  a.click();
}
</script>

<style scoped>
.export-fieldset {
  border: 0;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.export-fieldset legend {
  font-size: 13px;
  font-weight: 600;
  color: var(--mf-ink-2);
  text-transform: uppercase;
  letter-spacing: .08em;
  padding: 0 0 4px;
}

.export-check {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 34px;
  font-size: 14px;
  cursor: pointer;
}

.export-check input {
  width: 18px;
  height: 18px;
  accent-color: var(--mf-primary);
  margin: 0;
}

.export-check .step-note {
  font-size: 12.5px;
}

.export-custom {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 0 4px 28px;
  font-size: 13px;
  color: var(--mf-ink-2);
}

.export-custom input {
  width: 64px;
  height: 32px;
  box-sizing: border-box;
  border: 1px solid var(--mf-line-strong);
  border-radius: var(--mf-radius-sm);
  padding: 0 8px;
  font: inherit;
  color: var(--mf-ink);
}

.export-actions {
  justify-content: flex-start;
}

.export-actions :deep(.exporter) {
  max-width: none;
  max-height: none;
  overflow: visible;
}

.export-actions :deep(.exporter .n-button) {
  height: 44px;
  padding: 0 18px;
  border-radius: 9px;
  background: var(--mf-primary);
  color: #fff;
  font-weight: 600;
}

.export-actions .step-note {
  flex-basis: 100%;
}
</style>
