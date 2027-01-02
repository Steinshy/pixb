/**
 * Whether a request that changes something comes from a page of another site, which would use the
 * visitor's session cookie. API keys are sent on purpose, and scripts and apps send neither header.
 */
export function isCrossOriginWrite(request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false;
  const { headers } = request;
  if (headers.get('authorization')?.startsWith('Bearer ')) return false;

  // Sent by modern browsers.
  const site = headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return true;

  const origin = headers.get('origin');
  if (!origin) return false;
  const host = headers.get('host');
  try {
    const originHost = new URL(origin).host;
    return Boolean(host) && originHost !== host;
  } catch {
    return true;
  }
}
