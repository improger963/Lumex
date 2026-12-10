import { describe, expect, it } from 'vitest';
import { buildSeedContentRecords } from '../contentSeed';
import { SINGLETON_CONTENT_KEYS } from '../../lib/contentRules';
import type { FaqContent } from '../types';

/** Recursively collects every `text` node of a rich-text AST. */
function collectText(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const entry of value) collectText(entry, out);
    return out;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (typeof record.text === 'string') out.push(record.text);
    for (const [key, entry] of Object.entries(record)) {
      if (key !== 'text') collectText(entry, out);
    }
  }
  return out;
}

function seededFaq(): FaqContent {
  const records = buildSeedContentRecords(undefined);
  const record = records.find((entry) => entry.key === SINGLETON_CONTENT_KEYS.faq);
  expect(record?.kind).toBe('faq');
  return record?.data as FaqContent;
}

describe('content seed — FAQ', () => {
  it('seeds grouped categories instead of the empty placeholder', () => {
    const faq = seededFaq();
    expect(faq.categories.length).toBeGreaterThanOrEqual(5);
    expect(faq.items.length).toBeGreaterThanOrEqual(15);
  });

  it('keeps every item reachable and ordered deterministically', () => {
    const faq = seededFaq();
    const categoryIds = new Set(faq.categories.map((category) => category.id));
    const itemIds = new Set(faq.items.map((item) => item.id));
    const orders = new Set(faq.items.map((item) => item.order));

    expect(itemIds.size).toBe(faq.items.length);
    expect(orders.size).toBe(faq.items.length);
    for (const item of faq.items) {
      expect(item.enabled).toBe(true);
      expect(categoryIds.has(item.categoryId ?? '')).toBe(true);
    }
    for (const category of faq.categories) {
      expect(faq.items.some((item) => item.categoryId === category.id)).toBe(true);
    }
  });

  it('ships complete hy/ru pairs for every category and answer', () => {
    const faq = seededFaq();
    for (const category of faq.categories) {
      expect(category.title.hy.trim().length).toBeGreaterThan(0);
      expect(category.title.ru.trim().length).toBeGreaterThan(0);
    }
    for (const item of faq.items) {
      expect(item.question.hy.trim().length).toBeGreaterThan(0);
      expect(item.question.ru.trim().length).toBeGreaterThan(0);

      const hy = collectText(item.answer.hy);
      const ru = collectText(item.answer.ru);
      expect(hy.length).toBeGreaterThan(0);
      expect(hy.length).toBe(ru.length);
      expect(hy.every((text) => text.trim().length > 0)).toBe(true);
      expect(ru.every((text) => text.trim().length > 0)).toBe(true);
    }
  });

  it('uses the agreed Armenian terminology and no Russian calques', () => {
    const faq = seededFaq();
    const armenian = [
      ...faq.categories.flatMap((category) => [category.title.hy]),
      ...faq.items.flatMap((item) => [item.question.hy, ...collectText(item.answer.hy)]),
    ].join(' ');

    expect(armenian).not.toMatch(/բրենդ/i);
    expect(armenian).not.toMatch(/Ապրանքանիշեր/);
  });
});
