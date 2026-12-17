<template>
  <div class="main-layout">
    <header class="header">
      <span class="left">
        <router-link class="menutitle" :to="localizedPath('home', locale)" aria-label="MotsFlex">
          <span class="menuicon" aria-hidden="true"><img src="/icon.svg" alt="" width="26" height="26" /></span>
          <span v-if="screenSize !== 'phone'">MotsFlex</span>
        </router-link>
        <nav v-if="screenSize !== 'phone'" class="header-nav" :aria-label="$t('nav.main')">
          <router-link v-for="link in mainLinks" :key="link.to" :to="link.to" class="mf-hpill"
            :aria-current="isActive(link.to) ? 'page' : undefined">{{ $t(link.label) }}</router-link>
        </nav>
        <n-dropdown v-if="showLoginButton" trigger="click" :options="nav" placement="bottom-start">
          <button type="button" class="mf-hbtn mf-hbtn--icon" :aria-label="$t('nav.more')">
            <n-icon size="18">
              <MenuOutline />
            </n-icon>
          </button>
        </n-dropdown>
        <!-- @slot Slot for element in the left of the header  -->
        <slot name="header"> </slot>
        <n-breadcrumb v-if="breadcrumbs && breadcrumbs.length" class="header-breadcrumb">
          <n-breadcrumb-item v-for="b in breadcrumbs" :clickable="b.to !== undefined" :key="b.text"
            @click="b.to && router.push(b.to)">{{ b.text }}</n-breadcrumb-item>
        </n-breadcrumb>
      </span>
      <span class="right">
        <n-tooltip v-if="showLoginButton && dbMode === 'idb'" trigger="hover">
          <template #trigger>
            <button type="button" class="mf-hstatus" @click="router.push('/login')">
              <span class="mf-hstatus-dot mf-hstatus-dot--local" aria-hidden="true"></span>
              {{ screenSize === "phone" ? "" : $t("account.savedLocally") }}
            </button>
          </template>
          {{ $t("account.syncCta") }}
        </n-tooltip>
        <span v-else-if="showLoginButton && dbMode !== 'idb'" class="mf-hstatus">
          <span class="mf-hstatus-dot" aria-hidden="true"></span>
          {{ screenSize === "phone" ? "" : $t("account.synced") }}
        </span>
        <n-popselect :value="locale" :options="localeOptions" @update:value="pickLocale">
          <button type="button" class="mf-hbtn" :aria-label="selected?.label">
            <n-icon size="16">
              <LoaderIcon v-if="switchingLocale" />
              <LanguageOutline v-else />
            </n-icon>
            <span v-if="screenSize !== 'phone'">{{ selected?.label }}</span>
          </button>
        </n-popselect>
        <router-link v-if="isLoggedIn" class="mf-hbtn" to="/groups">{{ $t("groups.title") }}</router-link>
        <router-link v-if="isLoggedIn" class="mf-hbtn" to="/profile">{{ $t("profile.title") }}</router-link>
        <button v-if="showLoginButton" type="button" :class="['mf-hbtn', isLoggedIn ? '' : 'mf-hbtn--accent']"
          @click="isLoggedIn ? router.push('/logout') : router.push('/login')">
          <span v-if="screenSize !== 'phone'">{{ $t(isLoggedIn ? "buttons.exit" : "buttons.login") }}</span>
          <n-icon size="16">
            <LogOutOutline />
          </n-icon>
        </button>
      </span>
    </header>
    <aside v-if="localeHint" class="locale-hint" :lang="localeHint.lang">
      <router-link :to="localeHint.to" class="locale-hint__link" @click="chooseLocale(localeHint.locale)">{{
        $t("localeHint.text", {}, { locale: localeHint.locale }) }}</router-link>
      <button type="button" class="locale-hint__close" :aria-label="$t('localeHint.dismiss', {}, { locale: localeHint.locale })"
        @click="chooseLocale(route.meta.locale)">×</button>
    </aside>
    <div class="body">
      <div :class="`left-panel ${leftPanelScroll ? 'scroll' : 'noscroll'}`" v-if="screenSize !== 'phone'">
        <slot name="left-panel">
        </slot>
      </div>
      <n-drawer v-else v-model:show="showLeftDrawer" @click="showLeftDrawer = false" :width="300" placement="left">
        <n-drawer-content>
          <n-scrollbar>
            <slot name="left-panel"> </slot>
          </n-scrollbar>
        </n-drawer-content>
      </n-drawer>
      <n-button v-if="screenSize === 'phone' && leftPanelWidth > 0" class="left-panel-toggle"
        :type="showLeftDrawer ? 'primary' : 'warning'" icon-placement="right" @click="showLeftDrawer = !showLeftDrawer">
        {{ showLeftDrawer ? "<" : ">" }} </n-button>
          <div @scroll="onScroll" class="maincontentscroll scroll">
            <!-- @slot Slot for element in the main panel  -->
            <slot name="body"></slot>
          </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { MenuOutline } from "@vicons/ionicons5";
import LoaderIcon from "../components/LoaderIcon.vue";
import type { DropdownOption } from "naive-ui";
import { h, ref, computed, watchEffect, withDefaults, onMounted, onBeforeMount, watch, onBeforeUnmount } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import { LogOutOutline, LanguageOutline } from "@vicons/ionicons5";
import { i18n, setLanguage } from "../i18n";
import { HREFLANG, isLocale, isPublicPage, localizedPath, preferredLocale, type Locale } from "../js/localeRoutes";
import { workerController } from "../worker";
import { useResponsive } from "../js/useResponsive";
import "keyboard-css";
import { api } from "../api";
import { Breadcrumbs } from "../types";
window.api = api;
const locale = ref(i18n.global.locale);
const nav = ref<DropdownOption[]>([]);
const router = useRouter();
const route = useRoute();
const mainLinks = [
  { to: "/grids", label: "nav.grids" },
  { to: "/books", label: "nav.books" },
  { to: "/styles", label: "nav.styles" },
  { to: "/words", label: "nav.words" },
];
function isActive(to: string) {
  if (to === "/grids") return route.path === "/grids" || route.path.startsWith("/grid/");
  if (to === "/books") return route.path.startsWith("/book");
  return route.path.startsWith(to);
}
const showLeftDrawer = ref(false);
const { onResize, cleanupUseResponsive, screenSize } = useResponsive();
const switchingLocale = ref(workerController.loading);
const props = withDefaults(
  defineProps<{
    showLoginButton?: boolean; leftPanelWidth?: number;
    leftPanelScroll?: boolean;
    breadcrumbs?: Breadcrumbs;
  }>(),
  {
    showLoginButton: true,
    leftPanelWidth: 235,
    leftPanelScroll: true
  }
);
const isSignedIn = ref(false);
const dbMode = ref<string>(api.mode);
const isLoggedIn = computed(() => isSignedIn.value && dbMode.value !== "idb");
function refreshSignedId() {
  api
    .isSignedIn()
    .then((res) => {
      isSignedIn.value = res;
    })
    .catch(() => {
      isSignedIn.value = false;
    });
  dbMode.value = api.mode;
}
const interval = setInterval(() => refreshSignedId(), 10_000);
const leftWidth = computed(() => {
  const size = screenSize.value;
  if (props.leftPanelWidth === 0) return `0px`;
  if (size === "phone") {
    return `0`;
  } else if (size === "tablet") {
    return `${Math.max(235, props.leftPanelWidth)}px`;
  }
  return `${props.leftPanelWidth}px`;
});
const emit = defineEmits<{
  /**
   * Scroll within main panel
   */
  (event: "scroll", data: Event): void;
}>();
// use this to try to make sure we dont watch the whole global object
function getNavChildren() {
  return [
    {
      label: () =>
        h(
          RouterLink,
          {
            to: "/fonts",
          },
          { default: () => i18n.global.t("nav.fonts") }
        ),
      key: "go-to-fonts",
    },
    {
      label: () =>
        h(
          RouterLink,
          {
            to: localizedPath("help", locale.value),
          },
          { default: () => i18n.global.t("nav.manual") }
        ),
      key: "go-to-help",
    },
    {
      label: () =>
        h(
          RouterLink,
          {
            to: localizedPath("faq", locale.value),
          },
          { default: () => i18n.global.t("nav.faq") }
        ),
      key: "go-to-faq",
    },
    {
      label: () =>
        h(
          RouterLink,
          {
            to: localizedPath("changelog", locale.value),
          },
          { default: () => i18n.global.t("nav.changelog") }
        ),
      key: "go-to-changelog",
    },
  ];
}

const localeOptions = ref([
  {
    label: "Français",
    value: "fr-fr",
  },
  {
    label: "English",
    value: "en-en",
  },
  {
    label: "Español",
    value: "es-es",
  },
]);
const selected = computed(() => {
  return localeOptions.value.find((option) => option.value === locale.value);
});
// On a public page the language is in the URL: picking another one goes to
// that page's URL in the new language (the router then sets the locale).
function pickLocale(value: string) {
  chooseLocale(value);
  const page = route.meta.page;
  if (isPublicPage(page)) void router.push(localizedPath(page, value));
  else locale.value = value;
}

// "This page is also available in English": offered on a public page whose
// language differs from the visitor's, never as a redirect (crawlers must see
// every version). Not shown while prerendering (Playwright sets webdriver).
//
// The visitor's language is the one they explicitly chose (header switcher,
// hint link, or closing the hint, which keeps the page's language), else
// their browser's. Not the saved `locale`: it's rewritten on every visit, so
// it says which page they last saw, not what they read.
const CHOSEN_LOCALE_KEY = "localeChosen";
const visitorLocale = ref<Locale | null>(null);
const localeHint = computed(() => {
  const page = route.meta.page;
  const pref = visitorLocale.value;
  if (!pref || !isPublicPage(page) || route.meta.locale === pref) return null;
  return { locale: pref, lang: HREFLANG[pref], to: localizedPath(page, pref) };
});
function chooseLocale(value: unknown) {
  if (!isLocale(value)) return;
  visitorLocale.value = value;
  localStorage.setItem(CHOSEN_LOCALE_KEY, value);
}
onMounted(() => {
  if (navigator.webdriver) return;
  visitorLocale.value = preferredLocale(
    localStorage.getItem(CHOSEN_LOCALE_KEY),
    navigator.languages ?? [navigator.language]
  );
});

const onLocaleLoading = () => (switchingLocale.value = true);
const onLocaleLoaded = () => (switchingLocale.value = false);
workerController.on("start-locale-change", onLocaleLoading);
workerController.on("locale-changed", onLocaleLoaded);
watchEffect(() => {
  localStorage.setItem("locale", locale.value);
  setLanguage(locale.value);
  nav.value = getNavChildren();
  void workerController.setLocale(locale.value);
});
onMounted(() => {
  nav.value = getNavChildren();
  refreshSignedId();
});
onBeforeUnmount(() => {
  workerController.off("start-locale-change", onLocaleLoading);
  workerController.off("locale-changed", onLocaleLoaded);
  cleanupUseResponsive();
  clearInterval(interval);
});

function onScroll(e: Event) {
  emit("scroll", e);
}
</script>

<style>
.locale-hint {
  position: fixed;
  left: 50%;
  bottom: 20px;
  transform: translateX(-50%);
  z-index: 1000;
  display: flex;
  align-items: center;
  gap: 4px;
  max-width: calc(100vw - 32px);
  padding: 6px 6px 6px 16px;
  border-radius: 999px;
  background: var(--mf-ink, #0b2b2c);
  color: #fff;
  font-size: 14px;
  box-shadow: 0 6px 24px rgba(0, 0, 0, .25);
}

.locale-hint__link,
.locale-hint__link:visited {
  color: #fff;
  text-decoration: underline;
  text-underline-offset: 3px;
}

/* tokens.css darkens links on hover, which would vanish on the dark pill. */
.locale-hint__link:hover {
  color: var(--mf-accent);
}

.locale-hint__close {
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: inherit;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}

.locale-hint__close:hover {
  background: rgba(255, 255, 255, .15);
}

.main-layout {
  max-width: 100vw;
  min-width: 100vw;
  max-height: 100vh;
  min-height: 100vh;
  overflow: hidden;
  display: grid;
  grid-template-rows: 56px minmax(0, 1fr);
  grid-template-columns: auto;
  background: var(--mf-paper);
}

.header {
  grid-row: 1;
  display: flex;
  flex-direction: row;
  width: 100%;
  box-sizing: border-box;
  overflow: hidden;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  height: 56px;
  padding: 0 20px;
  z-index: 1000;
  background: var(--mf-ink);
  color: var(--mf-paper);
}

.header>.left,
.header>.right {
  display: flex;
  flex-direction: row;
  gap: 8px;
  align-items: center;
  min-width: 0;
}

.header>.right {
  justify-content: flex-end;
}

.header-nav {
  display: flex;
  flex-direction: row;
  gap: 4px;
  align-items: center;
  margin-left: 8px;
}

.menutitle {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 8px;
  color: var(--mf-paper);
  text-decoration: none;
  font-size: 18px;
  font-weight: 800;
  letter-spacing: -.02em;
  padding: 2px;
}

.menutitle:hover {
  color: var(--mf-paper);
}

.menuicon {
  flex: 0 0 32px;
  width: 32px;
  height: 32px;
  border-radius: 9px;
  background: var(--mf-paper);
  display: flex;
  align-items: center;
  justify-content: center;
}

.menuicon img {
  display: block;
  width: 26px;
  height: 26px;
}

.header-breadcrumb {
  margin-left: 8px;
  white-space: nowrap;
  overflow: hidden;
}

.body {
  grid-row: 2;
  min-height: 0;
  display: grid;
  grid-template-columns: v-bind(leftWidth) minmax(0, 1fr);
  grid-template-rows: 100%;
}

.left-panel {
  grid-column: 1;
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: v-bind(leftWidth);
  min-width: v-bind(leftWidth);
  box-sizing: border-box;
  overflow-y: auto;
  max-height: 100%;
  align-items: stretch;
  justify-content: flex-start;
  padding: 20px 16px;
  background: var(--mf-surface);
  border-right: 1px solid var(--mf-line);
}

.left-panel:empty {
  display: none;
}

.left-panel .n-scrollbar-content {
  display: flex;
  flex-direction: column;
  justify-content: space-evenly;
  align-items: center;
  align-content: space-around;
  gap: 4px;
}

.left-panel-toggle {
  position: fixed;
  top: 50%;
  left: 0;
  padding: 5px;
  z-index: 10;
}

.left-panel.noscroll {
  overflow: hidden;
}

.n-drawer .n-drawer-content .n-drawer-body-content-wrapper {
  padding: 1px;
}

.maincontentscroll {
  grid-column: 2;
  min-width: 0;
  overflow: auto;
}

#outside {
  position: absolute;
  transform: translate(100vw, 100vh);
}
</style>
