import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resources } from '../i18n';

/**
 * Automated i18n integrity guard (release gate).
 *
 * Enforces the two invariants the product relies on for a bilingual hy/ru store:
 *  1. Dictionary parity — every key present in `hy` must exist in `ru` and vice
 *     versa, so no language can ever render a partial translation set.
 *  2. Usage coverage — every literal `t('...')` / `i18n.t('...')` key referenced
 *     anywhere in `src` must resolve in BOTH dictionaries (zero raw/missing keys).
 *
 * Dynamic keys (template literals / computed members) are intentionally skipped
 * because they cannot be statically resolved.
 */

type TranslationTree = Record<string, unknown>;

function flatten(tree: TranslationTree, prefix = '', acc = new Set<string>()): Set<string> {
  for (const [key, value] of Object.entries(tree)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      flatten(value as TranslationTree, fullKey, acc);
    } else {
      acc.add(fullKey);
    }
  }
  return acc;
}

const hyKeys = flatten(resources.hy.translation as TranslationTree);
const ruKeys = flatten(resources.ru.translation as TranslationTree);

/** Recursively collect source files under a directory, honouring the scan filter. */
function collectSourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '__tests__') continue;
      collectSourceFiles(full, acc);
    } else if (
      /\.(ts|tsx)$/.test(entry.name) &&
      !entry.name.endsWith('.d.ts') &&
      !entry.name.endsWith('.test.ts') &&
      !entry.name.endsWith('.test.tsx')
    ) {
      acc.push(full);
    }
  }
  return acc;
}

// Literal `t('a.b.c')` / `t("a.b.c")` / `i18n.t('a.b.c')` calls only.
// Template literals and concatenated/computed keys are not matched (skipped by design).
const T_CALL = /(?:\bi18n\.t|\bt)\(\s*(['"])([A-Za-z0-9_.\-]+)\1/g;

function scanUsedKeys(): { key: string; file: string }[] {
  const srcRoot = path.resolve(import.meta.dirname, '../..');
  const files = collectSourceFiles(srcRoot).filter(
    // i18n.ts / legalContent.ts define the dictionaries, they do not consume keys.
    (f) => !f.endsWith(path.join('lib', 'i18n.ts')) && !f.endsWith(path.join('lib', 'legalContent.ts')),
  );
  const used: { key: string; file: string }[] = [];
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    let match: RegExpExecArray | null;
    T_CALL.lastIndex = 0;
    while ((match = T_CALL.exec(content)) !== null) {
      used.push({ key: match[2], file: path.relative(srcRoot, file) });
    }
  }
  return used;
}

describe('i18n dictionary integrity', () => {
  it('hy and ru dictionaries expose an identical key set (no missing translations)', () => {
    const missingInRu = [...hyKeys].filter((k) => !ruKeys.has(k)).sort();
    const missingInHy = [...ruKeys].filter((k) => !hyKeys.has(k)).sort();
    expect(
      { missingInRu, missingInHy },
      `hy has ${hyKeys.size} keys, ru has ${ruKeys.size} keys`,
    ).toEqual({ missingInRu: [], missingInHy: [] });
  });

  it('has a substantive, non-trivial dictionary', () => {
    expect(hyKeys.size).toBeGreaterThan(500);
    expect(ruKeys.size).toBeGreaterThan(500);
  });

  it('every literal t() key used in src resolves in both hy and ru dictionaries', () => {
    const used = scanUsedKeys();
    expect(used.length).toBeGreaterThan(0);

    const unresolved = used
      .filter(({ key }) => !hyKeys.has(key) || !ruKeys.has(key))
      .map(({ key, file }) => `${file}: ${key}`);

    expect(
      unresolved,
      `Found ${unresolved.length} t() key(s) missing from the dictionaries`,
    ).toEqual([]);
  });
});
