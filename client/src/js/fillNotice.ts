import { ref } from "vue";

/**
 * One line of feedback for the Remplir aside, outside any component.
 *
 * The actions that post it (adding a word, applying an unblock) usually make
 * the blocked slot disappear, so the component that started them unmounts
 * before the work is done; the notice lives here so `FillStep` can still show
 * how it went.
 */
export type FillNotice = {
  kind: "progress" | "success" | "error";
  text: string;
};

export const fillNotice = ref<FillNotice | null>(null);

const SUCCESS_MS = 6000;
let timer: ReturnType<typeof setTimeout> | null = null;
let shown = 0;

/** Show a notice; a success one fades after a few seconds, the others stay. */
export function setFillNotice(notice: FillNotice | null) {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
  fillNotice.value = notice;
  const id = ++shown;
  if (notice?.kind === "success") {
    timer = setTimeout(() => {
      // Only clear the notice this timer was set for.
      if (shown === id) fillNotice.value = null;
      timer = null;
    }, SUCCESS_MS);
  }
}
