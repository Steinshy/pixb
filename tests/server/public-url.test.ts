import { expect, it } from 'vitest';
import { normalizePublicUrl, normalizeServerUrl, requestOrigin } from '@/lib/server/publicUrl';
it.each([
  'javascript:alert(1)',
  'https://u:p@example.test',
  'https://example.test/path',
  'https://example.test/?token=secret',
])('rejects unsafe/non-root address %s', (value) => {
  expect(() => normalizePublicUrl(value)).toThrow();
});
it.each([
  ['192.168.1.20:2283', 'http://192.168.1.20:2283'],
  ['192.168.1.20', 'http://192.168.1.20'],
  ['[fd00::1]:2283', 'http://[fd00::1]:2283'],
  ['localhost:2283', 'http://localhost:2283'],
  [' NAS:2283/ ', 'http://nas:2283'],
  ['nas.local', 'http://nas.local'],
  ['photos.lan:2283', 'http://photos.lan:2283'],
  ['nas.home.arpa', 'http://nas.home.arpa'],
  ['immich.internal:80', 'http://immich.internal'],
  ['photos.example.com', 'https://photos.example.com'],
  ['photos.example.com:2283', 'https://photos.example.com:2283'],
  ['nas.local.example.com', 'https://nas.local.example.com'],
  ['https://192.168.1.20', 'https://192.168.1.20'],
  ['HTTPS://nas.local', 'https://nas.local'],
  ['http://photos.example.com', 'http://photos.example.com'],
  ['8.8.8.8', 'http://8.8.8.8'],
  ['', ''],
])('reads the server address "%s" as "%s", also when saved again', (typed, address) => {
  expect(normalizeServerUrl(typed)).toBe(address);
  expect(normalizeServerUrl(address)).toBe(address);
});
it.each([
  'not an address',
  'nas:2283/photos',
  'me:secret@nas',
  'ftp://nas',
  'nas:99999',
  '11111',
  'http://11111',
  '1.2',
  '192.168.1:2283',
  '192.168.001.020',
])('refuses the server address "%s"', (typed) => {
  expect(() => normalizeServerUrl(typed)).toThrow();
});
it('leaves the public address on https unless http is written', () => {
  expect(normalizePublicUrl('nas.local:3000')).toBe('https://nas.local:3000');
});
it('keeps the real LAN protocol in production and handles IPv6 addresses', () => {
  expect(requestOrigin(new Headers(), 'http://[fd00::1]:3010/api')).toBe('http://[fd00::1]:3010');
});
it('handles proxy lists and refuses an invalid forwarded scheme as a URL scheme', () => {
  expect(
    requestOrigin(
      new Headers({
        'x-forwarded-host': 'photos.example.test, proxy.local',
        'x-forwarded-proto': 'https, http',
      }),
      'http://container:3000',
    ),
  ).toBe('https://photos.example.test');
  expect(
    requestOrigin(new Headers({ 'x-forwarded-proto': 'javascript' }), 'http://nas.local:3010'),
  ).toBe('http://nas.local:3010');
});
it.each(['user:pass@evil.test', 'photos.test/path', 'photos.test?x=1', 'photos.test#frag'])(
  'refuses a forwarded host that smuggles URL parts: %s',
  (host) => {
    expect(() => requestOrigin(new Headers({ 'x-forwarded-host': host }))).toThrow(
      'Invalid request origin',
    );
  },
);
