// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';

const state = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('@/components/shelf/api', () => ({ shelfApi: state.api }));
import { CollectionMembershipList } from '@/components/shelf/CollectionMembershipList';
import type { LibraryCollection, LibraryFile } from '@/types/library';

const file: LibraryFile = {
  id: '1',
  name: 'Quiet.png',
  mime: 'image/png',
  size: '100',
  createdAt: '2026-01-01',
  timelineAt: '2026-01-01T00:00:00.000Z',
  kind: 'image',
  favorite: false,
  shared: false,
  passwordProtected: false,
  expiresAt: null,
  collections: [],
  links: {
    original: '/raw/1',
    download: '/dl/1',
    thumbnail: '/thumb/1',
    poster: null,
    preview: null,
    live: null,
    share: '/s/1',
  },
};

function collection(id: string, name: string, preview = false): LibraryCollection {
  return {
    id,
    name,
    description: null,
    count: 0,
    cover: preview ? `/thumb/${id}` : null,
    previews: preview ? [{ id: `media-${id}`, kind: 'image', thumbnail: `/thumb/${id}` }] : [],
    shared: false,
    shareUrl: null,
    allowDownload: true,
    passwordProtected: false,
    expiresAt: null,
    coverMediaId: null,
  };
}

// A stand-in for the server: name search and 40-item pages, like listCollections.
function serve(all: LibraryCollection[]) {
  state.api.mockImplementation(async (url: string) => {
    const params = new URL(url, 'http://local').searchParams;
    const q = (params.get('q') || '').toLowerCase();
    const page = Number(params.get('page'));
    const matches = all.filter((item) => item.name.toLowerCase().includes(q));
    return {
      collections: matches.slice((page - 1) * 40, page * 40),
      total: matches.length,
      page,
      hasMore: page * 40 < matches.length,
    };
  });
}

function show(files: LibraryFile[] = [file], onMembership = vi.fn().mockResolvedValue(undefined)) {
  const view = render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <CollectionMembershipList
        files={files}
        busy={false}
        pending={null}
        revision={0}
        emptyState={<p>Create your first collection</p>}
        onMembership={onMembership}
      />
    </NextIntlClientProvider>,
  );
  return { onMembership, ...view };
}

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

it('pages a 1000-collection set from the server with leading thumbnails', async () => {
  serve(
    Array.from({ length: 1000 }, (_, index) =>
      collection(String(index), `Collection ${index}`, index === 0),
    ),
  );
  const { container } = show();
  const list = await screen.findByRole('list', { name: 'Collections' });
  await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(40));
  expect(container.querySelector('.membership-collection-thumbnail img')).toHaveAttribute(
    'src',
    '/thumb/0',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(80));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search collections' }), {
    target: { value: 'Collection 999' },
  });
  expect(await within(list).findByText('Collection 999')).toBeVisible();
  expect(within(list).getAllByRole('listitem')).toHaveLength(1);
});

it('shows the empty state only when there are no collections at all', async () => {
  serve([]);
  show();
  expect(await screen.findByText('Create your first collection')).toBeVisible();
  expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
});

it('keeps a search with no matches distinct from having no collections', async () => {
  serve([collection('1', 'Family')]);
  show();
  await screen.findByText('Family');
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search collections' }), {
    target: { value: 'Travel' },
  });
  expect(await screen.findByText('No matching collections')).toBeVisible();
  expect(screen.queryByText('Create your first collection')).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search collections' }), {
    target: { value: '' },
  });
  expect(await screen.findByText('Family')).toBeVisible();
});

it('reports a failed load with a retry instead of the empty state', async () => {
  serve([collection('1', 'Family')]);
  state.api.mockRejectedValueOnce(new Error('offline'));
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent(messages.shelf.requestFailed);
  expect(screen.queryByText('Create your first collection')).not.toBeInTheDocument();
  expect(screen.queryByText('No matching collections')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Family')).toBeVisible();
});

it('preserves add, remove, and mixed-membership actions', async () => {
  serve([collection('1', 'Everywhere'), collection('2', 'Somewhere')]);
  const { onMembership } = show([
    { ...file, collections: ['1', '2'] },
    { ...file, id: '2', collections: ['1'] },
  ]);
  const everywhere = (await screen.findByText('Everywhere')).closest(
    '[role="listitem"]',
  ) as HTMLElement;
  fireEvent.click(within(everywhere).getByRole('button', { name: 'Remove from collection' }));
  expect(onMembership).toHaveBeenCalledWith('1', false);

  const somewhere = screen.getByText('Somewhere').closest('[role="listitem"]') as HTMLElement;
  fireEvent.click(within(somewhere).getByRole('button', { name: 'Add' }));
  fireEvent.click(within(somewhere).getByRole('button', { name: 'Remove from collection' }));
  expect(onMembership).toHaveBeenCalledWith('2', true);
  expect(onMembership).toHaveBeenCalledWith('2', false);
});

it('keeps loaded rows when a later page fails and resumes from the same page', async () => {
  serve(Array.from({ length: 45 }, (_, index) => collection(String(index), `Collection ${index}`)));
  show();
  const list = await screen.findByRole('list', { name: 'Collections' });
  await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(40));
  state.api.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(messages.shelf.requestFailed);
  expect(within(list).getAllByRole('listitem')).toHaveLength(40);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(45));
  expect(state.api).toHaveBeenLastCalledWith('/api/v1/collections?order=newest&page=2');
});

it('shows what kind of file a collection without a picture holds', async () => {
  const music = collection('1', 'Songs');
  music.previews = [{ id: 'm', kind: 'audio', thumbnail: null }];
  serve([music, collection('2', 'Empty')]);
  const { container } = show();
  await screen.findByText('Songs');
  const icons = [...container.querySelectorAll('.membership-collection-thumbnail svg')];
  expect(icons).toHaveLength(2);
  expect(icons[0].getAttribute('class')).not.toBe(icons[1].getAttribute('class'));
  expect(container.querySelector('.membership-collection-thumbnail img')).toBeNull();
});
