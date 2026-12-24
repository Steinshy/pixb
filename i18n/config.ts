export const locales = ['de', 'en', 'es', 'fr', 'it', 'nl', 'pt'] as const;
export const defaultLocale = 'en';
export type Locale = (typeof locales)[number];
/** Each language in its own words, for the language list. */
export const localeNames: Record<Locale, string> = {
  de: 'Deutsch',
  en: 'English',
  es: 'Español',
  fr: 'Français',
  it: 'Italiano',
  nl: 'Nederlands',
  pt: 'Português (Brasil)',
};
