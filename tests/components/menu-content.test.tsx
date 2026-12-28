// @vitest-environment jsdom
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MenuContent } from '@/components/ui/MenuContent';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Menu({ onCloseAutoFocus }: { onCloseAutoFocus?: (event: Event) => void }) {
  return (
    <>
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger>Sort</DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <MenuContent onCloseAutoFocus={onCloseAutoFocus}>
            <DropdownMenu.Item>Oldest first</DropdownMenu.Item>
          </MenuContent>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <button>Elsewhere</button>
    </>
  );
}

async function openMenu() {
  const trigger = screen.getByRole('button', { name: 'Sort' });
  act(() => trigger.focus());
  fireEvent.keyDown(trigger, { key: 'Enter' });
  await screen.findByRole('menu');
  return trigger;
}

it('returns focus to its trigger with the ring only after keyboard use', async () => {
  render(<Menu />);
  const trigger = await openMenu();
  const focus = vi.spyOn(trigger, 'focus');
  const item = screen.getByRole('menuitem', { name: 'Oldest first' });
  fireEvent.pointerDown(item);
  fireEvent.click(item);
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  expect(trigger).toHaveFocus();
  expect(focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: false });

  await openMenu();
  fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Oldest first' }), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  expect(focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: true });
});

it('leaves focus where an outside press put it', async () => {
  render(<Menu />);
  const trigger = await openMenu();
  const focus = vi.spyOn(trigger, 'focus');
  const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
  fireEvent.pointerDown(elsewhere);
  act(() => elsewhere.focus());
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  expect(focus).not.toHaveBeenCalled();
  expect(elsewhere).toHaveFocus();

  // The next close is judged on its own.
  await openMenu();
  fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Oldest first' }), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  expect(focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: true });
});

it('lets a caller take over where focus goes', async () => {
  render(
    <Menu
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        screen.getByRole('button', { name: 'Elsewhere' }).focus();
      }}
    />,
  );
  await openMenu();
  fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Oldest first' }), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus();
});

it('hands its element to the caller', async () => {
  const received = vi.fn();
  const object = { current: null as HTMLDivElement | null };
  const menu = (ref: React.Ref<HTMLDivElement>) => (
    <DropdownMenu.Root modal={false} open>
      <DropdownMenu.Trigger>Sort</DropdownMenu.Trigger>
      <MenuContent ref={ref} />
    </DropdownMenu.Root>
  );
  const { rerender } = render(menu(received));
  expect(received).toHaveBeenLastCalledWith(await screen.findByRole('menu'));
  rerender(menu(object));
  expect(object.current).toBe(screen.getByRole('menu'));
});

it('stays open, and still returns focus later, when the caller refuses an outside press', async () => {
  render(
    <>
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger>Sort</DropdownMenu.Trigger>
        <MenuContent onInteractOutside={(event) => event.preventDefault()}>
          <DropdownMenu.Item>Oldest first</DropdownMenu.Item>
        </MenuContent>
      </DropdownMenu.Root>
      <button>Elsewhere</button>
    </>,
  );
  const trigger = await openMenu();
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Elsewhere' }));
  expect(screen.getByRole('menu')).toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole('menuitem'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  expect(trigger).toHaveFocus();
});

it('closes quietly when no trigger names it', async () => {
  render(
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger>Sort</DropdownMenu.Trigger>
      <MenuContent aria-label="Order" aria-labelledby={undefined}>
        <DropdownMenu.Item>Oldest first</DropdownMenu.Item>
      </MenuContent>
    </DropdownMenu.Root>,
  );
  const trigger = await openMenu();
  const focus = vi.spyOn(trigger, 'focus');
  fireEvent.keyDown(screen.getByRole('menuitem'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  expect(focus).not.toHaveBeenCalled();
});
