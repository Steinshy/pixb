import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Chrome for Lighthouse: Windows uses installed Chrome; elsewhere the newest Playwright Chromium.
// masontail: only the Linux build layout is known; macOS needs CHROME_PATH.
export function defaultChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  if (process.platform === 'win32') return 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const root =
    process.env.PLAYWRIGHT_BROWSERS_PATH ||
    path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'ms-playwright');
  const builds = existsSync(root)
    ? readdirSync(root).filter((name) => /^chromium-\d+$/.test(name))
    : [];
  const latest = builds.sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)))[0];
  return latest ? path.join(root, latest, 'chrome-linux64/chrome') : undefined;
}
