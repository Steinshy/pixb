// Operator housekeeping inside the app container:
//   node docker/maintenance.js                       list orphaned files
//   node docker/maintenance.js --delete-orphan PATH  remove one orphaned file
//   node docker/maintenance.js --apply               run the scheduled cleanup now
// maintenance.mjs is bundled from scripts/maintenance.ts at image build time.
const { databaseUrl } = require('./db-check');

process.env.DATABASE_URL ||= databaseUrl();
import('./maintenance.mjs').catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
