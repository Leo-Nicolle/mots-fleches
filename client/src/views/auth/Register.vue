<template>
  <Layout :title="$t('register.createAccount')" :alert="alert">
    <template #default>
      <p class="auth-subtitle">{{ $t("register.subtitle") }}</p>

      <n-form-item :label="$t('register.pseudo')" path="pseudo">
        <n-input type="text" autocomplete="nickname" :placeholder="$t('register.pseudoPlaceholder')" v-model:value="pseudo" />
      </n-form-item>
      <n-form-item :label="$t('register.email')" path="login">
        <n-input type="email" autocomplete="email" placeholder="nom@exemple.fr" v-model:value="email" />
      </n-form-item>
      <n-form-item :label="$t('register.password')" path="password">
        <n-input type="password" autocomplete="new-password" placeholder="" v-model:value="password"></n-input>
      </n-form-item>
      <n-form-item :label="$t('register.confirmPassword')" path="password">
        <n-input type="password" autocomplete="new-password" placeholder="" v-model:value="passwordcheck"></n-input>
      </n-form-item>
      <div ref="turnstileRef"></div>
    </template>
    <template #footer>
      <button type="button" class="mf-btn mf-btn--primary auth-primary" @click="register">
        {{ $t("register.createAccount") }}
      </button>
      <p class="auth-alt">
        {{ $t("register.hasAccount") }}
        <button type="button" class="auth-link" @click="cancel">{{ $t("register.signIn") }}</button>
      </p>
    </template>
  </Layout>
</template>

<script setup lang="ts">
import { ref, onMounted } from "vue";
import { api } from "../../api";
import Layout from "../../layouts/NotLoggedin.vue";
import { useRouter } from "vue-router";
import { useAlert } from "../../js/useAlert";
import { authErrorId } from "../../js/authErrors";
import { postEvent } from "../../js/telemetry";
const router = useRouter();
const pseudo = ref<string>("");
const email = ref<string>("");
const password = ref<string>("");
const passwordcheck = ref<string>("");
const turnstileRef = ref<HTMLDivElement | null>(null);
const turnstileToken = ref<string | null>(null);

const { alert, setAlert } = useAlert();
function renderWidget() {
  if (!turnstileRef.value) return;
  (window as any).turnstile.render(turnstileRef.value, {
    sitekey: import.meta.env.VITE_TURNSTILE_SITE_KEY,
    callback: (token: string) => { turnstileToken.value = token; },
    "expired-callback": () => { turnstileToken.value = null; },
  });
}

onMounted(() => {
  if ((window as any).turnstile) {
    renderWidget();
    return;
  }
  const script = document.createElement("script");
  script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  script.async = true;
  script.onload = renderWidget;
  document.head.appendChild(script);
});

async function register() {
  if (password.value !== passwordcheck.value) {
    setAlert("error", "passwordsdontmatch");
    return;
  }
  if (!turnstileToken.value) {
    setAlert("error", "captcharequired");
    return;
  }
  try {
    await api.remote.register(email.value, password.value, pseudo.value || undefined, turnstileToken.value);
    postEvent("signup");
    const { accessToken, refreshToken } = await api.remote.signin(email.value, password.value);
    localStorage.setItem("accessToken", accessToken);
    localStorage.setItem("refreshToken", refreshToken);
    api.mode = "remote";
    api.syncOnLogin().catch(() => {});
    router.push("/");
  } catch (error) {
    setAlert("error", authErrorId(error, "registerfailed"));
    (window as any).turnstile?.reset();
    turnstileToken.value = null;
  }
}
async function cancel() {
  router.push("/login");
}
</script>

<style>
.auth-subtitle {
  margin: 0 0 4px;
  font-size: 15px;
  line-height: 1.5;
  color: var(--mf-ink-2);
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
</style>
