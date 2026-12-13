<template>
  <!-- Solutions : cherchées par le solveur dès l'affichage ; appliquer = la correction seule -->
  <section class="step-section" :aria-label="$t('fill.waysOut')" aria-live="polite">
    <h3>{{ $t("fill.waysOut") }}</h3>

    <p v-if="!ready" class="step-note unblock-status">
      <span class="mf-spinner" aria-hidden="true"></span>{{ $t("fill.unblock.dictionaryBusy") }}
    </p>

    <div v-else-if="search.running.value" class="unblock-status" role="status">
      <span class="mf-spinner" aria-hidden="true"></span>
      <span class="step-note">{{ $t("fill.unblock.searching", { s: seconds }) }}</span>
      <button type="button" class="link-btn" @click="search.cancel()">{{ $t("fill.unblock.cancel") }}</button>
    </div>

    <template v-else>
      <p v-if="proposals.length" class="step-note">{{ $t("fill.unblock.hint") }}</p>
      <p v-else-if="search.state.value === 'done'" class="step-note">{{ $t("fill.unblock.none") }}</p>
      <p v-else-if="search.state.value === 'cancelled'" class="step-note">{{ $t("fill.unblock.cancelled") }}</p>
      <p v-else-if="search.state.value === 'error'" class="step-note option-error">
        {{ $t("fill.unblock.error", { error: search.error.value }) }}
      </p>
      <p v-else class="step-note">{{ $t("fill.unblock.changed") }}</p>

      <div class="option-list">
        <button v-for="(p, i) in shownProposals" :key="i" type="button" class="option"
          :disabled="busy" v-on="hoverOn(p.view.mentions)" @click="applyProposal(p.solution, p.title)">
          <span class="option-title">{{ p.title }}</span>
          <span class="option-desc">{{ msg(p.view.description) }}</span>
          <span v-if="p.view.warning" class="option-desc unblock-warning">{{ msg(p.view.warning) }}</span>
        </button>
        <button v-if="proposals.length > shownProposals.length" type="button" class="link-btn"
          @click="showAll = true">{{ $t("fill.seeMore", { n: proposals.length - shownProposals.length }) }}</button>

        <!-- The caller's own ways out (add a word, fix by hand…). -->
        <slot :has-proposals="proposals.length > 0" :busy="busy"></slot>

        <button v-if="!proposals.length" type="button" class="link-btn" :disabled="busy" @click="findUnblocks">
          {{ $t("fill.unblock.retry") }}
        </button>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, toRaw, watch } from "vue";
import type { UnblockSolution } from "auto-fill";
import { useI18n } from "vue-i18n";
import type { Grid } from "grid";
import { useMentions } from "../../js/mentions";
import { workerController } from "../../worker";
import { applyOperations, unblockOperations } from "../../worker/utils/grid-ops";
import { describeProposal, oneLetterWords, type Message } from "../../js/unblockProposals";
import { useDeepRequest } from "../../js/useDeepRequest";
import { useWorkerReady } from "../../js/useWorkerReady";
import { setFillNotice } from "../../js/fillNotice";
import { history } from "../../js/history";
import "./steps.css";

/**
 * The solver's verified ways out of a blocked grid, searched as soon as this
 * is shown. "Valider" applies the fix's edits only: the verified fill is the
 * proof the grid can still be finished, never written — the user keeps control.
 *
 * Used by the blocked-slot view and by the theme panel when no word of the
 * recommended slot can be placed without blocking the grid.
 */
const props = defineProps<{
  grid: Grid;
  /** Changing it restarts the search (e.g. another blocked slot is shown). */
  searchKey: string;
}>();
const emit = defineEmits<{
  /** A fix was applied to the grid: save, sync and re-analyse. */
  (event: "update"): void;
  /** The solution picked, with its proven fill: after `update`, or alone when it has no edit. */
  (event: "applied", solution: UnblockSolution): void;
}>();
defineSlots<{
  default(props: { hasProposals: boolean; busy: boolean }): unknown;
}>();

const { t } = useI18n();
const { hoverOn, leave } = useMentions();

const MAX_EDITS = 1;
const SHOWN = 3;
const { ready } = useWorkerReady();
const search = useDeepRequest(() => props.grid);
const solutions = ref<UnblockSolution[]>([]);
const showAll = ref(false);
/** Anything that would change the grid or start worker work waits for this. */
const busy = computed(() => search.running.value || !ready.value);
const seconds = computed(() => (search.elapsed.value / 1000).toFixed(1));

/** Translate a proposal message; a numeric `n` also picks the plural form. */
function msg(m: Message): string {
  const n = m.params.n;
  return typeof n === "number" ? t(m.key, m.params, n) : t(m.key, m.params);
}

const proposals = computed(() =>
  solutions.value.map((solution) => {
    const view = describeProposal(solution, props.grid, oneLetterWords(props.grid));
    return { solution, view, title: view.titles.map(msg).join(" + ") };
  })
);
const shownProposals = computed(() =>
  showAll.value ? proposals.value : proposals.value.slice(0, SHOWN)
);

function findUnblocks() {
  if (busy.value) return;
  solutions.value = [];
  showAll.value = false;
  // `toRaw` keeps Vue's proxy out of the worker payload.
  void search.run(
    async () => {
      const grid = toRaw(props.grid);
      const single = await workerController.exploreUnblocks(grid, { maxEdits: MAX_EDITS });
      // Several blocks at once: no single edit helps, rearrange the clue cells.
      if (single.length) return single;
      const repaired = await workerController.repairLayout(grid);
      if (repaired.length) return repaired;
      // The letters themselves are the problem: find which word has to go.
      return workerController.exploreUnblocks(grid, { maxEdits: MAX_EDITS, clearAnyWord: true });
    },
    (result) => {
      solutions.value = result;
    }
  );
}

function dropProposals() {
  search.reset();
  solutions.value = [];
  showAll.value = false;
}

// Results describe the grid they were computed on: the moment it changes (a
// letter typed, a collaborator's edit) they go, and a search still running for
// the old grid is cancelled. "Relancer" restarts by hand, so typing never
// queues a search per keystroke.
watch(search.stale, (stale) => {
  if (stale) dropProposals();
});

// Showing this *is* the request for solutions: search as soon as the workers
// are ready, again for another key, and again after a dictionary reload (a
// word added can change which fixes work). Whatever was listed or running
// before is dropped first.
watch(
  () => [ready.value, props.searchKey] as const,
  ([isReady]) => {
    dropProposals();
    if (isReady) findUnblocks();
  },
  { immediate: true }
);

/** Apply the proposal's edits — and only them: the user fills the rest. */
function applyProposal(solution: UnblockSolution, title: string) {
  if (busy.value) return;
  leave();
  if (!solution.edits.length) {
    // The grid can be finished as it is: only its fill is news.
    dropProposals();
    emit("applied", solution);
    return;
  }
  applyOperations(props.grid, unblockOperations(solution));
  setFillNotice({ kind: "success", text: t("fill.notice.applied", { title }) });
  dropProposals();
  history.label("unblock");
  emit("update");
  emit("applied", solution);
}
</script>

<style scoped>
.option-error {
  color: var(--mf-error);
}

.unblock-status {
  display: flex;
  align-items: center;
  gap: 8px;
}

.unblock-status .link-btn {
  margin-left: auto;
}

.unblock-warning {
  font-style: italic;
}
</style>
