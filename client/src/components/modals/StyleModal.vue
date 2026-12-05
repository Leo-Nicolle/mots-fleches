<template>
  <button v-if="mode === 'icon'" type="button" class="mf-icon-btn"
    :aria-label="$t('styleOptions.openFor', { name: style.name })" @click="visible = true">
    <n-icon size="18">
      <CogIcon />
    </n-icon>
  </button>
  <button v-else type="button" class="mf-btn" @click="visible = true">
    <n-icon size="16">
      <PencilIcon />
    </n-icon>
    {{ $t("styleOptions.rename") }}
  </button>
  <MfDialog v-model:show="visible" :title="$t('modals.style')">
    <div class="mf-field">
      <label class="mf-label" for="os-name">{{ $t("styleOptions.name") }}</label>
      <input id="os-name" v-model="style.name" class="mf-input" type="text" />
    </div>
    <p v-if="usage" class="mf-help">{{ $t("styleOptions.usage", { usage }) }}</p>
    <div v-if="api.mode === 'remote' && myGroups.length > 0" class="mf-field">
      <span class="mf-label">{{ $t("groups.share") }}</span>
      <n-select :value="sharedGroupIds" :options="groupOptions" :loading="sharingLoading" multiple
        :placeholder="$t('groups.notShared')" @update:value="onShareChange" />
    </div>
    <template #footer>
      <span class="mf-dialog-foot-note">{{ $t("gridOptions.autosaved") }}</span>
      <button type="button" class="mf-btn" @click="visible = false">{{ $t("buttons.close") }}</button>
    </template>
  </MfDialog>
</template>

<script setup lang="ts">
import { ref, watchEffect, defineModel, watch, toRaw, computed } from "vue";
import { CogOutline as CogIcon, PencilOutline as PencilIcon } from "@vicons/ionicons5";
import MfDialog from "./MfDialog.vue";
import { GridStyle, SolutionStyle } from "grid";
import { api } from "../../api";
import type { GroupSummary } from "database";
const style = defineModel<GridStyle | SolutionStyle>({ required: true });
withDefaults(defineProps<{
  /** Gear icon on a card, or a « Renommer » button. */
  mode?: "icon" | "text";
  /** Where the style is used ("4 grilles · 1 livre"). */
  usage?: string;
}>(), { mode: "icon" });
const visible = ref(false);
const myGroups = ref<GroupSummary[]>([]);
const sharedGroupIds = ref<number[]>([]);
const sharingLoading = ref(false);
const groupOptions = computed(() => myGroups.value.map((g) => ({ label: g.name, value: g.id })));

async function loadSharing() {
  if (api.mode !== 'remote') return;
  sharingLoading.value = true;
  try {
    const [groupsRes, sharingRes] = await Promise.all([
      api.remote.fetcher.get('/groups'),
      (api.remote.fetcher as any).get(`/style/${style.value.id}/sharing`),
    ]);
    myGroups.value = groupsRes.data;
    sharedGroupIds.value = (sharingRes.data as any).group_ids ?? [];
  } catch (e) {
    console.error(e);
  } finally {
    sharingLoading.value = false;
  }
}

async function onShareChange(newGroupIds: number[]) {
  try {
    const added = newGroupIds.filter((id) => !sharedGroupIds.value.includes(id));
    const removed = sharedGroupIds.value.filter((id) => !newGroupIds.includes(id));
    await Promise.all([
      ...added.map((id) => (api.remote as any).shareStyle(id, style.value.id)),
      ...removed.map((id) => (api.remote as any).unshareStyle(id, style.value.id)),
    ]);
    sharedGroupIds.value = newGroupIds;
  } catch (e) {
    console.error(e);
  }
}

watchEffect(() => {
  if (!visible.value) return;
  loadSharing();
});

watch(style, (n) => {
  api.saveStyle(toRaw(n));
}, { deep: true });
</script>

