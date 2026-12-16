import { onBeforeUnmount, onMounted, ref } from "vue";
import { workerController } from "../worker";

/**
 * `true` while the workers hold a usable dictionary, `false` during a locale
 * switch or a dictionary rebuild (adding a word): between `start-locale-change`
 * and `locale-changed`.
 *
 * Buttons that send work to the workers bind `:disabled="!ready"`, so nothing
 * is started against an index that is about to be replaced.
 */
export function useWorkerReady() {
  const ready = ref(false);
  const onReady = () => {
    ready.value = true;
  };
  const onBusy = () => {
    ready.value = false;
  };
  onMounted(() => {
    workerController.on("locale-changed", onReady);
    workerController.on("start-locale-change", onBusy);
    // The first load (or a rebuild) may already be over before mounting.
    void workerController.loadingPromise.then(onReady);
  });
  onBeforeUnmount(() => {
    workerController.off("locale-changed", onReady);
    workerController.off("start-locale-change", onBusy);
  });
  return { ready };
}
