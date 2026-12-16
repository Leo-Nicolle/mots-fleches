<template>
  <n-modal v-model:show="show" :auto-focus="true" :mask-closable="true">
    <div class="mf-dialog" role="dialog" aria-modal="true" :aria-labelledby="titleId"
      :style="{ width: `min(${width}px, calc(100vw - 32px))` }">
      <div class="mf-dialog-head">
        <h2 :id="titleId">{{ title }}</h2>
        <button type="button" class="mf-dialog-close" :aria-label="$t('buttons.close')" @click="show = false">
          <n-icon size="20">
            <CloseIcon />
          </n-icon>
        </button>
      </div>
      <div class="mf-dialog-body">
        <!-- @slot Content of the dialog -->
        <slot></slot>
      </div>
      <div v-if="$slots.footer" class="mf-dialog-foot">
        <!-- @slot Actions, aligned right. One primary at most. -->
        <slot name="footer"></slot>
      </div>
    </div>
  </n-modal>
</template>

<script setup lang="ts">
import { CloseOutline as CloseIcon } from "@vicons/ionicons5";

/**
 * Dialog shell of the design: 600px, radius 16, title + close button,
 * footer on paper with actions aligned right.
 */
withDefaults(defineProps<{
  title: string;
  width?: number;
}>(), { width: 600 });
const show = defineModel<boolean>("show", { required: true });
const titleId = `mf-dlg-${Math.random().toString(36).slice(2, 9)}`;
</script>

<style>
.mf-dialog {
  background: var(--mf-surface);
  color: var(--mf-ink);
  font-family: var(--mf-font-ui);
  border-radius: 16px;
  box-shadow: 0 24px 60px -20px rgba(14, 47, 49, .55);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  max-height: calc(100vh - 48px);
}

.mf-dialog-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 20px 24px 0;
}

.mf-dialog-head h2 {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
}

.mf-dialog-close {
  font: inherit;
  cursor: pointer;
  width: 36px;
  height: 36px;
  border-radius: 9px;
  border: 0;
  background: transparent;
  color: var(--mf-ink-2);
  display: flex;
  align-items: center;
  justify-content: center;
}

.mf-dialog-close:hover {
  background: var(--mf-paper);
  color: var(--mf-ink);
}

.mf-dialog-body {
  padding: 18px 24px 22px;
  display: flex;
  flex-direction: column;
  gap: 18px;
  overflow-y: auto;
}

.mf-dialog-foot {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 10px;
  padding: 14px 24px;
  border-top: 1px solid var(--mf-line);
  background: var(--mf-paper);
}

.mf-dialog-foot .mf-btn--primary {
  font-size: 15px;
  padding: 0 18px;
}

.mf-dialog-foot-note {
  margin-right: auto;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--mf-ink-2);
}
</style>
