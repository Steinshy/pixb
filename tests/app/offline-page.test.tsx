// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from 'next-intl';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import OfflinePage, { generateMetadata } from '@/app/offline/page';
import { OfflineSupport } from '@/components/shelf/OfflineSupport';
import en from '@/messages/en.json';
import fr from '@/messages/fr.json';

const state = vi.hoisted(() => ({ locale: 'en' as 'en' | 'fr' }));
vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: 'errors') =>
    createTranslator({
      locale: state.locale,
      messages: state.locale === 'fr' ? fr : en,
      namespace,
    }),
}));

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

it.each([
  ['en', en],
  ['fr', fr],
] as const)('explains the problem in %s and retries the current address', async (locale, text) => {
  state.locale = locale;
  expect(await generateMetadata()).toEqual({ title: text.errors.serverUnreachable });
  document.body.innerHTML = renderToStaticMarkup(await OfflinePage());
  // The worker shows this page without React, so only its own inline script runs.
  new Function(document.querySelector('script')!.textContent!)();
  expect(document.querySelector('h1')).toHaveTextContent(text.errors.serverUnreachable);
  const retry = document.querySelector<HTMLAnchorElement>('#retry')!;
  expect(retry.getAttribute('href')).toBe('');
  const [idle, pending] = retry.children;
  expect(idle).toHaveTextContent(text.errors.reload);
  expect(pending).toHaveAttribute('hidden');

  retry.addEventListener('click', (event) => event.preventDefault());
  retry.click();
  retry.click();
  expect(retry).toHaveAttribute('aria-busy', 'true');
  expect(idle).toHaveAttribute('hidden');
  expect(pending).not.toHaveAttribute('hidden');
  expect(pending).toHaveTextContent(text.shelf.working);
});

it('registers the worker and stays quiet when the browser refuses or lacks it', async () => {
  expect(() => render(<OfflineSupport />)).not.toThrow();
  cleanup();
  const register = vi.fn().mockRejectedValue(new Error('Refused'));
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { register } });
  render(<OfflineSupport />);
  await waitFor(() => expect(register).toHaveBeenCalledExactlyOnceWith('/sw.js'));
});
