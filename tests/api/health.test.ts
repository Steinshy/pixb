import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
}));

vi.mock('@/lib/db/prisma', () => ({
  prisma: prismaMock,
}));

describe('/api/health', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns ok when db responds', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce(1);
    const { GET } = await import('@/app/api/health/route');
    const response = await GET(new Request('http://localhost/api/health'));
    const body = await response.json();
    expect(body.status).toBe('ok');
    expect(body.db).toBe('up');
  });

  it('returns a generic error when db fails', async () => {
    prismaMock.$queryRaw.mockRejectedValueOnce(
      new Error("Can't reach database server at 192.168.1.109:5432"),
    );
    const { GET } = await import('@/app/api/health/route');
    const response = await GET(new Request('http://localhost/api/health'));
    const body = await response.json();
    expect(response.status).toBe(500);
    expect(body).toEqual({ status: 'error', db: 'down' });
  });
});
