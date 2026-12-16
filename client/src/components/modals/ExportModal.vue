<template>
  <MfDialog v-if="grids && style && solutionsStyle && grids.length" v-model:show="visible" :width="860"
    :title="$t('modals.exportTitle')">
    <div class="svg-export">
      <div class="exporter svg-export-preview">
        <SVGGrid :grid="grids[selectedIndex]" dir="horizontal" :export-options="exportOptions" :focus="nullCell"
          :style="selectedStyle === 'default' ? style : solutionsStyle" />
      </div>
      <div class="svg-export-options">
        <div class="mf-tabs" role="tablist">
          <button type="button" role="tab" class="mf-tab" :aria-selected="selectedStyle === 'default'"
            @click="selectedStyle = 'default'">{{ $t("export.emptyGrid") }}</button>
          <button type="button" role="tab" class="mf-tab" :aria-selected="selectedStyle === 'solutions'"
            @click="selectedStyle = 'solutions'">{{ $t("export.solutions") }}</button>
        </div>
        <ExportOptionsForm class="export-form" v-model="exportOptions" />
      </div>
    </div>
    <template #footer>
      <button type="button" class="mf-btn" @click="visible = false">{{ $t("buttons.cancel") }}</button>
      <button type="button" class="mf-btn mf-btn--primary" @click="print()">
        {{ $t("export.downloadSvg", { n: grids.length }, grids.length) }}
      </button>
    </template>
  </MfDialog>
</template>

<script setup lang="ts">
import SVGGrid from "../svg-renderer/Grid.vue";
import MfDialog from "./MfDialog.vue";
import ExportOptionsForm from "../forms/ExportOptions.vue";
import { Grid, GridStyle, SolutionStyle, nullCell } from "grid";
import { ref, watch, nextTick } from "vue";
import { ExportOptions, defaultExportOptions } from "../../types";
import { postEvent } from "../../js/telemetry";

const props = defineProps<{
  grids: Grid[];
  style: GridStyle;
  solutionsStyle: SolutionStyle;
}>();
const exportOptions = ref<ExportOptions>({
  ...defaultExportOptions,
  texts: false,
});
const selectedIndex = ref(0);
const selectedStyle = ref<"default" | "solutions">("default");
const visible = defineModel<boolean>("show", { required: true });
function print() {
  const svgGrid = document.querySelector(".svg-export-preview svg");
  if (!svgGrid) return;
  postEvent('export-svg-grid');
  let promise = Promise.resolve();
  for (let i = 0; i < props.grids.length; i++) {
    promise = promise
      .then(() => {
        selectedIndex.value = i;
        return nextTick();
      })
      .then(() => new Promise((resolve) => setTimeout(resolve, 100)))
      .then(() => {
        const svg = (svgGrid.cloneNode(true) as SVGSVGElement).outerHTML;
        const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.style.display = "none";
        a.href = url;
        a.download = `grille-${props.grids[i].title}.svg`;
        document.body.appendChild(a);
        a.click();
      });
  }
}

watch([selectedStyle], () => {
  if (selectedStyle.value === "default") {
    exportOptions.value = {
      ...defaultExportOptions,
      texts: false,
    };
  } else {
    exportOptions.value = {
      ...defaultExportOptions,
      arrows: false,
      highlight: false,
      splits: false,
      spaces: false,
    };
  }
});
</script>

<style scoped>
.svg-export {
  display: flex;
  gap: 24px;
  align-items: flex-start;
  flex-wrap: wrap;
}

.svg-export-preview {
  flex: 1;
  min-width: 280px;
  max-height: 460px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  border-radius: 12px;
  background: var(--mf-desk);
}

.svg-export-preview :deep(svg) {
  max-width: 100%;
  max-height: 428px;
  width: auto;
  height: auto;
  background: #fff;
}

.svg-export-options {
  width: 260px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
</style>
