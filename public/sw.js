// Shows PixB's own page when the server can't be reached. It keeps only that page, its styles and
// its fonts: never media, library data or API responses.
const CACHE = 'pixb-offline';
const PAGE = '/offline';
// Files and downloads go straight to the network, so this worker never sits in their way.
const NOT_PAGES =
  /^\/(?:(?:api|app\.webmanifest|auth|avatar|cover|demo|dl|files|live|og|preview|raw|thumb)(?:\/|$)|[cs]\/[^/]+\/.)/;
// What a reverse proxy answers while PixB itself is down or restarting.
const SERVER_DOWN = [502, 503, 504];

async function savePage() {
  const response = await fetch(PAGE, { cache: 'no-store' });
  if (!response.ok) throw new Error(`The offline page answered ${response.status}`);
  // The app's scripts can't run without the server; the page works without them.
  const html = (await response.text()).replace(/<script\b[^>]*\ssrc=[^>]*><\/script>/g, '');
  const assets = (html.match(/<link\b[^>]*>/g) || [])
    .filter((tag) => /\srel="stylesheet"|\sas="font"/.test(tag))
    .map((tag) => new URL(/\shref="([^"]+)"/.exec(tag)[1].replaceAll('&amp;', '&'), location).href);
  const cache = await caches.open(CACHE);
  // The page is replaced only once everything it needs is saved.
  await cache.addAll([...new Set(assets)]);
  await cache.put(
    PAGE,
    new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
  );
  const current = new Set([...assets, new URL(PAGE, location).href]);
  for (const request of await cache.keys())
    if (!current.has(request.url)) await cache.delete(request);
}

async function savedPage() {
  return (await caches.open(CACHE)).match(PAGE);
}

async function openPage(event) {
  try {
    const response = await fetch(event.request);
    if (SERVER_DOWN.includes(response.status)) return (await savedPage()) || response;
    // Keeps the saved page in step with updates and the chosen language and theme.
    // If this fails, the previous copy stays.
    if (response.ok) event.waitUntil(savePage().catch(() => {}));
    return response;
  } catch (error) {
    const page = await savedPage();
    if (page) return page;
    throw error;
  }
}

async function openAsset(request) {
  const saved = await (await caches.open(CACHE)).match(request, { ignoreVary: true });
  return saved || fetch(request);
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(savePage());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (request.mode === 'navigate') {
    if (!NOT_PAGES.test(url.pathname)) event.respondWith(openPage(event));
  } else if (request.destination === 'style' || request.destination === 'font') {
    event.respondWith(openAsset(request));
  }
});
