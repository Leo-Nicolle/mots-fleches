<template>
  <button type="button" :class="dark ? 'mf-hbtn mf-hbtn--icon' : 'mf-icon-btn'"
    :aria-label="$t('gridOptions.openFor', { title: grid.title || $t('buttons.newGrid') })"
    :title="$t('tooltips.gridSettings')" @click="visible = true">
    <n-icon size="18">
      <CogIcon />
    </n-icon>
  </button>
  <MfDialog v-model:show="visible" :title="$t('gridOptions.title')">
    <div class="mf-field">
      <label class="mf-label" for="og-title">{{ $t("forms.title") }}</label>
      <input id="og-title" v-model="grid.title" class="mf-input" type="text" :placeholder="$t('buttons.newGrid')" />
    </div>
    <div class="mf-field">
      <label class="mf-label" for="og-comment">{{ $t("forms.comment") }}</label>
      <textarea id="og-comment" v-model="grid.comment" class="mf-textarea" rows="3"
        :placeholder="$t('gridOptions.commentPlaceholder')"></textarea>
    </div>
    <div class="og-dims">
      <div class="mf-field">
        <label class="mf-label" for="og-rows">{{ $t("forms.rows") }}</label>
        <input id="og-rows" class="mf-input" type="number" min="1" max="50" :value="grid.rows"
          @change="(e) => resize(toSize(e, grid.rows), grid.cols)" />
      </div>
      <span class="og-times" aria-hidden="true">×</span>
      <div class="mf-field">
        <label class="mf-label" for="og-cols">{{ $t("forms.cols") }}</label>
        <input id="og-cols" class="mf-input" type="number" min="1" max="50" :value="grid.cols"
          @change="(e) => resize(grid.rows, toSize(e, grid.cols))" />
      </div>
    </div>
    <div v-if="api.mode === 'remote' && myGroups.length > 0" class="mf-field">
      <label class="mf-label" for="og-group">{{ $t("groups.share") }}</label>
      <select id="og-group" class="mf-select" :value="sharedGroupId ?? ''" :disabled="sharingLoading"
        @change="(e) => onShareChange((e.target as HTMLSelectElement).value ? Number((e.target as HTMLSelectElement).value) : null)">
        <option value="">{{ $t("groups.notShared") }}</option>
        <option v-for="g in groupOptions" :key="g.value" :value="g.value">{{ g.label }}</option>
      </select>
    </div>
    <section class="og-regen">
      <div class="og-regen-text">
        <span class="og-regen-title">{{ $t("gridOptions.regenTitle") }}</span>
        <span class="mf-help">{{ $t("gridOptions.regenDesc") }}</span>
      </div>
      <button type="button" class="mf-btn mf-btn--danger" @click="randomConfirmVisible = true; generating = false;">
        {{ $t("gridOptions.regen") }}
      </button>
    </section>
    <template #footer>
      <span class="mf-dialog-foot-note"><span class="og-dot" aria-hidden="true"></span>{{ $t("gridOptions.autosaved") }}</span>
      <button type="button" class="mf-btn" @click="visible = false">{{ $t("buttons.close") }}</button>
    </template>
  </MfDialog>
  <MfDialog v-model:show="randomConfirmVisible" :title="$t('gridOptions.regenConfirm')" :width="480">
    <p class="mf-help">{{ $t("gridOptions.regenDesc") }}</p>
    <template #footer>
      <button type="button" class="mf-btn" :disabled="generating" @click="randomConfirmVisible = false">
        {{ $t("buttons.cancel") }}
      </button>
      <button type="button" class="mf-btn mf-btn--primary og-danger" :disabled="generating" @click="onRandomize()">
        {{ $t("gridOptions.regen") }}
      </button>
    </template>
  </MfDialog>
</template>

<script setup lang="ts">
import { nextTick, onMounted, ref, watchEffect, defineModel, watch, toRaw, computed } from "vue";
import { CogOutline as CogIcon } from "@vicons/ionicons5";
import MfDialog from "./MfDialog.vue";
import { Grid } from "grid";
import generate, { generateExtension } from "../../js/maze-generator";
import { api } from "../../api";
import { workerController } from "../../worker";
import { history } from "../../js/history";
import type { GroupSummary } from "database";
const grid = defineModel<Grid>('grid', { required: true });
defineProps<{
  /** The trigger sits in a dark header. */
  dark?: boolean;
}>();
function toSize(e: Event, fallback: number) {
  const n = Math.round(Number((e.target as HTMLInputElement).value));
  return n >= 1 && n <= 50 ? n : fallback;
}
const opts = ref<{ label: string; value: string; }[]>([]);
const randomConfirmVisible = ref(false);
const visible = ref(false);
const generating = ref(false);
const myGroups = ref<GroupSummary[]>([]);
const sharedGroupId = ref<number | null>(null);
const sharingLoading = ref(false);
const groupOptions = computed(() => myGroups.value.map((g) => ({ label: g.name, value: g.id })));
const emit = defineEmits<{
  /**
   * Modal open
   */
  (event: "open"): void;
}>();
function onRandomize() {
  generating.value = true;
  nextTick()
    .then(() => workerController.getDistribution())
    .then((distribution) => {
      generate({ grid: grid.value, distribution });
      history.commit("regenerate");
      randomConfirmVisible.value = false;
      generating.value = false;
    });
}
async function loadSharing() {
  if (api.mode !== 'remote') return;
  sharingLoading.value = true;
  try {
    const [groupsRes, sharingRes] = await Promise.all([
      api.remote.fetcher.get('/groups'),
      (api.remote.fetcher as any).get(`/grid/${grid.value.id}/sharing`),
    ]);
    myGroups.value = groupsRes.data;
    sharedGroupId.value = (sharingRes.data as any).group_id ?? null;
  } catch (e) {
    console.error(e);
  } finally {
    sharingLoading.value = false;
  }
}

async function onShareChange(groupId: number | null) {
  try {
    if (groupId === null) {
      await (api.remote as any).unshareGrid(sharedGroupId.value ?? 0, grid.value.id);
    } else {
      await (api.remote as any).shareGrid(groupId, grid.value.id);
    }
    sharedGroupId.value = groupId;
  } catch (e) {
    console.error(e);
  }
}

watchEffect(() => {
  if (!visible.value) return;
  emit("open");
  loadSharing();
});
onMounted(() => {
  api.db
    .getStyles()
    .then((res) => {
      opts.value = res.map((opt) => {
        return { label: opt.name, value: opt.id };
      });
    })
    .catch((err) => {
      console.error(err);
    });
});

function resize(rows: number, cols: number) {
  nextTick(() => {
    const g = toRaw(grid.value);
    const oldRows = g.cells.length;
    const oldCols = g.cells[0]?.length || 0;
    const isEmpty = g.cells.every((row) => row.every((c) => !c.text));
    g.resize(rows, cols);
    if (isEmpty) g.clear();
    grid.value = g;
    if (isEmpty) {
      workerController.getDistribution().then((distribution) => {
        generate({ grid: g, distribution });
        grid.value = g;
        history.commit("resize");
        api.saveGrid(g);
      });
      return;
    }
    if (rows > oldRows || cols > oldCols) {
      workerController.getDistribution().then((distribution) => {
        generateExtension({ grid: g, distribution, oldRows, oldCols });
        grid.value = g;
        history.commit("resize");
        api.saveGrid(g);
      });
      return;
    }
    history.commit("resize");
    api.saveGrid(g);
  });
}

watch(grid, (n, o) => {
  if (!n) return;
  nextTick(() => {
    api.saveGrid(toRaw(grid.value));
  });
}, { deep: true });
</script>

<style scoped>
.og-dims {
  display: flex;
  gap: 12px;
  align-items: flex-end;
}

.og-dims .mf-field {
  flex: 1;
}

.og-times {
  padding-bottom: 12px;
  color: var(--mf-ink-2);
}

.og-regen {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 16px;
  border-radius: 12px;
  background: var(--mf-paper);
  border: 1px solid var(--mf-line);
}

.og-regen-text {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.og-regen-title {
  font-size: 14.5px;
  font-weight: 700;
}

.og-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--mf-ok);
}

.og-danger,
.og-danger:hover {
  background: var(--mf-error);
  border-color: var(--mf-error);
}
</style>
