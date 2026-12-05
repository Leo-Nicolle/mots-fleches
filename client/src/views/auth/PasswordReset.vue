<template>
  <Layout :title="$t('passwordreset.title')" :alert="alert">
    <template #default>
      <p class="auth-subtitle">{{ $t("passwordreset.subtitle") }}</p>
      <n-form-item :label="$t('passwordreset.password')" path="password">
        <n-input role="password" type="password" placeholder="password" v-model:value="password"></n-input>
      </n-form-item>
      <n-form-item :label="$t('register.confirmPassword')" path="password">
        <n-input role="passwordcheck" type="password" placeholder="passwordcheck" v-model:value="passwordcheck"></n-input>
      </n-form-item>
    </template>
    <template #footer>
      <button type="button" class="mf-btn mf-btn--primary auth-primary register-btn" @click="register">
        {{ $t("passwordreset.submit") }}
      </button>
      <p class="auth-alt">
        <button type="button" class="auth-link cancel-btn" @click="cancel">{{ $t("register.cancel") }}</button>
      </p>
    </template>
  </Layout>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { api } from "../../api";
import { useAlert } from "../../js/useAlert";
import { authErrorId } from "../../js/authErrors";
import Layout from "../../layouts/NotLoggedin.vue";
import { useRoute, useRouter } from "vue-router";
const router = useRouter();
const route = useRoute();
const password = ref<string>("");
const passwordcheck = ref<string>("");
const { alert, setAlert } = useAlert();
const token = route.params.token as string;

async function register() {
  if (!token) {
    return setAlert("error", "resettokeninvalid");
  }
  if (password.value !== passwordcheck.value) {
    return setAlert("error", "passwordsdontmatch");
  }
  if (password.value.length < 6) {
    return setAlert("error", "passwordtooshort");
  }
  try {
    await api.remote.resetPassword(token, password.value);
    setAlert("success", "passwordresetsuccess");
    setTimeout(() => router.push("/login"), 2000);
  } catch (e) {
    setAlert("error", authErrorId(e, "resettokeninvalid"));
  }
}
async function cancel() {
  router.push("/login");
}
</script>



