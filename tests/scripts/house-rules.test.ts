import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ESLint } from 'eslint';
import stylelint from 'stylelint';
import { afterEach, describe, expect, it } from 'vitest';
import { checkMigrations, migrationChecksum } from '../../scripts/check-migrations.mjs';

// PixB's house-rule checks run against the real project configs, so a config regression fails here.
const repo = path.resolve(__dirname, '../..');
const eslint = new ESLint({ cwd: repo });

async function eslintMessages(code: string, file: string) {
  const [result] = await eslint.lintText(code, { filePath: path.join(repo, file) });
  return result.messages.map((message) => message.message);
}

async function stylelintMessages(code: string, file = 'styles/example.css') {
  const { results } = await stylelint.lint({
    code,
    codeFilename: path.join(repo, file),
    configFile: path.join(repo, 'stylelint.config.mjs'),
    cwd: repo,
  });
  return results[0].warnings.map((warning) => warning.text);
}

describe('ESLint house rules', () => {
  it('flags native controls outside the shared components, except file and hidden inputs', async () => {
    const code = `export const A = () => (<>
      <input type="text" /><textarea /><input type="file" /><input type="hidden" />
    </>);`;
    const outside = await eslintMessages(code, 'components/shelf/Example.tsx');
    expect(outside.filter((m) => m.includes('shared animated components'))).toHaveLength(2);
    const inside = await eslintMessages(code, 'components/ui/Example.tsx');
    expect(inside.some((m) => m.includes('shared animated components'))).toBe(false);
  }, 15_000);

  it('requires the shared components for standard buttons but allows bespoke surfaces', async () => {
    const code = `declare const on: boolean; declare const s: { wave: string };
      export const A = () => (<>
      <button className="button primary-button">a</button>
      <button className="theme-toggle icon-button">b</button>
      <button className={on ? 'button' : 'chip'}>c</button>
      <button className={\`text-button \${s.wave}\`}>d</button>
      <button className="favorite is-favorite">e</button>
      <button className={on ? 'chosen' : ''}>f</button>
      <button>g</button>
    </>);`;
    const outside = await eslintMessages(code, 'components/shelf/Example.tsx');
    expect(outside.filter((m) => m.includes('Use ActionButton'))).toEqual([
      expect.stringContaining('.button look'),
      expect.stringContaining('.icon-button look'),
      expect.stringContaining('.button look'),
      expect.stringContaining('.text-button look'),
    ]);
    const inside = await eslintMessages(code, 'components/ui/Example.tsx');
    expect(inside.some((m) => m.includes('Use ActionButton'))).toBe(false);
  });

  it('flags hardcoded visible text but not the brand name or code samples', async () => {
    const code = `export const A = ({ t }: { t: (k: string) => string }) => (<div>
      <p>Hello there</p><p aria-label="Close dialog">{t('ok')}</p>
      <span>PixB</span><a aria-label="PixB" /><code>multipart/form-data</code><p>· 3</p>
    </div>);`;
    const messages = await eslintMessages(code, 'components/shelf/Example.tsx');
    expect(messages.filter((m) => m.includes('next-intl'))).toHaveLength(2);
  });

  it('requires a top-level take on findMany, ignoring nested ones', async () => {
    const code = `declare const prisma: any;
      export const a = () => prisma.media.findMany({ where: {}, take: 10 });
      export const b = () => prisma.media.findMany({ include: { medias: { take: 4 } } });
      export const c = () => prisma.media.findMany();`;
    const messages = await eslintMessages(code, 'lib/server/example.ts');
    expect(messages.filter((m) => m.includes('take limit'))).toHaveLength(2);
  });

  it('flags lookbehind patterns in browser code, which older Safari cannot load', async () => {
    const code =
      'export const a = /(?<=x)y/; export const b = /(?<!x)y/; export const c = /(?<d>x)/;';
    for (const file of ['lib/utils/example.ts', 'components/shelf/Example.tsx']) {
      const messages = await eslintMessages(code, file);
      expect(messages.filter((m) => m.includes('lookbehind'))).toHaveLength(2);
    }
    const server = await eslintMessages(code, 'lib/server/example.ts');
    expect(server.some((m) => m.includes('lookbehind'))).toBe(false);
  });

  it('warns when a component grows past 200 lines', async () => {
    const lines = Array.from({ length: 205 }, (_, i) => `export const v${i} = ${i};`).join('\n');
    const messages = await eslintMessages(lines, 'components/shelf/Example.tsx');
    expect(messages.some((m) => m.includes('Maximum allowed is 200'))).toBe(true);
  });
});

describe('Stylelint house rules', () => {
  it('refuses labels, icons and boxes pushed into line by hand', async () => {
    const messages = await stylelintMessages(`
.a { position: relative; top: -1px; }
.b { position: relative; inset-block-start: 1px; }
.c { padding: 3px 0 0; }
.d { position: absolute; bottom: -1px; }
.e { position: relative; top: 12px; }
.f { padding: 12px 24px 25px; }
.g { padding: 8px 10px; }
`);
    expect(messages.filter((m) => m.includes('Do not nudge'))).toHaveLength(3);
  });

  it('flags blurred shadows and drop-shadow filters but keeps crisp inset borders', async () => {
    const messages = await stylelintMessages(`
      .a { box-shadow: 0 2px 8px black; }
      .b { box-shadow: inset 0 0 0 1px black, 0 0 0 2px red; }
      .c { text-shadow: 0 0 4px gold; }
      .d { filter: drop-shadow(0 0 3px gold); }
      .e { box-shadow: none; }`);
    expect(messages.filter((m) => m.includes('No glow'))).toHaveLength(3);
  });

  it('flags zooming in on hover or press but allows the shared press-in', async () => {
    const messages = await stylelintMessages(`
      .a:hover { transform: translateY(-2px) scale(1.05); }
      .b:active { scale: 1.1; }
      .c:active { transform: scale(0.97); }
      .d:hover { scale: 0.995; }
      .e { transform: scale(1.2); }`);
    expect(messages.filter((m) => m.includes('never zoom in'))).toHaveLength(2);
  });

  it('flags stacked focus indicators but allows one border or outline', async () => {
    const messages = await stylelintMessages(`
      .a:focus-visible { border-color: red; outline: 2px solid red; }
      .b:focus-within { outline: 2px solid red; box-shadow: 0 0 0 2px red; }
      .c:focus-visible { border-color: red; outline: none; box-shadow: none; }
      .d:focus-visible { outline: 2px solid red; }
      .e { border-color: red; outline: 2px solid red; }`);
    expect(messages.filter((m) => m.includes('exactly one'))).toHaveLength(2);
  });

  it('reserves visual focus indicators for keyboard-visible focus', async () => {
    const messages = await stylelintMessages(`
      .a:focus { outline: 2px solid red; }
      .b:focus { outline: none; }
      .c:focus-visible { outline: 2px solid red; }
      .d:focus-within { border-color: red; }`);
    expect(messages.filter((m) => m.includes('programmatic focus'))).toHaveLength(1);
  });

  it('keeps hover, focus and press feedback in the shared interactions rule', async () => {
    const css = `
      .a:hover { background: red; }
      .b:focus-visible { outline: 2px solid red; }
      .c:active { transform: scale(0.97); }
      .d [data-highlighted] { color: red; }
      .e:hover .reveal { opacity: 1; translate: 0 0; scale: 1; }
      .f:hover { transform: translateY(-2px); }
      *::-webkit-scrollbar-thumb:hover { background: gray; }
      .g { background: red; outline: 2px solid red; }`;
    const shared = (m: string) => m.includes('shared rule in styles/interactions.css');
    expect((await stylelintMessages(css)).filter(shared)).toHaveLength(4);
    expect((await stylelintMessages(css, 'styles/interactions.css')).some(shared)).toBe(false);
  });

  it('flags raw transition timings outside the motion tokens file', async () => {
    const css = `
      .a { transition: opacity 200ms ease; }
      .b { transition: transform var(--motion-surface) var(--motion-ease); }
      .c { transition-timing-function: cubic-bezier(0.2, 1, 0.3, 1); }
      .d { animation: spin 8s linear infinite; }`;
    const styles = await stylelintMessages(css);
    expect(styles.filter((m) => m.includes('shared motion tokens'))).toHaveLength(2);
    const tokens = await stylelintMessages(css, 'styles/motion.css');
    expect(tokens.some((m) => m.includes('shared motion tokens'))).toBe(false);
  });
});

describe('migration check', () => {
  let root = '';
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  function setup(migrations: Record<string, string>, shipped?: Record<string, string>) {
    root = mkdtempSync(path.join(tmpdir(), 'pixb-migrations-'));
    const dir = path.join(root, 'migrations');
    mkdirSync(dir);
    for (const [name, sql] of Object.entries(migrations)) {
      mkdirSync(path.join(dir, name));
      writeFileSync(path.join(dir, name, 'migration.sql'), sql);
    }
    writeFileSync(path.join(dir, 'migration_lock.toml'), '');
    const manifestPath = path.join(root, 'shipped.json');
    if (shipped) writeFileSync(manifestPath, JSON.stringify(shipped));
    return { root: dir, manifestPath };
  }

  it('matches the released init migration recorded in the project manifest', () => {
    const result = checkMigrations({
      root: path.join(repo, 'prisma/migrations'),
      manifestPath: path.join(repo, 'prisma/shipped-migrations.json'),
    });
    expect(result.errors).toEqual([]);
  });

  it('accepts one unshipped migration and treats CRLF checkouts as unchanged', () => {
    const paths = setup(
      { a_init: 'CREATE TABLE a();\r\n', b_feature: 'ALTER TABLE a;' },
      { a_init: migrationChecksum('CREATE TABLE a();\n') },
    );
    expect(checkMigrations(paths)).toEqual({ errors: [], warnings: [] });
  });

  it('warns about several unshipped migrations and refuses them on release', () => {
    const paths = setup(
      { a_init: 'init', b_one: 'one', c_two: 'two' },
      { a_init: migrationChecksum('init') },
    );
    expect(checkMigrations(paths).warnings[0]).toContain('one per feature');
    expect(checkMigrations({ ...paths, strict: true }).errors[0]).toContain('b_one, c_two');
  });

  it('refuses edited, removed or unlisted shipped history', () => {
    const edited = setup({ a_init: 'changed' }, { a_init: migrationChecksum('init') });
    expect(checkMigrations(edited).errors[0]).toContain('was edited');
    rmSync(root, { recursive: true, force: true });
    const removed = setup({}, { a_init: migrationChecksum('init') });
    expect(checkMigrations(removed).errors[0]).toContain('was removed');
    rmSync(root, { recursive: true, force: true });
    const missing = setup({ a_init: 'init' });
    expect(checkMigrations(missing).errors[0]).toContain('Missing');
  });
});
