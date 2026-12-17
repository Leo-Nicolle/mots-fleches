import { describe, it, expect } from 'vitest';
import { localizedPath, preferredLocale, publicRoutes } from '../../src/js/localeRoutes';

describe('localeRoutes', () => {
  it('keeps French at the root and translates slugs', () => {
    expect(localizedPath('home', 'fr-fr')).toBe('/');
    expect(localizedPath('faq', 'es-es')).toBe('/es/preguntas-frecuentes');
    expect(localizedPath('help', 'en-en')).toBe('/en/manual');
  });

  it('falls back to French for an unknown locale', () => {
    expect(localizedPath('faq', 'de-de')).toBe('/faq');
  });

  it('lists every public page in every language, with unique paths', () => {
    const paths = publicRoutes().map((r) => r.path);
    expect(paths).toHaveLength(12);
    expect(new Set(paths).size).toBe(12);
  });

  it('prefers the stored locale, then the browser languages, then French', () => {
    expect(preferredLocale('es-es', ['en-US'])).toBe('es-es');
    expect(preferredLocale(null, ['de-DE', 'en-GB'])).toBe('en-en');
    expect(preferredLocale('xx', ['de-DE'])).toBe('fr-fr');
  });
});
