<template>
  <WordList v-model:draft="value" :words="words" :add-label="$t('wordList.banWord')" :add-button="$t('wordList.ban')"
    :placeholder="$t('wordList.example')" :hint="$t('wordList.banHint')" :list-label="$t('forms.bannedwords')"
    :search-label="$t('wordList.searchBanned')" :empty-text="$t('wordList.emptyBanned')" :suggestions="options"
    :remove-label="(w) => $t('wordList.unban', { word: w.toUpperCase() })" @add="ban" @remove="unban" />
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import WordList from "./WordList.vue";
import throttle from "lodash.throttle";
import { api } from "../../api";
import { workerController } from "../../worker";
import { postEvent } from "../../js/telemetry";
/**
 * Component to add and delete words
 * Also has a list of all the words
 */
const value = ref<string>("");
const words = ref<string[]>([]);
const options = ref<string[]>([]);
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

watch(() => value.value, () => {
  throttledSearch();
});
workerController.on("searchword-result", (data) => {
  // busy.value = false;
  options.value = (data as unknown as string[]).slice(0, 30);
});

function refreshWords() {
  // busy.value = true;
  if (value.value.length < 2) return;
  workerController.searchWord(value.value);
}
const throttledSearch = throttle(refreshWords, 50);

function getWords() {
  api.db.getBannedWords().then((ws) => {
    words.value = ws.sort((a, b) => a.localeCompare(b));
  });
}
function ban(word: string) {
  postEvent('ban-word');
  api.db.pushBannedWord(word).then(() => {
    getWords();
  });
}
function unban(word: string) {
  postEvent('unban-word');
  api.db.deleteBannedWord(word).then(() => {
    getWords();
  });
}

</script>
