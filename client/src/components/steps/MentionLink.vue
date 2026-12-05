<template>
  <button type="button" class="mention-link" v-on="hoverOn(targets)" @click.stop="go(goTo ?? targets[0], step)">
    <slot />
  </button>
</template>

<script setup lang="ts">
import type { Step } from "../../types";
import { useMentions, type Mention } from "../../js/mentions";

/** A word or cell named in the aside: hover outlines it, click moves the cursor there. */
defineProps<{
  targets: Mention[];
  /** where a click puts the cursor, when not on the first target */
  goTo?: Mention;
  /** step to open along with the cursor move */
  step?: Step;
}>();
const { hoverOn, go } = useMentions();
</script>

<style scoped>
.mention-link {
  font: inherit;
  color: inherit;
  background: none;
  border: none;
  padding: 0;
  margin: 0;
  text-align: inherit;
  cursor: pointer;
  text-decoration: underline dotted;
  text-underline-offset: 3px;
  text-decoration-thickness: 1px;
}

.mention-link:hover,
.mention-link:focus-visible {
  color: var(--mf-primary);
  text-decoration-style: solid;
}
</style>
