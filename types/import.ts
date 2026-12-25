/** Why an import on the server ended early. */
export type ImportFailure =
  | 'keyRefused'
  | 'permissionMissing'
  | 'unreachable'
  | 'unsupportedVersion'
  | 'addressChanged'
  | 'quotaExceeded'
  | 'storageFull'
  | 'interrupted';

export type ImportProblem = {
  name: string;
  reason: 'unavailable' | 'tooLarge' | 'refused' | 'albumIncomplete';
};

/** An import the server carries out, as `/api/v1/imports` describes it. */
export type ServerImport = {
  source: 'immich';
  state: 'running' | 'done' | 'failed' | 'cancelled';
  phase: 'counting' | 'files' | 'albums';
  /** Not at work right now: another import goes first, or the last try failed. */
  waiting: 'turn' | 'retry' | null;
  counts: { total: number; added: number; existing: number; leftOut: number; failed: number };
  /** The first files that couldn't be added, then the albums that miss some. */
  problems: ImportProblem[];
  error: ImportFailure | null;
  /** How much room was lacking, when that ended it. */
  missingBytes: number;
  /** Files kept turning up until the end, so some may be missing. */
  unsettled: boolean;
  startedAt: string;
};
export type ImportsResponse = {
  /** The server people can import from; empty when there is none. */
  immichUrl: string;
  import: ServerImport | null;
};
/** What a key gives access to, before anything is stored. */
export type ImmichCheck = { version: string; albums: number; bytesUsed: number | null };
