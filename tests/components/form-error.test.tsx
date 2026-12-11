// @vitest-environment jsdom
import React from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { FormError } from '@/components/ui/FormError';

const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };

afterEach(() => {
  delete actEnvironment.IS_REACT_ACT_ENVIRONMENT;
  document.body.innerHTML = '';
});

it('has focus as soon as the summary appears, before the browser paints', async () => {
  // A real async update (like a failed submit) commits outside act, so passive effects run later.
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const focusedOnInsert = await new Promise<boolean>((resolve) => {
    // Mutation callbacks run right after the commit, the moment the alert is visible.
    new MutationObserver((_, observer) => {
      const alert = container.querySelector('[role="alert"]');
      if (!alert) return;
      observer.disconnect();
      resolve(document.activeElement === alert);
    }).observe(container, { childList: true, subtree: true });
    root.render(<FormError message="Check the highlighted fields." />);
  });
  root.unmount();
  expect(focusedOnInsert).toBe(true);
});
