import {
  createRouter,
  createWebHashHistory,
  createWebHistory,
  RouteRecordRaw,
} from "vue-router";
import { api } from "../api";
import { trackPageviewForRoute } from "../js/telemetry";
import { applySeoForRoute } from "../js/seo";
import { setLanguage } from "../i18n";
import { publicRoutes, type PublicPage } from "../js/localeRoutes";

const publicViews: Record<PublicPage, () => Promise<unknown>> = {
  home: () => import("../views/Home.vue"),
  help: () => import("../views/Help.vue"),
  faq: () => import("../views/Faq.vue"),
  changelog: () => import("../views/Changelog.vue"),
};

// Public pages, once per language (see localeRoutes.ts). The French ones keep
// the bare page name, so existing `{ name: "faq" }` links still work.
const localizedRoutes: RouteRecordRaw[] = publicRoutes().map(({ page, locale, path }) => ({
  path,
  name: locale === "fr-fr" ? page : `${page}-${locale}`,
  component: publicViews[page],
  meta: { requiresAuth: false, page, locale },
}));

const routes: Array<RouteRecordRaw> = [
  ...localizedRoutes,
  {
    path: "/about",
    redirect: "/help#apropos",
  },
  {
    path: "/grids",
    name: "grids",
    component: () => import("../views/Book.vue"),
  },
  {
    path: "/books",
    name: "books",
    component: () => import("../views/Books.vue"),
  },
  {
    path: "/grid/:id/:style/:step?",
    name: "grid",
    component: () => import("../views/editors/GridEditor.vue"),
  },
  {
    path: "/book/:id",
    name: "book",
    component: () => import("../views/Book.vue"),
  },
  {
    path: "/grid-export/:id",
    name: "grid-export",
    component: () => import("../views/print/Grid.vue"),
  },
  {
    path: "/styles",
    name: "stylesList",
    component: () => import("../views/Styles.vue"),
  },
  {
    path: "/styles/:id",
    name: "style",
    component: () => import("../views/editors/StyleEditor.vue"),
  },
  {
    path: "/solutions/:id/:bookId",
    name: "solutions",
    component: () => import("../views/editors/SolutionsEditor.vue"),
  },
  {
    path: "/solutions-export",
    name: "solutions-export",
    component: () => import("../views/print/Solutions.vue"),
  },
  {
    path: "/index-export",
    name: "index-export",
    component: () => import("../views/print/Index.vue"),
  },
  {
    path: "/book-export",
    name: "book-export",
    component: () => import("../views/print/Book.vue"),
  },
  {
    path: "/logout",
    name: "logout",
    component: () => import("../views/auth/Logout.vue"),
    meta: { requiresAuth: false },
  },
  {
    path: "/login",
    name: "login",
    component: () => import("../views/auth/Login.vue"),
    meta: { requiresAuth: false },
  },
  {
    path: "/register",
    name: "register",
    component: () => import("../views/auth/Register.vue"),
    meta: { requiresAuth: false },
  },
  {
    path: "/sentemail/:hash",
    name: "sentemail",
    component: () => import("../views/auth/Sentemail.vue"),
    meta: { requiresAuth: false },
  },
  {
    path: "/passwordreset/:token?",
    name: "passwordreset",
    component: () => import("../views/auth/PasswordReset.vue"),
    meta: { requiresAuth: false },
  },
  {
    path: "/words",
    name: "words",
    component: () => import("../views/Words.vue"),
  },
  {
    path: "/fonts",
    name: "fonts",
    component: () => import("../views/Fonts.vue"),
  },
  {
    path: "/profile",
    name: "profile",
    component: () => import("../views/Profile.vue"),
  },
  {
    path: "/groups",
    name: "groups",
    component: () => import("../views/Groups.vue"),
  },
  {
    path: "/subscribe",
    name: "subscribe",
    component: () => import("../views/plans/Index.vue"),
    meta: { requiresAuth: false, allowCOEP: true },
  },
];

const router = createRouter({
  history: createWebHistory(""), // Use createWebHistory instead of createWebHashHistory
  routes,
});

router.beforeEach(async (to, from) => {
  try {
    if (to.name) {
      // Localized public pages are reported by URL (/en/faq), the others by
      // name so ids in app URLs aren't sent.
      trackPageviewForRoute(String(to.name), to.meta.page ? to.path : undefined);
    }
  } catch (e) {
    console.error(e);
  }

  // A localized URL decides the language of the page.
  if (typeof to.meta.locale === "string") setLanguage(to.meta.locale);

  const isSignedin = await api.isSignedIn();
  if (!isSignedin && to.meta.requiresAuth !== false) {
    return { name: "login", query: { redirect: to.name } };
  }

  if (to.meta.allowCOEP) {
    // Clear COEP/COOP cookies
    console.log("ALLOW COEP");
    document.cookie =
      "cross-origin-opener-policy=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
    document.cookie =
      "cross-origin-embedder-policy=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";

    // Perform a full page reload for allowCOEP routes
    if (to.fullPath !== window.location.pathname) {
      window.location.href = to.fullPath; // Ensure clean navigation
      return false; // Prevent Vue Router from handling the navigation
    }
  } else {
    // Set COEP/COOP headers for other routes
    console.log("Setting COEP/COOP headers");
    document.cookie = "cross-origin-opener-policy=same-origin; path=/";
    document.cookie = "cross-origin-embedder-policy=credentialless; path=/";
  }

  return true;
});

router.afterEach((to) => {
  applySeoForRoute(to.name, to.path, to.meta);
});

export default router;
