<template>
  <Layout :breadcrumbs="breadcrumbs" :left-panel-width="0">
    <template #body>
      <div class="se-page">
        <aside class="se-aside" :aria-label="$t('styleEditor.settings')">
          <div class="se-head">
            <div class="se-heading">
              <h1>{{ style?.name }}</h1>
              <span v-if="usage" class="se-usage">{{ usage }}</span>
            </div>
            <StyleModal v-if="style && !readonly" v-model="style" mode="text" :usage="usage" />
          </div>
          <div class="se-kind" role="group" :aria-label="$t('styleEditor.kind')">
            <RouterLink :to="gridLink" :aria-current="kind === 'grid' ? 'page' : 'false'">{{ $t("styles.gridPage") }}</RouterLink>
            <RouterLink :to="solutionsLink" :aria-current="kind === 'solutions' ? 'page' : 'false'">{{ $t("styles.solutionPage") }}</RouterLink>
          </div>
          <p class="se-live">
            <span class="se-live-dot" aria-hidden="true"></span>
            {{ readonly ? $t("styleEditor.readonly") : $t("styleEditor.live") }}
          </p>
          <!-- @slot The collapsible sections of the form -->
          <slot name="form"></slot>
        </aside>
        <main class="se-main">
          <div class="se-toolbar">
            <!-- @slot Preview controls (grid picker, content toggle) -->
            <slot name="toolbar"></slot>
            <div class="se-zoom">
              <button type="button" :aria-label="$t('styleEditor.zoomOut')" @click="zoom = Math.max(0.4, +(zoom - 0.1).toFixed(1))">−</button>
              <span>{{ Math.round(zoom * 100) }} %</span>
              <button type="button" :aria-label="$t('styleEditor.zoomIn')" @click="zoom = Math.min(2, +(zoom + 0.1).toFixed(1))">+</button>
            </div>
          </div>
          <div class="se-preview" :style="{ zoom }">
            <!-- @slot The printed pages -->
            <slot name="preview"></slot>
          </div>
        </main>
      </div>
    </template>
  </Layout>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { RouterLink } from "vue-router";
import { useI18n } from "vue-i18n";
import type { GridStyle, SolutionStyle } from "grid";
import Layout from "./Main.vue";
import StyleModal from "../components/modals/StyleModal.vue";
import type { Breadcrumbs } from "../types";

/**
 * Style editor of the design: settings on the left (400px), the printed page
 * on a desk background on the right. Same frame for grid and solutions pages.
 */
const props = defineProps<{
  kind: "grid" | "solutions";
  usage?: string;
  readonly?: boolean;
  /** Id of the grid style the "Page de grille" switch opens */
  gridStyleId: string;
  /** Id of the solutions style the "Page de solutions" switch opens */
  solutionStyleId: string;
  /** Book whose grids the solutions page shows ("none" for all grids) */
  bookId?: string;
}>();
const style = defineModel<GridStyle | SolutionStyle | undefined>("style");
const zoom = ref(1);
const gridLink = computed(() => `/styles/${props.gridStyleId}`);
const solutionsLink = computed(() => `/solutions/${props.solutionStyleId}/${props.bookId || "none"}`);
const { t } = useI18n();
const breadcrumbs = computed<Breadcrumbs>(() => [
  { text: t("nav.styles"), to: "/styles" },
  { text: `${style.value?.name ?? ""} · ${t(props.kind === "grid" ? "styleEditor.crumbGrid" : "styleEditor.crumbSolutions")}` },
]);
</script>

<style>
.se-page {
  display: flex;
  flex-wrap: wrap;
  min-height: calc(100vh - 56px);
}

.se-aside {
  width: 400px;
  flex: 0 0 400px;
  max-width: 100%;
  background: var(--mf-surface);
  border-right: 1px solid var(--mf-line);
  padding: 22px 24px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.se-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 10px;
}

.se-heading {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.se-heading h1 {
  margin: 0;
  font-size: 22px;
  font-weight: 800;
  letter-spacing: -.02em;
  overflow-wrap: anywhere;
}

.se-usage {
  font-size: 13px;
  color: var(--mf-ink-2);
}

.se-head .mf-btn {
  height: 34px;
  padding: 0 10px;
  font-size: 13.5px;
}

.se-kind {
  display: flex;
  padding: 3px;
  border-radius: 10px;
  background: var(--mf-paper);
  border: 1px solid var(--mf-line);
}

.se-kind a {
  flex: 1;
  height: 34px;
  border-radius: 7px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  font-weight: 500;
  text-decoration: none;
  color: var(--mf-ink-2);
}

.se-kind a[aria-current="page"] {
  font-weight: 600;
  color: var(--mf-ink);
  background: var(--mf-surface);
  box-shadow: 0 1px 2px rgba(14, 47, 49, .18);
}

.se-live {
  margin: 0;
  font-size: 13px;
  line-height: 1.45;
  color: var(--mf-ink-2);
  display: flex;
  gap: 8px;
  align-items: center;
}

.se-live-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--mf-ok-dot);
  box-shadow: 0 0 0 1px var(--mf-ok);
  flex: none;
}

/* Collapsible sections of the style forms */
.se-section {
  border-top: 1px solid var(--mf-line);
}

.se-section:last-child {
  border-bottom: 1px solid var(--mf-line);
}

.se-section>summary {
  list-style: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 0;
  cursor: pointer;
}

.se-section>summary::-webkit-details-marker {
  display: none;
}

.se-section>summary::after {
  content: "";
  width: 8px;
  height: 8px;
  border-right: 1.5px solid var(--mf-ink-2);
  border-bottom: 1.5px solid var(--mf-ink-2);
  transform: rotate(45deg) translateY(-3px);
  transition: transform .15s;
  flex: none;
}

.se-section[open]>summary::after {
  transform: rotate(225deg) translateY(-2px);
}

.se-title {
  flex: 1;
  font-size: 15px;
  font-weight: 700;
}

.se-summary {
  font-family: var(--mf-font-mono);
  font-size: 11.5px;
  color: var(--mf-ink-2);
  text-align: right;
}

.se-rows {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 0 0 14px;
}

/* naive form items as « label left, control right » rows of 40px */
.se-rows .n-form-item {
  display: flex !important;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  min-height: 40px;
  grid-template-columns: none !important;
}

.se-rows .n-form-item .n-form-item-label {
  font-size: 14px;
  padding: 0 !important;
  width: auto !important;
  min-height: 0;
  color: var(--mf-ink);
}

.se-rows .n-form-item .n-form-item-blank {
  width: 168px;
  min-height: 0;
  flex: none;
  justify-content: flex-end;
}

.se-rows .n-form-item .n-form-item-feedback-wrapper {
  display: none;
}

.se-rows .n-input-number,
.se-rows .n-select {
  width: 168px;
}

.se-rows .n-color-picker {
  width: 120px;
}

.se-sub {
  margin: 10px 0 4px;
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: .02em;
  text-transform: uppercase;
  color: var(--mf-ink-2);
}

.se-help {
  margin: 2px 0 6px;
  font-size: 12px;
  color: var(--mf-ink-2);
}

.se-block {
  display: flex;
  flex-direction: column;
}

.se-main {
  flex: 999 1 560px;
  min-width: 0;
  background: var(--mf-desk);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20px;
  padding: 24px;
  box-sizing: border-box;
}

.se-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  justify-content: center;
}

.se-toolbar label {
  font-size: 13.5px;
  color: var(--mf-ink-2);
}

.se-toolbar select {
  height: 36px;
  border-radius: 8px;
  border: 1px solid var(--mf-line-strong);
  background: var(--mf-surface);
  font: inherit;
  font-size: 14px;
  color: var(--mf-ink);
  padding: 0 8px;
  max-width: 260px;
}

.se-seg {
  display: flex;
  padding: 3px;
  border-radius: 9px;
  background: var(--mf-surface);
  border: 1px solid var(--mf-line);
}

.se-seg button {
  font: inherit;
  cursor: pointer;
  height: 30px;
  padding: 0 10px;
  border-radius: 6px;
  border: 0;
  background: transparent;
  font-size: 13px;
  color: var(--mf-ink-2);
}

.se-seg button[aria-pressed="true"] {
  background: var(--mf-ink);
  color: var(--mf-paper);
  font-weight: 600;
}

.se-zoom {
  display: flex;
  align-items: center;
  gap: 6px;
  font-family: var(--mf-font-mono);
  font-size: 12px;
  color: var(--mf-ink-2);
}

.se-zoom span {
  min-width: 44px;
  text-align: center;
}

.se-zoom button {
  font: inherit;
  cursor: pointer;
  width: 30px;
  height: 30px;
  border-radius: 7px;
  border: 1px solid var(--mf-line-strong);
  background: var(--mf-surface);
  color: var(--mf-ink);
  font-size: 16px;
  line-height: 1;
}

.se-preview {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 24px;
}

.se-preview .paper {
  margin: 0;
  box-shadow: 0 1px 2px rgba(14, 47, 49, .12), 0 24px 50px -28px rgba(14, 47, 49, .45);
}
</style>
