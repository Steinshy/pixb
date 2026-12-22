// Which message explains a failed upload. Uppy reports a refused request as text such as
// "tus: unexpected response while uploading chunk, originated from request (method: PATCH, url:
// …/files/<id>, response code: 422, response text: File content … does not match …, request id:
// n/a)". Only the status and the server's own text are read: the URL holds a random id that could
// contain any digits. No status at all means the request never got an answer.

export type UploadErrorKey =
  | 'storageFull'
  | 'storageUnavailable'
  | 'quotaExceeded'
  | 'fileTooLarge'
  | 'fileTypeNotAllowed'
  | 'fileContentMismatch'
  | 'fileEmpty'
  | 'unauthorized'
  | 'forbidden'
  | 'collectionNotFound'
  | 'rateLimited'
  | 'uploadRefused'
  | 'uploadFailed';

export function uploadErrorKey(error: string): UploadErrorKey {
  const reported = /response code: (\d{3})\b/.exec(error);
  // Errors raised before any request (and tests) may carry the status up front instead.
  const status = Number(reported?.[1] ?? /^(\d{3})\b/.exec(error)?.[1] ?? 0);
  const text = reported
    ? (/response text: ([\s\S]*?)(?:, request id: [^,)]*\)?)?$/.exec(error)?.[1] ?? '')
    : error.replace(/url: [^,)]*/g, '');
  if (status === 507 || /storageFull|ENOSPC|EDQUOT/i.test(text)) return 'storageFull';
  if (status === 503 || /storageUnavailable|EROFS|EACCES|EPERM/i.test(text))
    return 'storageUnavailable';
  if (/quota/i.test(text)) return 'quotaExceeded';
  if (status === 413 || /exceeds upload limit|too large/i.test(text)) return 'fileTooLarge';
  if (/type not allowed/i.test(text)) return 'fileTypeNotAllowed';
  if (/does not match declared type|binary content/i.test(text)) return 'fileContentMismatch';
  if (/invalid file size/i.test(text)) return 'fileEmpty';
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404 && /collection/i.test(text)) return 'collectionNotFound';
  if (status === 429) return 'rateLimited';
  // PixB answered and refused: retrying may help, but the connection is not the problem.
  if (status >= 400) return 'uploadRefused';
  return 'uploadFailed';
}
