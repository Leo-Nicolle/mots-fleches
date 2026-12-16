<template>
  <button type="button" class="mf-btn" @click="showModal = true">
    <n-icon size="17">
      <UploadIcon />
    </n-icon>
    {{ buttonText }}
  </button>
  <MfDialog v-model:show="showModal" :title="title">
    <label class="up-drop" :class="{ 'up-drop--over': dragging }" @dragover.prevent="dragging = true"
      @dragleave="dragging = false" @drop.prevent="onDrop">
      <span class="up-drop-icon" aria-hidden="true">
        <n-icon size="24">
          <UploadIcon />
        </n-icon>
      </span>
      <span class="up-drop-title">{{ $t("import.dropAny") }}</span>
      <span class="up-drop-hint">{{ $t("import.or") }} <span class="up-browse">{{ $t("import.browse") }}</span></span>
      <input ref="fileinput" class="up-file" type="file" :multiple="!single" :aria-label="title" @change="onChange" />
    </label>
    <ul v-if="filesNames.length" class="up-files">
      <li v-for="f in filesNames" :key="f">
        <span class="mf-mono">{{ f }}</span>
        <button type="button" class="up-remove" :aria-label="$t('import.remove', { name: f })" @click="deleteFile(f)">
          <n-icon size="16">
            <CloseIcon />
          </n-icon>
        </button>
      </li>
    </ul>
    <template #footer>
      <button type="button" class="mf-btn" @click="onCancel">{{ $t("buttons.cancel") }}</button>
      <button type="button" class="mf-btn mf-btn--primary" :disabled="!filesNames.length" @click="onOK">
        {{ $t("import.import") }}
      </button>
    </template>
  </MfDialog>
</template>

<script lang="ts" setup >
import { computed, ref } from "vue";
import { CloudUploadOutline as UploadIcon, CloseOutline as CloseIcon } from "@vicons/ionicons5";
import MfDialog from "./MfDialog.vue";
const files = ref(new Map<string, string>());
const showModal = ref(false);
const fileinput = ref<HTMLInputElement>();
const props = defineProps<{
  title: string;
  readAsDataURL?: boolean;
  single?: boolean;
  buttonText: string;
}>();
const emit = defineEmits<{
  (event: "ok", value: [string, string][]): void;
  (event: "cancel"): void;
}>();
const filesNames = computed(() => {
  return [...files.value.keys()];
});
const dragging = ref(false);
function onChange(evt: Event) {
  const input = evt.target as HTMLInputElement;
  Array.from(input.files ?? []).forEach(readFile);
  input.value = "";
}
function onDrop(ev: DragEvent) {
  dragging.value = false;
  Array.from(ev.dataTransfer?.files ?? []).forEach(readFile);
}

function deleteFile(filename: string) {
  files.value.delete(filename);
}
function readFile(file: File) {
  const fr = new FileReader();
  if (props.readAsDataURL) {
    fr.readAsDataURL(file);
  } else {
    fr.readAsText(file);
  }
  fr.onloadend = function () {
    if (props.single) {
      files.value.clear();
    }
    files.value.set(file.name, fr.result as string);
  };
}

function onOK() {
  showModal.value = false;
  emit("ok", [...files.value.entries()]);
  files.value.clear();
}
function onCancel() {
  showModal.value = false;
  emit("cancel");
  files.value.clear();
}
</script>

<style scoped>
.up-drop {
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

.up-drop--over,
.up-drop:focus-within {
  border-color: var(--mf-primary);
}

.up-drop-icon {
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

.up-drop-title {
  font-size: 17px;
  font-weight: 700;
}

.up-drop-hint {
  font-size: 14px;
  color: var(--mf-ink-2);
}

.up-browse {
  color: var(--mf-primary);
  font-weight: 600;
  text-decoration: underline;
}

.up-file {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
}

.up-files {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.up-files li {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 6px 6px 12px;
  border: 1px solid var(--mf-line);
  border-radius: 9px;
  font-size: 13.5px;
}

.up-files .mf-mono {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.up-remove {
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
</style>
