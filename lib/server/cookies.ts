import { cookies, headers } from 'next/headers';
import { requestOrigin } from '@/lib/server/publicUrl';

// No domain: the cookie then goes to this exact address only. With one, every subdomain of a PixB
// served at example.com would receive the session.
export async function setPixbSessionCookie(token: string, expiresAt: Date, request?: Request) {
  const origin = new URL(requestOrigin(request?.headers ?? (await headers()), request?.url));
  const now = Date.now();
  const maxAgeSeconds = Math.floor((expiresAt.getTime() - now) / 1000);

  (await cookies()).set({
    name: 'pixb_session',
    value: token,
    httpOnly: true,
    path: '/',
    sameSite: 'lax',
    secure: origin.protocol === 'https:',
    maxAge: maxAgeSeconds,
  });
}

export async function clearPixbSessionCookie(request?: Request) {
  const origin = new URL(requestOrigin(request?.headers ?? (await headers()), request?.url));

  (await cookies()).set({
    name: 'pixb_session',
    value: '',
    httpOnly: true,
    path: '/',
    sameSite: 'lax',
    secure: origin.protocol === 'https:',
    maxAge: -1,
  });
}
