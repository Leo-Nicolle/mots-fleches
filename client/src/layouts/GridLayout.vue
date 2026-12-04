<template>
  <Layout :breadcrumbs="breadcrumbs" :left-panel-width="0">
    <template v-slot:body>
      <main class="list-page">
        <div class="list-head">
          <div class="list-heading">
            <h1>{{ title }}</h1>
            <p v-if="subtitle">{{ subtitle }}</p>
          </div>
          <button v-if="hasCreateButton" type="button" class="mf-btn mf-btn--primary" @click="onCreate">
            <n-icon size="18">
              <AddIcon />
            </n-icon>
            {{ createLabel || $t("buttons.create") }}
          </button>
        </div>

        <div class="list-toolbar">
          <!-- @slot Filters (chips) shown on the left of the toolbar -->
          <slot name="filters"></slot>
          <div class="list-actions">
            <!-- @slot Actions on the whole list or the selection -->
            <slot name="left-panel"></slot>
            <button v-if="hasDeleteButton && selectedElements.length" type="button" class="mf-btn mf-btn--danger"
              @click="deleteVisible = true">
              {{ $t("buttons.delete") }} ({{ selectedElements.length }})
            </button>
          </div>
        </div>

        <div v-if="!eltList.length" class="empty-state">
          <h2>{{ $t("empty.title") }}</h2>
          <p>{{ $t("empty.hint") }}</p>
        </div>

        <div class="card-grid">
          <article v-for="(elt, i) in eltList" :key="elt.id ?? i" class="list-card"
            :class="{ 'list-card--selected': selected[i] }">
            <component :is="getLink ? RouterLink : 'div'" :to="getLink ? getLink(elt) : undefined" class="list-card-thumb">
              <!-- @slot Thumbnail / body of the card -->
              <slot name="card-body" :elt="elt" :i="i"> </slot>
            </component>
            <div class="list-card-info">
              <div class="card-title">
                <!-- @slot Title row of the card -->
                <slot name="card-title" :elt="elt" :i="i"> </slot>
                <n-checkbox class="checkbox" :aria-label="$t('buttons.select')" v-model:checked="selected[i]" />
              </div>
              <!-- @slot Status / meta line of the card -->
              <slot name="card-meta" :elt="elt" :i="i"></slot>
            </div>
          </article>
        </div>
        <n-modal preset="dialog" :title="`${$t('buttons.delete')} ?`" :showIcon="false" v-model:show="deleteVisible">
          <template #action>
            <n-button @click="deleteVisible = false">{{ $t("buttons.no") }}</n-button>
            <n-button @click="onDel" type="error">{{ $t("buttons.yes") }}</n-button>
          </template>
        </n-modal>
      </main>
    </template>
  </Layout>
</template>

<script setup lang="ts">
import { ref, watchEffect, watch, computed } from "vue";
import { RouterLink } from "vue-router";
import { AddOutline as AddIcon } from "@vicons/ionicons5";
import Layout from "./Main.vue";
import { Breadcrumbs } from "../types";

/**
 * Component used to display a list of elements as cards.
 * And to create, delete and select elements.
 */
const props = defineProps<{
  /** Page heading */
  title: string;
  /** Line under the heading */
  subtitle?: string;
  /** Label of the create button */
  createLabel?: string;
  /**
   * List of elements to display
   */
  eltList: any[];
  /**
   * Whether to display a create button
   */
  hasCreateButton: boolean;
  /**
   * Whether to display a delete button
   */
  hasDeleteButton: boolean;
  /**
   * Callback to create a new element
   */
  onCreate?: () => void;
  /**
   * Callback to delete selected elements
   */
  onDelete: (selected: any[]) => Promise<unknown>;
  /**
   * link to open when element is clicked
   */
  getLink?: (elt: any) => string;
  breadcrumbs?: Breadcrumbs;
}>();
const selected = ref<boolean[]>([]);
const selectedElements = computed(() =>
  props.eltList.filter((_, i) => selected.value[i])
);
const deleteVisible = ref<boolean>(false);
const emit = defineEmits<{
  (event: "select", value: any[]): void;
}>();
function onDel() {
  props.onDelete(selectedElements.value).then(() => {
    deleteVisible.value = false;
  });
}
watchEffect(() => {
  selected.value = props.eltList.map(() => false);
});
watch(selectedElements, () => {
  emit("select", selectedElements.value);
});
</script>

<style>
.list-page {
  max-width: 1200px;
  margin: 0 auto;
  padding: 40px 32px 56px;
  display: flex;
  flex-direction: column;
  gap: 24px;
  box-sizing: border-box;
}

.list-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.list-heading {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.list-heading h1 {
  margin: 0;
  font-size: 34px;
  font-weight: 800;
  letter-spacing: -.025em;
}

.list-heading p {
  margin: 0;
  font-size: 15px;
  color: var(--mf-ink-2);
}

.list-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.list-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
  margin-left: auto;
}

.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(320px, 100%), 1fr));
  gap: 20px;
}

.list-card {
  display: flex;
  flex-direction: column;
  border-radius: var(--mf-radius-card);
  background: var(--mf-surface);
  border: 1px solid var(--mf-line);
  overflow: hidden;
  transition: border-color .15s, box-shadow .15s;
}

.list-card:hover {
  border-color: var(--mf-line-strong);
  box-shadow: 0 12px 28px -20px rgba(43, 11, 23, .45);
}

.list-card--selected {
  border-color: var(--mf-primary);
}

.list-card-thumb {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 200px;
  background: var(--mf-paper);
  border-bottom: 1px solid var(--mf-line);
  color: var(--mf-ink-2);
  overflow: hidden;
  text-decoration: none;
}

.list-card-info {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px 16px 16px;
}

.card-title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.card-title h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -.01em;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-title .checkbox {
  margin-left: auto;
}

.empty-state {
  text-align: center;
  padding: 40px 20px;
  color: var(--mf-ink-2);
  border: 1px dashed var(--mf-line-strong);
  border-radius: var(--mf-radius-card);
}

.empty-state h2 {
  margin: 0 0 8px;
  font-size: 20px;
  color: var(--mf-ink);
}

.n-dialog .n-dialog__action {
  display: flex;
  flex-direction: row;
  padding-top: 50px;
  justify-content: space-between;
  width: 100%;
}

.preview {
  width: 170px;
  height: 170px;
  max-width: 170px;
  max-height: 170px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* Filter chips */
.mf-chips {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.mf-chip {
  font: inherit;
  cursor: pointer;
  height: 36px;
  padding: 0 14px;
  border-radius: 18px;
  border: 1px solid var(--mf-line-strong);
  background: var(--mf-surface);
  color: var(--mf-ink);
  font-size: 14px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.mf-chip[aria-pressed="true"] {
  border-color: var(--mf-ink);
  background: var(--mf-ink);
  color: var(--mf-paper);
  font-weight: 600;
}

.mf-chip-count {
  font-family: var(--mf-font-mono);
  font-size: 12px;
  opacity: .75;
}
</style>
