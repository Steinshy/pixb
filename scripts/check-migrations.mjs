// One migration per feature, and shipped migrations are never edited.
// prisma/shipped-migrations.json lists every released migration with its SHA-256 (LF line endings).
// When cutting a release, add the new migration to that file. Tag builds refuse unlisted migrations.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function migrationChecksum(sql) {
  return createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');
}

export function checkMigrations({ root, manifestPath, strict = false }) {
  const errors = [];
  const warnings = [];
  if (!existsSync(manifestPath)) {
    errors.push(
      `Missing ${path.basename(manifestPath)}: it lists the migrations that have shipped.`,
    );
    return { errors, warnings };
  }
  const shipped = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const present = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  for (const [name, checksum] of Object.entries(shipped)) {
    const file = path.join(root, name, 'migration.sql');
    if (!existsSync(file))
      errors.push(`Shipped migration ${name} was removed. Shipped migrations are immutable.`);
    else if (migrationChecksum(readFileSync(file, 'utf8')) !== checksum)
      errors.push(`Shipped migration ${name} was edited. Shipped migrations are immutable.`);
  }

  const unshipped = present.filter((name) => !(name in shipped));
  if (strict && unshipped.length)
    errors.push(
      `Releases must list every migration in ${path.basename(manifestPath)}. Unlisted: ${unshipped.join(', ')}.`,
    );
  else if (unshipped.length > 1)
    warnings.push(
      `${unshipped.length} unshipped migrations (${unshipped.join(', ')}). Merge them into one per feature.`,
    );
  return { errors, warnings };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const { errors, warnings } = checkMigrations({
    root: path.join(repo, 'prisma/migrations'),
    manifestPath: path.join(repo, 'prisma/shipped-migrations.json'),
    strict: process.argv.includes('--strict') || process.env.GITHUB_REF_TYPE === 'tag',
  });
  for (const warning of warnings) console.warn(`warning  ${warning}`);
  for (const error of errors) console.error(`error  ${error}`);
  if (errors.length) process.exitCode = 1;
}
