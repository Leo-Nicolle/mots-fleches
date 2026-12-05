import { inject, onBeforeUnmount, provide } from "vue";
import type { InjectionKey } from "vue";
import type { Bounds, Direction, Vec } from "grid";
import type { Step } from "../types";

/**
 * A word or a cell named in the editor aside ("2 mots sans flèche",
 * "déjà dans la grille (ligne 3)", a definition…). Hovering the mention
 * outlines it on the grid, clicking it puts the editor cursor on it.
 */
export type Mention = {
  x: number;
  y: number;
  dir: Direction;
  length: number;
  /** editing direction to set when the cursor moves there */
  focusDir?: Direction;
};

export function slotMention(bounds: Bounds, dir: Direction): Mention {
  return { x: bounds.start.x, y: bounds.start.y, dir, length: bounds.length, focusDir: dir };
}
/** A single cell; `focusDir` is e.g. the word a definition cell is for. */
export function cellMention({ x, y }: Vec, focusDir?: Direction): Mention {
  return { x, y, dir: "horizontal", length: 1, focusDir };
}

type MentionApi = {
  hover(mentions: Mention[]): void;
  go(mention: Mention, step?: Step): void;
};
const KEY: InjectionKey<MentionApi> = Symbol("mentions");

/** Called by the editor, which owns the grid highlight and the cursor. */
export function provideMentions(api: MentionApi) {
  provide(KEY, api);
}

/** For aside components: hover / click handlers for mentions. */
export function useMentions() {
  const api = inject(KEY, null);
  let active = false;
  function enter(mentions: Mention[]) {
    active = true;
    api?.hover(mentions);
  }
  function leave() {
    if (!active) return;
    active = false;
    api?.hover([]);
  }
  // A mention can vanish under the mouse (step change, list update).
  onBeforeUnmount(leave);
  return {
    enter,
    leave,
    go(mention: Mention | undefined, step?: Step) {
      if (mention) api?.go(mention, step);
    },
    /** `v-on` object: highlight `mentions` while hovered or focused. */
    hoverOn(mentions: Mention[]) {
      return {
        mouseenter: () => enter(mentions),
        mouseleave: leave,
        focus: () => enter(mentions),
        blur: leave,
      };
    },
  };
}
