// Build-time only. Extend Next's standalone output for the container's Node
// entrypoints instead of overwriting it with the entire production dependency tree.
import { execFileSync } from 'node:child_process';
import { access, cp, mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const { nodeFileTrace } = require('next/dist/compiled/@vercel/nft');
const { ensureNeededBinariesExist, getEnginesPath } = require('@prisma/engines');
const { download } = require('@prisma/fetch-engine');
const root = process.cwd();
const standalone = path.join(root, '.next/standalone');
const config = path.join(root, 'prisma.config.ts');
const maintenance = '.next/pixb-maintenance.mjs';
await access(path.join(standalone, 'server.js'));

// Bundle the app's housekeeping code for `node docker/maintenance.js`; packages stay external
// and are traced below. Next's own modules need their file names under ESM resolution.
await build({
  entryPoints: ['scripts/maintenance.ts'],
  outfile: maintenance,
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  alias: { 'next/headers': 'next/headers.js', 'next/server': 'next/server.js' },
  logLevel: 'warning',
});

// npm ci deliberately skips install scripts. Fetch the target platform's schema
// engine now, so first startup/migrate deploy also works without internet access.
await ensureNeededBinariesExist({ download });
const engineDirectory = getEnginesPath();
const engines = (await readdir(engineDirectory)).filter((name) =>
  name.startsWith('schema-engine-'),
);
if (engines.length !== 1) throw new Error('Expected one native Prisma migration engine.');

const { fileList, warnings } = await nodeFileTrace(
  [
    'node_modules/prisma/build/index.js',
    'prisma.config.ts',
    'docker/startup.js',
    'docker/db-check.js',
    'docker/config.js',
    'docker/backup.js',
    maintenance,
  ],
  {
    base: root,
    processCwd: root,
    // The Prisma CLI loads only @prisma/dev's state module up front. `prisma dev` (its
    // embedded Postgres), MySQL and `prisma version`'s TypeScript lookup load lazily,
    // and `migrate deploy` never reaches them.
    ignore: (filename) =>
      (filename.startsWith('node_modules/@prisma/dev/dist/') &&
        filename !== 'node_modules/@prisma/dev/dist/state.cjs') ||
      /^node_modules\/(mysql2|typescript)\//.test(filename),
    async readFile(filename) {
      let source;
      try {
        source = await readFile(filename, 'utf8');
      } catch (error) {
        // Match NFT's default reader: absent candidates are normal while Node
        // resolution tries files, directories, nested modules, then parents.
        if (error.code === 'ENOENT' || error.code === 'EISDIR') return null;
        throw error;
      }
      // NFT parses JavaScript; Prisma itself loads the original TS config via
      // jiti at runtime. Transpile only the analysis input to trace its imports.
      return filename === config
        ? ts.transpileModule(source, {
            compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
          }).outputText
        : source;
    },
  },
);

// Optional adapters for other runtimes/databases and debug formatters are not
// installed. Other missing dependencies fail the build.
const optionalModules = new Set([
  'pg-native',
  'better-sqlite3',
  'bun:jsc',
  'bun:sqlite',
  'jsr:@db/sqlite@0.13.0',
  'cloudflare:sockets',
  'cloudflare:workers',
  'source-map-support',
  'cardinal',
  // debug (via file-type) tries it for colored output and falls back without it.
  'supports-color',
]);
const unresolved = [];
for (const warning of warnings) {
  const missing = warning.message.match(/^Failed to resolve dependency "([^"]+)"/);
  // Sharp (capture dates in maintenance) loads one prebuilt package per platform; the
  // installed one is traced, the rest are absent by design.
  if (missing && !optionalModules.has(missing[1]) && !missing[1].startsWith('@img/sharp-'))
    unresolved.push(warning.message);
}
if (unresolved.length) throw new Error(unresolved.join('\n'));

fileList.add(path.relative(root, path.join(engineDirectory, engines[0])));
const packageDirectories = [...fileList]
  .filter((filename) => filename.startsWith('node_modules/') && filename.endsWith('/package.json'))
  .map((filename) => path.dirname(filename));
for (const directory of packageDirectories) {
  for (const name of await readdir(path.join(root, directory))) {
    if (/^(licen[cs]e|notice|copying)(\.|$)/i.test(name)) fileList.add(path.join(directory, name));
  }
}

let copied = 0;
for (const filename of fileList) {
  if (!filename.startsWith('node_modules/')) continue;
  const destination = path.join(standalone, filename);
  await mkdir(path.dirname(destination), { recursive: true });
  await cp(path.join(root, filename), destination, { verbatimSymlinks: true });
  copied++;
}
await cp(maintenance, path.join(standalone, 'docker/maintenance.mjs'));

// Ignored files never count as unresolved, so load the migration CLI from the packaged
// modules alone. Outside the project, Node cannot fall back to the full node_modules.
const check = await mkdtemp(path.join(tmpdir(), 'pixb-runtime-'));
try {
  await cp(path.join(standalone, 'node_modules'), path.join(check, 'node_modules'), {
    recursive: true,
    verbatimSymlinks: true,
  });
  execFileSync(
    process.execPath,
    ['node_modules/prisma/build/index.js', 'migrate', 'deploy', '--help'],
    {
      cwd: check,
      stdio: 'pipe',
    },
  );
} finally {
  await rm(check, { recursive: true, force: true });
}
console.log(`Packaged ${copied} traced startup/migration files, including the native engine.`);
