'use client';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { CircleAlert } from 'lucide-react';

export function FormError({ message, children }: { message: string; children?: ReactNode }) {
  const summary = useRef<HTMLDivElement>(null);
  // Focus only when this error is first shown, never while a field is edited. A layout effect
  // moves focus in the same commit, so the summary never appears unfocused.
  useLayoutEffect(() => {
    summary.current?.focus();
  }, []);
  return (
    <div className="form-error" role="alert" tabIndex={-1} ref={summary}>
      <CircleAlert size={20} aria-hidden="true" />
      <div>
        <p>{message}</p>
        {children}
      </div>
    </div>
  );
}
