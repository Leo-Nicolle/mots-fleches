// Lightweight, dependency-free SEO tag manager.
// Sets the document title + meta description / OpenGraph / Twitter / canonical
// per route so crawlers and social scrapers see meaningful metadata.

import {
  HREFLANG,
  LOCALES,
  OG_LOCALE,
  PUBLIC_PATHS,
  isLocale,
  isPublicPage,
  markdownPath,
  type Locale,
  type PublicPage,
} from "./localeRoutes";

const SITE_URL = "https://motsflex.com";

const DEFAULT_TITLE = "Générateur de mots fléchés gratuit – Créer ses mots fléchés | MotsFlex";
const DEFAULT_DESCRIPTION =
  "Faites vos mots fléchés vous-même, gratuitement et sans compte : un générateur sans impasse pour une grille personnalisée ou un livre à éditer. Export PDF et SVG, solutions et index.";

type Seo = { title: string; description: string };

// Indexable / public routes get keyword-rich, unique metadata.
const SEO: Record<string, Seo> = {
  home: {
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
  },
  help: {
    title: "Manuel d'utilisation — MotsFlex",
    description:
      "Comment utiliser MotsFlex : les cinq étapes d'une grille de mots fléchés, les raccourcis clavier, les suggestions, le remplissage par thème et l'export PDF.",
  },
  faq: {
    title: "FAQ générateur de mots fléchés : gratuit, sans compte, PDF — MotsFlex",
    description:
      "Questions fréquentes sur MotsFlex : est-ce gratuit, faut-il un compte, remplissage automatique, vos propres mots, définitions, export PDF et impression des grilles de mots fléchés.",
  },
  changelog: {
    title: "Journal des modifications — MotsFlex",
    description:
      "Découvrez les dernières nouveautés de MotsFlex, le générateur de mots fléchés en ligne.",
  },
  grids: {
    title: "Mes grilles — MotsFlex",
    description:
      "Créez et remplissez vos grilles de mots fléchés avec MotsFlex.",
  },
  books: {
    title: "Mes livres de grilles — MotsFlex",
    description:
      "Organisez vos grilles de mots fléchés en livres et exportez-les en PDF avec MotsFlex.",
  },
  styles: {
    title: "Styles de grilles — MotsFlex",
    description:
      "Personnalisez l'apparence de vos grilles de mots fléchés : couleurs, polices et bordures.",
  },
  words: {
    title: "Dictionnaire de mots — MotsFlex",
    description:
      "Gérez votre dictionnaire de mots pour remplir vos grilles de mots fléchés avec MotsFlex.",
  },
  fonts: {
    title: "Polices — MotsFlex",
    description:
      "Choisissez et importez des polices pour vos grilles de mots fléchés avec MotsFlex.",
  },
  login: {
    title: "Se connecter — MotsFlex",
    description:
      "Connectez-vous à MotsFlex pour sauvegarder vos grilles de mots fléchés et y accéder depuis n'importe quel appareil.",
  },
  register: {
    title: "Créer un compte — MotsFlex",
    description:
      "Créez un compte MotsFlex pour sauvegarder et synchroniser vos grilles de mots fléchés.",
  },
  subscribe: {
    title: "Abonnement — MotsFlex",
    description:
      "Soutenez MotsFlex et débloquez des fonctionnalités supplémentaires pour vos mots fléchés.",
  },
};

// English and Spanish versions of the public pages (French is in SEO above).
const LOCALIZED: Partial<Record<Locale, Record<PublicPage, Seo>>> = {
  "en-en": {
    home: {
      title: "Free arrow word puzzle maker – Make your own arrow words | MotsFlex",
      description:
        "Make your own arrow word puzzles for free, no account needed: a generator that avoids dead ends, for a custom grid or a book to publish. PDF and SVG export, solutions and word index.",
    },
    help: {
      title: "User manual — MotsFlex arrow word maker",
      description:
        "How to use MotsFlex: the five steps of an arrow word grid, keyboard shortcuts, suggestions, theme filling and PDF export.",
    },
    faq: {
      title: "Arrow word maker FAQ: free, no account, PDF — MotsFlex",
      description:
        "Common questions about MotsFlex: is it free, do you need an account, automatic filling, your own words, clues, PDF export and printing arrow word puzzles.",
    },
    changelog: {
      title: "Changelog — MotsFlex",
      description: "What's new in MotsFlex, the online arrow word puzzle maker.",
    },
  },
  "es-es": {
    home: {
      title: "Generador de autodefinidos gratis – Crea tus propios autodefinidos | MotsFlex",
      description:
        "Haz tus propios autodefinidos gratis y sin cuenta: un generador sin bloqueos para una cuadrícula personalizada o un libro para publicar. Exportación PDF y SVG, soluciones e índice.",
    },
    help: {
      title: "Manual de uso — MotsFlex",
      description:
        "Cómo usar MotsFlex: los cinco pasos de un autodefinido, atajos de teclado, sugerencias, relleno por tema y exportación PDF.",
    },
    faq: {
      title: "Preguntas frecuentes del generador de autodefinidos — MotsFlex",
      description:
        "Preguntas frecuentes sobre MotsFlex: ¿es gratis?, ¿hace falta cuenta?, relleno automático, tus propias palabras, definiciones, exportación PDF e impresión de autodefinidos.",
    },
    changelog: {
      title: "Novedades — MotsFlex",
      description: "Las últimas novedades de MotsFlex, el generador de autodefinidos en línea.",
    },
  },
};

function upsertMeta(
  attr: "name" | "property",
  key: string,
  content: string
): void {
  let el = document.head.querySelector<HTMLMetaElement>(
    `meta[${attr}="${key}"]`
  );
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertCanonical(url: string): void {
  let el = document.head.querySelector<HTMLLinkElement>(
    'link[rel="canonical"]'
  );
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", "canonical");
    document.head.appendChild(el);
  }
  el.setAttribute("href", url);
}

export function applySeo(seo: Seo, path: string): void {
  if (typeof document === "undefined") return;
  const url = SITE_URL + path;

  document.title = seo.title;
  upsertMeta("name", "description", seo.description);
  upsertMeta("property", "og:title", seo.title);
  upsertMeta("property", "og:description", seo.description);
  upsertMeta("property", "og:url", url);
  upsertMeta("name", "twitter:title", seo.title);
  upsertMeta("name", "twitter:description", seo.description);
  upsertCanonical(url);
}

function removeAlternates(): void {
  if (typeof document === "undefined") return;
  document.head
    .querySelectorAll('link[rel="alternate"][hreflang], link[rel="alternate"][type="text/markdown"]')
    .forEach((el) => el.remove());
}

/**
 * Language tags of the page: `<html lang>`, `og:locale`, and on public pages
 * one `hreflang` alternate per language plus `x-default` (the French page).
 */
export function applyLanguageTags(page: PublicPage | undefined, locale: Locale): void {
  if (typeof document === "undefined") return;
  document.documentElement.lang = HREFLANG[locale];
  upsertMeta("property", "og:locale", OG_LOCALE[locale]);
  removeAlternates();
  if (!page) return;
  const links: [string, string][] = LOCALES.map((l) => [HREFLANG[l], PUBLIC_PATHS[page][l]]);
  links.push(["x-default", PUBLIC_PATHS[page]["fr-fr"]]);
  for (const [hreflang, path] of links) {
    const el = document.createElement("link");
    el.setAttribute("rel", "alternate");
    el.setAttribute("hreflang", hreflang);
    el.setAttribute("href", SITE_URL + path);
    document.head.appendChild(el);
  }
  // Markdown version of this page, for AI agents (see scripts/prerender.mjs).
  const md = document.createElement("link");
  md.setAttribute("rel", "alternate");
  md.setAttribute("type", "text/markdown");
  md.setAttribute("href", SITE_URL + markdownPath(PUBLIC_PATHS[page][locale]));
  document.head.appendChild(md);
}

export function applySeoForRoute(
  name: string | symbol | null | undefined,
  path: string,
  meta: { page?: unknown; locale?: unknown } = {}
): void {
  const page = isPublicPage(meta.page) ? meta.page : undefined;
  const locale = isLocale(meta.locale) ? meta.locale : undefined;
  const key = page ?? (name ? String(name) : "");
  const seo =
    (page && locale && LOCALIZED[locale]?.[page]) ||
    SEO[key] || { title: DEFAULT_TITLE, description: DEFAULT_DESCRIPTION };
  applySeo(seo, path);
  if (locale) applyLanguageTags(page, locale);
  else removeAlternates(); // app routes: no language in the URL, `lang` follows the UI
}
