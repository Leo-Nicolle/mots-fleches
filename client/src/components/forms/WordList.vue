<template>
  <form class="wl-add" @submit.prevent="add">
    <label class="wl-add-label" :for="inputId">{{ addLabel }}</label>
    <div class="wl-add-row">
      <input :id="inputId" v-model="draft" class="wl-add-input" type="text" autocomplete="off" :placeholder="placeholder"
        :list="suggestions?.length ? `${inputId}-list` : undefined" />
      <datalist v-if="suggestions?.length" :id="`${inputId}-list`">
        <option v-for="s in suggestions" :key="s" :value="s"></option>
      </datalist>
      <button type="submit" class="mf-btn mf-btn--primary wl-add-btn" :disabled="!draft.trim()">
        <n-icon size="18">
          <AddIcon />
        </n-icon>
        {{ addButton }}
      </button>
    </div>
    <span class="mf-help">{{ hint }}</span>
  </form>

  <section class="wl-list" :aria-label="listLabel">
    <div class="wl-tools">
      <label class="wl-search">
        <n-icon size="16" aria-hidden="true">
          <SearchIcon />
        </n-icon>
        <input v-model="query" type="search" :placeholder="searchLabel" :aria-label="searchLabel" />
      </label>
      <div class="wl-lengths" role="group" :aria-label="$t('wordList.length')">
        <button v-for="l in lengthFilters" :key="l" type="button" class="wl-length" :aria-pressed="length === l"
          @click="length = l">
          {{ l === 0 ? $t("wordList.allLengths") : l === 9 ? $t("wordList.long") : l }}
        </button>
      </div>
      <span class="mf-help">{{ $t("wordList.sorted", { n: shown.length }, shown.length) }}</span>
    </div>
    <p v-if="!words.length" class="wl-empty">{{ emptyText }}</p>
    <p v-else-if="!shown.length" class="wl-empty">{{ $t("wordList.noMatch") }}</p>
    <ul v-else>
      <li v-for="w in shown" :key="w">
        <span class="wl-word">{{ w.toUpperCase() }}</span>
        <span class="wl-len">{{ $t("wordList.letters", { n: lettersOf(w) }, lettersOf(w)) }}</span>
        <button type="button" class="wl-remove" :aria-label="removeLabel(w)" :title="removeLabel(w)" @click="emit('remove', w)">
          <n-icon size="18">
            <CloseIcon />
          </n-icon>
        </button>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { AddOutline as AddIcon, SearchOutline as SearchIcon, CloseOutline as CloseIcon } from "@vicons/ionicons5";

/**
 * Add box + searchable list of words, shared by « Mes mots » and the banned words.
 */
const props = defineProps<{
  words: string[];
  addLabel: string;
  addButton: string;
  placeholder: string;
  hint: string;
  listLabel: string;
  searchLabel: string;
  emptyText: string;
  removeLabel: (word: string) => string;
  /** Completions for the add box */
  suggestions?: string[];
}>();
const emit = defineEmits<{
  (event: "add", word: string): void;
  (event: "remove", word: string): void;
}>();
const draft = defineModel<string>("draft", { default: "" });
const inputId = `wl-${Math.random().toString(36).slice(2, 8)}`;
const query = ref("");
/** 0 = every length, 9 = 9 letters and more */
const lengthFilters = [0, 2, 3, 4, 5, 6, 7, 8, 9];
const length = ref(0);

function lettersOf(w: string) {
  return w.replace(/[^\p{L}]/gu, "").length;
}
function fold(s: string) {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}
const shown = computed(() => {
  const q = fold(query.value.trim());
  return props.words.filter((w) => {
    const n = lettersOf(w);
    if (length.value && (length.value === 9 ? n < 9 : n !== length.value)) return false;
    return !q || fold(w).includes(q);
  });
});

function add() {
  const w = draft.value.trim();
  if (!w) return;
  emit("add", w);
  draft.value = "";
}
</script>

<style scoped>
.wl-add {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 20px;
  border-radius: 14px;
  background: var(--mf-surface);
  border: 1px solid var(--mf-line);
}

.wl-add-label {
  font-size: 15px;
  font-weight: 700;
}

.wl-add-row {
  display: flex;
  gap: 10px;
}

.wl-add-input {
  flex: 1;
  min-width: 0;
  height: 48px;
  padding: 0 14px;
  border-radius: 10px;
  border: 2px solid var(--mf-primary);
  font-family: var(--mf-font-mono);
  font-size: 17px;
  letter-spacing: .04em;
  color: var(--mf-ink);
  box-sizing: border-box;
  text-transform: uppercase;
}

.wl-add-input::placeholder {
  text-transform: none;
  letter-spacing: 0;
}

.wl-add-btn {
  height: 48px;
  padding: 0 20px;
  font-size: 15px;
}

.wl-list {
  border-radius: 14px;
  background: var(--mf-surface);
  border: 1px solid var(--mf-line);
  overflow: hidden;
}

.wl-tools {
  display: flex;
  gap: 10px;
  align-items: center;
  padding: 12px 16px;
  flex-wrap: wrap;
}

.wl-search {
  flex: 1;
  min-width: 220px;
  height: 38px;
  border-radius: 9px;
  border: 1px solid var(--mf-line-strong);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  color: var(--mf-ink-2);
  box-sizing: border-box;
}

.wl-search:focus-within {
  outline: 2px solid var(--mf-primary);
  outline-offset: -1px;
}

.wl-search input {
  flex: 1;
  border: 0;
  font: inherit;
  font-size: 14px;
  background: transparent;
  color: var(--mf-ink);
  outline: none;
}

.wl-lengths {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}

.wl-length {
  font: inherit;
  cursor: pointer;
  height: 30px;
  min-width: 30px;
  padding: 0 10px;
  border-radius: 15px;
  background: var(--mf-surface);
  border: 1px solid var(--mf-line-strong);
  color: var(--mf-ink);
  font-size: 13px;
  font-family: var(--mf-font-mono);
}

.wl-length:first-child {
  font-family: var(--mf-font-ui);
}

.wl-length[aria-pressed="true"] {
  background: var(--mf-primary-soft);
  border-color: var(--mf-primary);
  color: var(--mf-primary);
  font-weight: 600;
}

.wl-list ul {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 60vh;
  overflow-y: auto;
}

.wl-list li {
  display: grid;
  grid-template-columns: 1fr 100px 40px;
  align-items: center;
  gap: 12px;
  height: 48px;
  padding: 0 16px;
  border-top: 1px solid var(--mf-line);
}

.wl-word {
  font-family: var(--mf-font-mono);
  font-size: 15px;
  font-weight: 600;
  letter-spacing: .04em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wl-len {
  font-family: var(--mf-font-mono);
  font-size: 13px;
  color: var(--mf-ink-2);
}

.wl-remove {
  width: 34px;
  height: 34px;
  border-radius: 8px;
  border: 0;
  background: transparent;
  color: var(--mf-ink-2);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.wl-remove:hover {
  background: var(--mf-error-soft);
  color: var(--mf-error);
}

.wl-empty {
  margin: 0;
  padding: 24px 16px;
  border-top: 1px solid var(--mf-line);
  font-size: 14px;
  color: var(--mf-ink-2);
  text-align: center;
}
</style>
