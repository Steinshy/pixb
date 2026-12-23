import { MISSING_FILES_HEADER } from '@/lib/utils/downloads';
import { ShelfApiError } from './api';

/**
 * Hands a download to the browser, after checking that it can start: a failed one would otherwise
 * end in the browser's own error. Returns how many files had to be left out.
 */
export async function startDownload(url: string): Promise<number> {
  const response = await fetch(url, { method: 'HEAD' });
  if (!response.ok)
    throw new ShelfApiError(
      response.status === 404 ? 'downloadUnavailable' : 'requestFailed',
      response.status,
    );
  const link = document.createElement('a');
  link.href = url;
  link.download = '';
  document.body.append(link);
  link.click();
  link.remove();
  return Number(response.headers.get(MISSING_FILES_HEADER)) || 0;
}
