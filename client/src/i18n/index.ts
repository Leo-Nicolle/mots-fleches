import { createI18n } from "vue-i18n";

export function loadLanguages() {
    const context = import.meta.glob("./languages/*.ts", { eager: true });
    const languages: Record<string, any> = {};
    const langs = Object.keys(context);
    for (const key of langs) {
        if (key === "./index.ts") return;
        const lang = context[key].lang;
        const name = key.replace(/(\.\/languages\/|\.ts)/g, '');
        languages[name] = lang;
    }

    return languages;
}
const locale = localStorage.getItem('locale') || 'fr-fr';
export const i18n = createI18n({
    globalInjection: true,
    legacy: false,
    locale: locale,
    fallbackLocale: 'fr-fr',
    messages: loadLanguages()
});
export const i18nt = i18n.global.t;
export function setLanguage(locale: string) {
    // With `legacy: false` the global locale is a ref: set its value rather
    // than replacing it, so every `useI18n().locale` stays in sync.
    const global = i18n.global as unknown as { locale: { value: string } | string };
    if (typeof global.locale === 'object') global.locale.value = locale;
    else global.locale = locale;
}