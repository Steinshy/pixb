import { describe, expect, it, vi } from 'vitest';
import { parseJsonBody } from '@/lib/server/api';

const LIMIT = 1024 * 1024;
const post = (body: BodyInit | null, headers?: Record<string, string>) =>
  new Request('http://local', { method: 'POST', body, headers, duplex: 'half' } as RequestInit);

/** A body sent in pieces, with no length announced. */
function streamed(chunks: string[]) {
  const cancel = vi.fn();
  let next = 0;
  const body = new ReadableStream({
    pull(controller) {
      if (next === chunks.length) controller.close();
      else controller.enqueue(new TextEncoder().encode(chunks[next++]));
    },
    cancel,
  });
  return { request: post(body), cancel };
}

describe('parseJsonBody', () => {
  it('reads JSON, whole or in pieces, with or without a byte order mark', async () => {
    await expect(parseJsonBody(post('{"a":"é"}'))).resolves.toEqual({ a: 'é' });
    await expect(parseJsonBody(post('\uFEFF[1]'))).resolves.toEqual([1]);
    await expect(parseJsonBody(streamed(['{"a":', '1}']).request)).resolves.toEqual({ a: 1 });
  });

  it('answers null without a body or with one that is not JSON', async () => {
    await expect(parseJsonBody(post(null))).resolves.toBeNull();
    await expect(parseJsonBody(post('{'))).resolves.toBeNull();
  });

  it('refuses an announced length over the limit without reading', async () => {
    const { request, cancel } = streamed(['{}']);
    request.headers.set('content-length', String(LIMIT + 1));
    await expect(parseJsonBody(request)).resolves.toBeNull();
    expect(cancel).toHaveBeenCalled();
    await expect(
      parseJsonBody(post(null, { 'content-length': `${LIMIT + 1}` })),
    ).resolves.toBeNull();
  });

  it('stops reading a body that goes over the limit', async () => {
    const half = ' '.repeat(LIMIT / 2);
    const { request, cancel } = streamed(['{}', half, half, half]);
    await expect(parseJsonBody(request)).resolves.toBeNull();
    expect(cancel).toHaveBeenCalled();
  });

  it('takes a larger body when the route asks for more', async () => {
    const body = JSON.stringify('a'.repeat(LIMIT));
    await expect(parseJsonBody(post(body))).resolves.toBeNull();
    await expect(parseJsonBody(post(body), 2 * LIMIT)).resolves.toHaveLength(LIMIT);
  });
});
