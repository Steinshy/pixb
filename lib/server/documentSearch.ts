import { prisma } from '@/lib/db/prisma';
import { searchable } from '@/lib/server/medias/documentText';
import type { TextMatch } from '@/types/library';

// Shorter words are in nearly every document, and the index needs three letters.
const MIN_LENGTH = 3;
const MAX_MATCHES = 5000;
// Short, so the match itself is still in view on a phone's narrow tiles.
const BEFORE = 25;
const AFTER = 90;

/** This person's documents that contain the words, in their own text. */
export async function documentsContaining(userId: bigint, query: string): Promise<bigint[]> {
  const words = searchable(query);
  if (words.length < MIN_LENGTH) return [];
  // The words are taken literally: these three mean something in a pattern.
  const pattern = `%${words.replace(/[\\%_]/g, '\\$&')}%`;
  const [, , rows] = await prisma.$transaction([
    // PostgreSQL leaves out what unpacking long texts costs, so it would rather read every document
    // than use the word index. For this query only, that index is the one way left; looking up the
    // words on their own first keeps the owner's index out of it too.
    prisma.$executeRaw`SET LOCAL enable_seqscan = off`,
    prisma.$executeRaw`SET LOCAL enable_indexscan = off`,
    prisma.$queryRaw<{ media_id: bigint }[]>`
      WITH "found" AS MATERIALIZED (
        SELECT "media_id", "user_id" FROM "media_texts" WHERE "content" ILIKE ${pattern}
      )
      SELECT "media_id" FROM "found" WHERE "user_id" = ${userId}
      ORDER BY "media_id" DESC LIMIT ${MAX_MATCHES}::int`,
  ]);
  return rows.map((row) => row.media_id);
}

/**
 * The words around the first match. `cut` says where the document goes on: a word cut in half there
 * is left out, and "…" takes its place.
 */
export function excerpt(
  text: string,
  query: string,
  cut = { start: false, end: false },
): TextMatch | null {
  const found = new RegExp(RegExp.escape(query), 'iu').exec(text);
  if (!found) return null;
  const end = found.index + found[0].length;
  const before = text.slice(0, found.index);
  const after = text.slice(end);
  return {
    before: cut.start ? `…${before.replace(/^\S*\s(?=.)/, '')}` : before,
    match: found[0],
    after: cut.end ? `${after.replace(/(?<=.)\s\S*$/, '')}…` : after,
  };
}

/** Where each of these files contains the words. Only the part around them leaves the database. */
export async function documentMatches(
  userId: bigint,
  ids: bigint[],
  query: string,
): Promise<Map<bigint, TextMatch>> {
  const words = searchable(query);
  const matches = new Map<bigint, TextMatch>();
  if (!ids.length || words.length < MIN_LENGTH) return matches;
  const rows = await prisma.$queryRaw<
    { media_id: bigint; part: string; start: boolean; end: boolean }[]
  >`
    SELECT "media_id",
           substr("content", greatest(1, "at" - ${BEFORE}::int),
                  least("at" - 1, ${BEFORE}::int) + ${words.length + AFTER}::int) AS "part",
           "at" - ${BEFORE}::int > 1 AS "start",
           length("content") > "at" - 1 + ${words.length + AFTER}::int AS "end"
    FROM (
      SELECT "media_id", "content", strpos(lower("content"), lower(${words})) AS "at"
      FROM "media_texts"
      WHERE "user_id" = ${userId} AND "media_id" = ANY(${ids})
      OFFSET 0 -- keeps the position from being worked out again for every use
    ) AS "found"
    WHERE "at" > 0`;
  for (const { media_id, part, ...cut } of rows) {
    const match = excerpt(part, words, cut);
    if (match) matches.set(media_id, match);
  }
  return matches;
}
