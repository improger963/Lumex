import { describe, expect, it } from 'vitest';
import {
  buildSearchSuggestions,
  levenshteinDistance,
  matchNamedEntity,
  scoreProductRelevance,
  swapQwertyLayout,
  transliterateToLatin,
} from '../search';
import type { Brand, Category, Product } from '../../services/types';

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: 'p1',
    slug: 'bosch-hammer-drill-gbh',
    name: {
      hy: 'Հորատիչ պերֆորատոր Bosch GBH 2-26',
      ru: 'Перфоратор Bosch GBH 2-26',
    },
    description: {
      hy: 'Պրոֆեսիոնալ SDS-plus պերֆորատոր բետոնի համար',
      ru: 'Профессиональный перфоратор SDS-plus по бетону',
    },
    cost: 45000,
    price: 68000,
    markupPercent: 51,
    categoryId: 'cat-1',
    brandId: 'b-bosch',
    images: ['/img/1.jpg'],
    specs: [
      { key: { hy: 'Հզորություն', ru: 'Мощность' }, value: { hy: '800 Վտ', ru: '800 Вт' } },
    ],
    stock: 10,
    sku: 'LX-1001',
    internalCode: 'LX-10001',
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'p2',
    slug: 'makita-angle-grinder-ga',
    name: {
      hy: 'Անկյունային հղկիչ Makita GA5030',
      ru: 'Угловая шлифмашина Makita GA5030',
    },
    description: {
      hy: 'Հուսալի բոլգարկա մետաղի և քարի կտրման համար',
      ru: 'Надёжная болгарка по металлу и камню',
    },
    cost: 30000,
    price: 45000,
    markupPercent: 50,
    categoryId: 'cat-2',
    brandId: 'b-makita',
    images: ['/img/2.jpg'],
    specs: [],
    stock: 4,
    sku: 'LX-1002',
    internalCode: 'LX-10002',
    active: true,
    createdAt: '2026-01-02T00:00:00.000Z',
  },
];

const SAMPLE_CATEGORIES: Category[] = [
  {
    id: 'cat-1',
    slug: 'hammer-drills',
    name: { hy: 'Պերֆորատորներ', ru: 'Перфораторы' },
    parentId: null,
  },
  {
    id: 'cat-2',
    slug: 'angle-grinders',
    name: { hy: 'Բոլգարկաներ', ru: 'Болгарки' },
    parentId: null,
  },
];

const SAMPLE_BRANDS: Brand[] = [
  { id: 'b-bosch', slug: 'bosch', name: 'Bosch' },
  { id: 'b-makita', slug: 'makita', name: 'Makita' },
];

describe('smart search utilities', () => {
  it('transliterates Armenian (including ու digraph) and Russian text to phonetic Latin', () => {
    expect(transliterateToLatin('Հորատիչ ու պերֆորատոր')).toBe('horatich u perforator');
    expect(transliterateToLatin('Перфоратор болгарка')).toBe('perforator bolgarka');
  });

  it('swaps RU/EN QWERTY keyboard layouts and computes Levenshtein distance', () => {
    expect(swapQwertyLayout('ищыср')).toBe('bosch');
    expect(swapQwertyLayout('ьфлшеф')).toBe('makita');
    expect(levenshteinDistance('perforator', 'perforater')).toBe(1);
    expect(levenshteinDistance('makita', 'makita')).toBe(0);
  });

  it('ranks exact SKU, transliterated queries, wrong QWERTY layout, and typo tolerance', () => {
    expect(scoreProductRelevance(SAMPLE_PRODUCTS[0], 'LX-1001')).toBeGreaterThanOrEqual(120);
    expect(scoreProductRelevance(SAMPLE_PRODUCTS[0], 'perforator')).toBeGreaterThan(0);
    expect(scoreProductRelevance(SAMPLE_PRODUCTS[0], 'ищыср')).toBeGreaterThan(0);
    expect(scoreProductRelevance(SAMPLE_PRODUCTS[1], 'maketa')).toBeGreaterThan(0);
    expect(scoreProductRelevance(SAMPLE_PRODUCTS[0], 'zzzzzqqq')).toBe(0);
  });

  it('matches named entities across scripts and builds suggestions', () => {
    expect(matchNamedEntity({ hy: 'Պերֆորատորներ', ru: 'Перфораторы' }, 'perforator')).toBe(true);
    expect(matchNamedEntity('Makita', 'ьфлшеф')).toBe(true);

    const suggestions = buildSearchSuggestions({
      query: 'bosch',
      products: SAMPLE_PRODUCTS,
      categories: SAMPLE_CATEGORIES,
      brands: SAMPLE_BRANDS,
    });
    expect(suggestions.products).toHaveLength(1);
    expect(suggestions.products[0].id).toBe('p1');
    expect(suggestions.brands).toHaveLength(1);
    expect(suggestions.brands[0].slug).toBe('bosch');
  });
});
