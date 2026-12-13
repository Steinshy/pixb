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
