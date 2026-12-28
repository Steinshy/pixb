import { describe, expect, it } from 'vitest';
import { createTranslator } from 'next-intl';
import en from '@/messages/en.json';
import fr from '@/messages/fr.json';
import nlCopy from '@/messages/nl.json';
import ptCopy from '@/messages/pt.json';
import itCopy from '@/messages/it.json';
import esCopy from '@/messages/es.json';
import deCopy from '@/messages/de.json';
import { locales, type Locale } from '@/i18n/config';

function keys(value: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(value).flatMap(([key, child]) =>
    typeof child === 'string'
      ? [prefix + key]
      : keys(child as Record<string, unknown>, `${prefix}${key}.`),
  );
}

it.each(locales)('translates every text into %s', async (locale) => {
  const messages = (await import(`../../messages/${locale}.json`)).default;
  expect(keys(messages).sort()).toEqual(keys(en).sort());
});

it.each(locales)('writes %s with normal spaces only', async (locale) => {
  const messages = (await import(`../../messages/${locale}.json`)).default;
  const texts = JSON.stringify(messages, null, 1).split('\n');
  expect(texts.filter((text) => text.includes('\u00a0'))).toEqual([]);
});

/** The names of the values and tags a text uses, without the words inside its plural forms. */
function slots(text: string): string[] {
  const values = text.matchAll(/(?<!(?:one|other|=\d) )\{(\w+)[},]/g);
  const tags = text.matchAll(/<(\w+)>/g);
  return [...new Set([...values, ...tags].map((match) => match[1]))].sort();
}

it.each(locales)('fills in every text of %s without an error', async (locale) => {
  const messages = (await import(`../../messages/${locale}.json`)).default;
  const t = createTranslator({
    locale,
    messages,
    onError: (error) => {
      throw error;
    },
  });
  const english = createTranslator({ locale: 'en', messages: en });
  for (const key of keys(en) as Parameters<typeof english.raw>[0][]) {
    const names = slots(english.raw(key));
    expect({ key, slots: slots(t.raw(key)) }).toEqual({ key, slots: names });
    for (const count of [0, 1, 2]) {
      const values = Object.fromEntries(
        names.map((name) => [
          name,
          name === 'count'
            ? count
            : english.raw(key).includes(`<${name}>`)
              ? (chunks: string) => chunks
              : `[${name}]`,
        ]),
      );
      const text = t.markup(key, values as never);
      for (const name of names)
        if (typeof values[name] === 'string') expect(text).toContain(`[${name}]`);
    }
  }
});

const copy: Record<Locale, { messages: typeof en; file: string; files: string; links: string }> = {
  en: { messages: en, file: 'file', files: 'files', links: 'Share links' },
  fr: { messages: fr, file: 'fichier', files: 'fichiers', links: 'liens de partage' },
  nl: { messages: nlCopy, file: 'bestand', files: 'bestanden', links: 'Deellinks' },
  pt: { messages: ptCopy, file: 'arquivo', files: 'arquivos', links: 'links de compartilhamento' },
  it: { messages: itCopy, file: 'file', files: 'file', links: 'link di condivisione' },
  es: { messages: esCopy, file: 'archivo', files: 'archivos', links: 'enlaces compartidos' },
  de: { messages: deCopy, file: 'Datei', files: 'Dateien', links: 'Freigabelinks' },
};

describe.each(locales)('%s interface copy', (locale) => {
  const { messages, file: singular, files: plural, links } = copy[locale];
  const t = createTranslator({
    locale,
    messages,
    namespace: 'shelf',
    onError: (error) => {
      throw error;
    },
  });
  it('uses helpful zero labels and correct singular and plural counts', () => {
    for (const key of ['count', 'collectionFileCount'] as const) {
      expect(t(key, { count: 0 })).not.toMatch(/\d/);
      expect(t(key, { count: 1 })).toBe(`1 ${singular}`);
      expect(t(key, { count: 2 })).toBe(`2 ${plural}`);
    }
    expect(t('collectionCount', { count: 0 })).not.toMatch(/\d/);
  });
  it('keeps deletion titles concise and places the count in the selection label', () => {
    expect(t('confirmDelete', { count: 1 })).not.toBe(t('confirmDelete', { count: 2 }));
    expect(t('confirmDelete', { count: 2 })).not.toMatch(/\d/);
    expect(t('confirmDeleteCollection')).toMatch(/\?$/);
    expect(t('confirmDeleteUser')).toMatch(/\?$/);
    expect(t('selectionFiles', { count: 1 })).toContain(`1 ${singular}`);
    expect(t('selectionFiles', { count: 2 })).toContain(`2 ${plural}`);
    expect(t('deleteFiles', { count: 1 })).not.toBe(t('deleteFiles', { count: 2 }));
    expect(t('removed', { count: 2 })).toContain(`2 ${plural}`);
    const warning = t('deleteWarning', { count: 2, days: 30 });
    expect(warning).toContain(links);
    expect(warning).toContain(t('recentlyDeleted'));
    expect(warning).toContain('30');
  });
  it('names the target of destructive settings actions and uses the real collection action label', () => {
    for (const key of ['keyWarning', 'sessionWarning', 'deleteUserWarning'] as const)
      expect(t(key, { name: 'Desktop' })).toContain('Desktop');
    expect(t('emptyState.collectionHint', { action: t('organize') })).toContain(t('organize'));
  });
});
