import clsx from 'clsx';
import type { ComponentProps } from 'react';

// PixB's standard buttons. Their look and motion live in the shared CSS (.button, .primary-button,
// .icon-button, .text-button and styles/motion.css), so every screen gets the same feel.
// They default to type="button": pass type="submit" explicitly inside a form.
type ShelfButtonProps = ComponentProps<'button'>;

export function ActionButton({
  primary = false,
  className,
  type = 'button',
  ...props
}: ShelfButtonProps & { primary?: boolean }) {
  return (
    <button
      type={type}
      className={clsx('button', primary && 'primary-button', className)}
      {...props}
    />
  );
}

// Icon-only buttons have no visible text, so they must always name themselves.
export function IconButton({
  className,
  type = 'button',
  ...props
}: ShelfButtonProps & { 'aria-label': string }) {
  return <button type={type} className={clsx('icon-button', className)} {...props} />;
}

export function TextButton({ className, type = 'button', ...props }: ShelfButtonProps) {
  return <button type={type} className={clsx('text-button', className)} {...props} />;
}
