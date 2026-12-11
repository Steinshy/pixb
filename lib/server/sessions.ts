import { prisma } from '@/lib/db/prisma';
import {
  buildSessionPayload,
  generateUniqueSessionToken,
  getClientIp,
  getSessionExpiry,
  getUserAgent,
  hashToken,
  signSessionToken,
} from '@/lib/server/auth';

/** Signs a user in on the device making this request. */
export async function startSession(userId: bigint): Promise<{ token: string; expiresAt: Date }> {
  const rawToken = await generateUniqueSessionToken();
  const session = await prisma.session.create({
    data: {
      token: hashToken(rawToken),
      user_id: userId,
      ip_address: await getClientIp(),
      user_agent: await getUserAgent(),
      country: null,
      expires_at: getSessionExpiry(),
    },
  });
  return {
    token: signSessionToken(buildSessionPayload(session, rawToken)),
    expiresAt: session.expires_at,
  };
}
