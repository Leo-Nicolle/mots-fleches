<template>
  <div class="definition">
    <div v-if="error">
      {{ $t(`errors.${error}`) }}
    </div>
    <n-button v-else-if="busy" class="loading" :loading="true"></n-button>
    <div v-else v-for="{ title, user, dico, note } in results" :key="title + (note || '')">
      <h3>
        {{ title }}
        <span v-if="note" class="def-note">{{ note }}</span>
      </h3>
      <ul v-if="user && user.length" class="user-defs">
        <li v-for="text in user" :key="text" @click="onSetDefinition($event, text)">{{ text }}</li>
      </ul>
      <ul v-if="dico">
        <li v-for="text in dico" :key="text" @click="onSetDefinition($event, text)">{{ text }}</li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch } from "vue";
import { workerController } from "../../worker";

import throttle from "lodash.throttle";
import { Cell, Grid, Direction, GridStyle, Vec } from "grid";
import { layoutDefinitionText, relayoutWhenFontReady } from "../../js/definitionLayout";
import { setParagraph } from "../../js/definitionText";
import { history } from "../../js/history";
const props = defineProps<{
  grid: Grid;
  focus: Cell;
  dir: Direction;
  style: GridStyle;
  /**
   * Paragraph of the cell text (0 = top clue, 1 = bottom clue) a picked
   * suggestion goes to. Without it, the suggestion is added to the whole text.
   */
  paragraph?: number;
  /**
   * Letters of the one word to search ('' for an empty cell). Without it,
   * every word the cell's arrows point to in `dir` is searched.
   */
  letters?: string[];
}>();
const emit = defineEmits<{
  /** the cell text changed */
  (event: "update"): void;
}>();
const results = ref<{ title: string; user: string[]; dico: string[]; note?: string }[]>([]);
const busy = ref(false);
const error = ref('');
/**
 * The worker answers searches in order: `inFlight` holds the ids of the
 * searches not answered yet, and only the answer to the latest one is shown,
 * so a slow earlier answer can't replace newer results when switching fast.
 */
let lastId = 0;
let latest = 0;
const inFlight: number[] = [];
function search(words: string[]) {
  latest = ++lastId;
  inFlight.push(latest);
  workerController.searchDefinition(words);
}
function refreshGetDefinitions() {
  latest = 0; // until a new search is sent, no answer is current
  if (props.letters) {
    if (!props.letters.length || props.letters.some((l) => !l)) {
      return error.value = 'incomplete-word';
    }
    error.value = '';
    return search([props.letters.join('')]);
  }
  const arrows = props.focus.arrows;
  const vecs: Vec[] = [];
  if (props.dir === 'horizontal') {
    if (arrows.find(e => e === 'downright')) {
      vecs.push({
        x: 0,
        y: 1
      });
    }
    if (arrows.find(e => e === 'right')) {
      vecs.push({
        x: 1,
        y: 0
      });
    }
    if (!vecs.length) {
      return error.value = 'no-horizontal-arrow';
    }
  } else {
    if (arrows.find(e => e === 'rightdown')) {
      vecs.push({
        x: 1,
        y: 0
      });
    }
    else if (arrows.find(e => e === 'down')) {
      vecs.push({
        x: 0,
        y: 1
      });
    }
    if (!vecs.length) {
      return error.value = 'no-vertical-arrow';
    }
  }
  const { x, y } = props.focus;
  const bounds = vecs.map(vec => props.grid.getBounds({
    x: x + vec.x,
    y: y + vec.y,
  }, props.dir));

  if (bounds.some(({ cells }) => cells.some(b => !b.text))) {
    return error.value = 'incomplete-word';
  }
  error.value = '';
  const words = bounds.map(({ cells }) => cells
    .map(c => c.text)
    .join(''));

  search(words);
}
const throttledSearch = throttle(refreshGetDefinitions, 200);

/**
 * A click on a suggestion writes it into the field being edited: it **replaces**
 * that clue (the top or the bottom paragraph of the cell, whichever the step is
 * working on), it does not pile a second definition onto it. Appending is what
 * made a cell carry two clues in one paragraph — the cell then holds one arrow's
 * worth of text for two words, and what a reader (or the agreement check) takes
 * for the clue is only the first one.
 */
function onSetDefinition(event: MouseEvent, text: string) {
  event.preventDefault();
  event.stopPropagation();
  const cell = props.focus;
  const current = cell.text || "";
  const combined = props.paragraph === undefined
    ? `${current}${current.length ? '\n' : ''}${text}`
    : setParagraph(current, props.paragraph, text);
  props.grid.setText(cell, layoutDefinitionText(combined, props.style));
  // the suggestion and its later re-layout are one step
  const mergeKey = `suggestion:${cell.x},${cell.y}:${Date.now()}`;
  history.label("apply-suggestion", { mergeKey });
  emit("update");
  relayoutWhenFontReady(cell, props.style, (t) => {
    props.grid.setText(cell, t);
    history.label("apply-suggestion", { mergeKey });
    emit("update");
  });
}
watch(() => [props.focus.x, props.focus.y, props.focus.arrows[0],
props.focus.arrows[1], props.focus.arrows[2], props.dir, props.letters?.join('|')], () => {
  throttledSearch();
});
// the worker event's typing lists the results as separate arguments, but
// they come as one array
function onResult(...args: unknown[]) {
  const data = args[0] as { title: string; text: string; note?: string }[];
  const id = inFlight.shift();
  if (id !== latest) return;
  busy.value = false;
  results.value = data.map(({ title, text, note }) => {
    const texts = text.toLowerCase().split('\n');
    let isUser = false;
    const [user, dico] = texts.reduce((acc, text) => {
      const [user, dico] = acc;
      if (text === '__user__') {
        isUser = true;
        return acc;
      }
      if (isUser) {
        user.push(text);
      } else {
        dico.push(text);
      }
      return acc;
    }, [[], []] as [string[], string[]]);
    return {
      title, user, dico, note
    };

  });
  if (!results.value.length) {
    error.value = 'no-definition';
  }
}
workerController.on("searchdefinition-result", onResult);
onBeforeUnmount(() => workerController.off("searchdefinition-result", onResult));

onMounted(() => {
  throttledSearch();
});

</script>

<style>
.user-defs>li {
  font-weight: 600;
}

.definition {
  margin: 10px 0;
  gap: 5px;
  display: flex;
  flex-direction: column;
  width: 100%;
}

.definition h3 {
  margin: 0;
}

.definition .def-note {
  font-weight: 400;
  font-size: 0.85em;
  color: var(--mf-ink-2);
  margin-left: 4px;
}

.definition ul {
  margin: 0;
  margin-top: 5px;
  padding-left: 10px;
}

.definition li {
  list-style: none;
  cursor: pointer;
  font-size: 0.9rem;
}

.definition li:hover {
  text-decoration: underline;
}

.definition .loading {
  padding: 150px 0;
}
</style>../../worker