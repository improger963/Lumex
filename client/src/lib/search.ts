import type { Category, Brand, Product } from '../services/types';

// Armenian -> phonetic Latin map
const HY_TO_LATIN: Record<string, string> = {
  ա: 'a', բ: 'b', գ: 'g', դ: 'd', ե: 'e', զ: 'z', է: 'e', ը: 'y', թ: 't', ժ: 'zh',
  ի: 'i', լ: 'l', խ: 'kh', ծ: 'ts', կ: 'k', հ: 'h', ձ: 'dz', ղ: 'gh', ճ: 'ch', մ: 'm',
  յ: 'y', ն: 'n', շ: 'sh', ո: 'o', չ: 'ch', պ: 'p', ջ: 'j', ռ: 'r', ս: 's', վ: 'v',
  տ: 't', ր: 'r', ց: 'c', ւ: 'v', փ: 'p', ք: 'q', և: 'ev', օ: 'o', ֆ: 'f', ու: 'u',
};

// Russian -> phonetic Latin map
const RU_TO_LATIN: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i',
  й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't',
  у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '',
  э: 'e', ю: 'yu', я: 'ya',
};

// Common RU <-> EN QWERTY wrong keyboard layout mapping (if user typed Russian letters while wanting Latin or vice versa)
const QWERTY_EN = "`qwertyuiop[]asdfghjkl;'zxcvbnm,.";
const QWERTY_RU = "ёйцукенгшщзхъфывапролджэячсмитьбю";

export function swapQwertyLayout(input: string): string {
  const lower = input.toLowerCase();
  let hasRu = false;
  for (const ch of lower) {
    if (QWERTY_RU.includes(ch)) {
      hasRu = true;
      break;
    }
  }
  const from = hasRu ? QWERTY_RU : QWERTY_EN;
  const to = hasRu ? QWERTY_EN : QWERTY_RU;

  let out = '';
  for (const ch of lower) {
    const idx = from.indexOf(ch);
    out += idx >= 0 ? to[idx] : ch;
  }
  return out;
}

export function transliterateToLatin(input: string): string {
  const lower = input.toLowerCase().trim();
  let result = '';
  let i = 0;
  while (i < lower.length) {
    if (i + 1 < lower.length && lower.slice(i, i + 2) === 'ու') {
      result += 'u';
      i += 2;
      continue;
    }
    const ch = lower[i];
    if (HY_TO_LATIN[ch] !== undefined) {
      result += HY_TO_LATIN[ch];
    } else if (RU_TO_LATIN[ch] !== undefined) {
      result += RU_TO_LATIN[ch];
    } else {
      result += ch;
    }
    i += 1;
  }
  return result.replace(/\s+/g, ' ').trim();
}

/**
 * Transliteration is a pure text transform, so the same input always yields the
 * same output and the result is safe to reuse across queries. Search scores every
 * product in the catalog on each keystroke, and re-transliterating the same 300
 * names was the bulk of that work. Keyed by the exact input string (not by
 * product identity) so a renamed product simply misses the entry.
 */
const transliterationCache = new Map<string, string>();
const TRANSLITERATION_CACHE_LIMIT = 4000;

function transliterateCached(input: string): string {
  const hit = transliterationCache.get(input);
  if (hit !== undefined) return hit;
  const value = transliterateToLatin(input);
  if (transliterationCache.size >= TRANSLITERATION_CACHE_LIMIT) {
    transliterationCache.clear();
  }
  transliterationCache.set(input, value);
  return value;
}

function buildSearchVariants(query: string): string[] {
  const raw = query.toLowerCase().trim();
  if (!raw) return [];
  const latin = transliterateToLatin(raw);
  const swapped = swapQwertyLayout(raw);
  const swappedLatin = transliterateToLatin(swapped);
  return Array.from(
    new Set([raw, latin, swapped, swappedLatin].filter((v) => v.length > 0)),
  );
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      dp[j] =
        a[i - 1] === b[j - 1]
          ? prev
          : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = temp;
    }
  }
  return dp[b.length];
}

export function scoreProductRelevance(
  product: Pick<
    Product,
    'name' | 'description' | 'sku' | 'slug' | 'specs'
  >,
  rawQuery: string,
  extra?: { brandName?: string; categoryName?: { hy: string; ru: string } },
): number {
  const variants = buildSearchVariants(rawQuery);
  if (variants.length === 0) return 0;

  const hyName = product.name.hy.toLowerCase();
  const ruName = product.name.ru.toLowerCase();
  const hyLatin = transliterateCached(hyName);
  const ruLatin = transliterateCached(ruName);
  const sku = product.sku.toLowerCase();
  const slug = product.slug.toLowerCase();
  const brand = extra?.brandName?.toLowerCase() ?? '';
  const descHy = product.description.hy.toLowerCase();
  const descRu = product.description.ru.toLowerCase();
  const specText = product.specs
    .map((s) => `${s.key.hy} ${s.value.hy} ${s.key.ru} ${s.value.ru}`)
    .join(' ')
    .toLowerCase();

  let bestScore = 0;

  for (const q of variants) {
    if (sku === q || slug === q) {
      bestScore = Math.max(bestScore, 120);
    } else if (sku.includes(q)) {
      bestScore = Math.max(bestScore, 100);
    }

    if (hyName.startsWith(q) || ruName.startsWith(q)) {
      bestScore = Math.max(bestScore, 95);
    } else if (hyName.includes(q) || ruName.includes(q)) {
      bestScore = Math.max(bestScore, 80);
    } else if (hyLatin.includes(q) || ruLatin.includes(q)) {
      bestScore = Math.max(bestScore, 70);
    }

    if (brand && brand.includes(q)) {
      bestScore = Math.max(bestScore, 65);
    }
    if (
      extra?.categoryName &&
      (extra.categoryName.hy.toLowerCase().includes(q) ||
        extra.categoryName.ru.toLowerCase().includes(q) ||
        transliterateCached(extra.categoryName.hy).includes(q) ||
        transliterateCached(extra.categoryName.ru).includes(q))
    ) {
      bestScore = Math.max(bestScore, 55);
    }

    if (descHy.includes(q) || descRu.includes(q) || specText.includes(q)) {
      bestScore = Math.max(bestScore, 40);
    }

    // Typo tolerance on individual words (>= 4 chars)
    if (bestScore === 0 && q.length >= 4) {
      const candidateWords = `${hyName} ${ruName} ${hyLatin} ${ruLatin} ${brand} ${sku}`
        .split(/[\s\-_/.,()]+/)
        .filter((w) => w.length >= 3);
      for (const word of candidateWords) {
        const maxDist = q.length >= 6 ? 2 : 1;
        if (Math.abs(word.length - q.length) <= maxDist) {
          const dist = levenshteinDistance(q, word);
          if (dist <= maxDist) {
            bestScore = Math.max(bestScore, 35 - dist * 5);
          }
        }
      }
    }
  }

  return bestScore;
}

export function matchNamedEntity(
  name: string | { hy: string; ru: string },
  rawQuery: string,
): boolean {
  const variants = buildSearchVariants(rawQuery);
  if (variants.length === 0) return false;
  const values =
    typeof name === 'string' ? [name.toLowerCase()] : [name.hy.toLowerCase(), name.ru.toLowerCase()];
  const allTargets = [
    ...values,
    ...values.map((v) => transliterateCached(v)),
  ];
  return variants.some((q) => allTargets.some((t) => t.includes(q)));
}

export function buildSearchSuggestions(params: {
  query: string;
  products: Product[];
  categories: Category[];
  brands: Brand[];
}) {
  const { query, products, categories, brands } = params;
  const brandById = new Map(brands.map((b) => [b.id, b]));
  const catById = new Map(categories.map((c) => [c.id, c]));

  const matchedProducts = products
    .filter((p) => p.active)
    .map((p) => ({
      product: p,
      score: scoreProductRelevance(p, query, {
        brandName: brandById.get(p.brandId)?.name,
        categoryName: catById.get(p.categoryId)?.name,
      }),
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((x) => x.product);

  const matchedCategories = categories
    .filter((c) => matchNamedEntity(c.name, query))
    .slice(0, 4);

  const matchedBrands = brands
    .filter((b) => matchNamedEntity(b.name, query))
    .slice(0, 4);

  return {
    products: matchedProducts,
    categories: matchedCategories,
    brands: matchedBrands,
  };
}
