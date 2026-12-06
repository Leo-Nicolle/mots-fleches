<template>
  <MfDialog v-model:show="show" :title="$t('buttons.newGrid')">
    <form id="new-grid-form" class="ng-form" @submit.prevent="create">
      <div class="mf-field">
        <label class="mf-label" for="ng-title">{{ $t("forms.title") }}</label>
        <input id="ng-title" v-model="title" class="mf-input" type="text" :placeholder="$t('buttons.newGrid')" />
      </div>
      <fieldset class="ng-size">
        <legend class="mf-label">{{ $t("newGrid.size") }}</legend>
        <div class="ng-presets">
          <label v-for="p in presets" :key="p.key" class="mf-choice">
            <span class="mf-choice-head">
              <input type="radio" name="ng-preset" :checked="cols === p.cols && rows === p.rows"
                @change="cols = p.cols; rows = p.rows" />
              <span class="mf-mono">{{ p.cols }} × {{ p.rows }}</span>
            </span>
            <span class="mf-choice-desc">{{ $t(`newGrid.presets.${p.key}`) }}</span>
          </label>
        </div>
        <div class="ng-dims">
          <div class="mf-field">
            <label class="mf-label" for="ng-rows">{{ $t("forms.rows") }}</label>
            <input id="ng-rows" v-model.number="rows" class="mf-input" type="number" min="3" max="50" />
          </div>
          <span class="ng-times" aria-hidden="true">×</span>
          <div class="mf-field">
            <label class="mf-label" for="ng-cols">{{ $t("forms.cols") }}</label>
            <input id="ng-cols" v-model.number="cols" class="mf-input" type="number" min="3" max="50" />
          </div>
        </div>
      </fieldset>
      <div v-if="books.length && !inBook" class="mf-field">
        <label class="mf-label" for="ng-book">
          {{ $t("newGrid.book") }} <span class="mf-label-hint">{{ $t("newGrid.optional") }}</span>
        </label>
        <select id="ng-book" v-model="bookId" class="mf-select">
          <option value="">{{ $t("newGrid.noBook") }}</option>
          <option v-for="b in books" :key="b.id" :value="b.id">{{ b.title }}</option>
        </select>
      </div>
    </form>
    <template #footer>
      <button type="button" class="mf-btn" @click="show = false">{{ $t("buttons.cancel") }}</button>
      <button type="submit" form="new-grid-form" class="mf-btn mf-btn--primary">{{ $t("newGrid.create") }}</button>
    </template>
  </MfDialog>
</template>

<script setup lang="ts">
import { ref, watch } from "vue";
import type { Book } from "database";
import MfDialog from "./MfDialog.vue";
import { api } from "../../api";

const show = defineModel<boolean>("show", { required: true });
const props = defineProps<{
  /** Opened from a book page: the grid goes into that book, no picker. */
  inBook?: boolean;
}>();
const emit = defineEmits<{
  (event: "create", value: { rows: number; cols: number; title: string; bookId?: string }): void;
}>();

const presets = [
  { key: "small", cols: 8, rows: 6 },
  { key: "classic", cols: 10, rows: 10 },
  { key: "magazine", cols: 13, rows: 20 },
];
const rows = ref(10);
const cols = ref(10);
const title = ref("");
const bookId = ref("");
const books = ref<Book[]>([]);

watch(show, (open) => {
  if (!open || props.inBook) return;
  api.db.getBooks().then((bs) => (books.value = bs)).catch(() => (books.value = []));
});

function clamp(n: number) {
  return Math.min(50, Math.max(3, Math.round(Number(n) || 10)));
}

function create() {
  emit("create", {
    rows: clamp(rows.value),
    cols: clamp(cols.value),
    title: title.value,
    bookId: bookId.value || undefined,
  });
  title.value = "";
  show.value = false;
}
</script>

<style scoped>
.ng-form {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.ng-size {
  border: 0;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ng-size legend {
  padding: 0 0 8px;
}

.ng-presets {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.ng-dims {
  display: flex;
  gap: 12px;
  align-items: flex-end;
}

.ng-dims .mf-field {
  flex: 1;
}

.ng-dims .mf-label {
  font-size: 13.5px;
}

.ng-times {
  padding-bottom: 12px;
  color: var(--mf-ink-2);
}
</style>
