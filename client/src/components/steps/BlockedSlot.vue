<template>
  <section class="step-section" :aria-label="title">
    <div class="step-row">
      <span class="step-title">{{ title }}</span>
      <span class="step-meta">{{ $t(`fill.${dir}`) }} · {{ $t("fill.letters", { n: bounds.length }) }}</span>
    </div>
    <div class="letter-boxes">
      <div v-for="c in bounds.cells" :key="`${c.x}-${c.y}`"
        :class="['letter-box', c.text && 'letter-box--imposed', isDead(c) && 'letter-box--dead']">
        <span>{{ c.text }}</span>
        <span class="letter-box-count">{{ countOf(c) }}</span>
      </div>
    </div>
    <p class="step-note">{{ $t("fill.playableHint") }}</p>
  </section>

  <div class="callout callout--error" role="alert">
    <!-- Aucun mot de cette longueur -->
    <template v-if="reason === 'length'">
      <h3>{{ $t("fill.reason.lengthTitle", { n: bounds.length }) }}</h3>
      <p class="step-note">{{ $t("fill.reason.lengthText") }}</p>
    </template>
    <!-- Les lettres posées ne forment aucun mot -->
    <template v-else-if="reason === 'pattern'">
      <h3>{{ $t("fill.reason.patternTitle", { pattern: slotPattern(bounds) }) }}</h3>
      <p class="step-note">
        <template v-for="(w, i) in imposers" :key="w.word">
          <MentionLink :targets="[w.mention]"><b class="mf-mono">{{ w.word }}</b></MentionLink> {{ $t("fill.imposes", { letter: w.letter }) }}{{ i < imposers.length - 1 ? ", " : ". " }}
        </template>
        {{ $t("fill.noWordFits", { n: bounds.length }) }}
      </p>
    </template>
    <!-- Deux mots croisés ne s’accordent pas sur une case -->
    <template v-else>
      <h3>{{ $t("fill.noLetter", { n: causeIndex + 1 }) }}</h3>
      <p v-if="clash" class="step-note">
        <b class="mf-mono">{{ slotPattern(bounds) }}</b> {{ $t("fill.reason.accepts", { letters: shortLetters(clash.letters) }) }},
        <MentionLink :targets="[slotMention(clash.otherBounds, clash.otherDir)]"><b class="mf-mono">{{ clash.otherWord }}</b></MentionLink> {{ $t("fill.reason.acceptsOnly", { letters: shortLetters(clash.otherLetters) }) }} :
        {{ $t("fill.reason.noCommon") }}
      </p>
      <p v-else class="step-note">{{ $t("fill.noWordFits", { n: bounds.length }) }}</p>
    </template>
  </div>

  <UnblockSolutions :grid="grid" :search-key="searchKey" @update="emit('update')">
    <template #default="{ hasProposals, busy }">
      <!-- Only when the slot is fully typed: the letters form a word the
           dictionary does not have, so adding it is the way out. -->
      <button v-if="missingWord" type="button" class="option" :disabled="busy || adding" @click="addToDictionary">
        <span class="option-title">{{ $t("fill.addToDictionary", { word: missingWord }) }}</span>
        <span class="option-desc">{{ $t("fill.addToDictionaryDesc", { word: missingWord }) }}</span>
      </button>

      <!-- Nothing verified to offer: fall back to fixing it by hand. -->
      <template v-if="!hasProposals">
        <button v-if="crossing" type="button" class="option" v-on="hoverOn([crossing!.mention])" @click="emit('focus', crossing.cell, crossing.dir)">
          <span class="option-title">{{ $t("fill.changeWord") }}</span>
          <span class="option-desc">{{ $t("fill.changeWordDesc", { word: crossing.word }) }}</span>
        </button>
        <button v-if="definitionCell" type="button" class="option" :disabled="busy" v-on="hoverOn([cellMention(definitionCell!)])" @click="emit('definition', definitionCell)">
          <span class="option-title">{{ $t("fill.putDefinition", { cell: cellName(definitionCell) }) }}</span>
          <span class="option-desc">{{ $t("fill.putDefinitionDesc") }}</span>
        </button>
      </template>
    </template>
  </UnblockSolutions>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { Grid } from "grid";
import type { Cell, Direction } from "grid";
import type { BlockedSlot } from "../../js/slots";
import { cellName, crossingBounds, playableLetters, slotIndex, slotPattern } from "../../js/slots";
import type { HandAnalysis } from "../../worker/utils/hand";
import MentionLink from "./MentionLink.vue";
import UnblockSolutions from "./UnblockSolutions.vue";
import { cellMention, slotMention, useMentions, type Mention } from "../../js/mentions";
import { api } from "../../api";
import { workerController } from "../../worker";
import { postEvent } from "../../js/telemetry";
import { normalizeWord } from "../../worker/utils/normalize";
import { setFillNotice } from "../../js/fillNotice";
import "./steps.css";

const props = defineProps<{
  grid: Grid;
  blocked: BlockedSlot;
  analysis: HandAnalysis | null;
}>();
const emit = defineEmits<{
  (event: "focus", cell: Cell, dir: Direction): void;
  (event: "definition", cell: Cell): void;
  /** A proposal was applied to the grid: save, sync and re-analyse. */
  (event: "update"): void;
}>();
const { t } = useI18n();
const { hoverOn } = useMentions();

const bounds = computed(() => props.blocked.bounds);
const dir = computed(() => props.blocked.dir);
const causes = computed(() => props.blocked.causes);
const reason = computed(() => causes.value[0]?.reason ?? "clash");

const title = computed(() =>
  t(dir.value === "vertical" ? "fill.column" : "fill.row", { n: slotIndex(bounds.value, dir.value) })
);

function isCause(c: Cell) {
  return causes.value.some((b) => b.x === c.x && b.y === c.y);
}
function countOf(c: Cell) {
  const n = playableLetters(props.analysis, c);
  return n < 0 ? "–" : String(n);
}
function isDead(c: Cell) {
  return isCause(c) || (!c.text && playableLetters(props.analysis, c) === 0);
}

/** Square the solver blames, inside this slot (first one). */
const causeCell = computed<Cell | undefined>(() => bounds.value.cells.find(isCause) ?? bounds.value.cells.find(isDead));
const causeIndex = computed(() => Math.max(0, causeCell.value ? bounds.value.cells.indexOf(causeCell.value) : 0));

/** The other slot of a crossing clash, with both sides' letters. */
const clash = computed(() => {
  const b = causes.value.find((c) => c.reason === "clash" && c.otherSlotId !== undefined);
  const other = b && props.analysis?.slots[b.otherSlotId!];
  if (!b || !other) return null;
  const ob = props.grid.getBounds(other.start, other.direction);
  return {
    letters: b.letters ?? "",
    otherLetters: b.otherLetters ?? "",
    otherWord: slotPattern(ob),
    otherStart: ob.cells[0],
    otherBounds: ob,
    otherDir: other.direction,
  };
});

function shortLetters(letters: string) {
  if (!letters) return "∅";
  const list = [...letters];
  return list.length > 8 ? `${list.slice(0, 8).join(" ")} …` : list.join(" ");
}

/** Crossing words that fix a letter of this slot. */
const imposers = computed(() =>
  bounds.value.cells
    .filter((c) => c.text)
    .map((c) => {
      const b = crossingBounds(props.grid, c, dir.value);
      if (!b || b.cells.some((x) => !x.text)) return null;
      return {
        word: b.cells.map((x) => x.text).join(""),
        letter: c.text,
        mention: slotMention(b, Grid.perpendicular(dir.value)),
      };
    })
    .filter((x): x is { word: string; letter: string; mention: Mention } => !!x)
    .slice(0, 3)
);

/** The crossing word to reopen: the clashing one, else the filled one nearest the cause. */
const crossing = computed(() => {
  if (clash.value) {
    return {
      cell: clash.value.otherStart,
      dir: clash.value.otherDir,
      word: clash.value.otherWord,
      mention: slotMention(clash.value.otherBounds, clash.value.otherDir),
    };
  }
  const idx = causeIndex.value;
  const filled = bounds.value.cells
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.text && crossingBounds(props.grid, c, dir.value))
    .sort((a, b) => Math.abs(a.i - idx) - Math.abs(b.i - idx))[0];
  if (!filled) return null;
  const b = crossingBounds(props.grid, filled.c, dir.value)!;
  const d = Grid.perpendicular(dir.value);
  return { cell: b.cells[0], dir: d, word: slotPattern(b), mention: slotMention(b, d) };
});

/**
 * The word of a fully typed blocked slot — the one the dictionary is missing.
 *
 * Only offered when every square of the slot holds a letter (no `*` in the
 * pattern) and the slot is a word at all: then the block *is* "this word does not
 * exist", and adding it is a real way out. `null` hides the option.
 */
const missingWord = computed<string | null>(() => {
  const cells = bounds.value.cells;
  if (cells.length < 2) return null;
  if (cells.some((cell) => !cell.text)) return null;
  const word = normalizeWord(cells.map((cell) => cell.text).join(""));
  return word.length >= 2 ? word : null;
});

const adding = ref(false);

/**
 * Add the slot's word to the user dictionary and re-run the analysis.
 *
 * `WorkerController.addWords` rebuilds every worker's index (a few seconds),
 * makes every worker request wait for it, then emits `locale-changed`, which
 * is what makes `Editor` recompute the analysis — so the callout disappears
 * once the new dictionary says the word exists. That usually unmounts this
 * component, so progress and outcome go to the aside's notice (`fillNotice`),
 * not to local state. A failure is reported, never turned into a verdict.
 */
async function addToDictionary() {
  const word = missingWord.value;
  if (!word || adding.value) return;
  adding.value = true;
  setFillNotice({ kind: "progress", text: t("fill.notice.adding", { word }) });
  try {
    postEvent("create-word");
    await api.db.pushWord(word);
    const added = await workerController.addWords([word]);
    setFillNotice({
      kind: "success",
      text: added.length
        ? t("fill.addToDictionaryDone", { word })
        : t("fill.addToDictionaryKnown", { word }),
    });
  } catch (err) {
    setFillNotice({
      kind: "error",
      text: t("fill.addToDictionaryError", {
        error: err instanceof Error ? err.message : String(err),
      }),
    });
  } finally {
    adding.value = false;
  }
}

/** Restarts the solver's search when another blocked slot is shown. */
const searchKey = computed(() => `${bounds.value.start.x},${bounds.value.start.y},${dir.value}`);

/** Where a clue cell would cut the slot: the blamed square, or the middle when the slot is too long. */
const definitionCell = computed<Cell | undefined>(() => {
  const cells = bounds.value.cells;
  if (reason.value === "length") return cells[Math.floor(cells.length / 2)];
  return causeCell.value;
});
</script>
