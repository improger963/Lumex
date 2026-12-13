import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Shared Playwright browser resolution for all E2E / responsive / a11y scripts.
 *
 * Resolution order (first existing wins):
 *  1. `PLAYWRIGHT_EXECUTABLE_PATH` env override (explicit, always honoured).
 *  2. Legacy Linux CI container paths (kept for backwards compatibility).
 *  3. Auto-detected browser in the platform-default `ms-playwright` cache. This
 *     lets the scripts run on Windows / macOS / Linux dev machines even when the
 *     installed browser revision differs from the one the `playwright` package
 *     pins (a mismatch that otherwise aborts launch with "Executable doesn't exist").
 *
 * Returns `undefined` when nothing is found so Playwright falls back to its own
 * default resolution.
 */

const LEGACY_CI_PATHS = [
  '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
];

function playwrightCacheRoots() {
  const home = os.homedir();
  const roots = [];
  if (process.env.PLAYWRIGHT_BROWSERS_PATH) {
    roots.push(process.env.PLAYWRIGHT_BROWSERS_PATH);
  }
  switch (process.platform) {
    case 'win32':
      roots.push(path.join(home, 'AppData', 'Local', 'ms-playwright'));
      break;
    case 'darwin':
      roots.push(path.join(home, 'Library', 'Caches', 'ms-playwright'));
      break;
    default:
      roots.push(path.join(home, '.cache', 'ms-playwright'));
      break;
  }
  return roots;
}

/** Depth-limited search for the first file matching any of `names`. */
function findExecutable(root, names, depth = 4) {
  if (depth < 0) return undefined;
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return undefined;
  }
  for (const entry of entries) {
    const full = path.join(root, entry.name);
    if (entry.isFile() && names.includes(entry.name)) {
      return full;
    }
    if (entry.isDirectory()) {
      const nested = findExecutable(full, names, depth - 1);
      if (nested) return nested;
    }
  }
  return undefined;
}

function detectFromCache() {
  const headlessNames = process.platform === 'win32'
    ? ['chrome-headless-shell.exe']
    : ['chrome-headless-shell'];
  const fullNames = process.platform === 'win32'
    ? ['chrome.exe']
    : process.platform === 'darwin'
      ? ['Chromium', 'chrome']
      : ['chrome'];

  const cacheRoots = playwrightCacheRoots();
  // Prefer chromium* / chrome* revision directories, newest first.
  for (const names of [headlessNames, fullNames]) {
    for (const root of cacheRoots) {
      if (!fs.existsSync(root)) continue;
      const revisionDirs = fs
        .readdirSync(root, { withFileTypes: true })
        .filter((d) => d.isDirectory() && /^(chromium|chrome)/.test(d.name))
        .map((d) => d.name)
        .sort((a, b) => {
          const na = parseInt(a.match(/(\d+)$/)?.[1] ?? '0', 10);
          const nb = parseInt(b.match(/(\d+)$/)?.[1] ?? '0', 10);
          return nb - na;
        });
      for (const dir of revisionDirs) {
        const found = findExecutable(path.join(root, dir), names);
        if (found) return found;
      }
    }
  }
  return undefined;
}

export function resolveExecutablePath() {
  const candidates = [process.env.PLAYWRIGHT_EXECUTABLE_PATH, ...LEGACY_CI_PATHS].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return detectFromCache();
}
