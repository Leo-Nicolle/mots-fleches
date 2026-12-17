<template>
  <Layout :left-panel-width="0">
    <template #body>
      <main class="help">
        <!-- Five steps -->
        <section class="steps" aria-labelledby="five-steps">
          <h1 id="five-steps">{{ $t("home.fiveSteps") }}</h1>
          <div class="step-grid">
            <div v-for="(s, i) in stepList" :key="s" class="step-card">
              <span class="step-num mf-mono">{{ i + 1 }}</span>
              <span class="step-name">{{ $t(`steps.${s}`) }}</span>
              <span class="step-desc">{{ $t(`home.steps.${s}`) }}</span>
            </div>
          </div>
        </section>

        <div class="help-body">
          <!-- Table of contents -->
          <nav class="toc" :aria-label="$t('help.toc')">
            <span class="toc-title">{{ $t("help.toc") }}</span>
            <ul>
              <li v-for="group in toc" :key="group.id">
                <a :href="`#${group.id}`" class="toc-top" @click.prevent="scrollTo(group.id)">{{ $t(group.label) }}</a>
                <a v-for="c in group.children" :key="c.id" :href="`#${c.id}`" class="toc-sub"
                  @click.prevent="scrollTo(c.id)">{{ $t(c.label) }}</a>
              </li>
            </ul>
          </nav>

          <article class="manual">
            <h2 id="manuel">{{ $t("home.nav.howtouse") }}</h2>

            <h3 id="compte">{{ $t("home.nav.account") }}</h3>
            <p>{{ $t("home.account") }}</p>

            <h3 id="raccourcis">{{ $t("home.nav.shortcuts") }}</h3>
            <p>{{ $t("home.shortcutsIntro") }}</p>
            <table class="shortcut-table">
              <caption class="sr-only">{{ $t("home.nav.shortcuts") }}</caption>
              <thead>
                <tr>
                  <th scope="col">{{ $t("home.shortcut.keys") }}</th>
                  <th scope="col">{{ $t("home.shortcut.action") }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="s in shortcuts" :key="s.action">
                  <td class="shortcut-keys"><kbd v-for="k in s.keys" :key="k">{{ k }}</kbd></td>
                  <td>{{ $t(`home.shortcut.${s.action}`) }}</td>
                </tr>
              </tbody>
            </table>

            <h3 id="annuler">{{ $t("home.nav.undo") }}</h3>
            <p>{{ $t("home.undo") }}</p>

            <h3 id="taille">{{ $t("home.nav.resize") }}</h3>
            <ul>
              <li>{{ $t("home.resize.grid") }}</li>
              <li>{{ $t("home.resize.screen") }}</li>
              <li>{{ $t("home.resize.print") }}</li>
            </ul>

            <h3 id="mots">{{ $t("home.nav.customwords") }}</h3>
            <p>{{ $t("home.customwords") }}</p>

            <h3 id="suggestions">{{ $t("home.nav.suggestions") }}</h3>
            <p>{{ $t("home.suggestions") }}</p>

            <h3 id="theme">{{ $t("home.nav.theme") }}</h3>
            <p>{{ $t("home.theme") }}</p>

            <h2 id="editeur">{{ $t("home.editor.heading") }}</h2>
            <p>{{ $t("home.editor.intro") }}</p>

            <div class="editor-steps">
              <section class="editor-step" id="editeur-create">
                <h3>{{ $t("home.editor.create.title") }}</h3>
                <p>{{ $t("home.editor.create.desc") }}</p>
                <video class="help-video" controls preload="metadata" playsinline src="/videos/01-creer-une-grille.mp4"></video>
              </section>

              <section class="editor-step" id="editeur-remplir">
                <h3>{{ $t("home.editor.fillTitle") }}</h3>
                <p>{{ $t("home.editor.fillIntro") }}</p>
                <div class="video-grid">
                  <figure class="video-card">
                    <figcaption>{{ $t("home.editor.theme.title") }}</figcaption>
                    <p>{{ $t("home.editor.theme.desc") }}</p>
                    <video class="help-video" controls preload="metadata" playsinline src="/videos/02-remplir-par-theme.mp4"></video>
                  </figure>
                  <figure class="video-card">
                    <figcaption>{{ $t("home.editor.hand.title") }}</figcaption>
                    <p>{{ $t("home.editor.hand.desc") }}</p>
                    <video class="help-video" controls preload="metadata" playsinline src="/videos/05-remplir-a-la-main.mp4"></video>
                  </figure>
                  <figure class="video-card">
                    <figcaption>{{ $t("home.editor.assisted.title") }}</figcaption>
                    <p>{{ $t("home.editor.assisted.desc") }}</p>
                    <video class="help-video" controls preload="metadata" playsinline src="/videos/04-remplissage-assiste.mp4"></video>
                  </figure>
                  <figure class="video-card">
                    <figcaption>{{ $t("home.editor.auto.title") }}</figcaption>
                    <p>{{ $t("home.editor.auto.desc") }}</p>
                    <video class="help-video" controls preload="metadata" playsinline src="/videos/03-finir-automatiquement.mp4"></video>
                  </figure>
                  <figure class="video-card">
                    <figcaption>{{ $t("home.editor.blocked.title") }}</figcaption>
                    <p>{{ $t("home.editor.blocked.desc") }}</p>
                    <video class="help-video" controls preload="metadata" playsinline src="/videos/06-grille-bloquee.mp4"></video>
                  </figure>
                </div>
              </section>

              <section class="editor-step" id="editeur-fleches">
                <h3>{{ $t("home.editor.arrows.title") }}</h3>
                <p>{{ $t("home.editor.arrows.desc") }}</p>
                <video class="help-video" controls preload="metadata" playsinline src="/videos/07-fleches.mp4"></video>
              </section>

              <section class="editor-step" id="editeur-definitions">
                <h3>{{ $t("home.editor.definitions.title") }}</h3>
                <p>{{ $t("home.editor.definitions.desc") }}</p>
                <video class="help-video" controls preload="metadata" playsinline src="/videos/08-definitions.mp4"></video>
              </section>

              <section class="editor-step" id="editeur-verifier">
                <h3>{{ $t("home.editor.check.title") }}</h3>
                <p>{{ $t("home.editor.check.desc") }}</p>
                <video class="help-video" controls preload="metadata" playsinline src="/videos/09-verifier.mp4"></video>
              </section>

              <section class="editor-step" id="editeur-exporter">
                <h3>{{ $t("home.editor.export.title") }}</h3>
                <p>{{ $t("home.editor.export.desc") }}</p>
                <video class="help-video" controls preload="metadata" playsinline src="/videos/10-exporter.mp4"></video>
              </section>
            </div>

            <h2 id="langues">{{ $t("home.nav.languages") }}</h2>
            <p>{{ $t("home.languages") }}</p>

            <h2 id="apropos">{{ $t("home.nav.about") }}</h2>
            <h3 id="pourquoi">{{ $t("home.nav.why") }}</h3>
            <p v-html="$t('home.why')"></p>
            <h3 id="contribuer">{{ $t("home.nav.contribute") }}</h3>
            <p v-html="$t('home.contribute')"></p>
            <h3 id="soutenir">{{ $t("home.nav.support") }}</h3>
            <p v-html="$t('home.support')"></p>
          </article>
        </div>

        <footer class="help-footer">
          <span>{{ $t("landing.footer.license") }}</span>
          <a href="https://github.com/Leo-Nicolle/mots-fleches">{{ $t("help.source") }}</a>
          <router-link :to="lp('faq')">{{ $t("nav.faq") }}</router-link>
          <router-link :to="lp('changelog')">{{ $t("nav.changelog") }}</router-link>
          <a href="https://www.buymeacoffee.com/nicolleleo">{{ $t("help.support") }}</a>
        </footer>
      </main>
    </template>
  </Layout>
</template>

<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { localizedPath, type PublicPage } from "../js/localeRoutes";

const { locale: pageLocale } = useI18n();
/** URL of a public page in the language currently shown. */
const lp = (page: PublicPage) => localizedPath(page, pageLocale.value);
import { nextTick, onMounted } from "vue";
import { useRoute } from "vue-router";
import Layout from "../layouts/Main.vue";

const route = useRoute();
const stepList = ["fill", "arrows", "definitions", "check", "export"] as const;

const shortcuts = [
  { keys: ["←", "↑", "→", "↓"], action: "move" },
  { keys: ["Échap"], action: "toggleDefinition" },
  { keys: ["Entrée"], action: "addDefinition" },
  { keys: ["Ctrl", "Entrée"], action: "nextDefinition" },
  { keys: ["|"], action: "spaceV" },
  { keys: ["_"], action: "spaceH" },
  { keys: ["Tab"], action: "nextWord" },
  { keys: ["⌘", "Entrée"], action: "complete" },
  { keys: ["Ctrl", "Z"], action: "undo" },
  { keys: ["Ctrl", "Maj", "Z"], action: "redo" },
];

const toc = [
  {
    id: "editeur",
    label: "home.editor.heading",
    children: [
      { id: "editeur-create", label: "home.editor.create.title" },
      { id: "editeur-remplir", label: "home.editor.fillTitle" },
      { id: "editeur-fleches", label: "home.editor.arrows.title" },
      { id: "editeur-definitions", label: "home.editor.definitions.title" },
      { id: "editeur-verifier", label: "home.editor.check.title" },
      { id: "editeur-exporter", label: "home.editor.export.title" },
    ],
  },
  {
    id: "manuel",
    label: "home.nav.howtouse",
    children: [
      { id: "compte", label: "home.nav.account" },
      { id: "raccourcis", label: "home.nav.shortcuts" },
      { id: "annuler", label: "home.nav.undo" },
      { id: "taille", label: "home.nav.resize" },
      { id: "mots", label: "home.nav.customwords" },
      { id: "suggestions", label: "home.nav.suggestions" },
      { id: "theme", label: "home.nav.theme" },
    ],
  },
  { id: "langues", label: "home.nav.languages", children: [] },
  {
    id: "apropos",
    label: "home.nav.about",
    children: [
      { id: "pourquoi", label: "home.nav.why" },
      { id: "contribuer", label: "home.nav.contribute" },
      { id: "soutenir", label: "home.nav.support" },
    ],
  },
];

function scrollTo(id: string) {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  history.replaceState(history.state, "", `#${id}`);
}

onMounted(() => {
  if (route.hash) nextTick(() => scrollTo(route.hash.slice(1)));
});
</script>

<style scoped>
.help {
  width: 100%;
  max-width: 1200px;
  margin: 0 auto;
  padding: 40px 32px 48px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 56px;
}

.steps {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.steps h1 {
  margin: 0;
  font-size: 28px;
  font-weight: 800;
  letter-spacing: -.02em;
}

.step-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr));
  gap: 14px;
}

.step-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 20px;
  border-radius: 14px;
  background: var(--mf-surface);
  border: 1px solid var(--mf-line);
}

.step-num {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--mf-primary);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
}

.step-name {
  font-size: 17px;
  font-weight: 700;
}

.step-desc {
  font-size: 14px;
  line-height: 1.5;
  color: var(--mf-ink-2);
}

.help-body {
  display: flex;
  flex-wrap: wrap;
  gap: 48px;
  align-items: flex-start;
  border-top: 1px solid var(--mf-line);
  padding-top: 40px;
}

.toc {
  flex: 1 1 220px;
  max-width: 260px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  position: sticky;
  top: 16px;
}

.toc-title {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: .1em;
  text-transform: uppercase;
  color: var(--mf-ink-2);
  padding: 0 10px;
}

.toc ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.toc li {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.toc-top {
  font-size: 14px;
  font-weight: 700;
  color: var(--mf-ink);
  text-decoration: none;
  padding: 6px 10px;
  border-radius: 7px;
}

.toc-sub {
  font-size: 13.5px;
  color: var(--mf-ink-2);
  text-decoration: none;
  padding: 4px 10px 4px 20px;
  border-radius: 7px;
}

.toc-top:hover,
.toc-sub:hover {
  background: var(--mf-primary-soft);
  color: var(--mf-ink);
}

.manual {
  flex: 999 1 560px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.manual h2 {
  margin: 0;
  font-size: 28px;
  font-weight: 800;
  letter-spacing: -.02em;
  scroll-margin-top: 16px;
}

.manual h3 {
  margin: 0;
  font-size: 19px;
  font-weight: 700;
  scroll-margin-top: 16px;
}

.manual p {
  margin: 0;
  font-size: 16px;
  line-height: 1.65;
  color: var(--mf-ink);
  max-width: 680px;
}

.manual ul {
  margin: 0;
  padding-left: 20px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 16px;
  line-height: 1.6;
  max-width: 680px;
}

.shortcut-table {
  border-collapse: collapse;
  background: var(--mf-surface);
  border: 1px solid var(--mf-line);
  border-radius: 12px;
  overflow: hidden;
  max-width: 680px;
}

.shortcut-table th,
.shortcut-table td {
  text-align: left;
  padding: 10px 16px;
}

.shortcut-table th {
  font-size: 13px;
  color: var(--mf-ink-2);
  font-weight: 600;
}

.shortcut-table td {
  font-size: 15px;
}

.shortcut-table tbody tr {
  border-top: 1px solid var(--mf-line);
}

.shortcut-keys {
  white-space: nowrap;
}

.shortcut-keys kbd {
  margin-right: 4px;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}

.help-footer {
  border-top: 1px solid var(--mf-line);
  padding-top: 20px;
  display: flex;
  gap: 18px;
  flex-wrap: wrap;
  font-size: 14px;
  color: var(--mf-ink-2);
}

.editor-steps {
  display: flex;
  flex-direction: column;
  gap: 36px;
}

.editor-step {
  display: flex;
  flex-direction: column;
  gap: 12px;
  scroll-margin-top: 16px;
}

.video-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr));
  gap: 24px;
}

.video-card {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.video-card figcaption {
  font-size: 15px;
  font-weight: 700;
}

.video-card p {
  font-size: 14px;
  line-height: 1.5;
  color: var(--mf-ink-2);
}

.help-video {
  width: 100%;
  max-width: 720px;
  aspect-ratio: 16 / 10;
  background: #000;
  border: 1px solid var(--mf-line);
  border-radius: 12px;
}

@media (max-width: 720px) {
  .toc {
    position: static;
    max-width: none;
  }
}
</style>
