// The import page inside the real upload provider, and the made-up exports it is given.
import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import UserContext from '@/lib/contexts/UserContext';
import { ImportSection } from '@/components/shelf/settings/ImportSection';
import { ShelfUploads } from '@/components/shelf/ShelfUploads';
import type { UserResponseType } from '@/types';
import { makeZip } from '../import/zips';
import { quota } from './import-fakes';

/** The page of the import, which can be left for another one and opened again. */
function Pages() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button onClick={() => setOpen(!open)}>Change page</button>
      {open && <ImportSection />}
    </>
  );
}
/** Opens the page, and waits for what it can offer. */
export async function show({ signedIn = true, role = 'user' } = {}) {
  const data = { id: '1', attributes: { quota: quota(), role } } as UserResponseType;
  const view = render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <UserContext.Provider
        value={{
          data: signedIn ? data : null,
          update: () => {},
          clear: () => {},
          isLogged: () => signedIn,
          logout: async () => {},
        }}
      >
        <ShelfUploads>
          <Pages />
        </ShelfUploads>
      </UserContext.Provider>
    </NextIntlClientProvider>,
  );
  await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull());
  return view;
}

const YEAR = 'Takeout/Google Photos/Photos from 2023';
export const ALBUM = 'Takeout/Google Photos/Rome';
export const details = (title: string, more: object = {}) => ({
  title,
  photoTakenTime: { timestamp: '1689328800' },
  ...more,
});
/** Files of a year folder. One has its details, which is how PixB knows the folder. */
export function year(count: number, extra: Record<string, string | object> = {}) {
  const files: Record<string, string | object> = {
    [`${YEAR}/photo-0.jpg.json`]: details('photo-0.jpg'),
  };
  for (let index = 0; index < count; index++)
    files[`${YEAR}/photo-${index}.jpg`] = `picture number ${index}`;
  for (const [name, content] of Object.entries(extra)) files[`${YEAR}/${name}`] = content;
  return files;
}
export const zipOf = (count: number) => makeZip(year(count));

export const fileInput = () =>
  document.querySelector<HTMLInputElement>('input[accept=".zip,application/zip"]')!;
export const pick = (...files: File[]) => fireEvent.change(fileInput(), { target: { files } });
export const button = (name: string | RegExp) => screen.getByRole('button', { name });
export const press = (name: string | RegExp) => fireEvent.click(button(name));
export const heading = (name: string) => screen.findByRole('heading', { name });
/** Waits for the page to move the focus, which it does just after showing what gets it. */
export const focused = (element: HTMLElement) => waitFor(() => expect(element).toHaveFocus());
/** Picks the files and waits for what was found in them. */
export async function check(...files: File[]) {
  pick(...files);
  press('Continue');
  await heading('Ready to import');
}
export async function start(...files: File[]) {
  await check(...files);
  press('Start import');
}
