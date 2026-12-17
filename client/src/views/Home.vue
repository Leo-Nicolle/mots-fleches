<template>
  <Layout :left-panel-width="0">
    <template #body>
      <main class="landing">
        <!-- Hero -->
        <section class="l-hero">
          <div class="l-hero__lines" aria-hidden="true"></div>
          <div class="l-wrap l-hero__inner">
            <div class="l-hero__copy">
              <span class="l-pill"><span class="l-pill__dot" aria-hidden="true"></span>{{ $t("landing.hero.eyebrow") }}</span>
              <h1><span class="l-kicker">{{ $t("landing.hero.kicker") }}</span> {{ $t("landing.hero.title") }} <span class="l-mint">{{ $t("landing.hero.titleAccent") }}</span></h1>
              <p class="l-hero__lead">{{ $t("landing.hero.subtitle") }}</p>
              <div class="l-actions">
                <router-link to="/grids" class="l-btn l-btn--mint">
                  {{ $t("landing.cta.create") }}
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
                    stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M3 8h10M9 4l4 4-4 4" />
                  </svg>
                </router-link>
                <router-link :to="lp('help')" class="l-btn l-btn--ghost">{{ $t("landing.cta.howItWorks") }}</router-link>
              </div>
              <span class="l-hero__note">{{ $t("landing.hero.note") }}</span>
            </div>

            <figure class="l-demo">
              <div class="l-demo__card" data-md="skip">
                <div class="l-demo__head">
                  <span class="l-demo__slot">{{ $t("landing.demo.slot") }} · <span>{{ $t("landing.demo.imposed")
                      }}</span></span>
                  <span class="l-demo__tags">
                    <span class="l-tag">{{ $t("landing.demo.tag1") }}</span>
                    <span class="l-tag">{{ $t("landing.demo.tag2") }}</span>
                  </span>
                </div>
                <div class="l-demo__gridbox">
                  <div class="l-demo__scale">
                    <div class="dgrid" role="img" :aria-label="$t('landing.demo.gridLabel')">
                      <div v-for="(c, i) in heroCells" :key="i" :class="['dcell', c.def ? 'dcell--def' : 'dcell--box']">
                        <div v-if="c.veil" class="dcell__veil" :style="{ background: c.veil }" aria-hidden="true"></div>
                        <svg v-if="c.right" class="arrow-right" aria-hidden="true" width="9" height="12"
                          viewBox="0 0 9 12">
                          <path d="M0 0L9 6L0 12Z" fill="#000" />
                        </svg>
                        <svg v-if="c.down" class="arrow-down" aria-hidden="true" width="12" height="9"
                          viewBox="0 0 12 9">
                          <path d="M0 0L12 0L6 9Z" fill="#000" />
                        </svg>
                        <span v-if="c.def" class="dcell__def">{{ c.text }}</span>
                        <span v-else-if="c.text" class="dcell__letter" :data-t="c.text"></span>
                        <svg v-if="c.lock" class="lock" aria-hidden="true" width="11" height="12" viewBox="0 0 11 12">
                          <rect x="1" y="5" width="9" height="6.5" rx="1.2" fill="#9E1E63" />
                          <path d="M3 5V3.6a2.5 2.5 0 0 1 5 0V5" stroke="#9E1E63" stroke-width="1.4" fill="none" />
                        </svg>
                      </div>
                      <div class="dgrid__outline" aria-hidden="true"></div>
                      <div class="dgrid__ghosts" aria-hidden="true">
                        <span v-for="(g, i) in ghostCells" :key="i" :class="['ghost', g && `ghost--${g.k}`]"
                          :data-t="g ? g.t : ''"></span>
                      </div>
                    </div>
                  </div>
                </div>
                <div class="l-cands">
                  <button v-for="c in candidates" :key="c.word" type="button"
                    :class="['l-cand', { 'l-cand--on': c.word === current }]" :aria-pressed="c.word === current"
                    @mouseenter="current = c.word" @focus="current = c.word" @click="current = c.word">
                    <span class="l-cand__top"><span class="l-cand__word">{{ c.word }}</span><span class="l-cand__n">{{
                      $t("landing.demo.follows", { n: c.n }) }}</span></span>
                    <span class="l-cand__lead">{{ c.lead }}</span>
                  </button>
                </div>
              </div>
              <figcaption>{{ $t("landing.demo.caption") }}</figcaption>
            </figure>
          </div>
        </section>

        <!-- Facts -->
        <section class="l-facts" :aria-label="$t('landing.facts.label')">
          <div class="l-wrap l-facts__grid">
            <div v-for="f in facts" :key="f.k" class="l-fact">
              <span class="l-fact__big">{{ f.big }}</span>
              <span class="l-fact__small">{{ $t(`landing.facts.${f.k}`) }}</span>
            </div>
          </div>
        </section>

        <!-- Solver -->
        <section class="l-sec">
          <div class="l-wrap l-split">
            <div class="l-copy">
              <h2><span class="l-eyebrow">{{ $t("landing.solver.eyebrow") }}</span> {{ $t("landing.solver.title") }}</h2>
              <p>{{ $t("landing.solver.text") }}</p>
              <ul class="l-checks">
                <li v-for="k in ['point1', 'point2']" :key="k">
                  <span class="l-check"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none"
                      stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M3 8.5l3 3 7-7" />
                    </svg></span>{{ $t(`landing.solver.${k}`) }}
                </li>
              </ul>
            </div>
            <div class="l-card" aria-hidden="true">
              <div class="l-slot__head"><span class="l-slot__name">{{ $t("landing.demo.slot") }}</span><span
                  class="mf-mono l-slot__meta">{{ $t("landing.solver.slotMeta") }}</span></div>
              <div class="l-slot__boxes">
                <div v-for="(b, i) in slotBoxes" :key="i" class="l-slot__col">
                  <span :class="['l-slot__box', b.kind && `l-slot__box--${b.kind}`]">{{ b.l }}</span>
                  <span :class="['mf-mono', 'l-slot__count', b.kind === 'dead' && 'l-slot__count--dead']">{{ b.n }}</span>
                </div>
              </div>
              <div class="l-alert">
                <span class="l-alert__title">{{ $t("landing.solver.alertTitle") }}</span>
                <span class="l-alert__text">{{ $t("landing.solver.alertText") }}</span>
              </div>
              <div class="l-fixes">
                <span class="l-fixes__label">{{ $t("landing.solver.fixesLabel") }}</span>
                <div class="l-fakebtns">
                  <span class="l-fakebtn l-fakebtn--primary">{{ $t("landing.solver.fix1") }}</span>
                  <span class="l-fakebtn">{{ $t("landing.solver.fix2", { w: "OVAIRES" }) }}</span>
                  <span class="l-fakebtn">{{ $t("landing.solver.fix3") }}</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- Theme -->
        <section class="l-sec l-sec--white">
          <div class="l-wrap l-split">
            <div class="l-card l-card--theme" aria-hidden="true">
              <div class="l-themebox">
                <span v-for="k in ['tag1', 'tag2', 'tag3']" :key="k" class="l-tag l-tag--lg">{{ $t(`landing.demo.${k}`)
                  }}</span>
                <span class="l-themebox__add">{{ $t("landing.theme.add") }}</span>
              </div>
              <i18n-t keypath="landing.theme.count" tag="p" class="l-themecount">
                <template #a><b class="mf-mono">212</b></template>
                <template #b><b class="mf-mono l-magenta">38</b></template>
              </i18n-t>
              <ol class="l-themesteps">
                <li v-for="(k, i) in ['s1', 's2', 's3']" :key="k">
                  <span class="l-themesteps__n mf-mono">{{ i + 1 }}</span>
                  <span class="l-themesteps__body"><span class="l-themesteps__t">{{ $t(`landing.theme.${k}`)
                      }}</span><span class="l-themesteps__d">{{ $t(`landing.theme.${k}d`) }}</span></span>
                </li>
              </ol>
            </div>
            <div class="l-copy">
              <h2><span class="l-eyebrow">{{ $t("landing.theme.eyebrow") }}</span> {{ $t("landing.theme.title") }}</h2>
              <p>{{ $t("landing.theme.text") }}</p>
            </div>
          </div>
        </section>

        <!-- Five steps -->
        <section id="parcours" class="l-sec">
          <div class="l-wrap l-steps">
            <div class="l-copy l-copy--wide">
              <h2><span class="l-eyebrow">{{ $t("landing.steps.eyebrow") }}</span> {{ $t("landing.steps.title") }}</h2>
              <p>{{ $t("landing.steps.text") }}</p>
            </div>
            <ol class="l-steplist">
              <li v-for="(s, i) in stepList" :key="s">
                <router-link :to="lp('help')" class="l-step">
                  <span class="l-step__n mf-mono">0{{ i + 1 }}</span>
                  <span class="l-step__name">{{ $t(`steps.${s}`) }}</span>
                  <span class="l-step__desc">{{ $t(`landing.steps.${s}`) }}</span>
                </router-link>
              </li>
            </ol>
          </div>
        </section>

        <!-- Printing -->
        <section class="l-sec l-sec--white">
          <div class="l-wrap l-split">
            <div class="l-copy">
              <h2><span class="l-eyebrow">{{ $t("landing.print.eyebrow") }}</span> {{ $t("landing.print.title") }}</h2>
              <p>{{ $t("landing.print.text") }}</p>
              <div><router-link to="/styles" class="mf-btn l-btn--outline">{{ $t("landing.print.cta") }}</router-link>
              </div>
            </div>
            <div class="l-sheets" aria-hidden="true">
              <div class="l-sheet l-sheet--left">
                <span class="l-sheet__title">{{ $t("landing.print.sheetTitle") }}</span>
                <div class="l-sheet__gridbox">
                  <div class="l-sheet__scale">
                    <div class="dgrid">
                      <div v-for="(c, i) in printCells" :key="i" :class="['dcell', c.def ? 'dcell--def' : 'dcell--box']">
                        <svg v-if="c.right" class="arrow-right" width="9" height="12" viewBox="0 0 9 12">
                          <path d="M0 0L9 6L0 12Z" fill="#000" />
                        </svg>
                        <svg v-if="c.down" class="arrow-down" width="12" height="9" viewBox="0 0 12 9">
                          <path d="M0 0L12 0L6 9Z" fill="#000" />
                        </svg>
                        <span v-if="c.def" class="dcell__def">{{ c.text }}</span>
                        <span v-else-if="c.text" class="dcell__letter" :data-t="c.text"></span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <div class="l-sheet l-sheet--right">
                <span class="l-sheet__title">{{ $t("landing.print.solutions") }}</span>
                <div class="l-minis">
                  <div v-for="(m, i) in minis" :key="i" class="l-mini">
                    <span v-for="(ch, j) in m" :key="j" :class="ch === '#' ? 'l-mini__def' : 'l-mini__cell'"
                      :data-t="ch === '#' || ch === '.' ? '' : ch"></span>
                  </div>
                </div>
                <span class="l-sheet__index">{{ $t("landing.print.index") }}</span>
                <span class="l-sheet__words">AVOIR CHAMOIS GOAL HYÈNE JARDINS JOUET MOULE SINGE</span>
              </div>
            </div>
          </div>
        </section>

        <!-- Why -->
        <section class="l-sec">
          <div class="l-why">
            <span class="l-eyebrow">{{ $t("landing.why.eyebrow") }}</span>
            <blockquote>{{ $t("landing.why.quote") }}</blockquote>
            <div class="l-author">
              <span class="l-author__avatar" aria-hidden="true">LN</span>
              <span class="l-author__who"><span class="l-author__name">Léo Nicolle</span><span class="l-author__role">{{
                $t("landing.why.role") }}</span></span>
            </div>
            <div class="l-why__links">
              <a class="mf-btn l-btn--outline" href="https://github.com/Leo-Nicolle/mots-fleches">{{
                $t("landing.why.source") }}</a>
              <a class="mf-btn l-btn--outline" href="https://www.buymeacoffee.com/nicolleleo">{{ $t("landing.why.beer")
                }}</a>
            </div>
          </div>
        </section>

        <!-- Showcase: publications made with MotsFlex -->
        <section class="l-sec l-sec--white" aria-labelledby="showcase-title">
          <div class="l-wrap l-showcase">
            <div class="l-copy l-copy--wide">
              <span class="l-eyebrow">{{ $t("landing.showcase.eyebrow") }}</span>
              <h2 id="showcase-title">{{ $t("landing.showcase.title") }}</h2>
              <p>{{ $t("landing.showcase.text") }}</p>
            </div>
            <ul class="l-pubs">
              <li v-for="p in publications" :key="p.k" class="l-card l-pub">
                <img v-if="p.cover" class="l-pub__cover" :src="p.cover" :alt="p.title" loading="lazy" />
                <span class="l-pub__kind">{{ $t(`landing.showcase.${p.k}.kind`) }}</span>
                <h3 class="l-pub__title">{{ p.title }}</h3>
                <span class="l-pub__by">{{ p.by }}</span>
                <p class="l-pub__text">{{ $t(`landing.showcase.${p.k}.text`) }}</p>
                <a class="l-pub__link" :href="p.href" target="_blank" rel="noopener">{{ $t("landing.showcase.visit") }}
                  <span aria-hidden="true">↗</span></a>
              </li>
            </ul>
          </div>
        </section>

        <!-- Final CTA -->
        <section class="l-final">
          <div class="l-wrap l-final__inner">
            <h2>{{ $t("landing.final.title") }}</h2>
            <div class="l-actions">
              <router-link to="/grids" class="l-btn l-btn--mint">{{ $t("landing.cta.create") }}</router-link>
              <router-link :to="lp('help')" class="l-btn l-btn--ghost">{{ $t("landing.cta.manual") }}</router-link>
            </div>
          </div>
        </section>

        <footer class="l-footer">
          <div class="l-wrap l-footer__inner">
            <span class="l-footer__brand"><span class="l-footer__logo" aria-hidden="true"><img src="/icon.svg" alt=""
                  width="24" height="24" /></span>MotsFlex</span>
            <span>{{ $t("landing.footer.license") }}</span>
            <span class="l-footer__spacer"></span>
            <router-link :to="lp('help')">{{ $t("nav.manual") }}</router-link>
            <router-link :to="lp('faq')">{{ $t("nav.faq") }}</router-link>
            <router-link :to="lp('changelog')">{{ $t("nav.changelog") }}</router-link>
            <a href="https://github.com/Leo-Nicolle/mots-fleches">GitHub</a>
          </div>
        </footer>
      </main>
    </template>
  </Layout>
</template>

<script setup lang="ts">
import { localizedPath, type PublicPage } from "../js/localeRoutes";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import Layout from "../layouts/Main.vue";

const { t, locale } = useI18n();
/** URL of a public page in the language currently shown. */
const lp = (page: PublicPage) => localizedPath(page, locale.value);

type DemoCell = {
  def?: boolean;
  text?: string;
  veil?: string;
  right?: boolean;
  down?: boolean;
  lock?: boolean;
};

/**
 * Published work composed with MotsFlex. Titles and names are proper nouns,
 * so they live here rather than in i18n. `cover` is optional: drop an image
 * in public/showcase/ (with the publisher's permission) and reference it.
 */
type Publication = { k: string; title: string; by: string; href: string; cover?: string };
const publications: Publication[] = [
  {
    k: "motsflex",
    title: "Les Mots Flex",
    by: "Chloé Horta",
    href: "https://typo-inclusive.net/fontsinuse/les-mots-flex/",
  },
  {
    k: "matiere",
    title: "Matière Grise 1",
    by: "Matière Grasse",
    href: "https://www.matieregrasse.fr/shop/matieregrise1",
  },
  {
    k: "grille",
    title: "On s’en grille une ?",
    by: "Athéna Sol",
    href: "https://www.onsengrilleune.fr/",
  },
];

const COLS = 8;
const ROWS = 6;
const THEME = "rgba(216,71,151,.13)";
const SLOT = "rgba(47,156,149,.16)";

/** Builds an 8×6 demo grid from sparse cell descriptions. */
function buildGrid(defs: number[], cells: Record<number, DemoCell>): DemoCell[] {
  return Array.from({ length: COLS * ROWS }, (_, i) => ({
    ...(defs.includes(i) ? { def: true } : {}),
    ...cells[i],
  }));
}

const DEFS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 16, 24, 32, 37, 40, 43];

/** The hero grid: the theme word CHAMOIS, column 7 selected. */
const heroCells = buildGrid(DEFS, {
  2: { text: "RIRE DE SAVANE" },
  8: { text: "CAPRIN DES ALPES" },
  9: { text: "C", veil: THEME, right: true, down: true, lock: true },
  10: { text: "H", veil: THEME, down: true },
  11: { text: "A", veil: THEME, down: true },
  12: { text: "M", veil: THEME, down: true },
  13: { text: "O", veil: THEME, down: true },
  14: { text: "I", veil: THEME, down: true },
  15: { text: "S", veil: THEME, down: true },
  17: { right: true },
  18: { text: "Y", veil: THEME },
  23: { veil: SLOT },
  26: { text: "E", veil: THEME },
  31: { veil: SLOT },
  33: { right: true },
  34: { text: "N", veil: THEME },
  39: { veil: SLOT },
  41: { right: true },
  42: { text: "E", veil: THEME, lock: true },
  44: { right: true },
  47: { veil: SLOT },
});

/** The printed page grid. */
const printCells = buildGrid(DEFS, {
  1: { text: "OBJET D’ENFANT" },
  2: { text: "POSSÉDER" },
  8: { text: "ESPACES VERTS" },
  9: { text: "J", right: true, down: true },
  10: { text: "A", down: true },
  11: { text: "R", down: true },
  12: { text: "D", down: true },
  13: { text: "I", down: true },
  14: { text: "N", down: true },
  15: { text: "S", down: true },
  16: { text: "ORGANES FÉMININS" },
  17: { text: "O", right: true },
  18: { text: "V" }, 19: { text: "A" }, 20: { text: "I" }, 21: { text: "R" }, 22: { text: "E" }, 23: { text: "S" },
  25: { text: "U" }, 26: { text: "O" },
  33: { text: "E", right: true }, 34: { text: "I" },
  41: { text: "T", right: true }, 42: { text: "R" },
  43: { text: "BUT AU FOOT" },
  44: { text: "G", right: true }, 45: { text: "O" }, 46: { text: "A" }, 47: { text: "L" },
});

const minis = [
  "#########JARDINS#OVAIRES#UO.....#EI..#..#TR#GOAL",
  "#########CHAMOIS#.Y.....#.E.....#.N..#..#.E#....",
  "#########FIIVFVD#ANSRPFN#LCOUUMN#FDMC#GS#PB#ISGC",
  "#########FIIVFVD#ANSRPFN#LCOUUMN#FDMC#GS#PB#ISGC",
];

/** g: pale guess, s: sure (shared by every completion), p: pale grey. */
type Ghost = { t: string; k: "g" | "s" | "p" };
const GHOSTS: Record<string, Record<number, Ghost>> = {
  SINGE: {
    20: { t: "O", k: "g" }, 23: { t: "I", k: "s" }, 28: { t: "U", k: "g" }, 31: { t: "N", k: "s" },
    36: { t: "L", k: "g" }, 39: { t: "G", k: "s" }, 44: { t: "E", k: "g" }, 45: { t: "L", k: "p" },
    46: { t: "L", k: "p" }, 47: { t: "E", k: "s" },
  },
  SOLES: {
    20: { t: "E", k: "g" }, 23: { t: "O", k: "s" }, 28: { t: "R", k: "g" }, 31: { t: "L", k: "s" },
    36: { t: "L", k: "g" }, 39: { t: "E", k: "s" }, 44: { t: "E", k: "g" }, 47: { t: "S", k: "s" },
  },
  SERIN: {
    23: { t: "E", k: "s" }, 31: { t: "R", k: "s" }, 39: { t: "I", k: "s" }, 47: { t: "N", k: "s" },
  },
};

const current = ref("SINGE");
const ghostCells = computed(() =>
  Array.from({ length: COLS * ROWS }, (_, i) => GHOSTS[current.value][i])
);

const candidates = computed(() => [
  { word: "SINGE", n: 64, lead: t("landing.demo.leads", { w: "MOULE" }) },
  { word: "SOLES", n: 41, lead: t("landing.demo.leads", { w: "MERLE" }) },
  { word: "SERIN", n: 9, lead: t("landing.demo.noSafe") },
]);

const slotBoxes = [
  { l: "S", n: "1", kind: "imposed" },
  { l: "S", n: "1", kind: "imposed" },
  { l: "", n: "0", kind: "dead" },
  { l: "", n: "–", kind: "" },
  { l: "L", n: "1", kind: "imposed" },
];

const facts = [
  { k: "mit", big: "MIT" },
  { k: "free", big: "0 €" },
  { k: "export", big: "PDF · SVG" },
  { k: "langs", big: "FR · EN · ES" },
];

const stepList = ["fill", "arrows", "definitions", "check", "export"] as const;
</script>

<style scoped>
.landing {
  color: var(--mf-ink);
  background: var(--mf-paper);
}

.l-wrap {
  max-width: 1240px;
  margin: 0 auto;
  padding-left: 32px;
  padding-right: 32px;
  box-sizing: border-box;
}

/* ---------- Hero ---------- */
.l-hero {
  background: var(--mf-ink);
  color: var(--mf-paper);
  position: relative;
  overflow: hidden;
}

.l-hero__lines {
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(rgba(243, 247, 246, .05) 1px, transparent 1px),
    linear-gradient(90deg, rgba(243, 247, 246, .05) 1px, transparent 1px);
  background-size: 73px 73px;
}

.l-hero__inner {
  position: relative;
  padding-top: 72px;
  padding-bottom: 88px;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(460px, 100%), 1fr));
  gap: 56px;
  align-items: center;
}

.l-hero__copy {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.l-pill {
  display: inline-flex;
  align-self: flex-start;
  align-items: center;
  gap: 8px;
  height: 30px;
  padding: 0 12px;
  border-radius: 15px;
  border: 1px solid rgba(243, 247, 246, .25);
  font-size: 13px;
  color: var(--mf-accent);
}

.l-pill__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--mf-accent);
}

.l-hero h1 {
  margin: 0;
  font-size: 64px;
  line-height: 1.02;
  font-weight: 800;
  letter-spacing: -.04em;
  text-wrap: balance;
}

/* Keyword line inside the h1: reads as a label, counts as heading text. */
.l-kicker {
  display: block;
  margin-bottom: 14px;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: .1em;
  text-transform: uppercase;
  color: var(--mf-accent);
}

.l-mint {
  color: var(--mf-accent);
}

.l-hero__lead {
  margin: 0;
  font-size: 19px;
  line-height: 1.55;
  color: rgba(243, 247, 246, .82);
  max-width: 520px;
}

.l-hero__note {
  font-size: 13.5px;
  color: rgba(243, 247, 246, .6);
}

.l-actions {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}

.l-btn {
  height: 52px;
  padding: 0 22px;
  border-radius: 11px;
  font-size: 16px;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  box-sizing: border-box;
}

.l-btn--mint {
  background: var(--mf-accent);
  color: var(--mf-ink);
  font-weight: 700;
}

.l-btn--mint:hover {
  background: #BDFACA;
  color: var(--mf-ink);
}

.l-btn--ghost {
  border: 1px solid rgba(243, 247, 246, .3);
  color: var(--mf-paper);
  font-weight: 500;
}

.l-btn--ghost:hover {
  color: var(--mf-paper);
  background: rgba(243, 247, 246, .08);
}

.l-btn--outline {
  height: 44px;
}

/* Demo card */
.l-demo {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
  align-items: center;
}

.l-demo figcaption {
  font-size: 14px;
  color: rgba(243, 247, 246, .72);
  text-align: center;
  max-width: 460px;
  line-height: 1.5;
}

.l-demo__card {
  background: var(--mf-paper);
  color: var(--mf-ink);
  border-radius: 18px;
  padding: 22px;
  box-shadow: 0 40px 80px -30px rgba(0, 0, 0, .6);
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: min(100%, 548px);
  box-sizing: border-box;
}

.l-demo__head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.l-demo__slot {
  font-size: 13px;
  font-weight: 600;
}

.l-demo__slot span {
  color: var(--mf-ink-2);
  font-weight: 400;
}

.l-demo__tags {
  display: flex;
  gap: 6px;
}

.l-tag {
  height: 24px;
  padding: 0 9px;
  border-radius: 12px;
  background: var(--mf-magenta-soft);
  border: 1px solid var(--mf-magenta-strong);
  color: var(--mf-magenta-strong);
  font-size: 12px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
}

.l-tag--lg {
  height: 34px;
  padding: 0 14px;
  border-radius: 17px;
  font-size: 15px;
}

.l-demo__gridbox {
  width: 504px;
  height: 379px;
  align-self: center;
  overflow: hidden;
}

.l-demo__scale {
  width: 587px;
  transform-origin: 0 0;
  transform: scale(.86);
}

/* Demo grid, drawn like a printed grid (black lines, grey definitions) */
.dgrid {
  position: relative;
  display: grid;
  grid-template-columns: repeat(8, 72px);
  gap: 1px;
  padding: 2px;
  background: #000;
  width: 587px;
  box-sizing: border-box;
  box-shadow: var(--mf-shadow-grid);
}

.dcell {
  position: relative;
  width: 72px;
  height: 72px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.dcell--box {
  background: #fff;
}

.dcell--def {
  background: #ccc;
  text-align: center;
  font-family: 'Roboto Condensed', 'Arial Narrow', sans-serif;
  font-size: 10.5px;
  line-height: 1.15;
  color: #000;
  padding: 4px;
  box-sizing: border-box;
  text-transform: uppercase;
}

.dcell__def {
  position: relative;
}

.dcell__veil {
  position: absolute;
  inset: 0;
}

/* Demo-grid letters are CSS-generated so the scrambled strings stay out of
   the page text crawlers and AI readers extract. */
.dcell__letter::before,
.ghost::before,
.l-mini__cell::before {
  content: attr(data-t);
}

.dcell__letter {
  position: relative;
  z-index: 2;
  font-family: 'Roboto', Arial, sans-serif;
  font-size: 34px;
  color: #000;
}

.arrow-right {
  position: absolute;
  left: 0;
  top: 30px;
  z-index: 3;
}

.arrow-down {
  position: absolute;
  top: 0;
  left: 30px;
  z-index: 3;
}

.lock {
  position: absolute;
  right: 4px;
  top: 4px;
  z-index: 4;
}

.dgrid__outline {
  position: absolute;
  left: 511px;
  top: 73px;
  width: 76px;
  height: 368px;
  border: 3px solid var(--mf-primary);
  border-radius: 3px;
  box-sizing: border-box;
  z-index: 5;
  pointer-events: none;
}

.dgrid__ghosts {
  position: absolute;
  left: 0;
  top: 0;
  display: grid;
  grid-template-columns: repeat(8, 72px);
  gap: 1px;
  padding: 2px;
  pointer-events: none;
  z-index: 6;
}

.ghost {
  width: 72px;
  height: 72px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: 'Roboto', Arial, sans-serif;
  font-size: 34px;
}

.ghost--g {
  color: var(--mf-magenta);
  opacity: .7;
}

.ghost--s {
  color: var(--mf-primary);
  font-weight: 500;
}

.ghost--p {
  color: var(--mf-ink-3);
  opacity: .7;
}

.l-cands {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.l-cand {
  flex: 1;
  min-width: 120px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  padding: 12px 14px;
  border-radius: 12px;
  text-align: left;
  color: var(--mf-ink);
  background: var(--mf-surface);
  border: 1.5px solid var(--mf-line);
  font: inherit;
  cursor: pointer;
}

.l-cand--on {
  background: var(--mf-magenta-soft);
  border-color: var(--mf-magenta-strong);
}

.l-cand__top {
  display: flex;
  justify-content: space-between;
  width: 100%;
  align-items: baseline;
  gap: 8px;
}

.l-cand__word {
  font-family: var(--mf-font-mono);
  font-size: 17px;
  font-weight: 600;
  letter-spacing: .05em;
  color: var(--mf-magenta-strong);
}

.l-cand__n {
  font-family: var(--mf-font-mono);
  font-size: 12px;
}

.l-cand__lead {
  font-size: 12.5px;
  color: var(--mf-ink-2);
}

/* ---------- Facts ---------- */
.l-facts {
  border-bottom: 1px solid var(--mf-line);
}

.l-facts__grid {
  padding-top: 28px;
  padding-bottom: 28px;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr));
  gap: 20px;
}

.l-fact {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.l-fact__big {
  font-family: var(--mf-font-mono);
  font-size: 20px;
  font-weight: 600;
  color: var(--mf-primary);
}

.l-fact__small {
  font-size: 14.5px;
  color: var(--mf-ink-2);
}

/* ---------- Sections ---------- */
.l-sec--white {
  background: var(--mf-surface);
}

.l-split {
  padding-top: 96px;
  padding-bottom: 96px;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(440px, 100%), 1fr));
  gap: 64px;
  align-items: center;
}

.l-copy {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 480px;
}

.l-copy--wide {
  max-width: 640px;
  gap: 12px;
}

.l-eyebrow {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: .1em;
  text-transform: uppercase;
  color: var(--mf-magenta-strong);
}

/* Section eyebrows sit inside their h2 so their keywords count as heading
   text; the margin replaces the flex gap they used to get as siblings. */
.l-copy h2 .l-eyebrow {
  display: block;
  margin-bottom: 16px;
  line-height: 1.3;
}

.l-copy h2 {
  margin: 0;
  font-size: 40px;
  line-height: 1.08;
  font-weight: 800;
  letter-spacing: -.03em;
  text-wrap: balance;
}

.l-copy p {
  margin: 0;
  font-size: 17px;
  line-height: 1.6;
  color: var(--mf-ink-2);
}

.l-checks {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.l-checks li {
  display: flex;
  gap: 10px;
  font-size: 15.5px;
  line-height: 1.45;
}

.l-check {
  color: var(--mf-primary);
  display: flex;
  margin-top: 2px;
}

.l-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 22px;
  border-radius: 16px;
  background: var(--mf-surface);
  border: 1px solid var(--mf-line);
  box-shadow: 0 24px 50px -30px rgba(14, 47, 49, .4);
}

.l-card--theme {
  gap: 16px;
  padding: 26px;
  border-radius: 18px;
}

/* Solver card */
.l-slot__head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}

.l-slot__name {
  font-size: 15px;
  font-weight: 700;
}

.l-slot__meta {
  font-size: 12px;
  color: var(--mf-ink-2);
}

.l-slot__boxes {
  display: flex;
  gap: 4px;
}

.l-slot__col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.l-slot__box {
  width: 48px;
  height: 48px;
  box-sizing: border-box;
  border: 1.5px solid var(--mf-ink);
  background: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--mf-font-mono);
  font-size: 24px;
  font-weight: 600;
}

.l-slot__box--imposed {
  background: var(--mf-info-soft);
}

.l-slot__box--dead {
  border: 2px solid var(--mf-error);
  background: var(--mf-error-soft);
}

.l-slot__count {
  font-size: 10.5px;
  color: var(--mf-ink-2);
}

.l-slot__count--dead {
  color: var(--mf-error);
  font-weight: 600;
}

.l-alert {
  padding: 14px;
  border-radius: 12px;
  background: var(--mf-error-soft);
  border: 1px solid var(--mf-error);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.l-alert__title {
  font-size: 15px;
  font-weight: 700;
  color: var(--mf-error);
}

.l-alert__text {
  font-size: 14px;
  line-height: 1.5;
}

.l-fakebtns {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.l-fixes {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.l-fixes__label {
  font-size: 12.5px;
  color: var(--mf-ink-2);
}

.l-fakebtn {
  height: 36px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid var(--mf-line-strong);
  font-size: 13.5px;
  display: inline-flex;
  align-items: center;
}

.l-fakebtn--primary {
  background: var(--mf-primary);
  border-color: var(--mf-primary);
  color: #fff;
  font-weight: 600;
}

/* Theme card */
.l-themebox {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  padding: 12px;
  border-radius: 12px;
  border: 2px solid var(--mf-primary);
}

.l-themebox__add {
  font-size: 15px;
  color: var(--mf-ink-2);
  padding-left: 4px;
}

.l-themecount {
  margin: 0;
  font-size: 15px;
}

.l-magenta {
  color: var(--mf-magenta-strong);
}

.l-themesteps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.l-themesteps li {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  padding: 12px;
  border-radius: 10px;
  background: var(--mf-paper);
}

.l-themesteps__n {
  flex: 0 0 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--mf-magenta-strong);
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
}

.l-themesteps__body {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.l-themesteps__t {
  font-size: 15px;
  font-weight: 700;
}

.l-themesteps__d {
  font-size: 13.5px;
  color: var(--mf-ink-2);
}

/* Steps */
.l-steps {
  padding-top: 96px;
  padding-bottom: 96px;
  display: flex;
  flex-direction: column;
  gap: 36px;
}

.l-steplist {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr));
  gap: 14px;
}

.l-steplist li {
  display: flex;
}

.l-step {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 22px;
  border-radius: 14px;
  background: var(--mf-surface);
  border: 1px solid var(--mf-line);
  text-decoration: none;
  color: var(--mf-ink);
}

.l-step:hover {
  border-color: var(--mf-primary);
  color: var(--mf-ink);
}

.l-step__n {
  font-size: 13px;
  font-weight: 600;
  color: var(--mf-primary);
}

.l-step__name {
  font-size: 19px;
  font-weight: 700;
}

.l-step__desc {
  font-size: 14.5px;
  line-height: 1.5;
  color: var(--mf-ink-2);
}

/* Printed sheets */
.l-sheets {
  position: relative;
  height: 460px;
  display: flex;
  justify-content: center;
}

.l-sheet {
  position: absolute;
  width: 300px;
  height: 424px;
  background: #fff;
  box-shadow: 0 20px 50px -24px rgba(14, 47, 49, .5);
  padding: 24px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 12px;
  color: #000;
}

.l-sheet--left {
  left: 8%;
  top: 20px;
  transform: rotate(-4deg);
}

.l-sheet--right {
  right: 8%;
  top: 0;
  transform: rotate(3deg);
}

.l-sheet__title {
  font-family: 'Roboto', Arial, sans-serif;
  font-size: 12px;
  font-weight: 500;
}

.l-sheet__gridbox {
  width: 252px;
  height: 189px;
  overflow: hidden;
}

.l-sheet__scale {
  transform: scale(.43);
  transform-origin: 0 0;
  width: 587px;
}

.l-sheet__scale .dgrid {
  box-shadow: none;
}

.l-minis {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.l-mini {
  display: grid;
  grid-template-columns: repeat(8, 14px);
  gap: 1px;
  padding: 1px;
  background: #000;
  justify-self: start;
}

.l-mini__def,
.l-mini__cell {
  width: 14px;
  height: 14px;
}

.l-mini__def {
  background: #ccc;
}

.l-mini__cell {
  background: #fff;
  font-family: 'Roboto', Arial, sans-serif;
  font-size: 8px;
  line-height: 14px;
  text-align: center;
}

.l-sheet__index {
  font-family: 'Roboto', Arial, sans-serif;
  font-size: 9px;
  font-weight: 500;
  border-top: 1px solid #000;
  padding-top: 6px;
}

.l-sheet__words {
  font-family: 'Roboto', Arial, sans-serif;
  font-size: 8.5px;
  line-height: 1.5;
  columns: 3;
}

/* Why */
.l-why {
  max-width: 880px;
  margin: 0 auto;
  padding: 96px 32px;
  display: flex;
  flex-direction: column;
  gap: 24px;
  box-sizing: border-box;
}

.l-why blockquote {
  margin: 0;
  font-size: 30px;
  line-height: 1.35;
  font-weight: 600;
  letter-spacing: -.015em;
  text-wrap: pretty;
}

.l-author {
  display: flex;
  align-items: center;
  gap: 14px;
}

.l-author__avatar {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: var(--mf-accent);
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
}

.l-author__who {
  display: flex;
  flex-direction: column;
}

.l-author__name {
  font-size: 15px;
  font-weight: 700;
}

.l-author__role {
  font-size: 14px;
  color: var(--mf-ink-2);
}

.l-why__links {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  padding-top: 8px;
}

/* Final CTA + footer */
.l-final {
  background: var(--mf-ink);
  color: var(--mf-paper);
}

.l-final__inner {
  padding-top: 80px;
  padding-bottom: 80px;
  display: flex;
  flex-wrap: wrap;
  gap: 32px;
  align-items: center;
  justify-content: space-between;
}

.l-final h2 {
  margin: 0;
  font-size: 44px;
  line-height: 1.05;
  font-weight: 800;
  letter-spacing: -.03em;
  max-width: 620px;
}

.l-footer {
  background: var(--mf-ink);
  color: rgba(243, 247, 246, .7);
  border-top: 1px solid rgba(243, 247, 246, .12);
}

.l-footer__inner {
  padding-top: 28px;
  padding-bottom: 28px;
  display: flex;
  flex-wrap: wrap;
  gap: 20px;
  align-items: center;
  font-size: 14px;
}

.l-footer__brand {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--mf-paper);
  font-weight: 700;
}

.l-footer__logo {
  width: 32px;
  height: 32px;
  border-radius: 9px;
  background: var(--mf-paper);
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 32px;
}

.l-footer__spacer {
  flex: 1;
}

.l-footer a {
  color: rgba(243, 247, 246, .85);
}

.l-footer a:hover {
  color: var(--mf-paper);
}

/* ---------- Showcase ---------- */
.l-showcase {
  padding-top: 96px;
  padding-bottom: 96px;
  display: flex;
  flex-direction: column;
  gap: 40px;
}

.l-pubs {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(280px, 100%), 1fr));
  gap: 20px;
}

.l-pub {
  gap: 8px;
  padding: 26px;
}

.l-pub__cover {
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  border-radius: 10px;
  margin-bottom: 8px;
}

.l-pub__kind {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: .06em;
  text-transform: uppercase;
  color: var(--mf-primary);
}

.l-pub__title {
  margin: 0;
  font-size: 24px;
  line-height: 1.15;
  font-weight: 800;
  letter-spacing: -.02em;
}

.l-pub__by {
  font-size: 15px;
  font-weight: 600;
  color: var(--mf-ink-2);
}

.l-pub__text {
  margin: 4px 0 0;
  flex: 1;
  font-size: 15.5px;
  line-height: 1.55;
  color: var(--mf-ink-2);
}

.l-pub__link {
  margin-top: 8px;
  font-weight: 600;
  color: var(--mf-magenta-strong);
  text-decoration: none;
}

.l-pub__link:hover {
  text-decoration: underline;
}

@media (max-width: 640px) {
  .l-showcase {
    padding-top: 64px;
    padding-bottom: 64px;
  }

  .l-demo__gridbox {
    width: 294px;
    height: 221px;
  }

  .l-demo__scale {
    transform: scale(.5);
  }

  .l-wrap {
    padding-left: 20px;
    padding-right: 20px;
  }

  .l-hero h1 {
    font-size: 42px;
  }

  .l-copy h2,
  .l-final h2 {
    font-size: 32px;
  }

  .l-why blockquote {
    font-size: 23px;
  }

  .l-sheets {
    height: 520px;
  }

  .l-sheet--left {
    left: 0;
  }

  .l-sheet--right {
    right: 0;
    top: 90px;
  }
}
</style>
