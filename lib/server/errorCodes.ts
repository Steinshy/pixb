import { NextResponse } from 'next/server';

// Stable, localizable codes for API errors. Library routes already return their own specific
// codes (for example `fileTooLarge`); every other error gets the code for its HTTP status.
const CODES: Record<number, string> = {
  400: 'badRequest',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'notFound',
  409: 'conflict',
  413: 'fileTooLarge',
  422: 'invalidInput',
  429: 'rateLimited',
};

// Human-readable `message` for a library code, so every route pairs plain text with a stable code.
const MESSAGES: Record<string, string> = {
  unauthorized: 'Unauthorized',
  forbidden: 'Forbidden',
  notFound: 'Not found',
  collectionNotFound: 'Collection not found',
  invalidInput: 'Invalid input',
  invalidName: 'Invalid name',
  invalidDate: 'Invalid date',
  rateLimited: 'Too many requests',
  fileTooLarge: 'File too large',
  quotaExceeded: 'Quota exceeded',
  uploadFailed: 'Upload failed',
  storageFull: 'Storage is full',
  storageUnavailable: 'Storage is unavailable',
};

export function errorMessageForCode(code: string): string {
  return MESSAGES[code] ?? 'Request failed';
}

export function errorCodeForStatus(status: number): string {
  return CODES[status] ?? (status >= 500 ? 'requestFailed' : 'badRequest');
}

// Adds `code` to a JSON error body that has a `message` but no `code`, keeping everything else.
export async function withErrorCode(response: Response): Promise<Response> {
  if (response.status < 400 || !response.headers.get('content-type')?.includes('application/json'))
    return response;
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return response;
  const record = body as Record<string, unknown>;
  if (typeof record.message !== 'string' || 'code' in record) return response;
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('content-type');
  return NextResponse.json(
    { ...record, code: errorCodeForStatus(response.status) },
    { status: response.status, statusText: response.statusText, headers },
  );
}
