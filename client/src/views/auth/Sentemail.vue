<template>
  <Layout :title="''" :alert="false">
    <template #default>
      <div class="sent">
        <span class="sent-icon" aria-hidden="true">
          <n-icon size="28">
            <MailIcon />
          </n-icon>
        </span>
        <h1 class="sent-title">{{ $t("sentemail.title") }}</h1>
        <p class="auth-subtitle">
          {{ $t("sentemail.before") }}<b class="sent-email">{{ email }}</b>{{ $t("sentemail.after") }}
        </p>
        <p class="sent-hint">{{ $t("sentemail.hint") }}</p>
      </div>
    </template>
    <template #footer>
      <RouterLink to="/login" class="mf-btn auth-primary redirect-btn">{{ $t("sentemail.redirect") }}</RouterLink>
    </template>
  </Layout>
</template>

<script setup lang="ts">
import Layout from "../../layouts/NotLoggedin.vue";
import { RouterLink, useRoute } from "vue-router";
import { computed } from "vue";
import { MailOutline as MailIcon } from "@vicons/ionicons5";

const route = useRoute();
const email = computed(() => {
  try {
    return atob((route.params.hash as string) || "");
  } catch {
    return "";
  }
});
</script>

<style scoped>
.sent {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sent-icon {
  width: 56px;
  height: 56px;
  border-radius: 14px;
  background: var(--mf-primary-soft);
  color: var(--mf-primary);
  display: flex;
  align-items: center;
  justify-content: center;
}

.sent-title {
  margin: 6px 0 0;
  font-size: 26px;
  font-weight: 800;
  letter-spacing: -.02em;
}

.sent-email {
  color: var(--mf-ink);
}

.sent-hint {
  margin: 0;
  font-size: 13.5px;
  color: var(--mf-ink-2);
}
</style>
