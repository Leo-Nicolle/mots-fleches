// URLs of the public (indexable) pages in each language. French keeps the
// historical root URLs; English and Spanish live under /en and /es with slugs
// in their own language. App routes (/grids, /grid/…) have no language in the
// URL: they follow the language chosen in the header.

export const LOCALES = ["fr-fr", "en-en", "es-es"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "fr-fr";

export const PUBLIC_PAGES = ["home", "help", "faq", "changelog"] as const;
export type PublicPage = (typeof PUBLIC_PAGES)[number];

export const PUBLIC_PATHS: Record<PublicPage, Record<Locale, string>> = {
  home: { "fr-fr": "/", "en-en": "/en", "es-es": "/es" },
  help: { "fr-fr": "/help", "en-en": "/en/manual", "es-es": "/es/manual" },
  faq: { "fr-fr": "/faq", "en-en": "/en/faq", "es-es": "/es/preguntas-frecuentes" },
  changelog: { "fr-fr": "/changelog", "en-en": "/en/changelog", "es-es": "/es/novedades" },
};

/** `hreflang` / `<html lang>` value of each locale. */
export const HREFLANG: Record<Locale, string> = { "fr-fr": "fr", "en-en": "en", "es-es": "es" };
export const OG_LOCALE: Record<Locale, string> = { "fr-fr": "fr_FR", "en-en": "en_US", "es-es": "es_ES" };

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

export function isPublicPage(value: unknown): value is PublicPage {
  return typeof value === "string" && (PUBLIC_PAGES as readonly string[]).includes(value);
}

/** URL of a public page in a locale (French for an unknown locale). */
export function localizedPath(page: PublicPage, locale: string): string {
  return PUBLIC_PATHS[page][isLocale(locale) ? locale : DEFAULT_LOCALE];
}

/** Every public URL, as router/prerender/sitemap entries. */
export function publicRoutes(): { page: PublicPage; locale: Locale; path: string }[] {
  return PUBLIC_PAGES.flatMap((page) =>
    LOCALES.map((locale) => ({ page, locale, path: PUBLIC_PATHS[page][locale] }))
  );
}

/**
 * The language a visitor most likely wants: the one they explicitly chose if
 * any, else the first browser language MotsFlex speaks, else French.
 */
export function preferredLocale(chosen: string | null, languages: readonly string[]): Locale {
  if (isLocale(chosen)) return chosen;
  for (const lang of languages) {
    const primary = lang.toLowerCase().split("-")[0];
    const match = LOCALES.find((l) => l.startsWith(primary + "-"));
    if (match) return match;
  }
  return DEFAULT_LOCALE;
}

/**
 * URL of the Markdown version of a public page (written by the prerender):
 * the page URL plus `.md`, `/index.md` for the root.
 */
export function markdownPath(path: string): string {
  return path.endsWith("/") ? `${path}index.md` : `${path}.md`;
}
