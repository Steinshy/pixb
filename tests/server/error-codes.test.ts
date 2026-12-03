import { NextResponse } from 'next/server';
import { describe, expect, it, vi } from 'vitest';

import { GET as getInstance } from '@/app/api/v1/instance/route';
import { GET as getUser } from '@/app/api/v1/user/route';
import { POST as setup } from '@/app/api/v1/setup/route';
import { jsonError } from '@/lib/server/api';
import { errorCodeForStatus, errorMessageForCode, withErrorCode } from '@/lib/server/errorCodes';

const authMock = vi.hoisted(() => ({ getAuthFromRequest: vi.fn() }));
const instanceMock = vi.hoisted(() => ({ getSetupStatus: vi.fn() }));

vi.mock('@/lib/db/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/server/instance', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/server/instance')>()),
  getSetupStatus: instanceMock.getSetupStatus,
}));
vi.mock('@/lib/server/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/server/auth')>()),
  getAuthFromRequest: authMock.getAuthFromRequest,
}));

describe('errorCodeForStatus', () => {
  it.each([
    [400, 'badRequest'],
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [404, 'notFound'],
    [409, 'conflict'],
    [413, 'fileTooLarge'],
    [422, 'invalidInput'],
    [429, 'rateLimited'],
    [500, 'requestFailed'],
    [503, 'requestFailed'],
    [418, 'badRequest'],
  ])('maps %i to %s', (status, code) => {
    expect(errorCodeForStatus(status)).toBe(code);
  });
});

describe('withErrorCode', () => {
  it('adds the code and keeps the message, items, status and headers', async () => {
    const response = NextResponse.json(
      { message: 'Validation failed', items: { name: ['is required'] } },
      { status: 422, headers: { 'X-Test': '1' } },
    );
    const result = await withErrorCode(response);
    expect(result.status).toBe(422);
    expect(result.headers.get('x-test')).toBe('1');
    expect(await result.json()).toEqual({
      message: 'Validation failed',
      items: { name: ['is required'] },
      code: 'invalidInput',
    });
  });

  it('keeps a code that is already there', async () => {
    const response = NextResponse.json(
      { message: 'fileTooLarge', code: 'fileTooLarge' },
      { status: 413 },
    );
    expect(await withErrorCode(response)).toBe(response);
  });

  it('leaves successful, non-JSON and message-less responses alone', async () => {
    const ok = NextResponse.json({ message: 'OK' });
    const text = new Response('nope', { status: 500, headers: { 'content-type': 'text/plain' } });
    const noMessage = NextResponse.json({ status: 'error' }, { status: 500 });
    const list = NextResponse.json([1], { status: 400 });
    const invalid = new Response('{', {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
    for (const response of [ok, text, noMessage, list, invalid]) {
      expect(await withErrorCode(response)).toBe(response);
    }
  });
});

describe('API error shape', () => {
  it('jsonError includes a code, with and without items', async () => {
    expect(await jsonError('Unauthorized', 401).json()).toEqual({
      message: 'Unauthorized',
      code: 'unauthorized',
    });
    expect(await jsonError('Validation failed', 422, { a: 'x' }).json()).toEqual({
      message: 'Validation failed',
      code: 'invalidInput',
      items: { a: 'x' },
    });
  });

  it('a route that uses jsonError returns the code', async () => {
    authMock.getAuthFromRequest.mockResolvedValue(null);
    const response = await getInstance(new Request('http://localhost/api/v1/instance'));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ message: 'Unauthorized', code: 'unauthorized' });
  });

  it('a route that builds its own response gets the code from the wrapper', async () => {
    authMock.getAuthFromRequest.mockResolvedValue(null);
    const response = await getUser(new Request('http://localhost/api/v1/user'));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ message: 'Unauthorized', code: 'unauthorized' });
  });

  it('keeps the human message next to the code on other errors', async () => {
    instanceMock.getSetupStatus.mockResolvedValue({ required: false });
    const response = await setup(
      new Request('http://localhost/api/v1/setup', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.9', 'content-type': 'application/json' },
        body: '{}',
      }),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      message: 'Setup already completed.',
      code: 'conflict',
    });
  });
});

it('pairs library codes with plain-text messages and falls back for unknown codes', () => {
  expect(errorMessageForCode('unauthorized')).toBe('Unauthorized');
  expect(errorMessageForCode('collectionNotFound')).toBe('Collection not found');
  expect(errorMessageForCode('somethingNew')).toBe('Request failed');
});
