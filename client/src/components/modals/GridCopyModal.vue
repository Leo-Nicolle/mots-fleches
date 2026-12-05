<template>
  <MfDialog v-model:show="show" :title="isBook ? $t('copy.title') : $t('copy.addTitle')">
    <div class="cp-grids">
      <span class="cp-count">{{ $t("copy.gridCount", { n: grids.length }, grids.length) }}</span>
      <div class="cp-chips">
        <span v-for="g in grids.slice(0, 6)" :key="g.id" class="cp-chip">{{ g.title || $t("buttons.newGrid") }}</span>
        <span v-if="grids.length > 6" class="cp-chip cp-chip--more">+{{ grids.length - 6 }}</span>
      </div>
    </div>
    <div v-if="actions.length > 1" role="radiogroup" :aria-label="$t('copy.action')" class="cp-modes">
      <label v-for="a in actions" :key="a" class="mf-choice">
        <span class="mf-choice-head">
          <input v-model="mode" type="radio" name="cp-mode" :value="a" />
          <span>{{ $t(`copy.modes.${a}`) }}</span>
        </span>
        <span class="mf-choice-desc">{{ $t(`copy.modesDesc.${a}`) }}</span>
      </label>
    </div>
    <div class="mf-field">
      <label class="mf-label" for="cp-book">{{ $t("copy.target") }}</label>
      <select id="cp-book" v-model="target" class="mf-select">
        <option v-for="b in books" :key="b.id" :value="b.id" :disabled="b.id === currentBook">{{ b.title }}</option>
        <option :value="NEW_BOOK">{{ $t("copy.newBook") }}</option>
      </select>
      <template v-if="target === NEW_BOOK">
        <label class="mf-label cp-new-label" for="cp-new">{{ $t("copy.newBookTitle") }}</label>
        <input id="cp-new" v-model="newTitle" class="mf-input" type="text" :placeholder="$t('buttons.newBook')" />
      </template>
      <span v-if="targetBook" class="mf-help">
        {{ $t("copy.appendHint", { n: targetCount }) }}
      </span>
    </div>
    <template #footer>
      <button type="button" class="mf-btn" @click="show = false">{{ $t("buttons.cancel") }}</button>
      <button type="button" class="mf-btn mf-btn--primary" :disabled="!target || busy" @click="save">
        {{ $t(`copy.submit.${mode}`, { n: grids.length }, grids.length) }}
      </button>
    </template>
  </MfDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import type { Book } from "database";
import type { Grid } from "grid";
import MfDialog from "./MfDialog.vue";
import { api } from "../../api";

/**
 * Puts the selected grids into a book. From the grids page they are added
 * as-is (the same grid, edits show everywhere). From a book, they can also be
 * copied (independent duplicates) or moved to another book.
 */
const show = defineModel<boolean>("show", { required: true });
const props = defineProps<{
  isBook: boolean;
  grids: Grid[];
}>();
const emit = defineEmits<{
  (event: "update"): void;
}>();
const NEW_BOOK = "__new__";
const route = useRoute();
const { t } = useI18n();
const books = ref<Book[]>([]);
const target = ref("");
const newTitle = ref("");
const busy = ref(false);
type Mode = "copy" | "reuse" | "move";
const actions = computed<Mode[]>(() => (props.isBook ? ["copy", "move", "reuse"] : ["reuse"]));
const mode = ref<Mode>("copy");
const currentBook = computed(() => (props.isBook ? (route.params.id as string) : ""));
const targetBook = computed(() => books.value.find((b) => b.id === target.value));
/** Size of the target book afterwards: copies always add, the others skip grids already there. */
const targetCount = computed(() => {
  const book = targetBook.value;
  if (!book) return 0;
  if (mode.value === "copy") return book.grids.length + props.grids.length;
  const inBook = new Set(book.grids);
  return book.grids.length + props.grids.filter((g) => !inBook.has(g.id)).length;
});

watch(show, (open) => {
  if (!open) return;
  mode.value = actions.value[0];
  newTitle.value = "";
  api.db.getBooks().then((bs) => {
    books.value = bs;
    const first = bs.find((b) => b.id !== currentBook.value);
    target.value = first ? first.id : NEW_BOOK;
  });
});

async function save() {
  const ids = props.grids.map((g) => g.id);
  busy.value = true;
  try {
    let bookId = target.value;
    if (bookId === NEW_BOOK) {
      bookId = (await api.createBook(newTitle.value.trim() || t("buttons.newBook"))).id;
    }
    if (mode.value === "copy") await api.duplicateGrids(ids, bookId);
    else if (mode.value === "reuse") await api.reuseGrids(ids, bookId);
    else await api.moveGrids(ids, currentBook.value, bookId);
    emit("update");
    show.value = false;
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.cp-grids {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cp-count {
  font-size: 14px;
  font-weight: 600;
}

.cp-chips {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.cp-chip {
  height: 28px;
  padding: 0 10px;
  border-radius: 14px;
  background: var(--mf-paper);
  border: 1px solid var(--mf-line);
  font-size: 13px;
  display: inline-flex;
  align-items: center;
}

.cp-chip--more {
  font-family: var(--mf-font-mono);
  color: var(--mf-ink-2);
}

.cp-modes {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.cp-modes .mf-choice {
  min-width: 150px;
}

.cp-new-label {
  margin-top: 6px;
}
</style>
