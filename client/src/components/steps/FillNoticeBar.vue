<template>
  <!-- Feedback of a long action started from the aside (word added, unblock applied). -->
  <div v-if="fillNotice" :class="['callout', 'fill-notice', fillNotice.kind === 'error' && 'callout--error']"
    :role="fillNotice.kind === 'error' ? 'alert' : 'status'">
    <span v-if="fillNotice.kind === 'progress'" class="mf-spinner" aria-hidden="true"></span>
    <span class="step-note fill-notice-text">{{ fillNotice.text }}</span>
    <button v-if="fillNotice.kind !== 'progress'" type="button" class="link-btn"
      :aria-label="$t('fill.notice.dismiss')" @click="setFillNotice(null)">×</button>
  </div>
</template>

<script setup lang="ts">
import { fillNotice, setFillNotice } from "../../js/fillNotice";
import "./steps.css";
</script>

<style scoped>
.fill-notice {
  flex-direction: row;
  align-items: center;
  gap: 10px;
}

.fill-notice-text {
  flex: 1;
  color: var(--mf-ink);
}
</style>
