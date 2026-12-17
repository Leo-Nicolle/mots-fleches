<template>
  <Layout :left-panel-width="0">
    <template #body>
      <main class="faq">
        <header class="faq-head">
          <h1>{{ $t("faq.title") }}</h1>
          <p>{{ $t("faq.intro") }}</p>
          <div class="faq-actions">
            <router-link to="/grids" class="mf-btn mf-btn--primary">{{ $t("landing.cta.create") }}</router-link>
            <router-link :to="lp('help')" class="mf-btn">{{ $t("landing.cta.manual") }}</router-link>
          </div>
        </header>

        <div class="faq-list">
          <section v-for="k in FAQ_KEYS" :id="k" :key="k" class="faq-item">
            <h2>{{ $t(`faq.${k}.q`) }}</h2>
            <p>{{ $t(`faq.${k}.a`) }}</p>
          </section>
        </div>

        <footer class="faq-footer">
          <p>{{ $t("faq.more") }}</p>
          <div class="faq-links">
            <router-link :to="lp('help')">{{ $t("nav.manual") }}</router-link>
            <a href="https://github.com/Leo-Nicolle/mots-fleches">GitHub</a>
            <router-link :to="lp('changelog')">{{ $t("nav.changelog") }}</router-link>
          </div>
        </footer>
      </main>
    </template>
  </Layout>
</template>

<script setup lang="ts">
import { localizedPath, type PublicPage } from "../js/localeRoutes";
import { onBeforeUnmount, watchEffect } from "vue";
import { useI18n } from "vue-i18n";
import Layout from "../layouts/Main.vue";

const FAQ_KEYS = [
  "free",
  "account",
  "howto",
  "autofill",
  "words",
  "definitions",
  "print",
  "size",
  "style",
  "languages",
  "storage",
  "pro",
  "crossword",
  "opensource",
] as const;

const { t, locale } = useI18n();
/** URL of a public page in the language currently shown. */
const lp = (page: PublicPage) => localizedPath(page, locale.value);

// FAQPage structured data, built from the same strings as the page so the
// two never drift. The prerender captures it into faq/index.html; reusing the
// element by id keeps the client mount from adding a second copy.
const JSON_LD_ID = "faq-jsonld";

watchEffect(() => {
  if (typeof document === "undefined") return;
  const data = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ_KEYS.map((k) => ({
      "@type": "Question",
      name: t(`faq.${k}.q`),
      acceptedAnswer: { "@type": "Answer", text: t(`faq.${k}.a`) },
    })),
  };
  let el = document.getElementById(JSON_LD_ID);
  if (!el) {
    el = document.createElement("script");
    el.id = JSON_LD_ID;
    el.setAttribute("type", "application/ld+json");
    document.head.appendChild(el);
  }
  el.textContent = JSON.stringify(data);
});

onBeforeUnmount(() => {
  document.getElementById(JSON_LD_ID)?.remove();
});
</script>

<style scoped>
.faq {
  width: 100%;
  max-width: 820px;
  margin: 0 auto;
  padding: 56px 32px 64px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 48px;
  color: var(--mf-ink);
}

.faq-head {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.faq-head h1 {
  margin: 0;
  font-size: 40px;
  line-height: 1.08;
  font-weight: 800;
  letter-spacing: -.03em;
  text-wrap: balance;
}

.faq-head p {
  margin: 0;
  font-size: 17px;
  line-height: 1.6;
  color: var(--mf-ink-2);
}

.faq-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.faq-list {
  display: flex;
  flex-direction: column;
}

.faq-item {
  padding: 24px 0;
  border-top: 1px solid var(--mf-line);
  scroll-margin-top: 80px;
}

.faq-item h2 {
  margin: 0 0 8px;
  font-size: 21px;
  line-height: 1.3;
  font-weight: 700;
  letter-spacing: -.01em;
}

.faq-item p {
  margin: 0;
  font-size: 16px;
  line-height: 1.65;
  color: var(--mf-ink-2);
}

.faq-footer {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 24px;
  border-top: 1px solid var(--mf-line);
  color: var(--mf-ink-2);
}

.faq-footer p {
  margin: 0;
}

.faq-links {
  display: flex;
  flex-wrap: wrap;
  gap: 18px;
}

.faq-links a {
  font-weight: 600;
  color: var(--mf-magenta-strong);
}

@media (max-width: 640px) {
  .faq {
    padding: 40px 20px 48px;
  }

  .faq-head h1 {
    font-size: 32px;
  }
}
</style>
