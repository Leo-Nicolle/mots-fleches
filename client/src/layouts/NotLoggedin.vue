<template>
  <Layout :show-login-button="false" :left-panel-width="0">
    <template v-slot:body>
      <div class="notloggedin">
        <n-card :title="title" class="notloggedincard">
          <template #default>
            <slot />
          </template>
          <template #footer>
            <n-collapse-transition :show="alert">
              <span class="alert"> {{ $t(`alert.${alert && alert.id}`) }}</span>
            </n-collapse-transition>
            <div class="auth-footer">
              <slot name="footer" />
            </div>
          </template>
          <template #action>
            <slot name="action" />
          </template>
        </n-card>
      </div>
    </template>
  </Layout>
</template>

<script setup lang="ts">
import { onUnmounted } from "vue";
import Layout from "./Main.vue";
import { useResponsive } from "../js/useResponsive";
const props = defineProps<{
  alert: { type: string; id: string } | false;
  title: string;
}>();
</script>

<style>
.notloggedincard {
  width: 100%;
  max-width: 450px;
  margin: 0;
}

@media screen and (max-width: 768px) {
  .notloggedincard {
    max-width: 350px;
  }
}

.n-scrollbar-content:has(> .notloggedin) {
  min-height: 100%;
}
.notloggedin {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 100%;
  width: 100%;
  box-sizing: border-box;
  padding: 2rem 1rem;
}
.auth-footer {
  display: flex;
  flex-direction: column;
  gap: 14px;
  align-items: stretch;
  width: 100%;
}

/* Shared by every auth page */
.auth-subtitle {
  margin: 0 0 4px;
  font-size: 15px;
  line-height: 1.5;
  color: var(--mf-ink-2);
}

.auth-label-row {
  display: inline-flex;
  align-items: baseline;
  gap: 10px;
}

.auth-link {
  font: inherit;
  cursor: pointer;
  background: none;
  border: none;
  padding: 0;
  color: var(--mf-primary);
  font-weight: 600;
  font-size: 14px;
}

.auth-link:hover {
  text-decoration: underline;
}

.auth-primary {
  width: 100%;
  height: 44px;
  font-size: 15px;
}

.auth-alt {
  margin: 0;
  font-size: 14px;
  text-align: center;
  color: var(--mf-ink-2);
}

.auth-divider {
  display: flex;
  align-items: center;
  gap: 12px;
  color: var(--mf-ink-2);
  font-size: 13px;
}

.auth-divider span {
  flex: 1;
  height: 1px;
  background: var(--mf-line);
}

.auth-local {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 16px;
  border-radius: 12px;
  background: var(--mf-paper);
  border: 1px solid var(--mf-line);
}

.auth-local .mf-btn {
  width: 100%;
  height: 44px;
}

.auth-local-hint {
  font-size: 13px;
  line-height: 1.45;
  color: var(--mf-ink-2);
  text-align: center;
}
</style>

