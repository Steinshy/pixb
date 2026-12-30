import type { Session } from '@prisma/client';
import type { InstanceSettings } from '@/lib/server/instance';

// What a demo shows in the settings that would otherwise reveal real people or the real server.
// Everything here is made up: nothing is read from the database.

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
// The addresses are reserved for documentation (RFC 5737), so they belong to nobody.
const SAMPLE_DEVICES = [
  {
    user_agent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    ip_address: '192.0.2.10',
    lastActive: MINUTE,
  },
  {
    user_agent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
    ip_address: '198.51.100.24',
    lastActive: 3 * 60 * MINUTE,
  },
  {
    user_agent: 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
    ip_address: '203.0.113.57',
    lastActive: 2 * DAY,
  },
];

/** Made-up devices for the demo's Sessions tab: a visitor's real address is never sent back. */
export function demoSessions(userId: bigint): Session[] {
  const now = Date.now();
  return SAMPLE_DEVICES.map(({ lastActive, ...device }, index) => ({
    ...device,
    id: BigInt(index + 1),
    token: `sample-${index + 1}`,
    country: null,
    user_id: userId,
    created_at: new Date(now - 7 * DAY),
    updated_at: new Date(now - lastActive),
    expires_at: new Date(now + 7 * DAY),
  }));
}

/** The address is the demo's own, which every visitor already has open. */
export function demoInstanceSettings(appUrl: string): InstanceSettings {
  return {
    publicUrl: appUrl,
    publicUrlOverride: '',
    installationUrl: appUrl,
    maxUploadSize: 500,
    immichUrl: '',
  };
}

export const DEMO_MAIL = {
  host: 'smtp.example.com',
  port: 587,
  user: 'pixb@example.com',
  from: 'pixb@example.com',
  secure: true,
  configured: true,
};

export const DEMO_USERS = [
  { username: 'alex', role: 'admin', quotaLimit: 0 },
  { username: 'camille', role: 'user', quotaLimit: 50 },
  { username: 'sam', role: 'user', quotaLimit: 10 },
].map((user) => ({
  id: `sample-${user.username}`,
  type: 'user',
  attributes: { ...user, email: `${user.username}@example.com` },
}));
