'use client';

import { useEffect } from 'react';

/** Browsers offer service workers only over HTTPS or on localhost; elsewhere PixB works without. */
export function OfflineSupport() {
  useEffect(() => {
    // Optional: if this fails, the browser shows its own page when the server can't be reached.
    navigator.serviceWorker?.register('/sw.js').catch(() => {});
  }, []);
  return null;
}
