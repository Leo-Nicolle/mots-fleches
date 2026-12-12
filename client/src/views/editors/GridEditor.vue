<template>
  <div id="Grid">
    <Editor v-if="grid && style" v-model="grid" :style="style"
      :collab-status="collab.status.value"
      :remote-users="collab.remoteUsers.value"
      @update="onGridUpdate"
      @focus-change="collab.setFocus"
    />
  </div>
</template>

<script setup lang="ts">
import Editor from "../../components/Editor.vue";
import { Grid, GridStyle } from "grid";
import { ref, onMounted, toRaw, watch } from "vue";
import { useRoute } from "vue-router";
import { api } from "../../api";
import { workerController } from '../../worker';
import { useCollab } from '../../js/useCollab';
import { trackEditingActivity } from '../../js/telemetry';
import { history } from '../../js/history';

const grid = ref<Grid>();
const style = ref<GridStyle>();
const route = useRoute();
const isCollab = ref(false);
const collab = useCollab(route.params.id as string, grid, () => {
  // someone else's edit is not a step of our history: undo never takes it back
  history.rebase();
  if (grid.value) workerController.analyze(toRaw(grid.value));
});

function onGridUpdate() {
  trackEditingActivity('grid');
  if (isCollab.value) {
    collab.syncUpdate();
  }
}

function fetch() {
  return api
    .getGrid(route.params.id as string)
    .then((g) => {
      // clue text must follow the arrows (split kept while the bottom clue is empty)
      g?.coherentDefinitions();
      grid.value = g!;
      return api.getStyle(route.params.style as string || 'default');
    })
    .then((opts) => {
      style.value = opts;
    })
    .then(() => {
      api.getGrids().then((gs) => {
        const ids = gs.map((g) => g.id)
          .filter((id) => id !== grid.value!.id);
        return api.getUserDefinitions(ids);
      })
        .then((definitions) => workerController.setUserDefinitions(definitions));
    })
    .catch((e) => {
      console.error("E", e);
    });
}

// Autosave only when not in collab mode
watch(() => grid, () => {
  if (!grid.value || isCollab.value) return;
  api.saveGrid(toRaw(grid.value));
}, { deep: true });

// In collab mode, metadata changes (resize/title/comment/style) must also reach
// the Yjs doc: cell edits are synced via onGridUpdate, but the meta map (rows,
// cols, etc.) would otherwise stay stale and clobber the grid on server close.
watch(
  () => {
    const g = grid.value;
    return g ? [g.rows, g.cols, g.title, g.comment, g.styleId] : null;
  },
  () => {
    if (!grid.value || !isCollab.value) return;
    collab.syncUpdate();
  }
);

onMounted(async () => {
  await fetch();

  // Start collab session when using the remote backend
  if (api.mode === 'remote') {
    try {
      await collab.connect();
      isCollab.value = true;
    } catch (e) {
      console.warn('Collab unavailable, falling back to autosave:', e);
    }
  }
});
</script>

<style>
#Grid {
  max-height: 100vh;
  overflow: hidden;
}
</style>
