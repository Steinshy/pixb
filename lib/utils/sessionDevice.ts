// Edge also names Chrome and Safari, and Chrome names Safari, so the order matters.
const BROWSERS: [name: string, version: RegExp][] = [
  ['Edge', /Edg\/(\d*)/],
  ['Firefox', /Firefox\/(\d*)/],
  ['Chrome', /(?:Chrome|CriOS)\/(\d*)/],
  ['Safari', /(?:Version\/(\d+).*)?Safari\//],
];

/** A short device label for display; never use this for security decisions. */
export function sessionDevice(userAgent: string): {
  browser: string;
  version: string;
  system: string;
} {
  const [browser, version] = BROWSERS.find(([, mark]) => mark.test(userAgent)) ?? [''];
  const system = /iPhone|iPad/.test(userAgent)
    ? 'iOS'
    : /Android/.test(userAgent)
      ? 'Android'
      : /Windows/.test(userAgent)
        ? 'Windows'
        : /Macintosh|Mac OS X/.test(userAgent)
          ? 'macOS'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : '';
  return { browser, version: version?.exec(userAgent)?.[1] ?? '', system };
}
