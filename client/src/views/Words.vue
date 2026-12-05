<template>
  <Layout :breadcrumbs="[{ text: $t('nav.words') }]" :left-panel-width="0">
    <template #body>
      <main class="words-page">
        <div class="words-head">
          <div>
            <h1>{{ $t("nav.words") }}</h1>
            <p>{{ $t("words.subtitle") }}</p>
          </div>
          <div class="words-actions">
            <UploadModal :title="$t('wordList.importTitle')" :buttonText="$t('import.short')" @ok="onUpload" />
            <button type="button" class="mf-btn" @click="download">
              <n-icon size="17">
                <DownloadIcon />
              </n-icon>{{ $t('buttons.download') }}
            </button>
          </div>
        </div>

        <div class="words-tabs" role="tablist" :aria-label="$t('nav.words')">
          <button type="button" role="tab" :aria-selected="mode === 'words'" class="words-tab"
            @click="mode = 'words'">
            {{ $t('forms.myWords') }}
          </button>
          <button type="button" role="tab" :aria-selected="mode === 'bannedWords'" class="words-tab"
            @click="mode = 'bannedWords'">
            {{ $t('forms.bannedwords') }}
          </button>
        </div>

        <Words v-if="mode === 'words'" :version="version" />
        <BannedWords v-else-if="mode === 'bannedWords'" :version="version" />
      </main>
    </template>
  </Layout>
</template>

<script setup lang="ts">
import Layout from "../layouts/Main.vue";
import Words from "../components/forms/Words.vue";
import BannedWords from "../components/forms/BannedWords.vue";
import UploadModal from "../components/modals/UploadModal.vue";
import { api } from "../api";
import { ref } from "vue";
import { DownloadOutline as DownloadIcon } from "@vicons/ionicons5";
import { postEvent } from "../js/telemetry";
const mode = ref<'words' | 'bannedWords'>('words');
const version = ref(0);
function download() {
  postEvent("download-words");
  api.db.getWords().then((words) => {
    const a = document.createElement("a");
    const file = new Blob([JSON.stringify(words)], { type: "text/plain" });
    a.href = URL.createObjectURL(file);
    a.download = "words.json";
    a.click();
  });
}
function onUpload(filesContents: [string, string][]) {
  postEvent("upload-words");
  const words = filesContents
    .flatMap(([, json]) => JSON.parse(json) as string[])
    .map((word) => word.trim())
    .filter(Boolean);
  return api.db.pushWords(words)
    .then(() => version.value = version.value + 1);
}
</script>

<style scoped>
.words-page {
  width: 100%;
  max-width: 880px;
  margin: 0 auto;
  padding: 40px 32px 64px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.words-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
  flex-wrap: wrap;
}

.words-head h1 {
  margin: 0;
  font-size: 34px;
  font-weight: 800;
  letter-spacing: -.025em;
}

.words-head p {
  margin: 6px 0 0;
  font-size: 15px;
  color: var(--mf-ink-2);
}

.words-actions {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
}

.words-tabs {
  display: flex;
  gap: 4px;
  border-bottom: 1px solid var(--mf-line);
}

.words-tab {
  font: inherit;
  cursor: pointer;
  height: 44px;
  padding: 0 14px;
  border: 0;
  background: transparent;
  font-size: 15px;
  font-weight: 500;
  color: var(--mf-ink-2);
  display: flex;
  align-items: center;
  gap: 8px;
}

.words-tab[aria-selected="true"] {
  font-weight: 700;
  color: var(--mf-ink);
  box-shadow: inset 0 -3px 0 var(--mf-primary);
}
</style>
