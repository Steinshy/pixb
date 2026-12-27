import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { shelfApi, ShelfApiError } from '../api';
import { isAddressRefusal, useImmichError } from '../imports/useImmichError';

const PAUSE_MS = 500;
/** An Immich that is off may come back while the page is open. */
const RETRY_MS = 10_000;
const hasCode = (cause: unknown, code: string) =>
  cause instanceof ShelfApiError && cause.code === code;

/** `names`: the address as it was typed, and as the server reads it. */
type Answer = { names: string[]; cause?: unknown };
export type ImmichCheck = ReturnType<typeof useImmichCheck>;

/** Tries the typed address once the typing pauses. `isNew`: it isn't the saved one. */
export function useImmichCheck(typed: string, isNew: boolean) {
  const t = useTranslations('shelf');
  const address = typed.trim();
  const [answer, setAnswer] = useState<Answer | null>(null);
  const explain = useImmichError();
  const known = answer?.names.includes(address) ? answer : null;
  const looking = !!address && !known;
  const retrying = !!known?.cause && !hasCode(known.cause, 'invalidAddress');
  useEffect(() => {
    if (!looking && !retrying) return;
    const stop = new AbortController();
    const settle = (next: Answer) => stop.signal.aborted || setAnswer(next);
    const timer = setTimeout(
      () => {
        shelfApi<{ address: string }>('/api/v1/instance/immich', {
          method: 'POST',
          body: JSON.stringify({ address }),
          signal: stop.signal,
        }).then(
          (found) => settle({ names: [address, found.address] }),
          (cause) => settle({ names: [address], cause }),
        );
      },
      looking ? PAUSE_MS : RETRY_MS,
    );
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [address, known, looking, retrying]);
  // A saved address worked before, so Immich is probably off; a new one is probably mistyped.
  const problem = (cause: unknown) =>
    isNew && hasCode(cause, 'unreachable') ? t('immichNotFound') : explain(cause);
  return {
    looking,
    found: !!known && !known.cause,
    problem: known?.cause ? problem(known.cause) : undefined,
    /** Shows on the field why saving failed, when the address is the reason. */
    refused: (cause: unknown) => {
      if (!isAddressRefusal(cause)) throw cause;
      setAnswer({ names: [address], cause });
    },
  };
}
