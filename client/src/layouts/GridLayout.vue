<template>
  <Layout :breadcrumbs="breadcrumbs" :left-panel-width="0">
    <template v-slot:body>
      <main class="list-page">
        <div class="list-head">
          <div class="list-heading">
            <h1>{{ title }}</h1>
            <p v-if="subtitle">{{ subtitle }}</p>
          </div>
          <div class="list-head-actions">
            <!-- @slot Buttons right of the heading. Defaults to the create button. -->
            <slot name="actions">
              <button v-if="hasCreateButton" type="button" class="mf-btn mf-btn--primary mf-btn--lg" @click="onCreate">
                <n-icon size="18">
                  <AddIcon />
                </n-icon>
                {{ createLabel || $t("buttons.create") }}
              </button>
            </slot>
          </div>
        </div>

        <!-- @slot Content between the heading and the list (settings, banner…) -->
        <slot name="intro"></slot>

        <div v-if="$slots.filters || $slots.toolbar" class="list-toolbar">
          <!-- @slot Filters (chips) shown on the left of the toolbar -->
          <slot name="filters"></slot>
          <div class="list-actions">
            <!-- @slot Actions on the right of the toolbar -->
            <slot name="toolbar"></slot>
          </div>
        </div>

        <div v-if="selectedElements.length" class="selection-bar" role="toolbar" :aria-label="$t('list.selectionActions')">
          <span class="selection-count">
            <span class="mf-mono">{{ selectedElements.length }}</span>
            {{ $t("list.selected", {}, selectedElements.length) }}
          </span>
          <!-- @slot Actions on the selected elements -->
          <slot name="selection" :selected="selectedElements" :clear="clearSelection"></slot>
          <button v-if="hasDeleteButton" type="button" class="mf-selbtn" @click="deleteVisible = true">
            <n-icon size="17">
              <TrashIcon />
            </n-icon>
            {{ $t("buttons.delete") }}
          </button>
          <button type="button" class="mf-selbtn mf-selbtn--icon" :aria-label="$t('list.clearSelection')"
            @click="clearSelection">
            <n-icon size="18">
              <CloseIcon />
            </n-icon>
          </button>
        </div>

        <template v-if="!eltList.length">
          <!-- @slot Shown when the list is empty -->
          <slot name="empty">
            <section class="mf-empty">
              <h2>{{ $t("empty.title") }}</h2>
              <p>{{ $t("empty.hint") }}</p>
            </section>
          </slot>
        </template>

        <div v-if="eltList.length || $slots['after-cards']" class="card-grid">
          <article v-for="(elt, i) in eltList" :key="keyOf(elt, i)" class="list-card"
            :class="{ 'list-card--selected': isSelected(elt, i), 'list-card--drop': dropIndex === i }"
            :draggable="draggable ? 'true' : undefined" @dragstart="onDragStart(i, $event)"
            @dragover="onDragOver(i, $event)" @dragleave="dropIndex = -1" @drop="onDrop(i, $event)"
            @dragend="dragIndex = -1; dropIndex = -1">
            <component :is="getLink ? RouterLink : 'div'" :to="getLink ? getLink(elt) : undefined" class="list-card-thumb"
              :aria-label="getLink && labelOf ? $t('list.open', { title: labelOf(elt) }) : undefined"
              :draggable="draggable ? 'false' : undefined">
              <!-- @slot Thumbnail / body of the card -->
              <slot name="card-body" :elt="elt" :i="i"> </slot>
            </component>
            <!-- @slot Top-left corner of the card (order number…) -->
            <slot name="card-corner" :elt="elt" :i="i"></slot>
            <label v-if="selectable" class="list-card-check">
              <input type="checkbox" :checked="isSelected(elt, i)"
                :aria-label="labelOf ? $t('list.select', { title: labelOf(elt) }) : $t('buttons.select')"
                @change="toggle(elt, i)" />
            </label>
            <div class="list-card-info">
              <div class="card-title">
                <!-- @slot Title row of the card -->
                <slot name="card-title" :elt="elt" :i="i"> </slot>
              </div>
              <!-- @slot Status / meta line of the card -->
              <slot name="card-meta" :elt="elt" :i="i"></slot>
            </div>
          </article>
          <!-- @slot Extra tile after the cards ("new book"…) -->
          <slot name="after-cards"></slot>
        </div>
        <MfDialog v-model:show="deleteVisible" :width="480"
          :title="$t('list.deleteTitle', { n: selectedElements.length }, selectedElements.length)">
          <p class="mf-help">{{ $t("list.deleteHint") }}</p>
          <template #footer>
            <button type="button" class="mf-btn" @click="deleteVisible = false">{{ $t("buttons.cancel") }}</button>
            <button type="button" class="mf-btn mf-btn--primary list-danger" @click="onDel">{{ $t("buttons.delete") }}</button>
          </template>
        </MfDialog>
      </main>
    </template>
  </Layout>
</template>

<script setup lang="ts">
import { ref, watch, computed } from "vue";
import { RouterLink } from "vue-router";
import { AddOutline as AddIcon, TrashOutline as TrashIcon, CloseOutline as CloseIcon } from "@vicons/ionicons5";
import Layout from "./Main.vue";
import MfDialog from "../components/modals/MfDialog.vue";
import { Breadcrumbs } from "../types";

/**
 * Component used to display a list of elements as cards.
 * And to create, delete and select elements.
 */
const props = withDefaults(defineProps<{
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
  hasCreateButton?: boolean;
  /**
   * Whether to display a delete button
   */
  hasDeleteButton?: boolean;
  /** Cards have a checkbox */
  selectable?: boolean;
  /** Cards can be reordered by dragging; emits `reorder`. */
  draggable?: boolean;
  /**
   * Callback to create a new element
   */
  onCreate?: () => void;
  /**
   * Callback to delete selected elements
   */
  onDelete?: (selected: any[]) => Promise<unknown>;
  /**
   * link to open when element is clicked
   */
  getLink?: (elt: any) => string;
  /** Name of an element, for the accessible labels of its card */
  labelOf?: (elt: any) => string;
  breadcrumbs?: Breadcrumbs;
}>(), { selectable: true, hasCreateButton: false, hasDeleteButton: false });
const emit = defineEmits<{
  (event: "select", value: any[]): void;
  (event: "reorder", from: number, to: number): void;
}>();

function keyOf(elt: any, i: number) {
  return elt?.id ?? i;
}
const selectedKeys = ref(new Set<unknown>());
const selectedElements = computed(() =>
  props.eltList.filter((elt, i) => selectedKeys.value.has(keyOf(elt, i)))
);
function isSelected(elt: any, i: number) {
  return selectedKeys.value.has(keyOf(elt, i));
}
function toggle(elt: any, i: number) {
  const k = keyOf(elt, i);
  const next = new Set(selectedKeys.value);
  if (next.has(k)) next.delete(k);
  else next.add(k);
  selectedKeys.value = next;
}
function clearSelection() {
  selectedKeys.value = new Set();
}
// Keep only the keys still in the list (filters, deletions…).
watch(() => props.eltList, (list) => {
  const keys = new Set(list.map(keyOf));
  const kept = [...selectedKeys.value].filter((k) => keys.has(k));
  if (kept.length !== selectedKeys.value.size) selectedKeys.value = new Set(kept);
});
watch(selectedElements, () => {
  emit("select", selectedElements.value);
});

const deleteVisible = ref<boolean>(false);
function onDel() {
  if (!props.onDelete) return;
  props.onDelete(selectedElements.value).then(() => {
    deleteVisible.value = false;
    clearSelection();
  });
}

const dragIndex = ref(-1);
const dropIndex = ref(-1);
function onDragStart(i: number, e: DragEvent) {
  if (!props.draggable) return;
  dragIndex.value = i;
  e.dataTransfer?.setData("text/plain", String(i));
  if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
}
function onDragOver(i: number, e: DragEvent) {
  if (!props.draggable || dragIndex.value < 0) return;
  e.preventDefault();
  dropIndex.value = i;
}
function onDrop(i: number, e: DragEvent) {
  if (!props.draggable || dragIndex.value < 0) return;
  e.preventDefault();
  if (dragIndex.value !== i) emit("reorder", dragIndex.value, i);
  dragIndex.value = -1;
  dropIndex.value = -1;
}

defineExpose({ clearSelection });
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

.list-head-actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

.list-card {
  position: relative;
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
  box-shadow: 0 12px 28px -20px rgba(14, 47, 49, .45);
}

.list-card--selected,
.list-card--selected:hover {
  border-color: var(--mf-primary);
  box-shadow: 0 0 0 2px var(--mf-primary);
}

.list-card--drop {
  box-shadow: -6px 0 0 -2px var(--mf-primary);
}

.list-card[draggable="true"] {
  cursor: grab;
}

.list-card-thumb {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 176px;
  background: var(--mf-paper);
  border-bottom: 1px solid var(--mf-line);
  color: var(--mf-ink-2);
  overflow: hidden;
  text-decoration: none;
}

.list-card--selected .list-card-thumb {
  background: var(--mf-primary-soft);
}

/* The serialized grid SVG is full-size; scale it down to fit the card. */
.list-card-thumb .preview>span {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
}

.list-card-thumb svg {
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: 100%;
}

.list-card-check {
  position: absolute;
  right: 10px;
  top: 10px;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: var(--mf-surface);
  border: 1px solid var(--mf-line-strong);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-sizing: border-box;
}

.list-card--selected .list-card-check {
  border-color: var(--mf-primary);
}

.list-card-check input {
  width: 18px;
  height: 18px;
  margin: 0;
  accent-color: var(--mf-primary);
  cursor: pointer;
}

.list-card-corner {
  position: absolute;
  left: 12px;
  top: 12px;
  min-width: 28px;
  height: 28px;
  padding: 0 8px;
  box-sizing: border-box;
  border-radius: 14px;
  background: var(--mf-ink);
  color: var(--mf-paper);
  font-family: var(--mf-font-mono);
  font-size: 13px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
}

.list-card-info {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px 18px 18px;
}

.card-title {
  display: flex;
  align-items: center;
  gap: 10px;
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

.card-title h2 a {
  color: var(--mf-ink);
  text-decoration: none;
}

.card-title h2 a:hover {
  text-decoration: underline;
}

.card-line {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 13px;
  color: var(--mf-ink-2);
}

.card-date {
  font-size: 12.5px;
  color: var(--mf-ink-2);
  white-space: nowrap;
}

.selection-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 12px 10px 18px;
  border-radius: 12px;
  background: var(--mf-ink);
  color: var(--mf-paper);
}

.selection-count {
  font-size: 14px;
  font-weight: 600;
  margin-right: 6px;
}

.mf-selbtn {
  font: inherit;
  cursor: pointer;
  height: 36px;
  padding: 0 12px;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 14px;
  font-weight: 500;
  color: var(--mf-paper);
  background: transparent;
  text-decoration: none;
  border: 1px solid rgba(243, 247, 246, .22);
  box-sizing: border-box;
  white-space: nowrap;
}

.mf-selbtn:hover {
  color: var(--mf-paper);
  background: rgba(243, 247, 246, .08);
}

.mf-selbtn--icon {
  width: 36px;
  padding: 0;
  justify-content: center;
  border: 0;
  margin-left: auto;
}

.list-danger,
.list-danger:hover {
  background: var(--mf-error);
  border-color: var(--mf-error);
}

/* Banner (local mode…) */
.list-banner {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px 16px;
  border-radius: 12px;
  background: var(--mf-surface);
  border: 1px solid var(--mf-line);
  font-size: 14px;
  color: var(--mf-ink);
}

.list-banner-text {
  flex: 1;
  min-width: 240px;
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.list-banner-close {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: 0;
  background: transparent;
  color: var(--mf-ink-2);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

/* Three ways to start (empty grids page) */
.mf-doors {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr));
  gap: 16px;
}

.mf-door {
  font: inherit;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 22px;
  border-radius: 14px;
  background: var(--mf-surface);
  border: 1px solid var(--mf-line);
  text-decoration: none;
  color: var(--mf-ink);
  text-align: left;
}

.mf-door:hover {
  border-color: var(--mf-line-strong);
  color: var(--mf-ink);
}

.mf-door-icon {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: var(--mf-primary-soft);
  color: var(--mf-primary);
  display: flex;
  align-items: center;
  justify-content: center;
}

.mf-door-icon--theme {
  background: var(--mf-magenta-soft);
}

.mf-door-icon--theme>span {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--mf-magenta);
}

.mf-door-icon--import {
  background: var(--mf-accent-soft);
  color: var(--mf-on-accent);
}

.mf-door-title {
  font-size: 17px;
  font-weight: 700;
}

.mf-door-desc {
  font-size: 14px;
  line-height: 1.5;
  color: var(--mf-ink-2);
}

/* Dashed tile after the cards */
.list-add-tile {
  font: inherit;
  cursor: pointer;
  min-height: 300px;
  border-radius: 14px;
  border: 1.5px dashed var(--mf-line-strong);
  background: transparent;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--mf-ink-2);
  font-size: 15px;
  font-weight: 600;
}

.list-add-tile:hover {
  border-color: var(--mf-primary);
  color: var(--mf-primary);
}

.list-sort {
  font-size: 13px;
  color: var(--mf-ink-2);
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
