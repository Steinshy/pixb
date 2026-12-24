import { beforeEach, describe, expect, it, vi } from 'vitest';

// Only the database is mocked: the real webauthn helper and @simplewebauthn/server build the
// options, so the response body is exactly what an unauthenticated caller receives.
const prismaMock = vi.hoisted(() => ({
  passkeyCredential: { findMany: vi.fn() },
  authChallenge: { create: vi.fn() },
}));

vi.mock('@/lib/db/prisma', () => ({ prisma: prismaMock }));

describe('POST /api/v1/sessions/passkey-options', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.passkeyCredential.findMany.mockResolvedValue([
      { credential_id: Buffer.from('alice-passkey') },
      { credential_id: Buffer.from('bob-passkey') },
    ]);
    prismaMock.authChallenge.create.mockResolvedValue({});
  });

  it('never reveals stored passkey credential IDs to the caller', async () => {
    const { POST } = await import('@/app/api/v1/sessions/passkey-options/route');

    const response = await POST(
      new Request('http://localhost/api/v1/sessions/passkey-options', { method: 'POST' }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.allowCredentials ?? []).toEqual([]);
    const raw = JSON.stringify(body);
    expect(raw).not.toContain(Buffer.from('alice-passkey').toString('base64url'));
    expect(raw).not.toContain(Buffer.from('bob-passkey').toString('base64url'));
    expect(prismaMock.passkeyCredential.findMany).not.toHaveBeenCalled();
  });

  it('stops storing challenges for an address that keeps asking, and only for that one', async () => {
    const { POST } = await import('@/app/api/v1/sessions/passkey-options/route');
    const ask = (address: string) =>
      POST(
        new Request('http://localhost/api/v1/sessions/passkey-options', {
          method: 'POST',
          headers: { 'x-forwarded-for': address },
        }),
      );
    for (let visit = 0; visit < 60; visit++) expect((await ask('203.0.113.7')).status).toBe(200);
    expect((await ask('203.0.113.7')).status).toBe(429);
    expect(prismaMock.authChallenge.create).toHaveBeenCalledTimes(60);
    expect((await ask('203.0.113.8')).status).toBe(200);
  });

  it('stores the challenge it hands out', async () => {
    const { POST } = await import('@/app/api/v1/sessions/passkey-options/route');

    const response = await POST(
      new Request('http://localhost/api/v1/sessions/passkey-options', { method: 'POST' }),
    );
    const body = await response.json();

    expect(body.rpId).toBe('localhost');
    expect(prismaMock.authChallenge.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        challenge: body.challenge,
        type: 'webauthn_authenticate',
      }),
    });
  });
});
