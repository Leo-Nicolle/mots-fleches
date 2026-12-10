<template>
  <Layout :breadcrumbs="[{ text: $t('changelog.title') }]" :left-panel-width="0">
    <template #body>
      <main class="changelog">
        <div class="changelog-head">
          <h1>{{ $t("changelog.title") }}</h1>
          <p>{{ $t("changelog.subtitle") }}</p>
        </div>

        <ol class="timeline">
          <li v-for="entry in entries" :key="entry.date" class="timeline-item">
            <time class="timeline-date">{{ entry.date }}</time>
            <div class="timeline-card">
              <span aria-hidden="true" class="timeline-dot"></span>
              <h2>{{ entry.title }}</h2>
              <ul v-if="entry.bullets.length">
                <li v-for="(b, i) in entry.bullets" :key="i">{{ b }}</li>
              </ul>
            </div>
          </li>
        </ol>
      </main>
    </template>
  </Layout>
</template>

<script setup lang="ts">
import { ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import Layout from "../layouts/Main.vue";
import axios from "axios";

type Entry = { date: string; title: string; bullets: string[] };

const entries = ref<Entry[]>([]);

/** Parse `public/changelog.<locale>.md` (`### DD/MM/YYYY` blocks) into dated entries. */
function parseChangelog(md: string): Entry[] {
  const out: Entry[] = [];
  for (const block of md.split(/^###\s*/m).slice(1)) {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    const date = lines.shift() || "";
    let title = "";
    const bullets: string[] = [];
    for (const line of lines) {
      if (line.startsWith("- ")) bullets.push(line.slice(2));
      else if (!title) title = line.replace(/\s*:\s*$/, "");
    }
    out.push({ date, title, bullets });
  }
  return out;
}

const LOCALES = ["fr-fr", "en-en", "es-es"];
const { locale } = useI18n();
watch(
  locale,
  (l) => {
    const file = LOCALES.includes(l) ? l : "fr-fr";
    axios.get(`/changelog.${file}.md`).then((res) => {
      entries.value = parseChangelog(res.data);
    });
  },
  { immediate: true }
);
</script>

<style>
.changelog {
  width: 100%;
  max-width: 820px;
  margin: 0 auto;
  padding: 40px 32px 64px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.changelog-head {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.changelog-head h1 {
  margin: 0;
  font-size: 34px;
  font-weight: 800;
  letter-spacing: -.025em;
}

.changelog-head p {
  margin: 0;
  font-size: 15px;
  color: var(--mf-ink-2);
}

.timeline {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 18px;
  position: relative;
}

.timeline::before {
  content: "";
  position: absolute;
  left: 180px;
  top: 10px;
  bottom: 10px;
  width: 2px;
  background: var(--mf-line);
}

.timeline-item {
  display: grid;
  grid-template-columns: 150px 1fr;
  gap: 24px;
  position: relative;
}

.timeline-date {
  font-family: var(--mf-font-mono);
  font-size: 13px;
  color: var(--mf-ink-2);
  padding-top: 20px;
  text-align: right;
}

.timeline-card {
  position: relative;
  padding: 16px 20px 18px;
  border-radius: 12px;
  background: var(--mf-surface);
  border: 1px solid var(--mf-line);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.timeline-dot {
  position: absolute;
  left: -31px;
  top: 22px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--mf-paper);
  border: 2px solid var(--mf-primary);
}

.timeline-card h2 {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
}

.timeline-card ul {
  margin: 0;
  padding-left: 18px;
  font-size: 15px;
  line-height: 1.6;
  color: var(--mf-ink);
}

@media (max-width: 640px) {
  .timeline-item {
    grid-template-columns: 1fr;
  }

  .timeline::before {
    left: 12px;
  }

  .timeline-date {
    text-align: left;
    padding-top: 0;
  }

  .timeline-dot {
    left: -31px;
  }
}
</style>
