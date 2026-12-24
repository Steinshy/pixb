import { useEffect, useState } from 'react';
import { createImportRun, type ImportRun } from './importRun';

/** The import of this session. It goes on from page to page and ends with the signed-in part. */
export function useImportRun(refresh: () => void): ImportRun {
  const [run] = useState(() => createImportRun(refresh));
  useEffect(() => () => run.dispose(), [run]);
  return run;
}
