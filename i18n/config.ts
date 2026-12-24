export const locales = ['de', 'en', 'fr'] as const;
export const defaultLocale = 'en';
export type Locale = (typeof locales)[number];
/** Each language in its own words, for the language list. */
export const localeNames: Record<Locale, string> = {
  de: 'Deutsch',
  en: 'English',
  fr: 'Français',
};
