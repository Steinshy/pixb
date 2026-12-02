const { spawnSync } = require('node:child_process');
const { prepareSecrets, bindSecrets } = require('./config');
const {
  databaseUrl,
  withClient,
  waitForDb,
  assertMigrationState,
  loadMigrations,
  checkRecovery,
} = require('./db-check');

const PUBLIC_URL_ERROR =
  'PUBLIC_URL must be a plain http or https address such as https://files.example.com (no path, query or credentials).';

// Same rules as normalizePublicUrl in lib/server/publicUrl.ts (tests keep them in agreement).
// Empty stays allowed: Compose requires the value and other launchers set their own.
function validatePublicUrl(value = '') {
  const trimmed = value.trim();
  if (!trimmed) return '';
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    throw new Error(PUBLIC_URL_ERROR);
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    /[^/]/.test(url.pathname)
  )
    throw new Error(PUBLIC_URL_ERROR);
  return url.origin;
}

async function startup(env = process.env, run = spawnSync) {
  validatePublicUrl(env.PUBLIC_URL);
  const url = databaseUrl(env);
  const checksums = loadMigrations();
  console.log('Waiting for PostgreSQL...');
  await waitForDb(url);
  await withClient(url, (client) => assertMigrationState(client, [...checksums.keys()], checksums));
  const secrets = await withClient(url, (client) => prepareSecrets(client, env));
  console.log('Checking or creating the initial database schema...');
  const result = run(
    process.execPath,
    ['node_modules/prisma/build/index.js', 'migrate', 'deploy'],
    {
      env: { ...env, DATABASE_URL: url },
      stdio: 'inherit',
    },
  );
  if (result.error || result.status !== 0)
    throw new Error(
      'Migration deployment failed. The app was not started; preserve the database and inspect migration logs.',
    );
  await withClient(url, (client) => bindSecrets(client, secrets));
  if (env.RECOVERY_MODE === 'true') {
    const armed = await withClient(url, checkRecovery);
    console.log(
      armed
        ? 'Recovery is enabled. Restrict access, complete /recover, then disable RECOVERY_MODE.'
        : 'Recovery was already consumed and remains disabled. Turn off RECOVERY_MODE.',
    );
  }
  console.log('Startup checks passed. Starting PixB.');
}

if (require.main === module) {
  startup().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { startup, validatePublicUrl, PUBLIC_URL_ERROR };
