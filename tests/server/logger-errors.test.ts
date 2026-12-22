import { Writable } from 'node:stream';
import pino from 'pino';
import { describe, expect, it } from 'vitest';

import { pinoBase } from '@/lib/server/logger';

describe('logged failures', () => {
  it('keep the message and stack of an Error logged as `error`', () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const log = pino({ ...pinoBase, level: 'info' }, stream);
    log.warn({ error: new Error('VipsJpeg: premature end of JPEG image') }, 'Media job failed');
    log.warn({ error: 'plain text' }, 'Other failure');
    const [first, second] = lines.map((line) => JSON.parse(line));
    expect(first.error).toMatchObject({
      type: 'Error',
      message: 'VipsJpeg: premature end of JPEG image',
    });
    expect(first.error.stack).toContain('VipsJpeg');
    expect(second.error).toBe('plain text');
  });
});
