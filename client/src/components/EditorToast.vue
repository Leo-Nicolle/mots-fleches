<template>
  <Transition name="mf-toast">
    <div v-if="text" class="mf-toast" role="status" aria-live="polite">
      <span class="mf-toast-text">{{ text }}</span>
      <button type="button" class="mf-toast-close" :aria-label="$t('history.close')" @click="emit('close')">×</button>
    </div>
  </Transition>
</template>

<script setup lang="ts">
/**
 * A short message in the editor's corner (the "you can now undo" tip, a
 * partial undo); the editor decides when it goes away.
 */
defineProps<{ text: string }>();
const emit = defineEmits<{ (event: "close"): void }>();
</script>

<style scoped>
.mf-toast {
  position: fixed;
  left: 24px;
  bottom: 24px;
  z-index: 1000;
  display: flex;
  align-items: flex-start;
  gap: 12px;
  max-width: min(420px, calc(100vw - 48px));
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--mf-ink);
  color: var(--mf-surface);
  font-size: 13.5px;
  line-height: 1.4;
  box-shadow: 0 8px 24px rgba(0, 0, 0, .18);
}

.mf-toast-close {
  font: inherit;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  border: 0;
  padding: 0 2px;
  background: transparent;
  color: inherit;
  opacity: .7;
}

.mf-toast-close:hover {
  opacity: 1;
}

.mf-toast-enter-active,
.mf-toast-leave-active {
  transition: opacity .2s, transform .2s;
}

.mf-toast-enter-from,
.mf-toast-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
</style>
