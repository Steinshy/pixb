import { ZipError } from '@/lib/import/zip';
import { uploadErrorKey } from '@/lib/utils/uploadErrors';
import type { UserResponseType } from '@/types';
import { shelfApi, ShelfApiError } from '../api';
import type { PauseReason, ProblemCode } from './types';

const TRIES = 3;
const RECHECK_MS = 10_000;

/** About the file itself: trying again, or later, changes nothing. */
const ABOUT_THE_FILE = new Set<ProblemCode>([
  'unreadable',
  'fileTooLarge',
  'fileTypeNotAllowed',
  'fileContentMismatch',
  'fileEmpty',
]);
const PASSES_BY_ITSELF = new Set<PauseReason>(['offline', 'unauthorized']);

export function problemCode(cause: unknown): ProblemCode {
  // The browser's own errors: the ZIP was moved, changed or deleted since it was picked.
  if (cause instanceof ZipError || cause instanceof DOMException) return 'unreadable';
  return uploadErrorKey(
    cause instanceof ShelfApiError ? `${cause.status} ${cause.code}` : String(cause),
  );
}
/** PixB understood the request and refused it, unlike a proxy answering while PixB restarts. */
const refused = (cause: unknown) =>
  cause instanceof ShelfApiError &&
  cause.code !== 'requestFailed' &&
  cause.status < 500 &&
  cause.status !== 401;

/** Tells what stops a whole import from what is wrong with one file, and waits the first out. */
export function createImportPauses(userId: string, onChange: (reason: PauseReason | null) => void) {
  let reason: PauseReason | null = null;
  let stopped = false;
  let gate = Promise.resolve();
  let openGate = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;

  function pause(why: PauseReason) {
    if (!reason) gate = new Promise((resolve) => (openGate = resolve));
    reason = why;
    onChange(why);
    clearTimeout(timer);
    if (PASSES_BY_ITSELF.has(why)) timer = setTimeout(() => void check(), RECHECK_MS);
  }
  /** Asks PixB itself: what the browser says about the connection isn't enough. */
  async function trouble(): Promise<PauseReason | null> {
    try {
      const { id } = await shelfApi<UserResponseType>('/api/v1/user', {
        cache: 'no-store',
        signal: AbortSignal.timeout(RECHECK_MS),
      });
      if (!id) return 'offline';
      // Someone else signed in meanwhile: these files aren't for them.
      return id === userId ? null : 'unauthorized';
    } catch (cause) {
      return cause instanceof ShelfApiError && cause.status === 401 ? 'unauthorized' : 'offline';
    }
  }
  async function check() {
    const why = await trouble();
    if (stopped) return;
    if (why) return pause(why);
    clearTimeout(timer);
    if (!reason) return;
    reason = null;
    onChange(null);
    openGate();
  }
  async function pauseFor(cause: unknown): Promise<PauseReason | null> {
    const code = problemCode(cause);
    if (code === 'storageFull' || code === 'quotaExceeded') return code;
    const why = await trouble();
    if (why || code === 'storageUnavailable') return why ?? 'storageUnavailable';
    return code === 'rateLimited' ? 'offline' : null;
  }
  const connection = () => {
    if (!reason || PASSES_BY_ITSELF.has(reason)) void check();
  };
  window.addEventListener('online', connection);
  window.addEventListener('offline', connection);

  return {
    /** Runs one step, again after what paused the import, and a few times when only it fails. */
    attempt: async <T>(step: () => Promise<T>): Promise<T> => {
      for (let tries = 1; ;) {
        await gate;
        if (stopped) throw new Error('Import stopped');
        try {
          return await step();
        } catch (cause) {
          if (stopped || refused(cause) || ABOUT_THE_FILE.has(problemCode(cause))) throw cause;
          const why = await pauseFor(cause);
          if (stopped) throw cause;
          if (why) pause(why);
          else if (++tries > TRIES) throw cause;
        }
      }
    },
    resume: () => void (reason && check()),
    /** Lets every waiting step end, and fails the next ones. */
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      openGate();
      window.removeEventListener('online', connection);
      window.removeEventListener('offline', connection);
    },
  };
}
export type ImportPauses = ReturnType<typeof createImportPauses>;
