<template>
  <Layout v-if="!loading && !grids.length" :left-panel-width="0">
    <template #body>
      <main class="list-page sol-empty-page">
        <section class="sol-empty">
          <h2>{{ $t("styleEditor.noGridTitle") }}</h2>
          <p>{{ $t("styleEditor.noGridHint") }}</p>
          <div class="mf-empty-actions">
            <RouterLink :to="{ path: '/grids', query: { new: '1' } }" class="mf-btn mf-btn--primary mf-btn--lg">
              {{ $t("buttons.newGrid") }}
            </RouterLink>
            <RouterLink :to="{ path: '/grids', query: { import: '1' } }" class="mf-btn mf-btn--lg">
              {{ $t("styleEditor.importGrid") }}
            </RouterLink>
          </div>
        </section>
      </main>
    </template>
  </Layout>
  <StyleEditorLayout v-else v-model:style="style" kind="solutions" :usage="usage" :readonly="groupId !== null"
    :grid-style-id="pairedGridStyleId" :solution-style-id="styleId" :book-id="bookId">
    <template #form>
      <OptionsForm v-if="style" v-model="style" grid format defbgcolor>
        <SolutionsForm v-model="style" />
      </OptionsForm>
    </template>
    <template #preview>
      <Loading v-if="loading" />
      <template v-else-if="style">
        <WordsIndex :grids="grids" class="paper"
          @page-count="solutionFirstPage = $event + indexFirstPage" :export-options="exportOptions" :solutionStyle="style"
          :page="indexFirstPage" />
        <SolutionsPaper :grids="grids" class="paper" :solutionStyle="style"
          :export-options="exportOptions" :page="solutionFirstPage" />
      </template>
    </template>
  </StyleEditorLayout>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, toRaw, watch } from "vue";
import { useRoute } from "vue-router";
import Layout from "../../layouts/Main.vue";
import StyleEditorLayout from "../../layouts/StyleEditorLayout.vue";
import { RouterLink } from "vue-router";
import { useI18n } from "vue-i18n";
import type { Book } from "database";
import { styleUsage } from "../../js/styleUsage";
import OptionsForm from "../../components/forms/GridStyleForm.vue";
import Loading from '../../components/Loading.vue';
import SolutionsPaper from "../../components/Solutions.vue";
import WordsIndex from "../../components/WordsIndex.vue";
import SolutionsForm from "../../components/forms/SolutionsStyleForm.vue";

import { Grid, SolutionStyle } from "grid";
import { defaultExportOptions, ExportOptions } from "../../types";
import { api } from "../../api";
import { trackEditingActivity } from '../../js/telemetry';
/**
 * View to edit solutions options
 */

const route = useRoute();
const grids = ref<Grid[]>([]);
const loading = ref(true);
const style = ref<SolutionStyle>();
const exportOptions = ref<ExportOptions>({
  ...defaultExportOptions,
  arrows: false,
  definitions: false,
  spaces: false,
  splits: false,
});
const indexFirstPage = ref(0);
const solutionFirstPage = ref(0);
const saveTimeout = ref(0);
const books = ref<Book[]>([]);
const { t } = useI18n();
const styleId = computed(() => (route.params.id as string) || "solution");
const bookId = computed(() => (route.params.bookId as string) || "none");
const usage = computed(() => styleUsage(styleId.value, books.value, t));
/** The grid style printed with this one: the book's, else the default. */
const pairedGridStyleId = computed(() =>
  books.value.find((b) => b.id === bookId.value)?.style
  ?? books.value.find((b) => b.solutionStyle === styleId.value)?.style
  ?? "default"
);
const groupId = computed(() => {
  const q = route.query.groupId;
  return q ? Number(q) : null;
});
function fetch() {
  loading.value = true;
  const id = route.params.id as string || 'solution';
  const bookId = route.params.bookId as string | undefined;
  const promise = bookId && bookId !== 'none'
    ? api.getBookGrids(bookId)
      .then((gs) => {
        grids.value = gs.filter((e) => e).map(g => Grid.unserialize(g!));
      })
    : api.getGrids().then((gs) => {
      grids.value = gs;
    });
  const gid = groupId.value;
  const getStyle = () =>
    gid !== null && api.mode === 'remote'
      ? api.remote.getGroupStyle(gid, id)
      : api.getStyle(id);
  return promise
    .then(() => getStyle())
    .then((s) => {
      style.value = s as SolutionStyle;
      indexFirstPage.value =
        grids.value.length + +style.value.pagination.startIdx;
    })
    .catch((e) => {
      console.error("E", e);
    })
    .finally(() => {
      loading.value = false;
    });
}

function save() {
  trackEditingActivity('style');
  if (groupId.value !== null) return; // group styles are read-only
  clearTimeout(saveTimeout.value);
  saveTimeout.value = +setTimeout(() => {
    if (!style.value) return;
    api.db.pushStyle(toRaw(style.value) as unknown as SolutionStyle);
  }, 100);
}
watch(style, save, { deep: true });

onMounted(() => {
  fetch();
  api.db.getBooks().then((bs) => (books.value = bs)).catch(() => undefined);
});
</script>

<style scoped>
.sol-empty-page {
  padding-top: 64px;
}

.sol-empty {
  border: 1.5px dashed var(--mf-line-strong);
  border-radius: 16px;
  padding: 56px 32px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  text-align: center;
  background: rgba(255, 255, 255, .55);
}

.sol-empty h2 {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
}

.sol-empty p {
  margin: 0;
  max-width: 560px;
  font-size: 15px;
  line-height: 1.5;
  color: var(--mf-ink-2);
}
</style>
