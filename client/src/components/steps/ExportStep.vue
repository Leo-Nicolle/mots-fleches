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

  <section class="step-section">
    <h3>{{ $t("export.content") }}</h3>
    <div class="segmented" role="group" :aria-label="$t('export.content')">
      <button type="button" :aria-pressed="variant === 'grid'" @click="variant = 'grid'">{{ $t("export.emptyGrid") }}</button>
      <button type="button" :aria-pressed="variant === 'solutions'" @click="variant = 'solutions'">{{ $t("export.solutions") }}</button>
    </div>
    <n-collapse>
      <n-collapse-item :title="$t('export.advanced')" name="adv">
        <ExportOptionsForm v-model="options" />
      </n-collapse-item>
    </n-collapse>
  </section>

  <section class="step-section">
    <h3>{{ $t("export.format") }}</h3>
    <div class="callout">
      <span class="step-title">{{ formatLabel }}</span>
      <span class="step-note">{{ $t("export.formatFromStyle") }}
        <router-link :to="`/styles/${style.id}`">{{ $t("export.editStyle") }}</router-link></span>
    </div>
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

const variant = ref<"grid" | "solutions">("grid");
const solutionsStyle = ref<SolutionStyle>();
const options = ref<ExportOptions>({ ...defaultExportOptions, texts: false });

watch(variant, (v) => {
  options.value = v === "grid"
    ? { ...defaultExportOptions, texts: false }
    : { ...defaultExportOptions, arrows: false, highlight: false, splits: false, spaces: false };
});
watch([variant, options, solutionsStyle], () => {
  const style = variant.value === "solutions" && solutionsStyle.value ? solutionsStyle.value : props.style;
  emit("preview", { style, options: options.value });
}, { deep: true, immediate: true });

onMounted(() => {
  api.getStyle("solution").then((s) => (solutionsStyle.value = s as SolutionStyle));
});

const formatLabel = computed(() => {
  const p = props.style.paper;
  if (!p) return "";
  return `${p.width} × ${p.height} cm`;
});
const printQuery = computed(() => ({ ids: props.grid.id, style: props.style.id, solution: "solution" }));

function downloadSvg() {
  const svg = document.querySelector(".export-preview svg");
  if (!svg) return;
  postEvent("export-svg-grid");
  const blob = new Blob([(svg.cloneNode(true) as SVGSVGElement).outerHTML], { type: "image/svg+xml;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${variant.value === "solutions" ? "solutions" : "grille"}-${props.grid.title || props.grid.id}.svg`;
  a.click();
}
</script>

<style scoped>
.export-actions {
  justify-content: flex-start;
}

.export-actions :deep(.exporter) {
  max-width: none;
  max-height: none;
  overflow: visible;
}

.export-actions :deep(.exporter .n-button) {
  height: 40px;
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
