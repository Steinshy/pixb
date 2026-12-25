import { useCallback, useRef, useState, type RefObject } from 'react';
import { requestBatches } from '@/lib/utils/batches';
import { fileHash } from '@/lib/utils/fileHash';
import type { LibraryFile } from '@/types/library';
import { shelfApi } from '../api';
import type { QueueItem } from './types';

// Small files are compared in an instant; only a longer wait is worth showing.
const SHOW_CHECKING_MS = 600;

type Match = LibraryFile | null;
type Copy = { file: File; existing: LibraryFile };
/** Files of one selection that are already in the library, waiting for one answer. */
export type DuplicateQuestion = { id: number; copies: Copy[]; target?: string };

async function inBatches<T, R>(items: T[], send: (batch: T[]) => Promise<R[]>): Promise<R[]> {
  const results: R[] = [];
  for (const batch of requestBatches(items)) results.push(...(await send(batch)));
  return results;
}
/** For each file, the one already in the library with that size, or with those contents. */
export const findMatches = (files: { size: number; hash?: string }[]) =>
  inBatches(files, async (batch) => {
    const { matches } = await shelfApi<{ matches: Match[] }>('/api/v1/medias/duplicates', {
      method: 'POST',
      body: JSON.stringify({ files: batch }),
    });
    return batch.map((_, index) => matches[index]);
  });

export function useDuplicates({
  mounted,
  upload,
}: {
  mounted: RefObject<boolean>;
  upload: (files: File[], target?: string) => Promise<void>;
}) {
  const [checking, setChecking] = useState<QueueItem[]>([]);
  const [comparing, setComparing] = useState(0);
  const [questions, setQuestions] = useState<DuplicateQuestion[]>([]);
  const lastId = useRef(0);

  /** Separates files that are certainly new from those worth comparing. Never stops an upload. */
  const split = useCallback(async (files: File[]) => {
    // The server refuses empty files with a message of its own.
    const sized = files.filter((file) => file.size > 0);
    try {
      const matches = await findMatches(sized.map(({ size }) => ({ size })));
      const similar = new Set(sized.filter((_, index) => matches[index]));
      return {
        fresh: files.filter((file) => !similar.has(file)),
        similar: files.filter((file) => similar.has(file)),
      };
    } catch {
      return { fresh: files, similar: [] };
    }
  }, []);

  /** Compares contents, uploads what turns out to be new and asks once about the rest. */
  const compare = useCallback(
    async (files: File[], target?: string) => {
      const id = ++lastId.current;
      const rows = files.map((file, index) => ({
        id: `checking:${id}:${index}`,
        name: file.name,
        progress: 0,
        error: null,
        complete: false,
        size: file.size,
        checking: true,
      }));
      const timer = setTimeout(
        () => mounted.current && setChecking((current) => [...current, ...rows]),
        SHOW_CHECKING_MS,
      );
      setComparing((count) => count + 1);
      let copies: Copy[] = [];
      try {
        const hashed: { size: number; hash: string }[] = [];
        for (const file of files) {
          const hash = await fileHash(file, () => !mounted.current);
          if (!hash) return;
          hashed.push({ size: file.size, hash });
        }
        const matches = await findMatches(hashed);
        copies = files.flatMap((file, index) => {
          const existing = matches[index];
          return existing ? [{ file, existing }] : [];
        });
      } catch {
        // Unreadable here or no answer: the upload itself reports what is wrong.
        copies = [];
      } finally {
        clearTimeout(timer);
        if (mounted.current) {
          setChecking((current) => current.filter((row) => !rows.some(({ id }) => id === row.id)));
          setComparing((count) => count - 1);
        }
      }
      if (!mounted.current) return;
      if (copies.length) setQuestions((current) => [...current, { id, copies, target }]);
      const known = new Set(copies.map(({ file }) => file));
      await upload(
        files.filter((file) => !known.has(file)),
        target,
      );
    },
    [mounted, upload],
  );

  const answered = (id: number) =>
    setQuestions((current) => current.filter((question) => question.id !== id));
  return {
    checking,
    question: questions[0],
    /** Files were chosen that are neither uploading nor settled yet. */
    waiting: comparing > 0 || questions.length > 0,
    split,
    compare,
    keepBoth: (question: DuplicateQuestion) => {
      answered(question.id);
      void upload(
        question.copies.map(({ file }) => file),
        question.target,
      );
    },
    /** Uploads nothing. Files meant for a collection still join it, as the ones already here. */
    skip: async (question: DuplicateQuestion) => {
      if (question.target) {
        const ids = [...new Set(question.copies.map(({ existing }) => existing.id))];
        await inBatches(ids, async (batch) => {
          await shelfApi(`/api/v1/collections/${question.target}/members`, {
            method: 'POST',
            body: JSON.stringify({ ids: batch }),
          });
          return batch;
        });
      }
      answered(question.id);
    },
  };
}
