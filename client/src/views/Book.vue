<template>
  <Layout v-if="style && solutionsStyle"
    :title="isBook ? (book?.title || $t('nav.book')) : $t('list.myGrids')"
    :subtitle="$t('list.subtitle')"
    :create-label="$t('buttons.newGrid')"
    :breadcrumbs="isBook ? [{ text: $t('nav.books'), to: '/books' }, { text: book?.title ?? '' }] : undefined"
    :eltList="visibleGrids"
    :onCreate="canWrite ? openNewGrid : undefined"
    :onDelete="onDelete"
    :getLink="(grid) => `/grid/${grid.id}/${style!.id}/${progressOf(grid).step}`"
    @select="(s) => (selected = s)"
    :has-create-button="canWrite"
    :has-delete-button="canWrite">
    <template #filters>
      <div class="mf-chips" role="group" :aria-label="$t('list.filter')">
        <button v-for="f in statusFilters" :key="f" type="button" class="mf-chip"
          :aria-pressed="statusFilter === f" @click="statusFilter = f">
          {{ $t(`list.filters.${f}`) }}<span class="mf-chip-count">{{ statusCounts[f] }}</span>
        </button>
      </div>
    </template>
    <template v-slot:left-panel>
      <n-alert v-if="!isBook && api.mode === 'idb' && grids.length >= 2 && showSyncPrompt"
        :title="$t('account.syncCta')" type="info" closable :on-close="dismissSyncPrompt">
        <n-button size="small" type="primary" @click="router.push('/register')">
          {{ $t("login.register") }}
        </n-button>
      </n-alert>
      <BookButtons v-if="isBook && book" :style="style" :solutionsStyle="solutionsStyle" :selected="selectedIds"
        v-model="book" @update="fetch" />
      <GroupFilter
        v-if="!isBook && api.mode === 'remote' && myGroups.length > 0"
        v-model="activeGroupId"
        :groups="myGroups"
        :resource-label="$t('nav.grids')"
      />
      <GridCopyModal :isBook="isBook" :gridIds="selectedIds" />
      <ExportButton route="book-export" :query="exportQuery" />
      <ExportModal :grids="selected.length ? selected : displayedGrids" :style="style" :solutionsStyle="solutionsStyle" />
      <n-button @click="download"> {{ $t('buttons.download') }} </n-button>
      <UploadModal v-if="canWrite" :title="$t('buttons.uploadGrids')" :buttonText="$t('buttons.uploadGrids')" @ok="onUpload" />
      <ImportGridModal v-if="isDev && !isBook" @imported="fetch" />
    </template>
    <template #card-title="{ elt }">
      <GridModal v-model:grid="(elt as Grid)" />
      <h2>{{ elt.title ? elt.title : $t("buttons.newGrid") }}</h2>
      <span class="mf-mono card-size">{{ elt.cols }} × {{ elt.rows }}</span>
    </template>
    <template #card-meta="{ elt }">
      <div class="card-status">
        <span :class="['status-badge', `status-badge--${progressOf(elt).status}`]">
          {{ $t(`list.status.${progressOf(elt).status}`) }}
        </span>
        <span class="card-step">
          {{ $t(`steps.${progressOf(elt).step}`) }}
          <span class="mf-mono">{{ progressOf(elt).label }}</span>
        </span>
      </div>
      <span class="card-bar" aria-hidden="true"><span :style="{ width: `${progressOf(elt).ratio * 100}%` }"></span></span>
    </template>
    <template #card-body="{ elt }">
      <div class="preview">
        <span v-if="thumbnails[displayedGrids.indexOf(elt)]" v-html="thumbnails[displayedGrids.indexOf(elt)]"></span>
        <img v-else src="/placeholder.png" alt="" />
      </div>
    </template>
  </Layout>
  <NewGridModal v-model:show="newGridVisible" @create="createGrid" />
  <Teleport to="#outside">
    <div>
      <GridThumbnail v-if="style && displayedGrids" :grids="displayedGrids" :style="style" v-model="thumbnails" />
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, onMounted, computed, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import GridThumbnail from "../components/svg-renderer/GridThumbnail.vue";
import ExportModal from "../components/modals/ExportModal.vue";
import ExportButton from "../components/ExportButton.vue";
import GridModal from "../components/modals/GridModal.vue";
import Layout from "../layouts/GridLayout.vue";
import UploadModal from "../components/modals/UploadModal.vue";
import ImportGridModal from "../components/modals/ImportGridModal.vue";
import NewGridModal from "../components/modals/NewGridModal.vue";
import GroupFilter from "../components/GroupFilter.vue";
import { Grid, GridState, GridStyle, SolutionStyle } from "grid";
import generate from "../js/maze-generator";
import { api } from "../api";
import { workerController } from "../worker";
import BookButtons from "../components/sidebars/BookButtons.vue";
import GridCopyModal from "../components/modals/GridCopyModal.vue";
import { Book } from "database";
import type { GroupSummary } from "database";
import { postEvent } from "../js/telemetry";
import { useI18n } from "vue-i18n";
import { computeProgress, gridStatus, resumeStep, type GridStatus } from "../js/gridProgress";
import type { Step } from "../types";

/**
 * View to display all grids in a grid layout
 */
const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const grids = ref<Grid[]>([]);
const groupGrids = ref<Grid[]>([]);
const myGroups = ref<GroupSummary[]>([]);
const activeGroupId = ref<number | null>(null);
const book = ref<Book | undefined>(undefined);
const style = ref<GridStyle>();
const solutionsStyle = ref<SolutionStyle>();
const selected = ref<Grid[]>([]);
const thumbnails = ref<string[]>([]);
const newGridVisible = ref(false);
const showSyncPrompt = ref(!localStorage.getItem("motsflex-sync-prompt-dismissed"));
function dismissSyncPrompt() {
  showSyncPrompt.value = false;
  localStorage.setItem("motsflex-sync-prompt-dismissed", "1");
}

const isDev = import.meta.env.DEV;
const isBook = computed(() => route.name === "book");
const bookOwnedByMe = ref(true); // default true; set false for shared books
const bookGroupId = ref<number | null>(null);
const canWrite = computed(() => !isBook.value ? activeGroupId.value === null : bookOwnedByMe.value);
const selectedIds = computed(() => selected.value.map((s) => s.id));
const displayedGrids = computed(() =>
  activeGroupId.value === null ? grids.value : groupGrids.value
);
type CardProgress = { status: GridStatus; step: Step; label: string; ratio: number };
const progressCache = new WeakMap<Grid, CardProgress>();
function progressOf(grid: Grid): CardProgress {
  const cached = progressCache.get(grid);
  if (cached) return cached;
  const p = computeProgress(grid);
  const step = resumeStep(p);
  const [done, total] =
    step === "fill" ? [p.letters, p.totalLetters]
      : step === "arrows" ? [p.arrows, p.totalSlots]
        : step === "definitions" ? [p.definitions, p.totalSlots]
          : [p.totalSlots, p.totalSlots];
  const res: CardProgress = {
    status: gridStatus(grid, p),
    step,
    label: step === "check" ? "" : `${done} / ${total}`,
    ratio: total ? done / total : 0,
  };
  progressCache.set(grid, res);
  return res;
}
type StatusFilter = "all" | GridStatus;
const statusFilters: StatusFilter[] = ["all", "in-progress", "ready", "blocked"];
const statusFilter = ref<StatusFilter>("all");
const statusCounts = computed(() => {
  const counts: Record<StatusFilter, number> = { all: 0, "in-progress": 0, ready: 0, blocked: 0 };
  displayedGrids.value.forEach((g) => {
    counts.all++;
    counts[progressOf(g).status]++;
  });
  return counts;
});
const visibleGrids = computed(() =>
  statusFilter.value === "all"
    ? displayedGrids.value
    : displayedGrids.value.filter((g) => progressOf(g).status === statusFilter.value)
);
const exportQuery = computed(() => {
  const ids = (selected.value.length ? selected.value : displayedGrids.value)
    .map((g) => g.id)
    .join(",");
  const styleId = book.value ? book.value.style : "default";
  const solution = book.value ? book.value.solutionStyle : "solution";
  return { ids, style: styleId, solution };
});

async function fetchMyGroups() {
  if (api.mode !== "remote") return;
  try {
    const { data } = await api.remote.fetcher.get("/groups");
    myGroups.value = data;
  } catch (e) {
    console.error(e);
  }
}

async function fetchGroupGrids(groupId: number) {
  try {
    const raw = await api.remote.getGroupGrids(groupId);
    groupGrids.value = raw.map((g) => Grid.unserialize(g)).sort((a, b) => b.created - a.created);
    thumbnails.value = [];
  } catch (e) {
    console.error(e);
  }
}

watch(activeGroupId, (id) => {
  if (id !== null) fetchGroupGrids(id);
  else groupGrids.value = [];
});

function fetch() {
  if (isBook.value) {
    const bookId = route.params.id as string;
    const ownershipPromise = api.mode === 'remote'
      ? (api.remote.fetcher as any).get(`/book/${bookId}/ownership`)
          .then((res: any) => {
            bookOwnedByMe.value = res.data.owned;
            bookGroupId.value = res.data.group_id ?? null;
          })
          .catch(() => { bookOwnedByMe.value = false; })
      : Promise.resolve();

    return Promise.all([api.db.getBook(bookId), ownershipPromise])
      .then(([mbook]) => {
        book.value = mbook;
        const groupId = bookGroupId.value;
        const getStyle = (id: string) =>
          !bookOwnedByMe.value && groupId && api.mode === 'remote'
            ? api.remote.getGroupStyle(groupId, id)
            : api.getStyle(id);
        return Promise.all([
          Promise.all(mbook!.grids.map((id) => api.db.getGrid(id))),
          getStyle(mbook!.style),
          getStyle(mbook!.solutionStyle),
        ]);
      })
      .then(([gds, sts, sls]) => {
        grids.value = (gds as GridState[])
          .map((g) => Grid.unserialize(g))
          .sort((a, b) => b.created - a.created);
        style.value = sts!;
        solutionsStyle.value = sls as SolutionStyle;
        thumbnails.value = [];
      })
      .catch((e) => console.error("E", e));
  }

  return api
    .getGrids()
    .then((gs) => {
      grids.value = gs.sort((a, b) => b.created - a.created);
    })
    .then(() => Promise.all([api.getStyle("default"), api.getStyle("solution")]))
    .then((opts) => {
      style.value = opts[0] as GridStyle;
      solutionsStyle.value = opts[1] as SolutionStyle;
      thumbnails.value = [];
    })
    .catch((e) => console.error("E", e));
}

function onDelete() {
  postEvent("delete-grid");
  const ids = selected.value.map((grid) => grid.id);
  return api.deleteGrids(ids).then(() => fetch());
}

function download() {
  postEvent("download-grids");
  const toDl = selected.value.length ? selected.value : displayedGrids.value;
  const a = document.createElement("a");
  const file = new Blob([JSON.stringify(toDl)], { type: "text/plain" });
  a.href = URL.createObjectURL(file);
  a.download = "grids.json";
  a.click();
}

function onUpload(filesContents: [string, string][]) {
  postEvent("upload-grids");
  return Promise.all(
    filesContents.map(([, json]) =>
      Promise.all((JSON.parse(json) as GridState[]).map((grid) => api.db.pushGrid(grid)))
    )
  ).then(() => fetch());
}

function openNewGrid() {
  newGridVisible.value = true;
}

function createGrid({ rows, cols, title }: { rows: number; cols: number; title?: string }) {
  postEvent("create-grid");
  const newGrid = new Grid(rows, cols);
  newGrid.title = title?.trim() || t("buttons.newGrid");
  workerController
    .getDistribution()
    .then((distribution) => {
      generate({ grid: newGrid, distribution });
    })
    .then(() => api.db.pushGrid(newGrid))
    .then((gridId) => {
      if (isBook.value) {
        return api.pushGridToBook(route.params.id as string, gridId);
      }
    })
    .then(() => fetch());
}

onMounted(async () => {
  await fetchMyGroups();
  fetch();
});
</script>

<style scoped>
.preview {
  width: 170px;
  height: 170px;
  max-width: 170px;
  max-height: 170px;
  overflow: hidden;
}

.card-size {
  font-size: 12px;
  color: var(--mf-ink-2);
  white-space: nowrap;
}

.card-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 13px;
  color: var(--mf-ink-2);
}

.card-step {
  display: inline-flex;
  gap: 8px;
  align-items: baseline;
}

.card-step .mf-mono {
  font-size: 12px;
}

.status-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 10px;
}

.status-badge--in-progress {
  background: var(--mf-primary-soft);
  color: var(--mf-primary);
}

.status-badge--ready {
  background: #E3F6E8;
  color: var(--mf-ok);
}

.status-badge--blocked {
  background: var(--mf-accent-soft);
  color: var(--mf-on-accent);
}

.card-bar {
  display: block;
  height: 4px;
  border-radius: 2px;
  background: var(--mf-line);
  overflow: hidden;
}

.card-bar>span {
  display: block;
  height: 100%;
  background: var(--mf-primary);
  border-radius: 2px;
}
</style>
