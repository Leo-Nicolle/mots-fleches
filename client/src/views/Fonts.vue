<template>
  <Layout v-if="fonts" :breadcrumbs="[{ text: $t('nav.fonts') }]" :title="$t('nav.fonts')"
    :subtitle="displayedFonts.length ? $t('fonts.subtitle') : $t('fonts.subtitleEmpty')" :eltList="displayedFonts"
    :onDelete="onDelete" :labelOf="(f) => f.family"
    @select="(s) => (selected = s)" :has-delete-button="activeGroupId === null">
    <template #actions>
      <UploadModal v-if="activeGroupId === null && displayedFonts.length" :title="$t('titles.newFont')"
        :buttonText="$t('fonts.add')" :readAsDataURL="true" :single="true" @ok="onUpload" />
    </template>
    <template v-if="api.mode === 'remote' && myGroups.length > 0" #toolbar>
      <GroupFilter
        v-model="activeGroupId"
        :groups="myGroups"
        :resource-label="$t('nav.fonts')"
      />
    </template>
    <template #empty>
      <label v-if="activeGroupId === null" class="font-drop" :class="{ 'font-drop--over': dragging }"
        @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="onDrop">
        <span class="font-drop-aa" aria-hidden="true">Aa</span>
        <span class="font-drop-title">{{ $t("fonts.dropTitle") }}</span>
        <span class="font-drop-hint">{{ $t("fonts.dropHint") }}</span>
        <span class="mf-btn mf-btn--primary mf-btn--lg" aria-hidden="true">
          <n-icon size="18">
            <UploadIcon />
          </n-icon>{{ $t("fonts.choose") }}
        </span>
        <input class="font-drop-input" type="file" accept=".ttf,.otf,.woff,.woff2" :aria-label="$t('fonts.chooseLabel')"
          @change="onPick" />
      </label>
      <section v-else class="mf-empty">
        <h2>{{ $t("empty.title") }}</h2>
      </section>
    </template>
    <template #card-title="{ elt }">
      <FontLoader :value="elt" />
      <h2 class="font-body" :style="{ 'font-family': elt.family }">{{ elt.family }}</h2>
      <FontModal v-if="activeGroupId === null" :font="elt" />
    </template>
    <template #card-body="{ elt }">
      <span class="font-sample" :style="{ 'font-family': elt.family }">Aa Bb Éé</span>
    </template>
  </Layout>
</template>

<script setup lang="ts">
import Layout from "../layouts/GridLayout.vue";
import UploadModal from "../components/modals/UploadModal.vue";
import { CloudUploadOutline as UploadIcon } from "@vicons/ionicons5";
import FontLoader from "../components/fonts/FontLoader.vue";
import GroupFilter from "../components/GroupFilter.vue";
import FontModal from "../components/modals/FontModal.vue";

import { api } from "../api";
import { onMounted, ref, computed, watch } from "vue";
import { Font } from "database";
import type { GroupSummary } from "database";
import { loadFont } from "../components/fonts/load-font";
import { postEvent } from "../js/telemetry";

const fonts = ref<Font[]>([]);
const groupFonts = ref<Font[]>([]);
const myGroups = ref<GroupSummary[]>([]);
const activeGroupId = ref<number | null>(null);
const selected = ref<Font[]>([]);
const displayedFonts = computed(() => activeGroupId.value !== null ? groupFonts.value : fonts.value);
async function fetchMyGroups() {
  if (api.mode !== "remote") return;
  try {
    const { data } = await api.remote.fetcher.get("/groups");
    myGroups.value = data;
  } catch (e) {
    console.error(e);
  }
}

async function fetchGroupFonts(groupId: number) {
  try {
    const raw = await (api.remote as any).getGroupFonts(groupId);
    groupFonts.value = raw;
    await Promise.all(groupFonts.value.map((font) => loadFont(font)));
  } catch (e) {
    console.error(e);
  }
}

watch(activeGroupId, (id) => {
  if (id !== null) fetchGroupFonts(id);
  else groupFonts.value = [];
});

onMounted(async () => {
  await fetchMyGroups();
  getFonts();
});
function getFonts() {
  return api.db.getFonts().then((fs) => {
    fonts.value = fs
      .sort((a, b) => a.updated - b.updated)
      .map((f) => ({ ...f, name: f.name ? f.name : "unamed" }));
    return Promise.all(fonts.value.map((font) => loadFont(font)));
  });
}
function onUpload(filesContents: [string, string][]) {
  postEvent("create-font");
  return Promise.all(
    filesContents.map(([filename, dataURL]) => {
      const family = filename
        .replace(/\..*/, "")
        .replace(/[^\w]/gi, "")
        .replace(/[0-9]+/gi, "");
      return api.db.pushFont({
        family,
        updated: Date.now(),
        content: dataURL,
      });
    })
  ).then(() => getFonts());
}
const dragging = ref(false);
function readFonts(files: File[]) {
  const file = files[0];
  if (!file) return;
  const fr = new FileReader();
  fr.onloadend = () => onUpload([[file.name, fr.result as string]]);
  fr.readAsDataURL(file);
}
function onPick(evt: Event) {
  const input = evt.target as HTMLInputElement;
  readFonts(Array.from(input.files ?? []));
  input.value = "";
}
function onDrop(evt: DragEvent) {
  dragging.value = false;
  readFonts(Array.from(evt.dataTransfer?.files ?? []));
}
function onDelete() {
  return Promise.all(
    selected.value.map((font) => api.db.deleteFont(font.family))
  ).then(() => getFonts());
}
</script>

<style scoped>
.font-sample {
  font-size: 48px;
  color: var(--mf-ink);
}

.font-drop {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  padding: 56px 24px;
  border-radius: 16px;
  border: 2px dashed var(--mf-line-strong);
  background: var(--mf-surface);
  text-align: center;
  cursor: pointer;
}

.font-drop--over,
.font-drop:focus-within {
  border-color: var(--mf-primary);
}

.font-drop-aa {
  width: 56px;
  height: 56px;
  border-radius: 14px;
  background: var(--mf-paper);
  border: 1px solid var(--mf-line);
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: 'Roboto', Arial, sans-serif;
  font-size: 26px;
  font-weight: 500;
}

.font-drop-title {
  font-size: 20px;
  font-weight: 700;
}

.font-drop-hint {
  font-size: 15px;
  color: var(--mf-ink-2);
  max-width: 460px;
  line-height: 1.5;
}

.font-drop-input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
}
</style>
