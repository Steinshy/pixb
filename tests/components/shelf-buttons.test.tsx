// @vitest-environment jsdom
import React, { createRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ActionButton, IconButton, TextButton } from '@/components/ui/ShelfButtons';

afterEach(cleanup);

it('renders the shared button looks and never submits a form by accident', () => {
  const submit = vi.fn((event: React.FormEvent) => event.preventDefault());
  render(
    <form onSubmit={submit}>
      <ActionButton>Plain</ActionButton>
      <ActionButton primary className="auth-submit">
        Primary
      </ActionButton>
      <IconButton aria-label="Close">x</IconButton>
      <TextButton className="recipient-fit">Text</TextButton>
    </form>,
  );
  const plain = screen.getByRole('button', { name: 'Plain' });
  expect(plain).toHaveClass('button');
  expect(plain).not.toHaveClass('primary-button');
  expect(screen.getByRole('button', { name: 'Primary' })).toHaveClass(
    'button primary-button auth-submit',
  );
  expect(screen.getByRole('button', { name: 'Close' })).toHaveClass('icon-button');
  expect(screen.getByRole('button', { name: 'Text' })).toHaveClass('text-button recipient-fit');

  for (const button of screen.getAllByRole('button')) {
    expect(button).toHaveAttribute('type', 'button');
    fireEvent.click(button);
  }
  expect(submit).not.toHaveBeenCalled();
});

it('submits only when asked, and forwards refs, state and handlers', () => {
  const submit = vi.fn((event: React.FormEvent) => event.preventDefault());
  const click = vi.fn();
  const ref = createRef<HTMLButtonElement>();
  render(
    <form onSubmit={submit}>
      <ActionButton primary type="submit">
        Save
      </ActionButton>
      <IconButton ref={ref} aria-label="Clear" onClick={click} disabled>
        x
      </IconButton>
    </form>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(submit).toHaveBeenCalledTimes(1);

  expect(ref.current).toBe(screen.getByRole('button', { name: 'Clear' }));
  expect(ref.current).toBeDisabled();
  fireEvent.click(ref.current!);
  expect(click).not.toHaveBeenCalled();
});
