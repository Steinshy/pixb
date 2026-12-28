import { describe, expect, it } from 'vitest';
import { uploadErrorKey } from '@/lib/utils/uploadErrors';

// What Uppy's tus uploader reports when PixB answers a chunk with an error.
const refused = (status: number, text: string, id = 'f828e232a35761f432508d8a4e2c6172') =>
  `tus: unexpected response while uploading chunk, originated from request (method: PATCH, url: http://localhost:3001/files/${id}, response code: ${status}, response text: ${text}, request id: n/a)`;

describe('explaining a failed upload', () => {
  it.each([
    [
      'a file whose bytes are not its declared type',
      refused(422, 'File content (video/matroska) does not match declared type (image/png)'),
      'fileContentMismatch',
    ],
    [
      'binary bytes declared as text',
      refused(422, 'File contains binary content but was declared as text'),
      'fileContentMismatch',
    ],
    [
      'an empty file, refused when the upload is created',
      'tus: unexpected response while creating upload, originated from request (method: POST, url: http://localhost:3001/files, response code: 422, response text: Invalid file size, request id: n/a)',
      'fileEmpty',
    ],
    ['a full disk', refused(507, 'storageFull'), 'storageFull'],
    ['unwritable storage', refused(503, 'storageUnavailable'), 'storageUnavailable'],
    ['the account quota', refused(400, 'Quota exceeded'), 'quotaExceeded'],
    ['the server upload limit', refused(413, 'File exceeds upload limit'), 'fileTooLarge'],
    ['an ended session', refused(401, 'Unauthorized'), 'unauthorized'],
    ['uploads switched off', refused(403, 'Uploads are off in the demo'), 'forbidden'],
    ['a collection deleted meanwhile', refused(404, 'Collection not found'), 'collectionNotFound'],
    ['too many requests', refused(429, 'Too Many Requests'), 'rateLimited'],
    ['a server error', refused(500, 'Internal Server Error'), 'uploadRefused'],
    ['an answer without a text', 'tus: refused (response code: 500)', 'uploadRefused'],
    ['a lost upload', refused(404, 'Upload not found'), 'uploadRefused'],
  ])('names %s', (_case, error, key) => {
    expect(uploadErrorKey(error)).toBe(key);
  });

  it('blames the connection only when no answer came back', () => {
    expect(
      uploadErrorKey(
        'tus: failed to upload chunk at offset 0, caused by [object ProgressEvent], originated from request (method: PATCH, url: http://localhost:3001/files/abc, response code: n/a, response text: n/a, request id: n/a)',
      ),
    ).toBe('uploadFailed');
    expect(uploadErrorKey('NetworkError when attempting to fetch resource.')).toBe('uploadFailed');
    // Even when the unanswered request's address happens to spell a storage error.
    expect(
      uploadErrorKey(
        'tus: failed to upload chunk at offset 0, caused by [object ProgressEvent], originated from request (method: PATCH, url: http://nas.local/ENOSPC/files/quota, response code: n/a, response text: n/a, request id: n/a)',
      ),
    ).toBe('uploadFailed');
  });

  it('never reads digits or words from the upload’s random id', () => {
    // An id with 507, 503 and 413 in it, refused for its content.
    const error = refused(
      422,
      'File contains binary content but was declared as text',
      'a507b503c413',
    );
    expect(uploadErrorKey(error)).toBe('fileContentMismatch');
    expect(uploadErrorKey(refused(500, 'Internal Server Error', 'quota507limit'))).toBe(
      'uploadRefused',
    );
  });

  it('keeps reading errors raised before any request, which carry no response', () => {
    expect(uploadErrorKey('This file type is not allowed: archive.exe (type not allowed)')).toBe(
      'fileTypeNotAllowed',
    );
    expect(uploadErrorKey('413 too large')).toBe('fileTooLarge');
    expect(uploadErrorKey('ENOSPC: no space left on device')).toBe('storageFull');
  });
});
