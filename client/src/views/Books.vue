<template>
  <Layout :title="$t('nav.books')" :subtitle="$t('list.booksSubtitle')" :create-label="$t('buttons.newBook')"
    :eltList="displayedBooks"
    :onCreate="activeGroupId === null ? createBook : undefined"
    :onDelete="onDelete"
    :getLink="(book) => `/book/${book.id}`"
    :labelOf="(book) => book.title || $t('buttons.newBook')"
    @select="(s) => (selected = s)"
    :has-create-button="activeGroupId === null"
    :has-delete-button="activeGroupId === null">
    <template v-if="api.mode === 'remote' && myGroups.length > 0" #toolbar>
      <GroupFilter
        v-model="activeGroupId"
        :groups="myGroups"
        :resource-label="$t('nav.books')"
      />
    </template>
    <template #empty>
      <section class="mf-empty">
        <h2>{{ $t("books.emptyTitle") }}</h2>
        <p>{{ $t("books.emptyHint") }}</p>
        <div v-if="activeGroupId === null" class="mf-empty-actions">
          <button type="button" class="mf-btn mf-btn--primary mf-btn--lg" @click="createBook">
            <n-icon size="18">
              <AddIcon />
            </n-icon>{{ $t("buttons.newBook") }}
          </button>
          <RouterLink to="/grids" class="mf-btn mf-btn--lg">{{ $t("books.goToGrids") }}</RouterLink>
        </div>
      </section>
    </template>
    <template #card-title="{ elt }">
      <h2><RouterLink :to="`/book/${elt.id}`">{{ elt.title ? elt.title : $t("buttons.newBook") }}</RouterLink></h2>
      <span class="mf-mono card-size">{{ $t("books.gridCount", { n: elt.grids.length }, elt.grids.length) }}</span>
      <BookModal v-if="activeGroupId === null" v-model="(elt as Book)" mode="icon" @update="fetchMyBooks" />
    </template>
    <template #card-meta="{ elt }">
      <div class="card-line">
        <span v-if="!elt.grids.length" class="mf-badge mf-badge--neutral">{{ $t("books.empty") }}</span>
        <span>{{ $t("books.styles", { style: styleName(elt.style), solutions: styleName(elt.solutionStyle) }) }}</span>
      </div>
    </template>
    <template #card-body="{ elt }">
      <span class="book-stack" aria-hidden="true">
        <span v-for="n in Math.min(3, Math.max(1, elt.grids.length))" :key="n" class="book-sheet"
          :style="{ '--i': n - 1, '--n': Math.min(3, Math.max(1, elt.grids.length)) }"></span>
      </span>
    </template>
    <template v-if="displayedBooks.length && activeGroupId === null" #after-cards>
      <button type="button" class="list-add-tile" @click="createBook">
        <n-icon size="22">
          <AddIcon />
        </n-icon>
        {{ $t("buttons.newBook") }}
      </button>
    </template>
  </Layout>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from "vue";
import Layout from "../layouts/GridLayout.vue";
import BookModal from "../components/modals/BookModal.vue";
import GroupFilter from "../components/GroupFilter.vue";
import { AddOutline as AddIcon } from "@vicons/ionicons5";
import { RouterLink } from "vue-router";
import { api } from "../api";
import { Book } from "database";
import type { GroupSummary } from "database";
import { postEvent } from "../js/telemetry";
import { useI18n } from "vue-i18n";

const books = ref<Book[]>([]);
const groupBooks = ref<Book[]>([]);
const myGroups = ref<GroupSummary[]>([]);
const activeGroupId = ref<number | null>(null);
const selected = ref<Book[]>([]);
const styleNames = ref(new Map<string, string>());
function styleName(id: string) {
  return styleNames.value.get(id) ?? id;
}
const { t } = useI18n();

const displayedBooks = computed(() =>
  activeGroupId.value === null ? books.value : groupBooks.value
);

async function fetchMyGroups() {
  if (api.mode !== "remote") return;
  try {
    const { data } = await api.remote.fetcher.get("/groups");
    myGroups.value = data;
  } catch (e) {
    console.error(e);
  }
}

function fetchMyBooks() {
  return api.db
    .getBooks()
    .then((bs) => {
      books.value = bs.sort((a, b) => b.created - a.created);
    })
    .catch((e) => console.error("E", e));
}

async function fetchGroupBooks(groupId: number) {
  try {
    groupBooks.value = await api.remote.getGroupBooks(groupId);
  } catch (e) {
    console.error(e);
  }
}

watch(activeGroupId, (id) => {
  if (id !== null) fetchGroupBooks(id);
  else groupBooks.value = [];
});

function onDelete() {
  postEvent("delete-book");
  return Promise.all(selected.value.map((book) => api.db.deleteBook(book.id))).then(
    () => fetchMyBooks()
  );
}

function createBook() {
  postEvent("create-book");
  api.createBook(t("buttons.newBook")).then(() => fetchMyBooks());
}

onMounted(async () => {
  await fetchMyGroups();
  fetchMyBooks();
  api.db.getStyles().then((all) => {
    styleNames.value = new Map(all.map((s) => [s.id, s.name]));
  }).catch(() => undefined);
});
</script>

<style scoped>
.card-size {
  font-size: 12px;
  color: var(--mf-ink-2);
  white-space: nowrap;
}

.book-stack {
  position: relative;
  width: 160px;
  height: 140px;
}

/* Paper sheets fanned out like the pages of the book. */
.book-sheet {
  position: absolute;
  left: calc(30px + (var(--i) - (var(--n) - 1) / 2) * 26px);
  top: 14px;
  width: 100px;
  height: 116px;
  background: #fff;
  box-shadow: 0 6px 16px -8px rgba(14, 47, 49, .45);
  transform: rotate(calc((var(--i) - (var(--n) - 1) / 2) * 4deg));
  background-image:
    linear-gradient(var(--mf-line-strong) 1px, transparent 1px),
    linear-gradient(90deg, var(--mf-line-strong) 1px, transparent 1px);
  background-size: 12px 12px;
  background-position: 10px 10px;
  background-clip: content-box;
  padding: 10px;
  box-sizing: border-box;
}
</style>
