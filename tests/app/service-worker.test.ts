import { readdirSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { beforeEach, expect, it } from 'vitest';

const origin = 'https://files.example.test';
const source = readFileSync('public/sw.js', 'utf8');
const offlineHtml = (text: string, style = 'app.css') => `<html><head>
  <link rel="stylesheet" href="/_next/static/css/${style}?a=1&amp;b=2" data-precedence="next"/>
  <link rel="preload" href="/fonts/lora.woff2" as="font" crossorigin="anonymous"/>
  <link rel="preload" href="/_next/static/chunks/main.js" as="script"/>
  <link rel="manifest" href="/app.webmanifest"/>
  <script src="/_next/static/chunks/main.js" async=""></script>
  <script>document.documentElement.dataset.theme = 'dark';</script>
</head><body>${text}</body></html>`;

type Answer = Response | Error;
type FetchEvent = {
  request: { url: string; method: string; mode: string; destination: string };
  respondWith: (response: Promise<Response>) => void;
  waitUntil: (work: Promise<unknown>) => void;
};

function startWorker() {
  const server = new Map<string, () => Answer>();
  const requests: string[] = [];
  const stored = new Map<string, Response>();
  const absolute = (input: string | { url: string }) =>
    new URL(typeof input === 'string' ? input : input.url, origin).href;
  const fetchFake = async (input: string | { url: string }) => {
    const url = absolute(input);
    requests.push(url.slice(origin.length));
    const answer = server.get(url.slice(origin.length))?.() ?? new Response('', { status: 404 });
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const cache = {
    addAll: async (urls: string[]) => {
      const answers = await Promise.all(urls.map(fetchFake));
      if (answers.some(({ ok }) => !ok)) throw new TypeError('Request failed');
      urls.forEach((url, index) => stored.set(absolute(url), answers[index]));
    },
    put: async (key: string, response: Response) => void stored.set(absolute(key), response),
    match: async (key: string | { url: string }) => stored.get(absolute(key))?.clone(),
    keys: async () => [...stored.keys()].map((url) => ({ url })),
    delete: async ({ url }: { url: string }) => stored.delete(url),
  };
  const listeners = new Map<string, (event: unknown) => void>();
  const context = {
    URL,
    Response,
    location: new URL('/sw.js', origin),
    caches: { open: async () => cache },
    fetch: fetchFake,
    self: {
      skipWaiting: () => {},
      addEventListener: (name: string, listener: (event: unknown) => void) =>
        listeners.set(name, listener),
    },
  };
  vm.runInNewContext(source, context);

  async function install() {
    let work: Promise<unknown> | undefined;
    listeners.get('install')!({ waitUntil: (value: Promise<unknown>) => (work = value) });
    await work;
  }
  async function open(url: string, overrides: Partial<FetchEvent['request']> = {}) {
    const background: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    listeners.get('fetch')!({
      request: {
        url: new URL(url, origin).href,
        method: 'GET',
        mode: 'navigate',
        destination: 'document',
        ...overrides,
      },
      respondWith: (response) => (answer = response),
      waitUntil: (work) => void background.push(work),
    } satisfies FetchEvent);
    const response = await answer;
    await Promise.all(background);
    return response;
  }
  return { server, requests, stored, install, open };
}

let worker: ReturnType<typeof startWorker>;
const offline = () => new TypeError('Failed to fetch');
function serveOfflinePage(text: string, style = 'app.css') {
  worker.server.set('/offline', () => new Response(offlineHtml(text, style)));
  worker.server.set(`/_next/static/css/${style}?a=1&b=2`, () => new Response(`/* ${style} */`));
}

beforeEach(async () => {
  worker = startWorker();
  serveOfflinePage('Unreachable');
  worker.server.set('/fonts/lora.woff2', () => new Response('font'));
  await worker.install();
});

it('saves only the page, its stylesheet and its font', () => {
  expect([...worker.stored.keys()].map((url) => url.slice(origin.length)).sort()).toEqual([
    '/_next/static/css/app.css?a=1&b=2',
    '/fonts/lora.woff2',
    '/offline',
  ]);
});

it('shows the saved page, without app scripts but with its theme, when the network fails', async () => {
  worker.server.set('/favorites?sort=name', offline);
  const html = await (await worker.open('/favorites?sort=name'))!.text();
  expect(html).toContain('Unreachable');
  expect(html).toContain("dataset.theme = 'dark'");
  expect(html).not.toContain('<script src');
});

it.each([502, 503, 504])('replaces a proxy’s %s page', async (status) => {
  worker.server.set('/', () => new Response('Bad gateway', { status }));
  expect(await (await worker.open('/'))!.text()).toContain('Unreachable');
});

it.each([200, 404, 500])('leaves PixB’s own %s answer alone', async (status) => {
  worker.server.set('/', () => new Response('From PixB', { status }));
  const response = (await worker.open('/'))!;
  expect(response.status).toBe(status);
  expect(await response.text()).toBe('From PixB');
});

it('falls back to the real failure when nothing was saved', async () => {
  worker.stored.clear();
  worker.server.set('/', offline);
  await expect(worker.open('/')).rejects.toThrow('Failed to fetch');
  worker.server.set('/', () => new Response('Bad gateway', { status: 502 }));
  expect((await worker.open('/'))!.status).toBe(502);
});

it('refreshes the saved page after a page loads and drops what it no longer needs', async () => {
  worker.server.set('/', () => new Response('Library'));
  serveOfflinePage('Injoignable', 'next.css');
  await worker.open('/');
  worker.server.set('/', offline);
  expect(await (await worker.open('/'))!.text()).toContain('Injoignable');
  expect([...worker.stored.keys()].some((url) => url.includes('app.css'))).toBe(false);
});

it('keeps the previous page when a refresh fails halfway', async () => {
  worker.server.set('/', () => new Response('Library'));
  serveOfflinePage('Half updated', 'next.css');
  worker.server.set('/_next/static/css/next.css?a=1&b=2', offline);
  expect(await (await worker.open('/'))!.text()).toBe('Library');
  worker.server.set('/', offline);
  expect(await (await worker.open('/'))!.text()).toContain('Unreachable');
  expect([...worker.stored.keys()].some((url) => url.includes('app.css'))).toBe(true);
});

it('serves saved styles and fonts offline, and other ones from the network', async () => {
  const style = { mode: 'no-cors', destination: 'style' };
  worker.server.set('/_next/static/css/app.css?a=1&b=2', offline);
  const saved = await worker.open('/_next/static/css/app.css?a=1&b=2', style);
  expect(await saved!.text()).toBe('/* app.css */');
  worker.server.set('/other.css', () => new Response('other'));
  expect(await (await worker.open('/other.css', style))!.text()).toBe('other');
});

it('never handles media, data, uploads or other sites', async () => {
  const image = { mode: 'no-cors', destination: 'image' };
  expect(await worker.open('/thumb/1', image)).toBeUndefined();
  expect(await worker.open('/api/v1/files', { mode: 'cors', destination: '' })).toBeUndefined();
  expect(await worker.open('/login', { method: 'POST' })).toBeUndefined();
  expect(await worker.open('https://elsewhere.example.test/')).toBeUndefined();
});

it('leaves every file and API address to the network, and covers every page', async () => {
  const addresses = readdirSync('app', { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => /(?:^|\/)(?:page|route)\.tsx?$/.test(file))
    .map((file) => ({
      isPage: /page\.tsx$/.test(file),
      url: `/${file
        .replace(/(?:page|route)\.tsx?$/, '')
        .replace(/\([^)]+\)\//g, '')
        .replace(/\[[^/]+\]/g, '1')
        .replace(/\/$/, '')}`,
    }));
  expect(addresses).toContainEqual({ isPage: true, url: '/c/1' });
  expect(addresses).toContainEqual({ isPage: false, url: '/c/1/dl/1' });
  for (const { isPage, url } of addresses)
    expect((await worker.open(url)) !== undefined, url).toBe(isPage);
});
