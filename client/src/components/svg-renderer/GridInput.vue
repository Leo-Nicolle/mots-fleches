<template>
  <div class="grid-input" ref="container">
    <!--
      Definition cell: one field per clue (paragraph), laid over the SVG text
      drawn by Grid.vue at the same line positions (shared definitionLines).
      The field's own glyphs are transparent: what you see while typing is the
      real, printed rendering; the field only provides the caret and selection.
    -->
    <template v-if="cell.definition">
      <textarea v-for="f in defFields" :key="f.index" :data-paragraph="f.index" :class="['def-field', getCellClass(cell, cell)]"
        :style="f.style" :value="f.value" @input="onDefInput($event, f.index)" @focusout="onLooseFocus($event)"
        @keyup="onKeyup($event)" @keydown="onDefKeydown($event, f.index)" />
    </template>
    <textarea v-else @input="onChange($event)" @focusout="onLooseFocus($event)" @keyup="onKeyup($event)"
      @keydown="onKeydown($event)" :value="cell.text.length
        ? cell.text
        : cell.suggestion.length
          ? cell.suggestion
          : ''
        " :rows="1" :class="getCellClass(cell, cell)" />
    <div class="handles" v-if="cell.definition">
      <n-popover v-for="(handle, k) in handles" :key="k" trigger="hover">
        <template #trigger>
          <n-button class="handle" :style="{
            top: handle.top,
            left: handle.left,
          }"></n-button>
        </template>
        <n-button icon-placement="right" v-for="(dir, l) in handle.dirs" @click="setArrow(dir, handle.index)" :key="l">
          <template #icon>
            <svg viewBox="0 -35 110 150" fill="none" stroke="black" stroke-width="10" stroke-linecap="round"
              xmlns="http://www.w3.org/2000/svg">
              <path :class="dir" :d="getD(dir)"></path>
            </svg>
          </template>
        </n-button>
      </n-popover>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onUpdated, ref, watch, watchPostEffect } from "vue";
import {
  Cell,
  Grid,
  cellAndBorderWidth,
  cellWidth,
  Direction,
  GridStyle,
  nullCell,
  ArrowDir,
  hasTwoClues,
  outerBorderWidth,
  arrowPositions,
} from "grid";
import { getCellClass } from "../../js/utils";
import { getD } from "../../js/paths";
import { matches } from "../../js/shortcuts";
import { Handle } from "../../types";
import { definitionLines, definitionSplit, definitionTextSize, useSvgSizes, useTransform } from "./utils";
import { displayParagraph, getParagraph, SPLIT } from "../../js/definitionText";
import { layoutDefinitionText, relayoutWhenFontReady } from "../../js/definitionLayout";
import { history, LETTERS_WINDOW } from "../../js/history";
/**
 * Component to type text on the grid
 */
const container = ref(null as unknown as HTMLDivElement);
const emit = defineEmits<{
  /**
   * The grid is updated
   */
  (event: "update"): string;
  /**
   * Keyup event
   */
  (event: "keyup", value: KeyboardEvent): void;
  /**
   * A cell is focused
   */
  (event: "focus", value: Cell): void;
}>();
const props = defineProps<{
  /**
   * The cell to type on
   */
  cell: Cell;
  /**
   * The grid
   */
  grid: Grid;
  /**
   * The style of the grid
   */
  style: GridStyle;
  /**
   * Typing direction
   */
  dir: Direction;
  /**
   * Scrolling offset
   */
  offset: [number, number];
  /**
   * Zoom level
   */
  zoom: number;
}>();
const { cellSize, textFont } = useSvgSizes(props);
const transform = computed(() => useTransform(props, props.cell));
/**
 * Fields of a definition cell (one per paragraph), placed so their lines sit
 * on the lines Grid.vue draws (definitionLines): each field covers its half
 * of the cell, its padding puts the first line box on the first SVG line, and
 * its line-height is the SVG line step.
 */
const defFields = computed(() => {
  if (!props.cell.definition) return [];
  const z = props.zoom;
  const cw = cellWidth(props.style);
  const text = props.cell.text || "";
  const lines = definitionLines(props.cell, props.style);
  const split = definitionSplit(props.cell, props.style);
  const font = definitionTextSize(props.style);
  // distance between two consecutive lines: free space + a quarter of the cell
  const step = cw / 4 + (lines[0]?.height ?? 0) * lines.length;
  const paragraphs = split ? [getParagraph(text, 0), getParagraph(text, 1)] : [text];
  let first = 0;
  return paragraphs.map((stored, index) => {
    const value = displayParagraph(stored, drafts.value[index]);
    const top = index === 1 && split ? split.y1 : 0;
    const bottom = index === 0 && split ? split.y1 : cw;
    const lineY = lines[first]?.y ?? top;
    first += stored.split("\n").length;
    // SVG lines use a hanging baseline at `lineY`; a CSS line box centres the
    // glyphs, so start the box half a leading above the glyph top.
    const pad = Math.max(0, lineY - top - (step - font) / 2 - font * HANGING_OFFSET);
    return {
      index,
      value,
      style: {
        top: `${top * z}px`,
        height: `${(bottom - top) * z}px`,
        paddingTop: `${pad * z}px`,
        lineHeight: `${step * z}px`,
        fontSize: `${font * z}px`,
        fontFamily: props.style.definition.family,
        fontWeight: props.style.definition.weight,
      },
    };
  });
});
/** what each field last typed (see displayParagraph), by paragraph */
const drafts = ref<Record<number, string>>({});
watch(() => [props.cell.x, props.cell.y], () => (drafts.value = {}));
/** em distance between the top of a CSS content box and the hanging baseline */
const HANGING_OFFSET = 0.12;

/**
 * Field to focus once the cell's fields are rendered (creating or removing
 * the split changes how many fields there are).
 */
let pendingFocus: { index: number; caret: number } | null = null;
function focusField(index: number, caret: number) {
  pendingFocus = { index, caret };
  applyPendingFocus();
}
function applyPendingFocus() {
  if (!pendingFocus) return;
  const { index, caret } = pendingFocus;
  const el = container.value?.querySelector<HTMLTextAreaElement>(`textarea[data-paragraph="${index}"]`);
  if (!el) return;
  pendingFocus = null;
  if (document.activeElement !== el) el.focus();
  const c = Math.min(caret, el.value.length);
  el.setSelectionRange(c, c);
}
onUpdated(applyPendingFocus);

/** Typing in one clue field of a definition cell. */
function onDefInput(evt: Event, index: number) {
  const textarea = evt.target as HTMLTextAreaElement;
  const value = textarea.value || "";
  if (value.includes("_") || value.includes("|")) {
    textarea.value = defFields.value[index]?.value ?? "";
    return;
  }
  const caret = textarea.selectionStart ?? value.length;
  const current = props.cell.text || "";
  const wasSplit = defFields.value.length === 2;
  let raw: string;
  if (!wasSplit) {
    // no split yet: a blank line typed here creates it (as before)
    raw = value;
  } else {
    const clean = value.replace(/\n{2,}/g, "\n");
    raw = index === 0
      ? `${clean}${SPLIT}${getParagraph(current, 1)}`
      : `${getParagraph(current, 0)}${SPLIT}${clean}`;
  }
  const text = layoutDefinitionText(raw, props.style, props.zoom);
  props.grid.setText(props.cell, text);
  labelDefinition(props.cell);
  emit("update");
  const cell = props.cell;
  relayoutWhenFontReady(cell, props.style, (t) => {
    props.grid.setText(cell, t);
    labelDefinition(cell);
    emit("update");
  }, props.zoom);
  const splitNow = text.includes(SPLIT);
  if (wasSplit === splitNow) {
    drafts.value = { [index]: value };
    // same fields: show the stored text right away (normalizing may have
    // dropped a stray blank line) without waiting for a re-render
    const shown = displayParagraph(splitNow ? getParagraph(text, index) : text, value);
    if (textarea.value !== shown) textarea.value = shown;
  } else {
    drafts.value = {};
  }
  if (!wasSplit && splitNow) {
    // the split was just created: continue in the bottom field
    const at = raw.indexOf(SPLIT);
    if (caret >= at + SPLIT.length) focusField(1, caret - at - SPLIT.length);
    else focusField(0, caret);
    return;
  }
  focusField(index, caret);
}
/** Every keystroke in one definition is part of a single undo step. */
function labelDefinition(cell: Cell) {
  history.label("edit-definition", { mergeKey: `def:${cell.x},${cell.y}` });
}
function onDefKeydown(evt: KeyboardEvent, index: number) {
  const textarea = evt.target as HTMLTextAreaElement;
  // Backspace at the very start of the bottom clue: back to the end of the
  // top clue; the two are joined only when the cell has a single clue (with
  // two clues the split belongs to the arrows, see coherentDefinitionText)
  if (index === 1 && evt.key === "Backspace" && textarea.selectionStart === 0 && textarea.selectionEnd === 0) {
    evt.preventDefault();
    const current = props.cell.text || "";
    const top = getParagraph(current, 0);
    if (hasTwoClues(props.cell.arrows || [])) {
      focusField(0, top.length);
      return;
    }
    drafts.value = {};
    const bottom = getParagraph(current, 1);
    props.grid.setText(props.cell, layoutDefinitionText(bottom ? `${top}\n${bottom}` : top, props.style, props.zoom));
    labelDefinition(props.cell);
    emit("update");
    focusField(0, top.length);
  }
}
/**
 * Step in a direction until landing on a non-definition cell (or out of bounds).
 */
function stepText(cell: Cell, direction: Direction, inc: 1 | -1): Cell {
  let next =
    inc > 0
      ? props.grid.increment(cell, direction)
      : props.grid.decrement(cell, direction);
  while (props.grid.isValid(next) && next.definition) {
    next =
      inc > 0
        ? props.grid.increment(next, direction)
        : props.grid.decrement(next, direction);
  }
  return next;
}

/**
 * First cell of each word within a line (row for horizontal, column for vertical).
 */
function wordStartsInLine(lineIndex: number, direction: Direction): Cell[] {
  const starts: Cell[] = [];
  const horizontal = direction === "horizontal";
  const len = horizontal ? props.grid.cols : props.grid.rows;
  let inWord = false;
  for (let i = 0; i < len; i++) {
    const c = horizontal
      ? props.grid.getCell({ x: i, y: lineIndex })
      : props.grid.getCell({ x: lineIndex, y: i });
    if (!c.definition && !inWord) {
      starts.push(c);
      inWord = true;
    } else if (c.definition) {
      inWord = false;
    }
  }
  return starts;
}

/**
 * First word of the next (or previous) line in a direction.
 */
function nextLineWordStart(
  cell: Cell,
  direction: Direction,
  step: 1 | -1
): Cell | null {
  const horizontal = direction === "horizontal";
  const line = horizontal ? cell.y : cell.x;
  const max = horizontal ? props.grid.rows : props.grid.cols;
  for (let l = line + step; step > 0 ? l < max : l >= 0; l += step) {
    const starts = wordStartsInLine(l, direction);
    if (starts.length) return step > 0 ? starts[0] : starts[starts.length - 1];
  }
  return null;
}

/**
 * First cell of the next word in a direction (skipping the definition cells),
 * wrapping to the next line/column when the current one is exhausted.
 */
function nextWordStart(cell: Cell, direction: Direction): Cell | null {
  let next = props.grid.increment(cell, direction);
  while (props.grid.isValid(next) && !next.definition) {
    next = props.grid.increment(next, direction);
  }
  while (props.grid.isValid(next) && next.definition) {
    next = props.grid.increment(next, direction);
  }
  if (props.grid.isValid(next) && !next.definition) return next;
  return nextLineWordStart(cell, direction, 1);
}

/**
 * First cell of the previous word in a direction (skipping the definition cells),
 * wrapping to the previous line/column when the current one is exhausted.
 */
function prevWordStart(cell: Cell, direction: Direction): Cell | null {
  let next = props.grid.decrement(cell, direction);
  while (props.grid.isValid(next) && !next.definition) {
    next = props.grid.decrement(next, direction);
  }
  while (props.grid.isValid(next) && next.definition) {
    next = props.grid.decrement(next, direction);
  }
  if (props.grid.isValid(next) && !next.definition) {
    let start = next;
    let prev = props.grid.decrement(start, direction);
    while (props.grid.isValid(prev) && !prev.definition) {
      start = prev;
      prev = props.grid.decrement(start, direction);
    }
    return start;
  }
  return nextLineWordStart(cell, direction, -1);
}

function onChange(evt: Event) {
  const { x, y } = props.cell;
  const textarea = evt.target as HTMLTextAreaElement;
  let text = textarea.value || "";
  if (text.includes("_") || text.includes("|")) {
    text = text.replace("_", "").replace("|", "");
    textarea.value = props.cell.text;
    return;
  }
  if (!props.cell.definition) {
    text = text.trim().slice(-1).toUpperCase();
  } else {
    // Keep the caret where the user left it: normalizing/auto-wrapping only
    // ever swaps existing spaces/newlines for one another (or, when
    // hyphenating an overlong word, adds a "-"), so the original offset
    // mostly stays valid post-layout — good enough for a live-typing caret.
    const caret = textarea.selectionStart ?? text.length;
    text = layoutDefinitionText(text, props.style, props.zoom);
    nextTick(() => {
      if (document.activeElement === textarea) {
        textarea.setSelectionRange(caret, caret);
      }
    });
  }
  props.grid.setText({ x, y }, text);
  if (props.cell.definition) {
    labelDefinition(props.cell);
  } else {
    // letters typed in a row in the same word: one undo step
    const start = props.grid.getBounds(props.cell, props.dir).start;
    history.label("type-letters", {
      mergeKey: `letters:${props.dir}:${start.x},${start.y}`,
      mergeWindow: LETTERS_WINDOW,
    });
  }
  emit("update");
  if (props.grid.isDefinition(props.cell)) {
    return;
  }
  if (text.length) {
    const next = props.grid.increment(props.cell, props.dir);
    if (!props.grid.isValid(next)) return;
    if (next.definition) {
      // word just completed: jump to the next word instead of stopping
      const start = nextWordStart(props.cell, props.dir);
      if (start) emit("focus", start);
      return;
    }
    emit("focus", next);
  } else {
    const next = stepText(props.cell, props.dir, -1);
    if (props.grid.isValid(next)) emit("focus", next);
  }
}
let shouldGoBackwards = false;
function onKeydown(evt: KeyboardEvent) {
  let text = (evt.target as HTMLInputElement).value || "";
  if (!props.cell.definition) {
    if (evt.key === "Enter") {
      evt.preventDefault();
      const next = nextWordStart(props.cell, props.dir);
      if (next) emit("focus", next);
      return;
    }
    if (evt.key === "Tab") {
      evt.preventDefault();
      const next = evt.shiftKey
        ? prevWordStart(props.cell, props.dir)
        : nextWordStart(props.cell, props.dir);
      if (next) emit("focus", next);
      return;
    }
  }
  if (props.cell.definition || text.length || evt.code !== "Backspace") return;
  // go backwards on backspace keydown if the cell is empty
  shouldGoBackwards = true;
}
function onKeyup(evt: KeyboardEvent) {
  // | and _ are used to toggle spaceH and spaceV
  if (matches(evt, "verticalSplit")) {
    props.grid.setSpaceH(props.cell, !props.cell.spaceH);
    history.label("toggle-wall");
    emit("update");
    return;
  }
  if (matches(evt, "horizontalSplit")) {
    props.grid.setSpaceV(props.cell, !props.cell.spaceV);
    history.label("toggle-wall");
    emit("update");
    return;
  }
  // The editor migt use the event, if so, it sets canceled to true
  // and we ignore it
  emit("keyup", evt);
  // @ts-ignore
  if (evt.canceled) return;
  // escape to toggle definition
  if (matches(evt, "toggleDefinition")) {
    if (!props.grid.isValid(props.cell)) return;
    props.grid.setDefinition(props.cell, !props.cell.definition);
    props.grid.setText(props.cell, "");
    history.label("toggle-definition-cell");
    emit("update");
    return;
  }
  if (shouldGoBackwards) {
    shouldGoBackwards = false;
    const next = stepText(props.cell, props.dir, -1);
    if (!props.grid.isValid(next)) return;
    emit("focus", next);
    return;
  }
  // ctrl + enter to moveout from definition
  if (props.cell.definition && matches(evt, "exitDefinition")) {
    let next = props.grid.increment(props.cell, props.dir);
    if (!props.grid.isValid(next)) {
      next = props.grid.decrement(props.cell, props.dir);
    }
    if (!props.grid.isValid(next)) {
      next = props.grid.increment(props.cell, Grid.perpendicular(props.dir));
    }
    if (!props.grid.isValid(next)) {
      next = props.grid.decrement(props.cell, Grid.perpendicular(props.dir));
    }
    return emit("focus", next);
  }
  // arrows to move around in the grid (skipping definition cells)
  if (!props.cell.definition) {
    if (evt.key === "ArrowUp") {
      const next = stepText(props.cell, "vertical", -1);
      if (props.grid.isValid(next)) {
        return emit("focus", next);
      }
    }
    if (evt.key === "ArrowDown") {
      const next = stepText(props.cell, "vertical", 1);
      if (props.grid.isValid(next)) {
        return emit("focus", next);
      }
    }
    if (evt.key === "ArrowLeft") {
      const next = stepText(props.cell, "horizontal", -1);
      if (props.grid.isValid(next)) {
        return emit("focus", next);
      }
    }
    if (evt.key === "ArrowRight") {
      const next = stepText(props.cell, "horizontal", 1);
      if (props.grid.isValid(next)) {
        return emit("focus", next);
      }
    }
  }
}
/**
 * Updates the arrows of the cell
 */
function setArrow(dir: ArrowDir, index: number) {
  Grid.setArrow(props.cell, index, dir);
  container.value.querySelector("textarea")?.focus();
  history.label("set-arrow");
  emit("update");
}
const handleW = 4;
/**
 * Computes the position of the dots to add arrows
 */
const handles = computed<Handle[]>(() => {
  const w = cellAndBorderWidth(props.style) * props.zoom;
  return arrowPositions(props.cell)
    .filter(({ y }) => y > 0)
    .map(({ x, y }, i) => {
      return {
        top: `${y * w - handleW}px`,
        left: `${x * w - handleW}px`,
        index: x === 1 ? i : 2,
        dirs:
          x === 1
            ? ["right", "rightdown", "none"]
            : ["down", "downright", "none"],
      };
    });
});
function onLooseFocus(evt: FocusEvent) {
  if (Grid.equal(props.cell, nullCell)) return;
  // Only claw focus back when it moved to a non-focusable spot (e.g. clicking
  // the canvas). If the user is focusing a real control — the theme input, a
  // button, etc. — leave it alone so typing goes where they pointed.
  if (isFocusable(evt.relatedTarget)) return;
  (evt.target as HTMLElement).focus();
}

/** Whether an element can receive keyboard focus. */
function isFocusable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target === document.body || target === document.documentElement) {
    return false;
  }
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    tag === "BUTTON" ||
    tag === "A" ||
    target.isContentEditable ||
    target.hasAttribute("tabindex")
  );
}

// After render: a definition cell and a letter cell use different textareas.
watchPostEffect(() => {
  if (props.cell === nullCell || !container.value) return;
  container.value.querySelector("textarea")?.focus();
});
</script>

<style scoped>
.grid-input {
  top: 0;
  left: 0;
  padding: 0;
  margin: 0;
  pointer-events: none;
  transform: v-bind(transform);
}

textarea {
  overflow: hidden;
  resize: none;
  padding: 0;
  margin: 0;
  width: v-bind(cellSize);
  height: v-bind(cellSize);
  text-align: center;
  outline: none;
  border: 0;
}

textarea:focus {
  overflow: hidden;
  resize: none;
  border: none;
}

textarea:focus-visible {
  overflow: hidden;
  resize: none;
  border: none;
}

.text {
  font: v-bind(textFont);
  background: var(--mf-info-soft);
}

.text.suggested {
  color: var(--mf-primary);
}


.handle {
  pointer-events: initial;
  position: absolute;
  cursor: pointer;
  padding: 4px;
  height: 0;
  width: 0;
  border: 0;
  border-radius: 50%;
  z-index: 100;
  background: var(--mf-primary);
}

.def-field {
  position: absolute;
  left: 0;
  box-sizing: border-box;
  white-space: pre;
  /* the SVG text below is the visible text; the field shows caret + selection */
  color: transparent;
  caret-color: var(--mf-ink);
  background: rgba(23, 100, 95, .1);
  padding-bottom: 0;
}

.def-field::selection {
  background: rgba(23, 100, 95, .3);
}

.rightdown {
  transform: rotate(180deg) scale(-1, -1);
}

.right {
  transform: translate(0, 30px) rotate(180deg) scale(-1, -1);
}

.downright {
  transform: translate(8px, 0) scale(-1, 1) rotate(90deg);
}

.down {
  transform: translate(50px, 0) scale(-1, 1) rotate(90deg);
}

.none {
  transform: translate(10px, 0);
}
</style>