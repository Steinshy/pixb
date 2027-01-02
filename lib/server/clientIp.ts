import { BlockList, isIP } from 'node:net';
import { logger } from '@/lib/server/logger';

// Which visitor a request came from, for rate limits and the sign-in list.
//
// X-Forwarded-For is a list that grows to the right: each proxy appends the address it received
// the request from. Anything to the left of what your own proxies wrote is whatever the visitor
// sent, so it can't be believed. PixB reads the list from the right and skips the proxies it
// trusts; the first address left is the visitor. A proxy that replaces the header (Caddy, the
// documented Nginx setup) and one that appends to it (Cloudflare) both give the right answer.

// Proxies on the same machine or network: loopback, private, link-local and unique-local ranges.
const LOCAL_RANGES: [string, number, 'ipv4' | 'ipv6'][] = [
  ['127.0.0.0', 8, 'ipv4'],
  ['10.0.0.0', 8, 'ipv4'],
  ['172.16.0.0', 12, 'ipv4'],
  ['192.168.0.0', 16, 'ipv4'],
  ['169.254.0.0', 16, 'ipv4'],
  ['::1', 128, 'ipv6'],
  ['fc00::', 7, 'ipv6'],
  ['fe80::', 10, 'ipv6'],
];

let trusted: { source: string; list: BlockList } | null = null;

/** Local ranges, plus any public proxies listed in TRUSTED_PROXIES (addresses or CIDR ranges). */
function trustedProxies(): BlockList {
  const source = process.env.TRUSTED_PROXIES ?? '';
  if (trusted?.source === source) return trusted.list;
  const list = new BlockList();
  for (const [address, prefix, type] of LOCAL_RANGES) list.addSubnet(address, prefix, type);
  for (const entry of source.split(',').map((value) => value.trim())) {
    if (!entry) continue;
    const [raw, bits, extra] = entry.split('/');
    const address = normalize(raw);
    const version = address ? isIP(address) : 0;
    const max = version === 4 ? 32 : 128;
    const prefix = bits === undefined ? max : /^\d{1,3}$/.test(bits) ? Number(bits) : NaN;
    if (!version || extra !== undefined || !(prefix <= max)) {
      logger.warn({ entry }, 'TRUSTED_PROXIES: ignoring an entry that is not an address or range.');
      continue;
    }
    list.addSubnet(address!, prefix, version === 4 ? 'ipv4' : 'ipv6');
  }
  trusted = { source, list };
  return list;
}

/** A bare IP address, without brackets, port or IPv4-mapped prefix; null if it isn't one. */
function normalize(value: string): string | null {
  let address = value.trim().toLowerCase();
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(address);
  if (bracketed) address = bracketed[1];
  else if (/^[\d.]+:\d+$/.test(address)) address = address.slice(0, address.lastIndexOf(':'));
  if (address.startsWith('::ffff:') && isIP(address.slice(7)) === 4) address = address.slice(7);
  return isIP(address) ? address : null;
}

function isTrusted(address: string): boolean {
  return trustedProxies().check(address, isIP(address) === 4 ? 'ipv4' : 'ipv6');
}

/** The visitor's address, or null when the request carries none. */
export function clientIpFrom(headers: { get(name: string): string | null }): string | null {
  const chain = (headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map(normalize)
    .filter((address): address is string => address !== null);
  for (let i = chain.length - 1; i >= 0; i--) {
    if (!isTrusted(chain[i])) return chain[i];
  }
  // Every hop is local, so the visitor is on your own network: take the furthest one. A visitor
  // there can write that entry themselves, so limits don't rely on the address alone.
  if (chain.length > 0) return chain[0];
  return normalize(headers.get('x-real-ip') ?? '');
}
