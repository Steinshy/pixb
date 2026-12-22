export const locales = ['en', 'fr'] as const;
export const defaultLocale = 'en';
export type Locale = (typeof locales)[number];
/** Each language in its own words, for the language list. */
export const localeNames: Record<Locale, string> = { en: 'English', fr: 'Français' };
