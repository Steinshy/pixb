'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

const IDLE_MS = 1_800;

/** Idle until something wakes it, and again shortly after the last wake. */
export function useIdle() {
  const [idle, setIdle] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const rest = useCallback(() => {
    clearTimeout(timer.current);
    setIdle(true);
  }, []);
  const wake = useCallback(() => {
    clearTimeout(timer.current);
    setIdle(false);
    timer.current = setTimeout(() => setIdle(true), IDLE_MS);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { idle, wake, rest };
}
