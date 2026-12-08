import fs from 'node:fs';

const t = fs.readFileSync('src/lib/i18n.ts', 'utf8');
const lines = t.split('\n');
const targets = ['homeSeoDesc:', 'seoDescription:', 'homeHeroSubtitle:', 'footer:', 'seoTitle:'];

lines.forEach((line, idx) => {
  const trimmed = line.trim();
  if (!targets.some((key) => trimmed.startsWith(key))) return;
  const value = trimmed.replace(/^[A-Za-z]+:\s*/, '');
  const literal = value.startsWith("'") ? value.slice(1, -2) : '';
  if (literal) {
    console.log(`${idx + 1}\t${literal.length}\t${trimmed.split(':')[0]}`);
  } else {
    const next = (lines[idx + 1] ?? '').trim();
    if (next.startsWith("'")) {
      console.log(`${idx + 1}\t${next.slice(1, -2).length}\t${trimmed.split(':')[0]}(cont)`);
    }
  }
});
