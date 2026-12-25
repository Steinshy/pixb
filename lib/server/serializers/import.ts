import type { Import } from '@prisma/client';
import type { Position } from '@/lib/server/imports/progress';
import type { ImportProblem, ServerImport } from '@/types/import';

/** What its owner may see of an import: never the key, nor whether there is one. */
export function serializeImport(row: Import): ServerImport {
  const at = row.cursor as Partial<Position>;
  return {
    source: 'immich',
    state: row.state as ServerImport['state'],
    phase: at.phase ?? 'counting',
    waiting:
      row.state === 'running' && !row.lease_id ? (row.attempts > 0 ? 'retry' : 'turn') : null,
    counts: {
      total: row.total,
      added: row.added,
      existing: row.existing,
      leftOut: row.left_out,
      failed: row.failed,
    },
    problems: row.problems as ImportProblem[],
    error: row.error as ServerImport['error'],
    missingBytes: at.missing ?? 0,
    unsettled: at.unsettled ?? false,
    startedAt: row.created_at.toISOString(),
  };
}
