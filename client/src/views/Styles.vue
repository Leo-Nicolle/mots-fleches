<template>
  <Layout
    :title="$t('nav.styles')" :subtitle="$t('list.stylesSubtitle')" :create-label="$t('buttons.newStyle')"
    :eltList="elements" :onCreate="activeGroupId === null ? createStyle : undefined"
    :onDelete="onDelete" :has-create-button="activeGroupId === null" :has-delete-button="activeGroupId === null"
    :getLink="getLink" :labelOf="(s) => s.name" @select="(s) => (selected = s)">
    <template #filters>
      <div class="mf-chips" role="group" :aria-label="$t('list.filter')">
        <button v-for="f in filters" :key="f" type="button" class="mf-chip" :aria-pressed="mode === f" @click="mode = f">
          {{ $t(`styles.filters.${f}`) }}
        </button>
      </div>
    </template>
    <template v-if="api.mode === 'remote' && myGroups.length > 0" #toolbar>
      <GroupFilter
        v-model="activeGroupId"
        :groups="myGroups"
        :resource-label="$t('nav.styles')"
      />
    </template>
    <template v-slot:card-title="{ elt }">
      <h2><RouterLink :to="getLink(elt)">{{ elt.name ? elt.name : $t("buttons.newStyle") }}</RouterLink></h2>
      <StyleModal v-if="activeGroupId === null" v-model="(elt as GridStyle)" :usage="usageOf(elt)" />
    </template>
    <template #card-meta="{ elt }">
      <div class="card-line">
        <span class="mf-badge" :class="isSolutionStyle(elt) ? 'mf-badge--info' : ''">
          {{ isSolutionStyle(elt) ? $t("styles.solutionPage") : $t("styles.gridPage") }}
        </span>
        <span>{{ usageOf(elt) }}</span>
      </div>
    </template>
    <template #card-body="{ elt }">
      <div class="preview">
        <span v-if="thumbnails[allStyles.indexOf(elt)]" v-html="thumbnails[allStyles.indexOf(elt)]"></span>
        <img v-else src="/placeholder.png" alt="" />
      </div>
    </template>
  </Layout>
  <Teleport to="#outside">
    <div>
      <StyleThumbnail v-if="allStyles.length" :styles="allStyles" v-model="thumbnails" />
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, onMounted, watch, computed } from "vue";
import "highlight.js/styles/monokai.css";
import Layout from "../layouts/GridLayout.vue";
import StyleThumbnail from "../components/svg-renderer/StyleThumbnail.vue";
import { GridStyle, SolutionStyle, isSolutionStyle, defaultStyles, defaultSolutionStyle } from "grid";
import StyleModal from "../components/modals/StyleModal.vue";
import GroupFilter from "../components/GroupFilter.vue";
import { api } from "../api";
import { v4 as uuid } from "uuid";
import { postEvent } from "../js/telemetry";
import type { Book, GroupSummary } from "database";
import { RouterLink } from "vue-router";
import { useI18n } from "vue-i18n";
import { styleUsage } from "../js/styleUsage";
/**
 * View to display all styles in a grid layout
 */
const styles = ref<GridStyle[]>([]);
const solutions = ref<SolutionStyle[]>([]);
const groupStyles = ref<GridStyle[]>([]);
const groupSolutions = ref<SolutionStyle[]>([]);
const myGroups = ref<GroupSummary[]>([]);
const activeGroupId = ref<number | null>(null);
const selected = ref<GridStyle[]>([]);
const thumbnails = ref<string[]>([]);
const filters = ['all', 'style', 'solution'] as const;
const mode = ref<(typeof filters)[number]>('all');
const allStyles = computed<(GridStyle | SolutionStyle)[]>(() =>
  activeGroupId.value !== null
    ? [...groupStyles.value, ...groupSolutions.value]
    : [...styles.value, ...solutions.value]
);
const elements = computed(() => {
  if (mode.value === 'all') return allStyles.value;
  return allStyles.value.filter((s) => isSolutionStyle(s) === (mode.value === 'solution'));
});
const books = ref<Book[]>([]);
const { t } = useI18n();
function usageOf(style: GridStyle | SolutionStyle) {
  return styleUsage(style.id, books.value, t);
}

async function fetchMyGroups() {
  if (api.mode !== "remote") return;
  try {
    const { data } = await api.remote.fetcher.get("/groups");
    myGroups.value = data;
  } catch (e) {
    console.error(e);
  }
}

async function fetchGroupStyles(groupId: number) {
  try {
    const raw = await (api.remote as any).getGroupStyles(groupId);
    const stylesTmp: GridStyle[] = [];
    const solutionsTmp: SolutionStyle[] = [];
    for (const s of raw) {
      if (isSolutionStyle(s)) solutionsTmp.push(s as SolutionStyle);
      else stylesTmp.push(s as GridStyle);
    }
    groupStyles.value = stylesTmp;
    groupSolutions.value = solutionsTmp;
    thumbnails.value = [];
  } catch (e) {
    console.error(e);
  }
}

watch(activeGroupId, (id) => {
  if (id !== null) fetchGroupStyles(id);
  else { groupStyles.value = []; groupSolutions.value = []; }
});

function fetch() {
  return api.db
    .getStyles()
    .then((data) => {
      const stylesTmp: GridStyle[] = [];
      const solutionsTmp: SolutionStyle[] = [];
      for (let i = 0; i < data.length; i++) {
        if (isSolutionStyle(data[i])) {
          solutionsTmp.push(data[i] as SolutionStyle);
        } else {
          stylesTmp.push(data[i] as GridStyle);
        }
      }
      styles.value = stylesTmp;
      solutions.value = solutionsTmp;
    })
    .catch((e) => {
      console.error("E", e);
    });
}
function onDelete() {
  postEvent(selected.value.some((s) => isSolutionStyle(s)) ? 'delete-solution-style' : 'delete-style');
  return api.deleteStyles(selected.value.map((style) => style.id)).then(() => fetch());
}
function getLink(style: GridStyle | SolutionStyle) {
  const group = activeGroupId.value !== null ? `?groupId=${activeGroupId.value}` : '';
  if (isSolutionStyle(style)) {
    return `/solutions/${style.id}/none${group}`;
  }
  return `/styles/${style.id}${group}`;
}

function createStyle() {
  const solution = mode.value === 'solution';
  postEvent(solution ? 'create-solution-style' : 'create-style');
  const newStyle = structuredClone(solution ? defaultSolutionStyle : defaultStyles);
  newStyle.id = uuid();
  newStyle.name = solution ? t('styles.newSolutionName') : t('styles.newName');
  return api.db.pushStyle(newStyle).then(() => fetch());
}
onMounted(async () => {
  await fetchMyGroups();
  fetch();
  api.db.getBooks().then((bs) => (books.value = bs)).catch(() => undefined);
});
</script>

<style scoped>
.preview {
  width: 170px;
  height: 150px;
  max-width: 170px;
  max-height: 150px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}
</style>
