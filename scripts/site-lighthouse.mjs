// Lighthouse for every page of the static site, on mobile and desktop.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { defaultChrome } from './chrome-path.mjs';

const root = path.resolve('site');
const types = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.xml': 'application/xml',
  '.txt': 'text/plain',
};
const server = createServer((req, res) => {
  let file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(root)) file = path.join(root, '404.html');
  if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, 'index.html');
  const found = existsSync(file);
  if (!found) file = path.join(root, '404.html');
  res.writeHead(found ? 200 : 404, {
    'content-type': types[path.extname(file)] || 'application/octet-stream',
  });
  res.end(readFileSync(file));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

// The site is a handful of static pages; the list stays small.
const pages = readdirSync(root, { recursive: true })
  .filter((file) => file.endsWith('.html') && !file.startsWith('src'))
  .map((file) => '/' + file.replace(/(^|\/)index\.html$/, '$1'))
  .sort();
const chrome = defaultChrome();
assert.ok(chrome && existsSync(chrome), 'Set CHROME_PATH or install Playwright Chromium');
const output = path.resolve(
  '.local-rebuild/site-lighthouse',
  new Date().toISOString().replaceAll(':', '-'),
);
mkdirSync(output, { recursive: true });

const rows = [];
try {
  for (const page of pages)
    for (const form of ['mobile', 'desktop']) {
      const name = `${
        page
          .replace(/\.html$/, '')
          .replace(/\//g, '-')
          .replace(/^-|-$/g, '') || 'home'
      }-${form}`;
      console.log(`Lighthouse ${name}...`);
      const prefix = path.join(output, name);
      // Async spawn: a sync one would block this process's static server.
      const run = spawn(
        'npx',
        [
          '--yes',
          'lighthouse@13.6.0',
          base + page,
          '--output=json',
          '--output=html',
          `--output-path=${prefix}`,
          '--quiet',
          '--chrome-flags=--headless=new --no-first-run --no-default-browser-check',
          ...(form === 'desktop' ? ['--preset=desktop'] : []),
        ],
        { env: { ...process.env, CHROME_PATH: chrome }, stdio: ['ignore', 'ignore', 'pipe'] },
      );
      let stderr = '';
      run.stderr.on('data', (chunk) => (stderr += chunk));
      const [status] = await once(run, 'exit');
      assert.equal(status, 0, `${name}: ${stderr}`);
      const { categories: c, audits: a } = JSON.parse(
        readFileSync(`${prefix}.report.json`, 'utf8'),
      );
      const score = (key) => Math.round(c[key].score * 100);
      rows.push([
        page,
        form,
        score('performance'),
        score('accessibility'),
        score('best-practices'),
        score('seo'),
        Math.round(a['largest-contentful-paint'].numericValue),
        Math.round(a['total-blocking-time'].numericValue),
        a['cumulative-layout-shift'].numericValue.toFixed(3),
      ]);
    }
} finally {
  server.close();
}
const table = [
  '| Page | Form | Perf | A11y | Best | SEO | LCP ms | TBT ms | CLS |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ...rows.map((row) => `| ${row.join(' | ')} |`),
].join('\n');
writeFileSync(path.join(output, 'summary.md'), `# PixB site Lighthouse\n\n${table}\n`);
console.log(`${table}\nReports: ${output}`);
