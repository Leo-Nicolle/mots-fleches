<template>
  <StyleEditorLayout v-model:style="style" kind="grid" :usage="usage" :readonly="groupId !== null"
    :grid-style-id="styleId" :solution-style-id="pairedSolutionId">
    <template #form>
      <GridStyleForm v-if="style" v-model="style" grid definition arrows format />
    </template>
    <template #toolbar>
      <template v-if="grids.length">
        <label for="se-grid">{{ $t("styleEditor.previewOn") }}</label>
        <select id="se-grid" v-model="gridId">
          <option value="">{{ $t("styleEditor.templateGrid") }}</option>
          <option v-for="g in grids" :key="g.id" :value="g.id">{{ g.title || $t("buttons.newGrid") }}</option>
        </select>
      </template>
      <div class="se-seg" role="group" :aria-label="$t('styleEditor.previewContent')">
        <button type="button" :aria-pressed="!withLetters" @click="withLetters = false">{{ $t("export.emptyGrid") }}</button>
        <button type="button" :aria-pressed="withLetters" @click="withLetters = true">{{ $t("styleEditor.withLetters") }}</button>
      </div>
    </template>
    <template #preview>
      <Loading v-if="loading" />
      <GridPaper v-else-if="previewGrid && style" class="paper" :grid="previewGrid" :export-options="{
        ...defaultExportOptions,
        texts: withLetters,
        highlight: true,
      }" :style="style" />
      <NoGrid v-else />
    </template>
  </StyleEditorLayout>
</template>

<script setup lang="ts">
import GridPaper from "../../components/GridPaper.vue";
import GridStyleForm from "../../components/forms/GridStyleForm.vue";
import Loading from "../../components/Loading.vue";
import StyleEditorLayout from "../../layouts/StyleEditorLayout.vue";
import NoGrid from "../../components/NoGrid.vue";
import { defaultExportOptions } from "../../types";
import { Grid, GridStyle } from "grid";
import type { Book } from "database";
import { ref, computed, onMounted, toRaw, watch } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import { api } from "../../api";
import { trackEditingActivity } from '../../js/telemetry';
import { createStyleTemplateGrid } from '../../js/template-grid';
import { styleUsage } from "../../js/styleUsage";
/**
 * View to edit a grid style, previewed on one of the user's grids.
 */
const template = ref<Grid>();
const grids = ref<Grid[]>([]);
const gridId = ref("");
const withLetters = ref(true);
const style = ref<GridStyle>();
const books = ref<Book[]>([]);
const saveTimeout = ref(0);
const loading = ref(true);
const route = useRoute();
const { t } = useI18n();
const styleId = computed(() => (route.params.id as string) || "default");
const groupId = computed(() => {
  const q = route.query.groupId;
  return q ? parseInt(q as string) : null;
});
const previewGrid = computed(() => grids.value.find((g) => g.id === gridId.value) ?? template.value);
const usage = computed(() => styleUsage(styleId.value, books.value, t));
/** The solutions style printed with this one in a book, else the default. */
const pairedSolutionId = computed(() =>
  books.value.find((b) => b.style === styleId.value)?.solutionStyle ?? "solution"
);

function fetch() {
  loading.value = true;
  const id = styleId.value;
  const stylePromise = groupId.value !== null && api.mode === 'remote'
    ? api.remote.getGroupStyle(groupId.value, id)
    : api.getStyle(id);
  return Promise.all([
    stylePromise,
    createStyleTemplateGrid(),
    api.getGrids().catch(() => [] as Grid[]),
    api.db.getBooks().catch(() => [] as Book[]),
  ])
    .then(([opts, tpl, gs, bs]) => {
      template.value = tpl;
      grids.value = [...gs].sort((a, b) => b.created - a.created);
      gridId.value = ""; // default to the template grid (all definition/arrow kinds)
      books.value = bs;
      style.value = opts as GridStyle;
    })
    .catch((e) => {
      console.error("E", e);
    })
    .finally(() => {
      loading.value = false;
    });
}

function onUpdate() {
  trackEditingActivity('style');
  if (groupId.value !== null) return; // group styles are read-only
  clearTimeout(saveTimeout.value);
  saveTimeout.value = +setTimeout(() => {
    if (!style.value) return;
    api.db.pushStyle(toRaw(style.value) as unknown as GridStyle);
  }, 100);
}

watch(style, onUpdate, { deep: true });
watch(styleId, fetch);

onMounted(() => {
  fetch();
});
</script>
