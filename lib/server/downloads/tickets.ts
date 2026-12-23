import crypto from 'node:crypto';

// A browser downloads from an address, and thousands of file IDs don't fit in one. A ticket keeps
// a selection for a few minutes under a short address. It grants nothing by itself: the download
// still checks who is asking. Losing them on a restart only means pressing Download again.
type Ticket = { userId: bigint; ids: bigint[]; name: string; expiresAt: number };

const LIFETIME_MS = 10 * 60 * 1000;
const MAX_TICKETS = 200;
const tickets = new Map<string, Ticket>();

export function createDownloadTicket(ticket: Omit<Ticket, 'expiresAt'>): string {
  const now = Date.now();
  for (const [key, { expiresAt }] of tickets) if (expiresAt <= now) tickets.delete(key);
  // Oldest first: a Map keeps insertion order.
  for (const key of tickets.keys()) {
    if (tickets.size < MAX_TICKETS) break;
    tickets.delete(key);
  }
  const key = crypto.randomBytes(16).toString('base64url');
  tickets.set(key, { ...ticket, expiresAt: now + LIFETIME_MS });
  return key;
}

export function findDownloadTicket(userId: bigint, key: string | null): Ticket | null {
  const ticket = key ? tickets.get(key) : undefined;
  return ticket && ticket.userId === userId && ticket.expiresAt > Date.now() ? ticket : null;
}
