<template>
  <Layout :title="showForgotPassword ? $t('forgot.title') : $t('login.title')" :alert="alert">
    <template #default>
      <p class="auth-subtitle">{{ showForgotPassword ? $t("forgot.subtitle") : $t("login.subtitle") }}</p>

      <n-form-item :label="$t('login.email')" path="login">
        <n-input role="login" type="text" placeholder="nom@exemple.fr" v-model:value="email" />
      </n-form-item>

      <template v-if="!showForgotPassword">
        <n-form-item path="password">
          <template #label>
            <span class="auth-label-row">
              {{ $t("login.password") }}
              <button type="button" class="auth-link" @click="onForgotPassword">{{ $t("login.forgot") }}</button>
            </span>
          </template>
          <n-input role="password" type="password" placeholder="" v-model:value="password"></n-input>
        </n-form-item>
      </template>
      <div v-if="showForgotPassword" ref="turnstileRef"></div>
    </template>

    <template #footer>
      <template v-if="!showForgotPassword">
        <button type="button" class="mf-btn mf-btn--primary auth-primary login-btn" @click="emailLogin">
          {{ $t("buttons.login") }}
        </button>
        <p class="auth-alt">
          {{ $t("login.noAccount") }}
          <button type="button" class="auth-link" @click="createAccount">{{ $t("login.createAccount") }}</button>
        </p>
        <div class="auth-divider" aria-hidden="true">
          <span></span>{{ $t("login.or") }}<span></span>
        </div>
        <div class="auth-local">
          <button type="button" class="mf-btn" @click="localMode">{{ $t("login.localMode") }}</button>
          <span class="auth-local-hint">{{ $t("login.localModeHint") }}</span>
        </div>
      </template>
      <template v-else>
        <button type="button" class="mf-btn mf-btn--primary auth-primary" :disabled="!canSendResetLink" @click="sendResetLink">
          {{ $t("forgot.send") }}
        </button>
        <p class="auth-alt">
          <button type="button" class="auth-link" @click="showForgotPassword = false">{{ $t("forgot.back") }}</button>
        </p>
      </template>
    </template>
  </Layout>
</template>

<script setup lang="ts">
import { ref, computed, nextTick } from "vue";
import { api } from "../../api";
import Layout from "../../layouts/NotLoggedin.vue";
import { useRoute, useRouter } from "vue-router";
import { useAlert } from "../../js/useAlert";
import { authErrorId } from "../../js/authErrors";
import { postEvent } from "../../js/telemetry";

const router = useRouter();
const email = ref<string>("");
const password = ref<string>("");
const { alert, setAlert } = useAlert();
const route = useRoute();

const showForgotPassword = ref(false);
const turnstileRef = ref<HTMLDivElement | null>(null);
const turnstileToken = ref<string | null>(null);
const canSendResetLink = computed(() => !!email.value && !!turnstileToken.value);

function redirect() {
  return router.push((route.query.redirect as string) || "/");
}

async function emailLogin() {
  try {
    const { accessToken, refreshToken } = await api.remote.signin(
      email.value,
      password.value
    );
    localStorage.setItem("accessToken", accessToken);
    localStorage.setItem("refreshToken", refreshToken);
    api.mode = "remote";
    api.syncOnLogin().catch(() => {}); // silent background sync
    postEvent("login");
    redirect();
  } catch (e) {
    alert.value = { type: "error", id: authErrorId(e, "wrongpassword") };
    setTimeout(() => {
      alert.value = false;
    }, 3000);
  }
}

function renderTurnstileWidget() {
  if (!turnstileRef.value || !(window as any).turnstile) return;
  (window as any).turnstile.render(turnstileRef.value, {
    sitekey: import.meta.env.VITE_TURNSTILE_SITE_KEY,
    callback: (token: string) => { turnstileToken.value = token; },
    "expired-callback": () => { turnstileToken.value = null; },
  });
}

function loadTurnstile() {
  if ((window as any).turnstile) {
    renderTurnstileWidget();
    return;
  }
  const script = document.createElement("script");
  script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  script.async = true;
  script.onload = renderTurnstileWidget;
  document.head.appendChild(script);
}

async function onForgotPassword() {
  showForgotPassword.value = true;
  await nextTick();
  loadTurnstile();
}

async function sendResetLink() {
  if (!email.value) {
    setAlert("error", "wrongpassword");
    return;
  }
  try {
    await api.remote.requestPasswordReset(email.value, turnstileToken.value || undefined);
    router.push(`/sentemail/${btoa(email.value)}`);
  } catch (e) {
    console.error(e);
    setAlert("error", authErrorId(e, "registerfailed"));
    (window as any).turnstile?.reset();
    turnstileToken.value = null;
  }
}

function createAccount() {
  router.push("/register");
}

async function localMode() {
  api.mode = "idb";
  redirect();
}
</script>
