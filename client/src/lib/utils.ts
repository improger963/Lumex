import { clsx, type ClassValue } from 'clsx';
import { format } from 'date-fns';
import { hy, ru } from 'date-fns/locale';
import { extendTailwindMerge } from 'tailwind-merge';
import type { Locale, LocalizedString } from '../services/types';

const customTwMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: [
        'micro',
        'overline',
        'eyebrow',
        'caption',
        'small',
        'body',
        'lead',
        'h4',
        'h3',
        'h2',
        'h1',
        'display',
        'display-xl',
        'hero',
        'section',
        'price',
        'price-lg',
        'price-detail',
        'product',
        'metric',
      ],
      radius: ['checkbox', 'small', 'control', 'card', 'category', 'dialog', 'hero', 'pill', 'sm', 'md', 'lg', 'xl'],
      shadow: ['0', '1', '2', '3', '4', '5', 'edge', 'soft', 'card', 'hover', 'float'],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return customTwMerge(clsx(inputs));
}

export function formatAmd(amount: number): string {
  const rounded = Math.round(amount);
  const absFormatted = Math.abs(rounded)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
  return `${rounded < 0 ? '-' : ''}${absFormatted}\u00A0֏`;
}

export function formatNumber(value: number): string {
  const rounded = Math.round(value);
  const absFormatted = Math.abs(rounded)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
  return `${rounded < 0 ? '-' : ''}${absFormatted}`;
}

export function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('374')) {
    return `+374 ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8, 11)}`;
  }
  if (digits.length === 9 && digits.startsWith('0')) {
    return `+374 ${digits.slice(1, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`;
  }
  return phone;
}

/**
 * Phase 04 §9 — delivery-history recipients are shown masked by default.
 * An email keeps its first local characters and full domain (enough to
 * recognise the audience), a phone keeps the country prefix and the last
 * digits; anything shorter than a maskable identifier stays as-is.
 */
export function maskRecipient(recipient: string): string {
  const at = recipient.indexOf('@');
  if (at > 0) {
    const local = recipient.slice(0, at);
    const domain = recipient.slice(at + 1);
    const head = local.slice(0, Math.min(2, local.length));
    return `${head}\u2022\u2022\u2022@${domain}`;
  }
  const digits = recipient.replace(/\D/g, '');
  if (digits.length >= 7) {
    return `${recipient.slice(0, 4)}\u2022\u2022\u2022${recipient.slice(-2)}`;
  }
  if (recipient.length > 4) {
    return `${recipient.slice(0, 3)}\u2022\u2022\u2022${recipient.slice(-1)}`;
  }
  return recipient;
}

export function getLocalized(
  value: LocalizedString | string,
  locale: Locale,
): string {
  if (typeof value === 'string') return value;
  return value[locale] || value.hy || value.ru;
}

type CatalogIdentity = {
  id: string;
  slug: string;
  catalogKey?: string;
  parentProductId?: string;
  variantId?: string | null;
  sellableType?: 'product' | 'variant';
  sellableId?: string;
};

/** Stable identity for one visible catalog card, including legacy parent rows. */
export function catalogKeyFor(product: CatalogIdentity): string {
  return product.catalogKey
    ?? `${product.sellableType ?? 'product'}:${product.sellableId ?? product.id}`;
}

/** Parent route stays canonical; the exact variant is a query selection on it. */
export function productHref(product: CatalogIdentity): string {
  const variantId = product.variantId ?? undefined;
  return variantId
    ? `/product/${product.slug}?variant=${encodeURIComponent(variantId)}`
    : `/product/${product.slug}`;
}

/** Legacy numeric saved ids are parent products; arbitrary demo ids stay intact. */
export function normalizeCatalogKey(value: string): string {
  return /^\d+$/.test(value) ? `product:${value}` : value;
}

const HY_MONTHS_GENITIVE: Record<string, string> = {
  հունվար: 'հունվարի',
  փետրվար: 'փետրվարի',
  մարտ: 'մարտի',
  ապրիլ: 'ապրիլի',
  մայիս: 'մայիսի',
  հունիս: 'հունիսի',
  հուլիս: 'հուլիսի',
  օգոստոս: 'օգոստոսի',
  սեպտեմբեր: 'սեպտեմբերի',
  հոկտեմբեր: 'հոկտեմբերի',
  նոյեմբեր: 'նոյեմբերի',
  դեկտեմբեր: 'դեկտեմբերի',
};

function applyArmenianGenitive(formatted: string): string {
  return formatted.replace(
    /հունվար|փետրվար|մարտ|ապրիլ|մայիս|հունիս|հուլիս|օգոստոս|սեպտեմբեր|հոկտեմբեր|նոյեմբեր|դեկտեմբեր/g,
    (m) => HY_MONTHS_GENITIVE[m] ?? m,
  );
}

export function formatShortDate(isoDate: string, locale: Locale): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  if (locale === 'ru') {
    return format(date, 'd MMMM yyyy', { locale: ru });
  }
  return applyArmenianGenitive(format(date, 'd MMMM, yyyy', { locale: hy }));
}

/**
 * Locale-neutral numeric date (dd.mm.yyyy) for dense table columns, where
 * digits line up better than long localized month names.
 */
export function formatCompactDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}.${month}.${date.getFullYear()}`;
}

export function formatDateTime(isoDate: string, locale: Locale): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  const dateStr = formatShortDate(isoDate, locale);
  const timeStr = format(date, 'HH:mm');
  return `${dateStr}, ${timeStr}`;
}

export function formatTime(isoDate: string, _locale?: Locale): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return format(date, 'HH:mm');
}

const TRANSLIT_MAP: Record<string, string> = {
  ա: 'a', բ: 'b', գ: 'g', դ: 'd', ե: 'e', զ: 'z', է: 'e', ը: 'y', թ: 't',
  ժ: 'zh', ի: 'i', լ: 'l', խ: 'kh', ծ: 'ts', կ: 'k', հ: 'h', ձ: 'dz', ղ: 'gh',
  ճ: 'ch', մ: 'm', յ: 'y', ն: 'n', շ: 'sh', ո: 'o', չ: 'ch', պ: 'p', ջ: 'j',
  ռ: 'r', ս: 's', վ: 'v', տ: 't', ր: 'r', ց: 'ts', ու: 'u', փ: 'p', ք: 'k',
  և: 'ev', օ: 'o', ֆ: 'f',
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

export function slugify(input: string): string {
  const lower = input.trim().toLowerCase().replace(/ու/g, 'u');
  let out = '';
  for (const ch of lower) {
    if (TRANSLIT_MAP[ch] !== undefined) {
      out += TRANSLIT_MAP[ch];
    } else if (/[a-z0-9]/.test(ch)) {
      out += ch;
    } else if (/[\s_./\\-]+/.test(ch)) {
      out += '-';
    }
  }
  return out.replace(/-+/g, '-').replace(/^-|-$/g, '') || 'item';
}
