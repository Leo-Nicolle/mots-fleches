<template>
  <div class="editor-layout">
    <header class="editor-header">
      <router-link :to="back.to" class="mf-hbtn editor-back">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
          <path d="M10 3L5 8l5 5" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"
            stroke-linejoin="round" />
        </svg>
        <span v-if="screenSize !== 'phone'">{{ back.text }}</span>
      </router-link>
      <div class="editor-title">
        <h1>{{ title }}</h1>
        <span class="mf-mono editor-size">{{ size }}</span>
        <!-- @slot Next to the title (grid settings) -->
        <slot name="title-actions"></slot>
      </div>
      <span class="mf-hstatus">
        <span :class="['mf-hstatus-dot', saveDotClass]" aria-hidden="true"></span>
        <span v-if="screenSize !== 'phone'">{{ saveText }}</span>
      </span>
      <div class="editor-header-spacer"></div>
      <div v-if="remoteUsers && remoteUsers.length" class="editor-collab" :aria-label="$t('collab.present')">
        <span class="editor-avatars">
          <span v-for="user in remoteUsers" :key="user.clientId" class="editor-avatar" :style="{ background: user.color }"
            :title="user.name">{{ user.name.slice(0, 2).toUpperCase() }}</span>
        </span>
        <span v-if="collabLine && screenSize === 'desktop'" class="editor-collab-line">{{ collabLine }}</span>
      </div>
      <ShortcutHelp auto-open :label="$t('editor.help')" />
      <router-link :to="stepLink('export')" class="mf-hbtn mf-hbtn--accent">{{ $t("steps.export") }}</router-link>
    </header>

    <nav class="step-bar" :aria-label="$t('editor.steps')">
      <router-link v-for="(s, i) in steps" :key="s" :to="stepLink(s)" class="step-link"
        :aria-current="s === step ? 'step' : undefined">
        <span class="step-num mf-mono">{{ i + 1 }}</span>
        <span class="step-text">
          <span class="step-label">{{ $t(`steps.${s}`) }}</span>
          <span v-if="info[s]" class="step-sub">
            <span :class="['mf-mono', 'step-count', info[s]?.tone && `step-count--${info[s]?.tone}`]">{{ info[s]?.count }}</span>
            <span v-if="info[s]?.badge" class="step-badge">
              <span aria-hidden="true" class="step-badge-dot"></span>{{ info[s]?.badge }}
            </span>
          </span>
        </span>
      </router-link>
    </nav>

    <div class="editor-body">
      <main class="editor-main scroll" @scroll="(e) => emit('scroll', e)">
        <!-- @slot The grid and everything around it -->
        <slot name="main"></slot>
      </main>
      <aside v-if="screenSize !== 'phone'" class="editor-aside scroll" :aria-label="$t(`steps.${step}`)">
        <!-- @slot Panel of the current step -->
        <slot name="aside"></slot>
      </aside>
      <template v-else>
        <button type="button" class="mf-btn mf-btn--primary editor-aside-toggle" @click="showDrawer = true">
          {{ $t(`steps.${step}`) }}
        </button>
        <n-drawer v-model:show="showDrawer" placement="bottom" height="70vh">
          <n-drawer-content>
            <div class="editor-aside editor-aside--drawer">
              <slot name="aside"></slot>
            </div>
          </n-drawer-content>
        </n-drawer>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { useRoute } from "vue-router";
import ShortcutHelp from "../components/ShortcutHelp.vue";
import { steps, type Step } from "../types";
import type { CollabStatus, RemoteUser } from "../js/useCollab";
import { useResponsive } from "../js/useResponsive";

export type StepInfo = {
  /** short mono count under the label, e.g. "24 / 33 lettres" */
  count: string;
  /**
   * Colour of the count: `error` for a point that must be fixed, `warn` for an
   * advisory one (the check step's *définition accordée* list, which never
   * blocks the export).
   */
  tone?: "error" | "warn";
  /** warning badge, e.g. "1 colonne impossible" */
  badge?: string;
};

const props = defineProps<{
  title: string;
  size: string;
  step: Step;
  back: { to: string; text: string };
  info: Partial<Record<Step, StepInfo>>;
  collabStatus?: CollabStatus;
  remoteUsers?: RemoteUser[];
  collabLine?: string;
  saveText: string;
}>();
const emit = defineEmits<{ (event: "scroll", e: Event): void }>();

const route = useRoute();
const { screenSize, cleanupUseResponsive } = useResponsive();
const showDrawer = ref(false);
onBeforeUnmount(() => cleanupUseResponsive());

const saveDotClass = computed(() =>
  props.collabStatus === "connecting" ? "mf-hstatus-dot--local"
    : props.collabStatus === "disconnected" ? "mf-hstatus-dot--off" : ""
);

function stepLink(s: Step) {
  return { name: route.name ?? undefined, params: { ...route.params, step: s }, query: route.query };
}
</script>

<style>
.editor-layout {
  height: 100vh;
  width: 100vw;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--mf-paper);
}

.editor-header {
  height: 56px;
  flex: 0 0 56px;
  background: var(--mf-ink);
  color: var(--mf-paper);
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 0 20px;
  box-sizing: border-box;
}

.editor-back {
  padding: 0 10px 0 6px;
}

.editor-title {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}

.editor-title h1 {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
  letter-spacing: -.01em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.editor-title .n-button {
  color: var(--mf-paper);
  align-self: center;
}

.editor-size {
  font-size: 12px;
  color: var(--mf-accent);
  white-space: nowrap;
}

.mf-hstatus-dot--off {
  background: var(--mf-ink-3);
}

.editor-header-spacer {
  flex: 1;
}

.editor-collab {
  display: flex;
  align-items: center;
  gap: 8px;
}

.editor-avatars {
  display: flex;
}

.editor-avatar {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 0 0 2px var(--mf-ink);
}

.editor-avatar+.editor-avatar {
  margin-left: -6px;
}

.editor-collab-line {
  font-size: 12px;
  color: rgba(243, 247, 246, .7);
  white-space: nowrap;
}

.step-bar {
  display: flex;
  flex: 0 0 auto;
  border-bottom: 1px solid var(--mf-line);
  background: var(--mf-paper);
  overflow-x: auto;
}

.step-link {
  flex: 1;
  min-width: 150px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 20px;
  height: 64px;
  text-decoration: none;
  color: var(--mf-ink);
  border-right: 1px solid var(--mf-line);
}

.step-link:last-child {
  border-right: none;
}

.step-link:hover {
  color: var(--mf-ink);
  background: rgba(255, 255, 255, .6);
}

.step-link[aria-current="step"] {
  background: var(--mf-surface);
  box-shadow: inset 0 -3px 0 var(--mf-primary);
}

.step-num {
  width: 26px;
  height: 26px;
  flex: 0 0 26px;
  border-radius: 50%;
  background: var(--mf-surface);
  color: var(--mf-ink-2);
  border: 1px solid var(--mf-line-strong);
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 600;
}

.step-link[aria-current="step"] .step-num {
  background: var(--mf-primary);
  border-color: var(--mf-primary);
  color: #fff;
}

.step-text {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.step-label {
  font-size: 15px;
  font-weight: 600;
}

.step-link[aria-current="step"] .step-label {
  font-weight: 700;
}

.step-sub {
  display: flex;
  gap: 10px;
  align-items: center;
  white-space: nowrap;
}

.step-count {
  font-size: 12px;
  color: var(--mf-ink-2);
}

.step-count--error {
  color: var(--mf-error);
  font-weight: 600;
}

.step-count--warn {
  color: var(--mf-warn);
  font-weight: 600;
}

.step-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--mf-blocked);
  font-weight: 600;
}

.step-badge-dot {
  width: 8px;
  height: 8px;
  border-radius: 2px;
  background: var(--mf-blocked-dot);
  box-shadow: 0 0 0 1px var(--mf-blocked);
}

.editor-body {
  flex: 1;
  display: flex;
  min-height: 0;
}

.editor-main {
  flex: 1;
  min-width: 0;
  overflow: auto;
  position: relative;
}

.editor-aside {
  width: 372px;
  flex: 0 0 372px;
  background: var(--mf-surface);
  border-left: 1px solid var(--mf-line);
  padding: 22px 24px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 18px;
  min-height: 0;
  overflow-y: auto;
}

/* Some panels (the theme word picker) need more room. */
.editor-aside:has(.aside-wide) {
  width: 520px;
  flex-basis: 520px;
}

.editor-aside>* {
  flex-shrink: 0;
}

.editor-aside--drawer {
  width: 100%;
  border: none;
  padding: 0;
}

.editor-aside-toggle {
  position: fixed;
  bottom: 16px;
  right: 16px;
  z-index: 20;
}
</style>
