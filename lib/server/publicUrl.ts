// PixB is served at an origin, not under a URL prefix. These addresses are
// operator configuration; never use request headers for emailed reset links.
export function normalizePublicUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    /[^/]/.test(url.pathname)
  )
    throw new Error('Invalid public URL');
  return url.origin;
}

/** An IP address, a name without a dot, or one that only exists in a home network. */
const HOME_HOST = /^(\[.+\]|[\d.]+|[^.]+)$|\.(local|lan|home\.arpa|internal)$/;

/** Another server: at home, one written without `http://` or `https://` seldom has a certificate. */
export function normalizeServerUrl(value: string): string {
  const address = normalizePublicUrl(value);
  if (!address) return '';
  const typed = value.trim();
  const { hostname } = new URL(address);
  // A URL reads "11111" as 0.0.43.103: an IP address has to be written out in full.
  const [host] = typed.replace(/^https?:\/\//i, '').split(/[:/]/);
  if (/^[\d.]+$/.test(hostname) && host !== hostname) throw new Error('Invalid IP address');
  if (/^https?:\/\//i.test(typed) || !HOME_HOST.test(hostname)) return address;
  return normalizePublicUrl(`http://${typed}`);
}

export function requestOrigin(incoming: Headers, requestUrl?: string): string {
  const fallback = requestUrl ? new URL(requestUrl) : new URL('http://localhost:3000');
  const host = (incoming.get('x-forwarded-host') || incoming.get('host') || fallback.host)
    .split(',')[0]
    .trim();
  const forwarded = incoming.get('x-forwarded-proto')?.split(',')[0].trim();
  const protocol =
    forwarded === 'https' || forwarded === 'http' ? `${forwarded}:` : fallback.protocol;
  const url = new URL(`${protocol}//${host}`);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash)
    throw new Error('Invalid request origin');
  if (url.hostname === '0.0.0.0') url.hostname = 'localhost';
  return url.origin;
}
