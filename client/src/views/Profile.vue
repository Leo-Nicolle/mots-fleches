<template>
  <Layout :breadcrumbs="[{ text: $t('profile.title') }]" :left-panel-width="0">
    <template v-slot:body>
      <main class="profile">
        <div class="profile-head">
          <div>
            <h1>{{ $t("profile.title") }}</h1>
            <p>{{ $t("profile.subtitle") }}</p>
          </div>
          <router-link to="/logout" class="mf-btn">{{ $t("profile.logout") }}</router-link>
        </div>

        <section class="profile-card">
          <div class="profile-card-side">
            <h2>{{ $t("profile.email") }}</h2>
            <p>{{ $t("profile.emailDesc") }}</p>
          </div>
          <div class="profile-email">
            <span>{{ user.email }}</span>
            <span class="profile-confirmed">{{ $t("profile.confirmed") }}</span>
          </div>
        </section>

        <section class="profile-card">
          <div class="profile-card-side">
            <h2>{{ $t("profile.pseudo") }}</h2>
            <p>{{ $t("profile.pseudoDesc") }}</p>
          </div>
          <n-form @submit.prevent="savePseudo">
            <n-form-item>
              <n-input v-model:value="user.pseudo" :placeholder="$t('profile.pseudoPlaceholder')" />
            </n-form-item>
            <n-button type="primary" attr-type="submit">{{ $t("profile.savePseudo") }}</n-button>
          </n-form>
        </section>

        <section class="profile-card">
          <div class="profile-card-side">
            <h2>{{ $t("profile.changePassword") }}</h2>
            <p>{{ $t("profile.passwordDesc") }}</p>
          </div>
          <n-form @submit.prevent="changePassword">
            <n-form-item :label="$t('profile.currentPassword')">
              <n-input v-model="passwords.current" type="password" required />
            </n-form-item>
            <n-form-item :label="$t('profile.newPassword')">
              <n-input v-model="passwords.new" type="password" required />
            </n-form-item>
            <n-form-item :label="$t('profile.confirmPassword')">
              <n-input v-model="passwords.confirm" type="password" required />
            </n-form-item>
            <n-button type="primary" attr-type="submit">{{ $t("profile.updatePassword") }}</n-button>
          </n-form>
        </section>

        <section class="profile-card">
          <div class="profile-card-side">
            <h2>{{ $t("profile.offer") }}</h2>
            <p>{{ $t("profile.offerDesc") }}</p>
          </div>
          <div class="profile-offer">
            <span class="profile-offer-badge">{{ $t("profile.free") }}</span>
            <router-link to="/subscribe" class="mf-btn">{{ $t("profile.seeOffers") }}</router-link>
          </div>
        </section>
      </main>
    </template>
  </Layout>
</template>

<script setup lang="ts">
import { reactive, onMounted } from "vue";
import { NForm, NFormItem, NInput, NButton } from "naive-ui";
import { api } from "../api";
import Layout from "../layouts/Main.vue";

const user = reactive({
  email: "",
  pseudo: "",
});

const passwords = reactive({
  current: "",
  new: "",
  confirm: "",
});

const savePseudo = async () => {
  await api.remote.fetcher.put("/profile/pseudo", { pseudo: user.pseudo });
};

const fetchUserData = async () => {
  try {
    const { data } = await api.remote.fetcher.get("/profile");
    user.email = data.email;
    user.pseudo = data.pseudo || "";
  } catch (error) {
    console.error("Error fetching user data:", error);
  }
};

const changePassword = async () => {
  if (passwords.new !== passwords.confirm) {
    console.error("Passwords do not match");
    return;
  }
  try {
    await api.remote.fetcher.post("/auth/change-password", {
      currentPassword: passwords.current,
      newPassword: passwords.new,
    });
    passwords.current = "";
    passwords.new = "";
    passwords.confirm = "";
  } catch (error) {
    console.error("Error updating password:", error);
  }
};

onMounted(() => {
  fetchUserData();
});
</script>

<style scoped>
.profile {
  width: 100%;
  max-width: 880px;
  margin: 0 auto;
  padding: 40px 32px 64px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.profile-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
  flex-wrap: wrap;
}

.profile-head h1 {
  margin: 0;
  font-size: 34px;
  font-weight: 800;
  letter-spacing: -.025em;
}

.profile-head p {
  margin: 0;
  font-size: 15px;
  color: var(--mf-ink-2);
}

.profile-head>div {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.profile-card {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(260px, 100%), 1fr));
  gap: 24px;
  padding: 24px;
  border-radius: 14px;
  background: var(--mf-surface);
  border: 1px solid var(--mf-line);
}

.profile-card-side {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.profile-card-side h2 {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
}

.profile-card-side p {
  margin: 0;
  font-size: 14px;
  line-height: 1.5;
  color: var(--mf-ink-2);
}

.profile-email {
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 14px;
  border-radius: 9px;
  background: var(--mf-paper);
  border: 1px solid var(--mf-line);
  font-size: 15px;
}

.profile-confirmed {
  font-size: 12.5px;
  color: var(--mf-ok);
  font-weight: 600;
}

.profile-offer {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.profile-offer-badge {
  height: 28px;
  padding: 0 12px;
  border-radius: 14px;
  background: var(--mf-paper);
  border: 1px solid var(--mf-line-strong);
  font-size: 13.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
}
</style>
