<template>
  <WordList :words="words" :add-label="$t('wordList.addWord')" :add-button="$t('wordList.add')"
    :placeholder="$t('wordList.example')" :hint="$t('wordList.hint')" :list-label="$t('forms.myWords')"
    :search-label="$t('wordList.search')" :empty-text="$t('wordList.empty')"
    :remove-label="(w) => $t('wordList.remove', { word: w.toUpperCase() })" @add="addWord" @remove="deleteWord" />
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import WordList from "./WordList.vue";
import { api } from "../../api";
import { postEvent } from "../../js/telemetry";
/**
 * Component to add and delete words
 * Also has a list of all the words
 */
const words = ref<string[]>([]);
const props = defineProps<{
  version?: number;
}>();
onMounted(() => {
  getWords();
});
watch(
  () => props.version,
  () => {
    getWords();
  }
);
function getWords() {
  api.db.getWords().then((ws) => {
    words.value = ws.sort((a, b) => a.localeCompare(b));
  });
}
function addWord(word: string) {
  postEvent('create-word');
  api.db.pushWord(word).then(() => {
    getWords();
  });
}
function deleteWord(word: string) {
  postEvent('delete-word');
  api.db.deleteWord(word).then(() => {
    getWords();
  });
}
</script>
