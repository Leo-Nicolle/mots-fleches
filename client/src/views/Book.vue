<template>
  <Layout v-if="style && solutionsStyle"
    ref="layoutRef"
    :title="isBook ? (book?.title || $t('nav.book')) : $t('list.myGrids')"
    :subtitle="isBook ? $t('book.subtitle', { n: grids.length }, grids.length) : $t('list.subtitle')"
    :breadcrumbs="isBook ? [{ text: $t('nav.books'), to: '/books' }, { text: book?.title ?? '' }] : undefined"
    :eltList="visibleGrids"
    :onDelete="onDelete"
    :getLink="(grid) => `/grid/${grid.id}/${style!.id}/${progressOf(grid).step}`"
    :labelOf="(grid) => grid.title || $t('buttons.newGrid')"
    :draggable="isBook && canWrite && statusFilter === 'all'"
    @reorder="onReorder"
    @select="(s) => (selected = s)"
    :has-delete-button="canWrite">
    <template #actions>
      <template v-if="isBook && book">
        <BookModal v-if="canWrite" v-model="book" @update="fetch" />
        <ExportButton route="book-export" :query="bookExportQuery">
          <template #default="{ print }">
            <button type="button" class="mf-btn mf-btn--primary mf-btn--lg" :disabled="!grids.length" @click="print">
              <n-icon size="18">
                <PrintIcon />
              </n-icon>
              {{ $t("book.export") }}
            </button>
          </template>
        </ExportButton>
      </template>
      <template v-else-if="canWrite">
        <button type="button" class="mf-btn mf-btn--lg" @click="importVisible = true">
          <n-icon size="18">
            <ImportIcon />
          </n-icon>
          {{ $t("import.short") }}
        </button>
        <button type="button" class="mf-btn mf-btn--primary mf-btn--lg" @click="openNewGrid">
          <n-icon size="18">
            <AddIcon />
          </n-icon>
          {{ $t("buttons.newGrid") }}
        </button>
      </template>
    </template>

    <template #intro>
      <div v-if="!isBook && api.mode === 'idb' && grids.length && showSyncPrompt" class="list-banner">
        <span class="list-banner-text">
          <n-icon size="18" aria-hidden="true" color="var(--mf-on-accent)">
            <DeviceIcon />
          </n-icon>
          <span>{{ $t("list.localBanner.before") }}<b>{{ $t("list.localBanner.where") }}</b>{{ $t("list.localBanner.after") }}</span>
        </span>
        <RouterLink to="/register" class="mf-btn">{{ $t("login.createAccount") }}</RouterLink>
        <button type="button" class="list-banner-close" :aria-label="$t('list.hide')" @click="dismissSyncPrompt">
          <n-icon size="18">
            <CloseIcon />
          </n-icon>
        </button>
      </div>

      <section v-if="isBook && book" class="book-settings" :aria-label="$t('book.settings')">
        <div class="mf-field book-setting">
          <label class="book-setting-label" for="bk-style">{{ $t("book.gridStyle") }}</label>
          <div class="book-setting-row">
            <select id="bk-style" class="mf-select" :value="book.style" :disabled="!canWrite"
              @change="(e) => setBookStyle('style', (e.target as HTMLSelectElement).value)">
              <option v-for="s in gridStyles" :key="s.id" :value="s.id">{{ s.name }}</option>
            </select>
            <RouterLink :to="`/styles/${book.style}`" class="mf-btn">
              <n-icon size="16">
                <PencilIcon />
              </n-icon>{{ $t("book.edit") }}
            </RouterLink>
          </div>
        </div>
        <div class="mf-field book-setting">
          <label class="book-setting-label" for="bk-solstyle">{{ $t("book.solutionStyle") }}</label>
          <div class="book-setting-row">
            <select id="bk-solstyle" class="mf-select" :value="book.solutionStyle" :disabled="!canWrite"
              @change="(e) => setBookStyle('solutionStyle', (e.target as HTMLSelectElement).value)">
              <option v-for="s in solutionStyles" :key="s.id" :value="s.id">{{ s.name }}</option>
            </select>
            <RouterLink :to="`/solutions/${book.solutionStyle}/${book.id}`" class="mf-btn">
              <n-icon size="16">
                <PencilIcon />
              </n-icon>{{ $t("book.edit") }}
            </RouterLink>
          </div>
        </div>
        <div class="mf-field">
          <span class="book-setting-label">{{ $t("book.status") }}</span>
          <span class="book-status">
            {{ $t("book.inProgress", { n: statusCounts["in-progress"] + statusCounts.blocked }) }} ·
            <span class="book-status-ready">{{ statusCounts.ready
              ? $t("book.ready", { n: statusCounts.ready }, statusCounts.ready)
              : $t("book.noneReady") }}</span>
          </span>
        </div>
      </section>
    </template>

    <template v-if="displayedGrids.length" #filters>
      <div class="mf-chips" role="group" :aria-label="$t('list.filter')">
        <button v-for="f in statusFilters" :key="f" type="button" class="mf-chip"
          :aria-pressed="statusFilter === f" @click="statusFilter = f">
          {{ $t(`list.filters.${f}`) }}<span class="mf-chip-count">{{ statusCounts[f] }}</span>
        </button>
      </div>
    </template>
    <template v-if="displayedGrids.length || isBook" #toolbar>
      <GroupFilter
        v-if="!isBook && api.mode === 'remote' && myGroups.length > 0"
        v-model="activeGroupId"
        :groups="myGroups"
        :resource-label="$t('nav.grids')"
      />
      <template v-if="isBook && canWrite">
        <RouterLink to="/grids" class="mf-btn">
          <n-icon size="16">
            <AddIcon />
          </n-icon>{{ $t("book.addGrids") }}
        </RouterLink>
        <button type="button" class="mf-btn" @click="openNewGrid">
          <n-icon size="16">
            <GridIcon />
          </n-icon>{{ $t("book.newGridHere") }}
        </button>
        <button type="button" class="mf-btn" @click="importVisible = true">
          <n-icon size="16">
            <ImportIcon />
          </n-icon>{{ $t("import.short") }}
        </button>
      </template>
      <span v-else-if="!isBook" class="list-sort">{{ $t("list.sortedByCreation") }}</span>
    </template>

    <template #selection="{ selected: sel }">
      <button type="button" class="mf-selbtn" @click="copyVisible = true">
        <n-icon size="17">
          <CopyIcon v-if="isBook" />
          <BookIcon v-else />
        </n-icon>{{ isBook ? $t("list.copyToBook") : $t("list.addToBook") }}
      </button>
      <ExportButton route="book-export" :query="exportQuery">
        <template #default="{ print }">
          <button type="button" class="mf-selbtn" @click="print">
            <n-icon size="17">
              <PrintIcon />
            </n-icon>{{ $t("buttons.print") }}
          </button>
        </template>
      </ExportButton>
      <button type="button" class="mf-selbtn" @click="svgVisible = true">
        <n-icon size="17">
          <ImageIcon />
        </n-icon>SVG
      </button>
      <button type="button" class="mf-selbtn" @click="download(sel)">
        <n-icon size="17">
          <DownloadIcon />
        </n-icon>{{ $t("list.downloadJson") }}
      </button>
    </template>

    <template #empty>
      <section v-if="displayedGrids.length" class="mf-empty">
        <h2>{{ $t("list.noMatch") }}</h2>
        <div class="mf-empty-actions">
          <button type="button" class="mf-btn" @click="statusFilter = 'all'">{{ $t("list.showAll") }}</button>
        </div>
      </section>
      <section v-else-if="isBook" class="mf-empty">
        <h2>{{ $t("book.emptyTitle") }}</h2>
        <p>{{ $t("book.emptyHint") }}</p>
      </section>
      <section v-else class="mf-empty">
        <div class="list-heading">
          <h2>{{ $t("list.emptyTitle") }}</h2>
          <p>{{ $t("list.emptyHint") }}</p>
        </div>
        <div v-if="canWrite" class="mf-doors">
          <button type="button" class="mf-door" @click="openNewGrid">
            <span class="mf-door-icon" aria-hidden="true">
              <n-icon size="20">
                <GridIcon />
              </n-icon>
            </span>
            <span class="mf-door-title">{{ $t("buttons.newGrid") }}</span>
            <span class="mf-door-desc">{{ $t("list.doors.newDesc") }}</span>
          </button>
          <button type="button" class="mf-door" @click="startFromTheme">
            <span class="mf-door-icon mf-door-icon--theme" aria-hidden="true"><span></span></span>
            <span class="mf-door-title">{{ $t("list.doors.theme") }}</span>
            <span class="mf-door-desc">{{ $t("list.doors.themeDesc") }}</span>
          </button>
          <button type="button" class="mf-door" @click="importVisible = true">
            <span class="mf-door-icon mf-door-icon--import" aria-hidden="true">
              <n-icon size="20">
                <ImportIcon />
              </n-icon>
            </span>
            <span class="mf-door-title">{{ $t("list.doors.import") }}</span>
            <span class="mf-door-desc">{{ $t("list.doors.importDesc") }}</span>
          </button>
        </div>
      </section>
    </template>

    <template #card-corner="{ elt }">
      <span v-if="isBook" class="list-card-corner" :aria-label="$t('book.position', { n: orderOf(elt) })">
        {{ orderOf(elt) }}
      </span>
    </template>
    <template #card-title="{ elt }">
      <h2>
        <RouterLink :to="`/grid/${elt.id}/${style!.id}/${progressOf(elt).step}`" draggable="false">
          {{ elt.title ? elt.title : $t("buttons.newGrid") }}
        </RouterLink>
      </h2>
      <span class="mf-mono card-size">{{ elt.cols }} × {{ elt.rows }}</span>
      <GridModal v-if="canWrite" v-model:grid="(elt as Grid)" />
    </template>
    <template #card-meta="{ elt }">
      <div class="card-line">
        <span :class="['mf-badge', badgeOf(elt).cls]">{{ badgeOf(elt).text }}</span>
        <span :class="{ 'card-detail--blocked': progressOf(elt).status === 'blocked' }">{{ badgeOf(elt).detail }}</span>
      </div>
      <span class="card-date">{{ dayOf(elt) }}</span>
      <ul v-if="!isBook && booksOf(elt).length" class="card-books" :aria-label="$t('list.inBooks')">
        <li v-for="b in booksOf(elt)" :key="b.id">
          <RouterLink :to="`/book/${b.id}`" class="card-book" :title="b.title" draggable="false">
            <n-icon size="13" aria-hidden="true">
              <BookIcon />
            </n-icon>
            <span>{{ b.title }}</span>
          </RouterLink>
        </li>
      </ul>
    </template>
    <template #card-body="{ elt }">
      <div class="preview">
        <span v-if="thumbnails[displayedGrids.indexOf(elt)]" v-html="thumbnails[displayedGrids.indexOf(elt)]"></span>
        <img v-else src="/placeholder.png" alt="" />
      </div>
    </template>
  </Layout>
  <NewGridModal v-model:show="newGridVisible" :in-book="isBook" @create="createGrid" />
  <ImportModal v-model:show="importVisible" :on-import="importGrids" />
  <GridCopyModal v-model:show="copyVisible" :is-book="isBook" :grids="selected" @update="fetch" />
  <ExportModal v-if="style && solutionsStyle" v-model:show="svgVisible" :grids="selected" :style="style"
    :solutionsStyle="solutionsStyle" />
  <Teleport to="#outside">
    <div>
      <GridThumbnail v-if="style && displayedGrids" :grids="displayedGrids" :style="style" v-model="thumbnails" />
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, onMounted, computed, watch, toRaw } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import {
  AddOutline as AddIcon,
  CloudUploadOutline as ImportIcon,
  CloseOutline as CloseIcon,
  PhonePortraitOutline as DeviceIcon,
  CopyOutline as CopyIcon,
  PrintOutline as PrintIcon,
  ImageOutline as ImageIcon,
  DownloadOutline as DownloadIcon,
  GridOutline as GridIcon,
  PencilOutline as PencilIcon,
  BookOutline as BookIcon,
} from "@vicons/ionicons5";
import GridThumbnail from "../components/svg-renderer/GridThumbnail.vue";
import ExportModal from "../components/modals/ExportModal.vue";
import ExportButton from "../components/ExportButton.vue";
import GridModal from "../components/modals/GridModal.vue";
import Layout from "../layouts/GridLayout.vue";
import ImportModal from "../components/modals/ImportModal.vue";
import BookModal from "../components/modals/BookModal.vue";
import NewGridModal from "../components/modals/NewGridModal.vue";
import GroupFilter from "../components/GroupFilter.vue";
import { Grid, GridState, GridStyle, SolutionStyle, isSolutionStyle } from "grid";
import generate from "../js/maze-generator";
import { api } from "../api";
import { workerController } from "../worker";
import GridCopyModal from "../components/modals/GridCopyModal.vue";
import { Book } from "database";
import type { GroupSummary } from "database";
import { postEvent } from "../js/telemetry";
import { useI18n } from "vue-i18n";
import { computeProgress, gridStatus, resumeStep, type GridStatus } from "../js/gridProgress";
import type { Step } from "../types";
import { relativeDay } from "../js/relativeDate";

/**
 * View to display all grids in a grid layout
 */
const route = useRoute();
const router = useRouter();
const { t, locale } = useI18n();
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
const importVisible = ref(false);
const copyVisible = ref(false);
const svgVisible = ref(false);
const layoutRef = ref<{ clearSelection: () => void } | null>(null);
const gridStyles = ref<GridStyle[]>([]);
const solutionStyles = ref<SolutionStyle[]>([]);
const showSyncPrompt = ref(!localStorage.getItem("motsflex-sync-prompt-dismissed"));
function dismissSyncPrompt() {
  showSyncPrompt.value = false;
  localStorage.setItem("motsflex-sync-prompt-dismissed", "1");
}

const isBook = computed(() => route.name === "book");
const bookOwnedByMe = ref(true); // default true; set false for shared books
const bookGroupId = ref<number | null>(null);
const canWrite = computed(() => !isBook.value ? activeGroupId.value === null : bookOwnedByMe.value);
const selectedIds = computed(() => selected.value.map((s) => s.id));
const displayedGrids = computed(() =>
  activeGroupId.value === null ? grids.value : groupGrids.value
);
type CardProgress = { status: GridStatus; step: Step; done: number; total: number; empty: boolean };
/** Grid id → the books holding it, for the grids page. */
const booksByGrid = ref(new Map<string, Book[]>());
function booksOf(grid: Grid): Book[] {
  return booksByGrid.value.get(grid.id) ?? [];
}
function fetchBooks() {
  return api.db
    .getBooks()
    .then((books) => {
      const map = new Map<string, Book[]>();
      books.forEach((b) =>
        b.grids.forEach((id) => {
          const list = map.get(id);
          if (list) list.push(b);
          else map.set(id, [b]);
        })
      );
      booksByGrid.value = map;
    })
    .catch(() => undefined);
}
const progressCache = new WeakMap<Grid, CardProgress>();
function progressOf(grid: Grid): CardProgress {
  const cached = progressCache.get(grid);
  if (cached) return cached;
  const p = computeProgress(grid);
  const step = resumeStep(p);
  const [done, total] =
    step === "fill" ? [p.letters, p.totalLetters]
      : step === "arrows" ? [p.arrows, p.totalSlots]
        : step === "definitions" ? [p.definitions, p.clueSlots]
          : [p.totalSlots, p.totalSlots];
  const res: CardProgress = {
    status: gridStatus(grid, p),
    step,
    done,
    total,
    empty: p.letters === 0,
  };
  progressCache.set(grid, res);
  return res;
}
/** Badge, its colour and the line next to it on a card. */
function badgeOf(grid: Grid): { text: string; cls: string; detail: string } {
  const p = progressOf(grid);
  const count = `${p.done} / ${p.total}`;
  if (p.status === "blocked") return { text: t("list.status.blocked"), cls: "mf-badge--accent", detail: t("list.detail.blocked") };
  if (p.status === "ready") return { text: t("list.status.ready"), cls: "mf-badge--ok", detail: t("list.detail.ready") };
  if (p.empty) return { text: t("list.status.empty"), cls: "mf-badge--neutral", detail: t("list.detail.fill", { count }) };
  const cls = p.step === "definitions" ? "mf-badge--info" : "";
  return { text: t(`steps.${p.step}`), cls, detail: t(`list.detail.${p.step}`, { count }) };
}
function dayOf(grid: Grid) {
  return relativeDay(grid.created, locale.value, { today: t("list.today"), yesterday: t("list.yesterday") });
}
/** Position in the book (print order), 1-based. */
function orderOf(grid: Grid) {
  return grids.value.indexOf(grid) + 1;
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
function queryFor(list: Grid[]) {
  const styleId = book.value ? book.value.style : "default";
  const solution = book.value ? book.value.solutionStyle : "solution";
  return { ids: list.map((g) => g.id).join(","), style: styleId, solution };
}
const exportQuery = computed(() => queryFor(selected.value.length ? selected.value : displayedGrids.value));
const bookExportQuery = computed(() => queryFor(grids.value));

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
        // A book keeps its print order.
        grids.value = (gds as (GridState | undefined)[])
          .filter((g): g is GridState => !!g)
          .map((g) => Grid.unserialize(g));
        style.value = sts!;
        solutionsStyle.value = sls as SolutionStyle;
        thumbnails.value = [];
      })
      .catch((e) => console.error("E", e));
  }

  fetchBooks();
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

function fetchStyles() {
  return api.db.getStyles().then((all) => {
    gridStyles.value = all.filter((s) => !isSolutionStyle(s)) as GridStyle[];
    solutionStyles.value = all.filter((s) => isSolutionStyle(s)) as SolutionStyle[];
  }).catch(() => undefined);
}

function setBookStyle(key: "style" | "solutionStyle", id: string) {
  if (!book.value) return;
  book.value[key] = id;
  api.db.pushBook(toRaw(book.value)).then(() => fetch());
}

/** Drag and drop on the book page: the new order is the print order. */
function onReorder(from: number, to: number) {
  if (!book.value) return;
  const list = [...grids.value];
  const [moved] = list.splice(from, 1);
  list.splice(to, 0, moved);
  grids.value = list;
  book.value.grids = list.map((g) => g.id);
  thumbnails.value = [];
  api.db.pushBook(toRaw(book.value));
}

function onDelete() {
  postEvent("delete-grid");
  const ids = selected.value.map((grid) => grid.id);
  return api.deleteGrids(ids).then(() => fetch());
}

function download(toDl: Grid[]) {
  postEvent("download-grids");
  const a = document.createElement("a");
  const file = new Blob([JSON.stringify(toDl)], { type: "text/plain" });
  a.href = URL.createObjectURL(file);
  a.download = "grids.json";
  a.click();
}

function importGrids(states: GridState[]) {
  postEvent("upload-grids");
  return Promise.all(states.map((grid) => api.db.pushGrid(grid)))
    .then((ids) => {
      if (!isBook.value) return;
      const bookId = route.params.id as string;
      return ids.reduce<Promise<unknown>>((p, id) => p.then(() => api.pushGridToBook(bookId, id)), Promise.resolve());
    })
    .then(() => fetch());
}

function openNewGrid() {
  newGridVisible.value = true;
}

function createGrid(
  { rows, cols, title, bookId }: { rows: number; cols: number; title?: string; bookId?: string },
  open?: { fill: "theme" }
) {
  postEvent("create-grid");
  const newGrid = new Grid(rows, cols);
  newGrid.title = title?.trim() || t("buttons.newGrid");
  const targetBook = isBook.value ? (route.params.id as string) : bookId;
  return workerController
    .getDistribution()
    .then((distribution) => {
      generate({ grid: newGrid, distribution });
    })
    .then(() => api.db.pushGrid(newGrid))
    .then((gridId) => {
      if (targetBook) {
        return api.pushGridToBook(targetBook, gridId).then(() => gridId);
      }
      return gridId;
    })
    .then((gridId) => {
      if (open) {
        return router.push({ path: `/grid/${gridId}/${style.value?.id ?? "default"}/fill`, query: open });
      }
      return fetch();
    });
}

/** "Partir d’un thème": a classic 10 × 10 grid, opened on the theme panel. */
function startFromTheme() {
  createGrid({ rows: 10, cols: 10, title: "" }, { fill: "theme" });
}

onMounted(async () => {
  // Links from other pages ("Nouvelle grille", "Importer une grille").
  if (route.query.new) newGridVisible.value = true;
  else if (route.query.import) importVisible.value = true;
  await fetchMyGroups();
  fetch();
  fetchStyles();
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

.card-size {
  font-size: 12px;
  color: var(--mf-ink-2);
  white-space: nowrap;
}

.card-detail--blocked {
  color: var(--mf-on-accent);
  font-weight: 600;
}

.book-settings {
  display: flex;
  gap: 20px;
  flex-wrap: wrap;
  align-items: flex-end;
  padding: 18px 20px;
  border-radius: 14px;
  background: var(--mf-surface);
  border: 1px solid var(--mf-line);
}

.book-setting {
  min-width: 220px;
  flex: 1;
}

.book-setting-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--mf-ink-2);
}

.book-setting-row {
  display: flex;
  gap: 8px;
}

.book-setting-row .mf-select {
  flex: 1;
  height: 40px;
  font-size: 14px;
}

.book-status {
  height: 40px;
  display: flex;
  align-items: center;
  font-size: 14px;
  font-weight: 600;
}

.card-books {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.card-book {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 160px;
  height: 22px;
  padding: 0 8px;
  border-radius: 11px;
  background: var(--mf-paper);
  border: 1px solid var(--mf-line);
  color: var(--mf-ink-2);
  font-size: 12px;
  text-decoration: none;
}

.card-book span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-book:hover {
  color: var(--mf-ink);
  border-color: var(--mf-ink-2);
}

.book-status-ready {
  color: var(--mf-ink-2);
  font-weight: 400;
  margin-left: 4px;
}
</style>
