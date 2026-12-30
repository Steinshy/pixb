// Real PostgreSQL checks in a disposable container. No local app data is used.
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const require = createRequire(import.meta.url);
const { assertMigrationState, loadMigrations, withClient } = require('../docker/db-check.js');
const container = `pixb-schema-check-${randomBytes(6).toString('hex')}`;
const password = randomBytes(24).toString('hex');
let prisma;
function docker(args) {
  const result = spawnSync('docker', args, { encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return result.stdout.trim();
}
try {
  docker([
    'run',
    '-d',
    '--name',
    container,
    '--mount',
    'type=tmpfs,destination=/var/lib/postgresql',
    '-p',
    '127.0.0.1::5432',
    '-e',
    `POSTGRES_PASSWORD=${password}`,
    '-e',
    'POSTGRES_DB=pixb',
    process.env.PIXB_DATABASE_IMAGE || 'pixb-postgres:local',
  ]);
  const port = docker(['port', container, '5432/tcp']).split(':').at(-1);
  const url = `postgresql://postgres:${password}@127.0.0.1:${port}/pixb?schema=public`;
  const result = spawnSync(process.execPath, ['scripts/deploy-schema.mjs'], {
    env: { ...process.env, DATABASE_URL: url },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  const owner = await prisma.user.create({
    data: {
      username: 'Owner',
      email: 'Owner@example.invalid',
      password_digest: 'fixture',
    },
  });
  const other = await prisma.user.create({
    data: {
      username: 'Other',
      email: 'other@example.invalid',
      password_digest: 'fixture',
    },
  });
  await assert.rejects(
    prisma.user.create({
      data: {
        username: 'owner',
        email: 'unique@example.invalid',
        password_digest: 'fixture',
      },
    }),
    { code: 'P2002' },
  );
  await assert.rejects(
    prisma.user.create({
      data: {
        username: 'unique',
        email: 'OWNER@example.invalid',
        password_digest: 'fixture',
      },
    }),
    { code: 'P2002' },
  );
  assert.equal(
    (await prisma.user.findUnique({ where: { email: 'OWNER@EXAMPLE.INVALID' } })).id,
    owner.id,
  );
  const collection = await prisma.collection.create({
    data: { name: 'Collection', user_id: owner.id },
  });
  const file = await prisma.media.create({
    data: {
      uid: 'same-owner',
      filename: 'file.txt',
      mime_type: 'text/plain',
      size: 1,
      file_data: 'fixture',
      user_id: owner.id,
      collections: { create: { collection_id: collection.id } },
    },
  });
  const foreign = await prisma.media.create({
    data: {
      uid: 'foreign',
      filename: 'foreign.txt',
      mime_type: 'text/plain',
      size: 1,
      file_data: 'fixture',
      user_id: other.id,
    },
  });
  await assert.rejects(
    prisma.collectionMedia.create({
      data: {
        collection_id: collection.id,
        media_id: foreign.id,
        user_id: owner.id,
      },
    }),
    { code: 'P2003' },
  );
  await assert.rejects(
    prisma.collectionMedia.create({
      data: {
        collection_id: collection.id,
        media_id: foreign.id,
        user_id: other.id,
      },
    }),
    { code: 'P2003' },
  );
  // A collection cover must be one of its files; the database clears it on every way out.
  const cover = (id) =>
    prisma.collection.update({ where: { id: collection.id }, data: { cover_media_id: id } });
  const coverOf = async (id) =>
    (await prisma.collection.findUnique({ where: { id } }))?.cover_media_id ?? null;
  await cover(file.id);
  await assert.rejects(cover(foreign.id));
  await prisma.collectionMedia.delete({
    where: { collection_id_media_id: { collection_id: collection.id, media_id: file.id } },
  });
  assert.equal(await coverOf(collection.id), null);
  const doomed = await prisma.media.create({
    data: {
      uid: 'cover-doomed',
      filename: 'doomed.jpg',
      mime_type: 'image/jpeg',
      size: 1,
      file_data: 'fixture',
      user_id: owner.id,
      collections: { create: { collection_id: collection.id } },
    },
  });
  await cover(doomed.id);
  await prisma.media.delete({ where: { id: doomed.id } });
  assert.equal(await coverOf(collection.id), null);
  await prisma.collectionMedia.create({
    data: { collection_id: collection.id, media_id: file.id, user_id: owner.id },
  });
  await cover(file.id);
  await prisma.collectionShare.create({
    data: { uid: 'cover-check', collection_id: collection.id, user_id: owner.id },
  });
  await prisma.collection.delete({ where: { id: collection.id } });
  assert.equal(await prisma.collectionMedia.count(), 0);
  assert.equal(await prisma.collectionShare.count(), 0);
  // Purging a user removes a collection whose cover is still set.
  const purged = await prisma.collection.create({
    data: {
      name: 'Purged',
      user_id: other.id,
      medias: { create: { media_id: foreign.id } },
    },
  });
  await prisma.collection.update({
    where: { id: purged.id },
    data: { cover_media_id: foreign.id },
  });
  assert.ok(await prisma.media.findUnique({ where: { id: file.id } }));
  const invalid = ['', 'e', 'EN', 'english', 'fr_FR', 'pt-', "en'"].map((locale) => ({ locale }));
  for (const data of [{ quota: -1 }, { role: 7 }, { cached_quota_used: -1n }, ...invalid])
    await assert.rejects(prisma.user.update({ where: { id: owner.id }, data }));
  // Any language code is accepted, so the app can add a language without a migration.
  for (const locale of ['en', 'fr', 'de', 'es', 'it', 'pt-BR', 'zh-Hant'])
    await prisma.user.update({ where: { id: owner.id }, data: { locale } });
  await assert.rejects(prisma.media.update({ where: { id: file.id }, data: { size: 0 } }));
  await assert.rejects(
    prisma.authChallenge.create({
      data: {
        challenge: 'missing-owner',
        type: 'totp',
        expires_at: new Date(Date.now() + 60000),
      },
    }),
  );
  await prisma.authChallenge.create({
    data: {
      challenge: 'owned',
      type: 'totp',
      user_id: other.id,
      expires_at: new Date(Date.now() + 60000),
    },
  });
  await prisma.user.delete({ where: { id: other.id } });
  assert.equal(await prisma.collection.count({ where: { id: purged.id } }), 0);
  assert.equal(await prisma.authChallenge.count(), 0);
  console.log(
    'PASS case-insensitive uniqueness, constraints, owner-bound memberships, nested writes and cascades',
  );

  await prisma.$executeRaw`INSERT INTO users (id, username, email, password_digest, updated_at)
    SELECT 100 + n, 'fixture' || n, 'fixture' || n || '@example.invalid', 'fixture', now() FROM generate_series(1, 20) n`;
  await prisma.$executeRaw`INSERT INTO medias
    (uid, filename, mime_type, size, file_data, user_id, created_at, updated_at, is_favorite, is_shared)
    SELECT 'fixture-' || n, CASE WHEN n % 10007 = 0 THEN 'rare-sunset-' || n ELSE 'file-' || n END,
      'image/jpeg', 1024, 'fixture', 101 + n % 20, now() - n * interval '1 second', now(),
      n % 7 = 0, n % 11 = 0 FROM generate_series(1, 100000) n`;
  const first = await prisma.media.create({
    data: {
      uid: 'pipeline',
      filename: 'photo.jpg',
      mime_type: 'image/jpeg',
      size: 1n,
      file_data: 'fixture',
      user_id: 101n,
    },
  });
  assert.deepEqual(first.timeline_at, first.created_at);
  const captured_at = new Date('2020-05-01T10:00:00Z');
  const dated = await prisma.media.update({ where: { id: first.id }, data: { captured_at } });
  assert.deepEqual(dated.timeline_at, captured_at);
  for (const data of [{ width: 5 }, { height: 5 }, { width: 0, height: 5 }]) {
    await assert.rejects(
      prisma.media.update({ where: { id: first.id }, data }),
      /medias_dimensions_check/,
    );
  }
  await prisma.media.update({ where: { id: first.id }, data: { width: 4, height: 3 } });
  const queued = { data: { media_id: first.id, kind: 'preview' } };
  await prisma.mediaJob.create(queued);
  await assert.rejects(prisma.mediaJob.create(queued));
  for (const data of [
    { kind: 'unknown' },
    { progress: 101 },
    { attempts: -1 },
    { locked_until: new Date() },
    { failed_at: new Date(), lease_id: randomUUID(), locked_until: new Date() },
  ]) {
    await assert.rejects(prisma.mediaJob.updateMany({ data }), /media_jobs_\w+_check/);
  }
  const clip = await prisma.media.create({
    data: {
      uid: 'live-clip',
      filename: 'photo.mov',
      mime_type: 'video/quicktime',
      size: 1n,
      file_data: 'fixture',
      user_id: 101n,
      live_photo_id: first.id,
    },
  });
  for (const data of [{ is_shared: true }, { live_photo_id: clip.id }])
    await assert.rejects(
      prisma.media.update({ where: { id: clip.id }, data }),
      /medias_live_clip_check/,
    );
  const clipNow = () => prisma.media.findUniqueOrThrow({ where: { id: clip.id } });
  const deleted_at = new Date('2020-06-01T10:00:00Z');
  await prisma.media.updateMany({ where: { id: first.id }, data: { deleted_at } });
  assert.deepEqual((await clipNow()).deleted_at, deleted_at);
  await prisma.media.updateMany({ where: { id: first.id }, data: { deleted_at: null } });
  assert.equal((await clipNow()).deleted_at, null);
  await prisma.media.delete({ where: { id: first.id } });
  assert.equal((await clipNow()).live_photo_id, null);
  await prisma.media.delete({ where: { id: clip.id } });
  assert.equal(await prisma.mediaJob.count(), 0);
  console.log('PASS timeline date, picture size, media job and Live Photo rules');
  const importer = await prisma.user.create({
    data: {
      username: 'importer',
      email: 'importer@example.invalid',
      password_digest: 'fixture',
    },
  });
  const running = {
    user_id: importer.id,
    source: 'immich',
    address: 'http://nas.local',
    secret: 'x',
  };
  await prisma.import.create({ data: running });
  await assert.rejects(prisma.import.create({ data: running }));
  const finished_at = new Date();
  for (const data of [
    { state: 'done', finished_at },
    { state: 'done', secret: null },
    { finished_at },
    { state: 'unknown', secret: null, finished_at },
    { source: 'unknown' },
    { attempts: -1 },
    { locked_until: new Date() },
    {
      state: 'failed',
      secret: null,
      finished_at,
      lease_id: randomUUID(),
      locked_until: new Date(),
    },
  ]) {
    await assert.rejects(prisma.import.updateMany({ data }), /imports_\w+_check/);
  }
  await prisma.import.updateMany({ data: { state: 'done', secret: null, finished_at } });
  await prisma.user.delete({ where: { id: importer.id } });
  assert.equal(await prisma.import.count(), 0);
  console.log('PASS one import per person, and no key once it has ended');
  await prisma.$executeRawUnsafe('ANALYZE medias');
  const queries = [
    [
      'library',
      'WHERE user_id = 105 AND deleted_at IS NULL ORDER BY timeline_at DESC, id DESC LIMIT 40',
      'medias_user_id_timeline_at_id_idx',
    ],
    [
      'oldest',
      'WHERE user_id = 105 AND deleted_at IS NULL ORDER BY timeline_at ASC, id ASC LIMIT 40',
      'medias_user_id_timeline_at_id_idx',
    ],
    [
      'favorites',
      'WHERE user_id = 105 AND deleted_at IS NULL AND is_favorite = true ORDER BY timeline_at DESC, id DESC LIMIT 40',
      'medias_user_id_is_favorite_timeline_at_id_idx',
    ],
    [
      'shared',
      'WHERE user_id = 105 AND deleted_at IS NULL AND is_shared = true ORDER BY timeline_at DESC, id DESC LIMIT 40',
      'medias_user_id_is_shared_timeline_at_id_idx',
    ],
    [
      'search',
      "WHERE user_id = 105 AND deleted_at IS NULL AND filename ILIKE '%rare-sunset%' ORDER BY timeline_at DESC, id DESC LIMIT 40",
      'medias_filename_idx',
    ],
    [
      'duplicates',
      `WHERE user_id = 105 AND deleted_at IS NULL AND size IN (987654321, 987654322) AND content_hash IN ('${'a'.repeat(64)}')`,
      'medias_user_id_size_content_hash_idx',
    ],
    [
      'imported',
      "WHERE user_id = 105 AND deleted_at IS NULL AND source_keys && ARRAY['immich:a', 'immich:b']::varchar[]",
      'medias_source_keys_idx',
    ],
    ['deleted', 'WHERE user_id = 105 AND deleted_at IS NOT NULL', 'medias_deleted_idx'],
    [
      'expired',
      "WHERE deleted_at < now() - interval '30 days' AND deleted_at IS NOT NULL ORDER BY id LIMIT 100",
      'medias_deleted_idx',
    ],
  ];
  for (const [name, query, index] of queries) {
    const plan = await prisma.$queryRawUnsafe(
      `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM medias ${query}`,
    );
    assert.ok(
      JSON.stringify(plan).includes(index),
      `${name}: expected ${index}: ${JSON.stringify(plan)}`,
    );
    console.log(`PASS ${name}: ${index}`);
  }
  // 5,000 documents of about 2,000 words each, for the largest library.
  await prisma.$executeRawUnsafe(`
    INSERT INTO media_texts (media_id, user_id, content)
    SELECT m.id, m.user_id, (
      SELECT string_agg(substr(md5((m.id * 7919 + w % 400)::text), 1, 6), ' ')
      FROM generate_series(1, 2000) w
    ) || CASE WHEN m.place % 1000 = 0 THEN ' the lighthouse keeper' ELSE ' the end' END
    FROM (
      SELECT id, user_id, row_number() OVER (ORDER BY id) AS place
      FROM medias WHERE user_id = 105 LIMIT 5000
    ) m`);
  await prisma.$executeRawUnsafe('ANALYZE media_texts');
  // The same query as lib/server/documentSearch.ts.
  const searchDocuments = async (words, explain = '') =>
    (
      await prisma.$transaction([
        prisma.$executeRawUnsafe('SET LOCAL enable_seqscan = off'),
        prisma.$executeRawUnsafe('SET LOCAL enable_indexscan = off'),
        prisma.$queryRawUnsafe(
          `${explain} WITH "found" AS MATERIALIZED (
            SELECT "media_id", "user_id" FROM "media_texts" WHERE "content" ILIKE '%${words}%'
          )
          SELECT "media_id" FROM "found" WHERE "user_id" = 105 ORDER BY "media_id" DESC LIMIT 5000`,
        ),
      ])
    )[2];
  const plan = JSON.stringify(
    await searchDocuments('lighthouse', 'EXPLAIN (ANALYZE, FORMAT JSON)'),
  );
  assert.ok(plan.includes('media_texts_content_idx'), `document search: ${plan}`);
  for (const [words, limit] of [
    ['lighthouse', 200],
    // In every document: the slowest search there is.
    ['the', 3000],
  ]) {
    const at = performance.now();
    const rows = await searchDocuments(words);
    const took = Math.round(performance.now() - at);
    assert.ok(rows.length > 0);
    assert.ok(took < limit, `Searching documents for "${words}" took ${took} ms`);
    console.log(`PASS "${words}" in ${rows.length} of 5,000 documents in ${took} ms`);
  }
  // The month menu counts a whole library, here one of 100,000 files.
  const largest = await prisma.$queryRawUnsafe(
    'SELECT user_id, count(*)::int AS files FROM medias GROUP BY user_id ORDER BY files DESC LIMIT 1',
  );
  const started = performance.now();
  const months = await prisma.media.groupBy({
    by: ['timeline_month'],
    where: { deleted_at: null },
    _count: { _all: true },
  });
  const elapsed = Math.round(performance.now() - started);
  assert.equal(
    months.reduce((sum, month) => sum + month._count._all, 0),
    100001,
  );
  assert.ok(elapsed < 1000, `Counting months took ${elapsed} ms`);
  console.log(
    `PASS months of 100,001 files in ${elapsed} ms (largest library ${largest[0].files})`,
  );
  const checksums = loadMigrations();
  const client = { query: async (sql) => ({ rows: await prisma.$queryRawUnsafe(sql) }) };
  await assertMigrationState(client, [...checksums.keys()], checksums);
  await prisma.$executeRaw`UPDATE _prisma_migrations SET checksum = 'different'`;
  await assert.rejects(
    assertMigrationState(client, [...checksums.keys()], checksums),
    /initial schema differs/,
  );
  console.log('PASS initial schema history and checksum refusal');
  await withClient(url, async (client) => {
    await assert.rejects(
      client.query(readFileSync('prisma/migrations/20261102000000_init/migration.sql', 'utf8')),
      /requires a fresh database/,
    );
    await client.query('ROLLBACK');
  });
  assert.equal(await prisma.media.count(), 100001);
  console.log('PASS initial SQL refuses populated databases without changing their data');
} finally {
  await prisma?.$disconnect();
  docker(['rm', '-f', container]);
}
