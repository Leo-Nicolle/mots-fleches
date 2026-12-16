<template>
  <MfDialog v-model:show="show" :title="$t('import.title')">
    <div class="mf-tabs" role="tablist">
      <button v-for="tb in tabs" :id="`imp-tab-${tb}`" :key="tb" type="button" role="tab" class="mf-tab"
        :aria-selected="tab === tb" :aria-controls="`imp-panel-${tb}`" @click="tab = tb">
        {{ $t(`import.tabs.${tb}`) }}
      </button>
    </div>

    <div v-if="tab === 'files'" id="imp-panel-files" role="tabpanel" aria-labelledby="imp-tab-files" class="imp-panel">
      <label class="imp-drop" :class="{ 'imp-drop--over': dragging }" @dragover.prevent="dragging = true"
        @dragleave="dragging = false" @drop.prevent="onDrop">
        <span class="imp-drop-icon" aria-hidden="true">
          <n-icon size="24">
            <UploadIcon />
          </n-icon>
        </span>
        <span class="imp-drop-title">{{ $t("import.dropTitle") }}</span>
        <span class="imp-drop-hint">
          {{ $t("import.or") }} <span class="imp-browse">{{ $t("import.browse") }}</span>{{ $t("import.multiple") }}
        </span>
        <input class="imp-file" type="file" accept=".json,application/json,text/plain" multiple
          :aria-label="$t('import.chooseFiles')" @change="onPick" />
      </label>
      <ul v-if="files.size" class="imp-files">
        <li v-for="[name, f] in files" :key="name">
          <span class="mf-mono">{{ name }}</span>
          <span :class="['imp-file-status', f.error ? 'imp-file-status--error' : '']">
            {{ f.error ? $t("import.invalid") : $t("import.gridCount", { n: f.grids.length }, f.grids.length) }}
          </span>
          <button type="button" class="imp-remove" :aria-label="$t('import.remove', { name })" @click="removeFile(name)">
            <n-icon size="16">
              <CloseIcon />
            </n-icon>
          </button>
        </li>
      </ul>
      <p class="mf-help">{{ $t("import.filesHint") }}</p>
    </div>

    <div v-else id="imp-panel-json" role="tabpanel" aria-labelledby="imp-tab-json" class="imp-panel">
      <div class="mf-field">
        <label class="mf-label" for="imp-json">{{ $t("import.jsonLabel") }}</label>
        <textarea id="imp-json" v-model="jsonText" class="mf-textarea mf-mono imp-json" rows="9" spellcheck="false"
          :placeholder="$t('forms.jsonPlaceholder')"></textarea>
      </div>
      <div v-if="jsonText.trim()" role="status" :class="['imp-status', parsedJson.error ? 'imp-status--error' : '']">
        <n-icon size="16" aria-hidden="true">
          <component :is="parsedJson.error ? AlertIcon : CheckIcon" />
        </n-icon>
        <span v-if="parsedJson.error">{{ $t("errors.invalidJson") }}</span>
        <span v-else>{{ jsonSummary }}</span>
      </div>
    </div>

    <p v-if="error" class="imp-error" role="alert">{{ error }}</p>

    <template #footer>
      <button type="button" class="mf-btn" @click="show = false">{{ $t("buttons.cancel") }}</button>
      <button type="button" class="mf-btn mf-btn--primary" :disabled="!toImport.length || loading" @click="onImport">
        {{ tab === "json" && toImport.length === 1 ? $t("import.importOne") : $t("import.import") }}
      </button>
    </template>
  </MfDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import {
  CloudUploadOutline as UploadIcon,
  CloseOutline as CloseIcon,
  CheckmarkCircleOutline as CheckIcon,
  AlertCircleOutline as AlertIcon,
} from "@vicons/ionicons5";
import type { GridState } from "grid";
import MfDialog from "./MfDialog.vue";

/**
 * One dialog with two tabs: grid files made by « Télécharger », or pasted JSON.
 * The content is checked before the import button is enabled.
 */
const show = defineModel<boolean>("show", { required: true });
const emit = defineEmits<{
  (event: "import", grids: GridState[]): void;
}>();
const props = defineProps<{
  /** Push the grids somewhere; resolves when done. */
  onImport: (grids: GridState[]) => Promise<unknown>;
}>();
const { t } = useI18n();
const tabs = ["files", "json"] as const;
const tab = ref<(typeof tabs)[number]>("files");
const dragging = ref(false);
const files = ref(new Map<string, { grids: GridState[]; error: boolean }>());
const jsonText = ref("");
const error = ref("");
const loading = ref(false);

/** Grids found in a JSON text: one grid object or a list of them. */
function parseGrids(text: string): { grids: GridState[]; error: boolean } {
  try {
    const parsed = JSON.parse(text);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    const ok = list.length > 0 && list.every((g) =>
      g && typeof g === "object" && Array.isArray(g.cells) && Number(g.rows) > 0 && Number(g.cols) > 0);
    return ok ? { grids: list, error: false } : { grids: [], error: true };
  } catch {
    return { grids: [], error: true };
  }
}

const parsedJson = computed(() => parseGrids(jsonText.value));
const jsonSummary = computed(() => {
  const gs = parsedJson.value.grids;
  if (gs.length === 1) {
    const g = gs[0];
    return t("import.validOne", { size: `${g.cols} × ${g.rows}`, title: g.title || t("buttons.newGrid") });
  }
  return t("import.validMany", { n: gs.length });
});
const toImport = computed<GridState[]>(() =>
  tab.value === "files"
    ? [...files.value.values()].flatMap((f) => f.grids)
    : parsedJson.value.grids
);

function readFile(file: File) {
  file.text().then((text) => {
    files.value.set(file.name, parseGrids(text));
  });
}
function onPick(evt: Event) {
  const input = evt.target as HTMLInputElement;
  Array.from(input.files ?? []).forEach(readFile);
  input.value = "";
}
function onDrop(evt: DragEvent) {
  dragging.value = false;
  Array.from(evt.dataTransfer?.files ?? []).forEach(readFile);
}
function removeFile(name: string) {
  files.value.delete(name);
}

function reset() {
  files.value.clear();
  jsonText.value = "";
  error.value = "";
  tab.value = "files";
}
watch(show, (open) => {
  if (!open) reset();
});

function onImport() {
  if (!toImport.value.length) return;
  loading.value = true;
  error.value = "";
  props
    .onImport(toImport.value)
    .then(() => {
      emit("import", toImport.value);
      show.value = false;
    })
    .catch(() => {
      error.value = t("errors.importFailed");
    })
    .finally(() => {
      loading.value = false;
    });
}
</script>

<style scoped>
.imp-panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.imp-drop {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 40px 20px;
  border-radius: 14px;
  border: 2px dashed var(--mf-line-strong);
  background: var(--mf-paper);
  text-align: center;
  cursor: pointer;
}

.imp-drop--over,
.imp-drop:focus-within {
  border-color: var(--mf-primary);
}

.imp-drop-icon {
  width: 48px;
  height: 48px;
  border-radius: 12px;
  background: var(--mf-surface);
  border: 1px solid var(--mf-line);
  color: var(--mf-primary);
  display: flex;
  align-items: center;
  justify-content: center;
}

.imp-drop-title {
  font-size: 17px;
  font-weight: 700;
}

.imp-drop-hint {
  font-size: 14px;
  color: var(--mf-ink-2);
}

.imp-browse {
  color: var(--mf-primary);
  font-weight: 600;
  text-decoration: underline;
}

.imp-file {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
}

.imp-files {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.imp-files li {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 6px 6px 12px;
  border: 1px solid var(--mf-line);
  border-radius: 9px;
  font-size: 13.5px;
}

.imp-files .mf-mono {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.imp-file-status {
  color: var(--mf-ok);
  font-weight: 600;
}

.imp-file-status--error {
  color: var(--mf-error);
}

.imp-remove {
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--mf-ink-2);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.imp-json {
  font-size: 13px;
}

.imp-status {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 9px;
  font-size: 14px;
  font-weight: 600;
  background: var(--mf-ok-soft);
  color: var(--mf-on-ok);
}

.imp-status--error {
  background: var(--mf-error-soft);
  color: var(--mf-error);
}

.imp-error {
  margin: 0;
  color: var(--mf-error);
  font-size: 14px;
}
</style>
