<template>
  <button v-if="api.mode === 'remote'" type="button" class="mf-icon-btn"
    :aria-label="$t('fonts.optionsFor', { family: font.family })" @click="open">
    <n-icon size="18">
      <CogIcon />
    </n-icon>
  </button>
  <MfDialog v-model:show="visible" :title="font.family">
    <div v-if="myGroups.length > 0" class="mf-field">
      <span class="mf-label">{{ $t("groups.share") }}</span>
      <n-select :value="sharedGroupId" :options="groupOptions" :loading="sharingLoading" clearable
        :placeholder="$t('groups.notShared')" @update:value="onShareChange" />
    </div>
    <p v-else class="mf-help">{{ $t("fonts.noGroups") }}</p>
    <template #footer>
      <button type="button" class="mf-btn" @click="visible = false">{{ $t("buttons.close") }}</button>
    </template>
  </MfDialog>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { CogOutline as CogIcon } from "@vicons/ionicons5";
import MfDialog from "./MfDialog.vue";
import { api } from "../../api";
import type { Font, GroupSummary } from "database";

const props = defineProps<{ font: Font }>();

const visible = ref(false);
const myGroups = ref<GroupSummary[]>([]);
const sharedGroupId = ref<number | null>(null);
const sharingLoading = ref(false);
const groupOptions = computed(() => myGroups.value.map((g) => ({ label: g.name, value: g.id })));

async function open() {
  if (api.mode === 'remote') {
    sharingLoading.value = true;
    try {
      const [groupsRes, sharingRes] = await Promise.all([
        api.remote.fetcher.get('/groups'),
        (api.remote.fetcher as any).get(`/font/${encodeURIComponent(props.font.family)}/sharing`),
      ]);
      myGroups.value = groupsRes.data;
      sharedGroupId.value = (sharingRes.data as any).group_id ?? null;
    } catch (e) {
      console.error(e);
    } finally {
      sharingLoading.value = false;
    }
  }
  visible.value = true;
}

async function onShareChange(groupId: number | null) {
  try {
    if (groupId === null) {
      await (api.remote as any).unshareFont(sharedGroupId.value ?? 0, props.font.family);
    } else {
      await (api.remote as any).shareFont(groupId, props.font.family);
    }
    sharedGroupId.value = groupId;
  } catch (e) {
    console.error(e);
  }
}
</script>

