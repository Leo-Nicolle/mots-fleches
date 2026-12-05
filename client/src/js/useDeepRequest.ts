import { computed, onBeforeUnmount, ref } from "vue";
import { workerController } from "../worker";
import { isCancellation } from "../worker/utils/verdict";

export type DeepRequestState = "idle" | "running" | "done" | "error" | "cancelled";

/** The part of a grid a deep result depends on. */
interface GridLike {
  cells: { definition: boolean; text: string }[][];
}

/** Letters and definition squares, one string: equal ⇔ same deep problem. */
export function gridSignature(grid: GridLike): string {
  return grid.cells
    .map((row) => row.map((cell) => (cell.definition ? "#" : cell.text || ".")).join(""))
    .join("/");
}

/**
 * One deep request at a time, with the state the UI needs to stay honest:
 *
 * - `state` / `elapsed` drive a spinner and a timer while it runs;
 * - `cancel()` stops it (the pool is torn down; a cancellation is never a
 *   verdict);
 * - `stale` turns true as soon as the grid differs from the one the request
 *   was asked about, so callers drop the results instead of offering clicks on
 *   coordinates that no longer mean anything.
 *
 * A request still running when the component unmounts is cancelled.
 */
export function useDeepRequest(getGrid: () => GridLike) {
  const state = ref<DeepRequestState>("idle");
  const elapsed = ref(0);
  const error = ref<string | null>(null);
  const askedFor = ref<string | null>(null);
  const running = computed(() => state.value === "running");
  const stale = computed(
    () => askedFor.value !== null && askedFor.value !== gridSignature(getGrid())
  );

  let timer: ReturnType<typeof setInterval> | null = null;
  /** Bumped by each run and by `reset`: a settled request only reports if still current. */
  let current = 0;
  function stopTimer() {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }

  /**
   * Run `task` and hand its result to `apply` — only if nothing reset or
   * replaced the request meanwhile. Refuses (returns false) while another
   * request is running.
   */
  async function run<T>(task: () => Promise<T>, apply: (result: T) => void): Promise<boolean> {
    if (running.value) return false;
    const id = ++current;
    state.value = "running";
    error.value = null;
    askedFor.value = gridSignature(getGrid());
    const started = Date.now();
    elapsed.value = 0;
    stopTimer();
    timer = setInterval(() => {
      elapsed.value = Date.now() - started;
    }, 100);
    try {
      const result = await task();
      if (id === current) {
        apply(result);
        state.value = "done";
      }
    } catch (err) {
      if (id !== current) {
        // Reset meanwhile: whatever this request says no longer matters.
      } else if (isCancellation(err)) {
        state.value = "cancelled";
      } else {
        state.value = "error";
        error.value = err instanceof Error ? err.message : String(err);
      }
    } finally {
      if (id === current) {
        elapsed.value = Date.now() - started;
        stopTimer();
      }
    }
    return true;
  }

  function cancel() {
    if (running.value) workerController.cancelDeep();
  }

  /** Back to idle: results are gone, nothing is running. */
  function reset() {
    cancel();
    current++;
    stopTimer();
    state.value = "idle";
    error.value = null;
    askedFor.value = null;
  }

  onBeforeUnmount(() => {
    cancel();
    stopTimer();
  });

  return { state, running, elapsed, error, stale, run, cancel, reset };
}
