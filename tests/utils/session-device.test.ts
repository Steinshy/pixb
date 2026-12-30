import { describe, expect, it } from 'vitest';
import { sessionDevice } from '@/lib/utils/sessionDevice';

describe('sessionDevice', () => {
  it('recognizes Edge before its embedded Chrome and Safari tokens', () => {
    expect(
      sessionDevice('Mozilla/5.0 (Windows NT 10.0) Chrome/156.0 Safari/537.36 Edg/156.0'),
    ).toEqual({ browser: 'Edge', version: '156', system: 'Windows' });
  });
  it('recognizes mobile Safari and Chrome on iOS', () => {
    expect(
      sessionDevice(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Safari/604.1',
      ),
    ).toEqual({ browser: 'Safari', version: '18', system: 'iOS' });
    expect(
      sessionDevice('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) CriOS/156.0 Safari/604.1'),
    ).toEqual({ browser: 'Chrome', version: '156', system: 'iOS' });
  });
  it('leaves unknown clients available for a localized fallback', () => {
    expect(sessionDevice('External uploader')).toEqual({ browser: '', version: '', system: '' });
  });
});

it.each([
  [
    'Mozilla/5.0 (X11; Linux x86_64; rv:120.0) Gecko/20100101 Firefox/120.0',
    'Firefox',
    '120',
    'Linux',
  ],
  [
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Safari/537.36',
    'Chrome',
    '120',
    'Android',
  ],
  [
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605 Version/17 Safari/605',
    'Safari',
    '17',
    'macOS',
  ],
  ['Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605 Safari/605', 'Safari', '', 'Linux'],
  ['curl/8.0', '', '', ''],
])('labels %s as %s %s on %s', (userAgent, browser, version, system) => {
  expect(sessionDevice(userAgent)).toEqual({ browser, version, system });
});
