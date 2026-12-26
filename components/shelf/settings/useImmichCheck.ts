import { useEffect, useState } from 'react';
import { shelfApi, ShelfApiError } from '../api';
import { isAddressRefusal, useImmichError } from '../imports/useImmichError';

const PAUSE_MS = 500;
/** An Immich that is off may come back while the page is open. */
const RETRY_MS = 10_000;
const isTypo = (cause: unknown) =>
  cause instanceof ShelfApiError && cause.code === 'invalidAddress';

/** `names`: the address as it was typed, and as the server reads it. */
type Answer = { names: string[]; version?: string; cause?: unknown };
export type ImmichCheck = ReturnType<typeof useImmichCheck>;

/** Asks the Immich at the typed address for its version, once the typing pauses. */
export function useImmichCheck(typed: string) {
  const address = typed.trim();
  const [answer, setAnswer] = useState<Answer | null>(null);
  const explain = useImmichError();
  const known = answer?.names.includes(address) ? answer : null;
  const looking = !!address && !known;
  const retrying = !!known?.cause && !isTypo(known.cause);
  useEffect(() => {
    if (!looking && !retrying) return;
    const stop = new AbortController();
    const settle = (next: Answer) => stop.signal.aborted || setAnswer(next);
    const timer = setTimeout(
      () => {
        shelfApi<{ address: string; version: string }>('/api/v1/instance/immich', {
          method: 'POST',
          body: JSON.stringify({ address }),
          signal: stop.signal,
        }).then(
          (found) => settle({ names: [address, found.address], version: found.version }),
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
  return {
    looking,
    version: known?.version,
    problem: known?.cause ? explain(known.cause) : undefined,
    /** Shows on the field why saving failed, when the address is the reason. */
    refused: (cause: unknown) => {
      if (!isAddressRefusal(cause)) throw cause;
      setAnswer({ names: [address], cause });
    },
  };
}
