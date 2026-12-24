import type { Import } from '@prisma/client';

export type ImportFailure =
  | 'keyRefused'
  | 'permissionMissing'
  | 'unreachable'
  | 'unsupportedVersion'
  | 'addressChanged'
  | 'quotaExceeded'
  | 'storageFull'
  | 'interrupted';
/** Ends the import for good: trying again by itself wouldn't help. */
export class ImportStopped extends Error {
  constructor(readonly code: ImportFailure) {
    super(`Import stopped: ${code}`);
    this.name = 'ImportStopped';
  }
}

export type ImportProblem = {
  name: string;
  reason: 'unavailable' | 'tooLarge' | 'refused' | 'albumIncomplete';
};
const PROBLEMS_KEPT = 100;

type Counts = Pick<Import, 'total' | 'added' | 'existing' | 'left_out' | 'failed'>;
const NOTHING: Counts = { total: 0, added: 0, existing: 0, left_out: 0, failed: 0 };
const START = {
  phase: 'counting' as 'counting' | 'files' | 'albums',
  /** The list is gone through again until that adds nothing: files can slip between pages. */
  pass: 1,
  visibility: 'timeline' as 'timeline' | 'archive',
  page: 1,
  /** Added in this pass. */
  grew: 0,
  /** Files kept turning up until the last pass, so some may be missing. */
  unsettled: false,
  /** Bytes still to come, as far as Immich knows. */
  bytes: 0,
  /** How many bytes the library lacks, when that ended the import. */
  missing: 0,
  /** When this was saved, in milliseconds: files added later belong to the page that starts over. */
  saved: 0,
};
export type Position = typeof START;

/**
 * How far an import got. The position is saved after each page together with the counts at that
 * moment, so after a crash the page starts over and its files aren't counted twice.
 */
export function resumeProgress(row: Pick<Import, 'cursor' | 'problems'>) {
  const saved = row.cursor as Partial<Position & { counts: Counts }>;
  const { counts: savedCounts, ...position } = saved;
  const counts: Counts = { ...NOTHING, ...savedCounts };
  const at: Position = { ...START, ...position };
  // Every failed file left one entry until the list was full; later ones belong to the lost page.
  const problems = (row.problems as ImportProblem[]).slice(
    0,
    Math.min(counts.failed, PROBLEMS_KEPT),
  );
  let albumProblems = 0;
  let moved = false;
  return {
    at,
    counts,
    /** True once a file came over: attempts only count up while nothing works. */
    moved: () => moved,
    advance: () => {
      moved = true;
    },
    count(kind: 'added' | 'existing' | 'left_out', by = 1) {
      counts[kind] += by;
      if (kind === 'added') at.grew++;
    },
    fail(problem: ImportProblem) {
      counts.failed++;
      if (problems.length < PROBLEMS_KEPT) problems.push(problem);
    },
    /** Kept apart from the files', so a hundred of those don't hide an album. */
    incomplete(album: string) {
      if (albumProblems++ < PROBLEMS_KEPT)
        problems.push({ name: album, reason: 'albumIncomplete' });
    },
    nextPass() {
      Object.assign(at, { pass: at.pass + 1, visibility: 'timeline', page: 1, grew: 0 });
      // Failed files are tried again.
      counts.failed = 0;
      problems.length = 0;
    },
    /** What people see while it runs. */
    live: () => ({
      ...counts,
      total: Math.max(counts.total, counts.added + counts.existing + counts.failed),
      problems: [...problems],
      ...(moved && { attempts: 1 }),
    }),
    /** What a restart needs. */
    position: () => {
      at.saved = Date.now();
      return { cursor: { ...at, counts: { ...counts } } };
    },
  };
}
export type Progress = ReturnType<typeof resumeProgress>;
