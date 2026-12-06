import type {
  Locale,
  MessengerChannelId,
  StoreSettings,
} from '../services/types';
import { DEFAULT_BRAND_NAME } from './brand';

export type ContactContext =
  | {
      type: 'product';
      productName: string;
      sku: string;
      url?: string;
    }
  | {
      type: 'order';
      orderId: string;
    }
  | {
      type: 'generic';
    };

export type ActiveMessengerChannel = {
  id: MessengerChannelId;
  label: string;
  href: string;
  rawValue: string;
  displayValue: string;
};

export function normalizeTelegramUsername(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\/(t\.me|telegram\.me)\//i, '')
    .replace(/^t\.me\//i, '')
    .replace(/^@+/, '')
    .split(/[/?#]/)[0]
    .trim();
}

export function normalizePhoneDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 9 && digits.startsWith('0')) {
    return `374${digits.slice(1)}`;
  }
  return digits;
}

export function normalizeWhatsappNumber(raw: string): string {
  return normalizePhoneDigits(raw);
}

export function normalizeViberNumber(raw: string): string {
  const digits = normalizePhoneDigits(raw);
  return digits ? `+${digits}` : '';
}

export function formatTelHref(phone: string): string {
  const digits = normalizePhoneDigits(phone);
  return digits ? `tel:+${digits}` : 'tel:';
}

export function buildContactContextMessage(
  context: ContactContext,
  settings: StoreSettings | undefined,
  locale: Locale,
): string {
  const storeName =
    settings?.storeName?.[locale]?.trim() ||
    settings?.storeName?.[locale === 'ru' ? 'hy' : 'ru']?.trim() ||
    DEFAULT_BRAND_NAME;

  if (context.type === 'product') {
    const pageUrl =
      context.url ||
      (typeof window !== 'undefined' ? window.location.href : '');
    if (locale === 'ru') {
      return `Здравствуйте, ${storeName}! Вопрос по товару «${context.productName}» (SKU: ${context.sku})${pageUrl ? `\n${pageUrl}` : ''}`;
    }
    return `Բարև ձեզ, ${storeName}։ Հարց ունեմ «${context.productName}» (SKU: ${context.sku}) ապրանքի վերաբերյալ${pageUrl ? `\n${pageUrl}` : ''}`;
  }

  if (context.type === 'order') {
    if (locale === 'ru') {
      return `Здравствуйте, ${storeName}! Вопрос по заказу ${context.orderId}.`;
    }
    return `Բարև ձեզ, ${storeName}։ Հարց ունեմ ${context.orderId} պատվերի վերաբերյալ։`;
  }

  const configuredGreeting = settings?.communication?.defaultGreeting?.[locale]?.trim();
  if (configuredGreeting) {
    return configuredGreeting;
  }

  return locale === 'ru'
    ? `Здравствуйте, ${storeName}! Хотел(а) бы проконсультироваться.`
    : `Բարև ձեզ, ${storeName}։ Կցանկանայի խորհրդակցել։`;
}

export function buildTelegramUrl(username: string, text: string): string {
  const cleanUser = normalizeTelegramUsername(username);
  if (!cleanUser) return '';
  return `https://t.me/${cleanUser}?text=${encodeURIComponent(text)}`;
}

export function buildViberUrl(number: string): string {
  const normalized = normalizeViberNumber(number);
  if (!normalized) return '';
  return `viber://chat?number=${encodeURIComponent(normalized)}`;
}

export function buildWhatsAppUrl(number: string, text: string): string {
  const digits = normalizeWhatsappNumber(number);
  if (!digits) return '';
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function getActiveMessengerChannels(
  settings: StoreSettings | undefined,
  context: ContactContext,
  locale: Locale,
): ActiveMessengerChannel[] {
  if (!settings) return [];

  const message = buildContactContextMessage(context, settings, locale);
  const channels: ActiveMessengerChannel[] = [];
  const comm = settings.communication;

  if (comm) {
    if (comm.telegram?.enabled) {
      const cleanUser = normalizeTelegramUsername(comm.telegram.username);
      if (cleanUser) {
        channels.push({
          id: 'telegram',
          label: 'Telegram',
          href: buildTelegramUrl(cleanUser, message),
          rawValue: `@${cleanUser}`,
          displayValue: `@${cleanUser}`,
        });
      }
    }
    if (comm.viber?.enabled) {
      const normalizedViber = normalizeViberNumber(comm.viber.number);
      if (normalizedViber) {
        channels.push({
          id: 'viber',
          label: 'Viber',
          href: buildViberUrl(normalizedViber),
          rawValue: normalizedViber,
          displayValue: comm.viber.number.trim(),
        });
      }
    }
    if (comm.whatsapp?.enabled) {
      const waDigits = normalizeWhatsappNumber(comm.whatsapp.number);
      if (waDigits) {
        channels.push({
          id: 'whatsapp',
          label: 'WhatsApp',
          href: buildWhatsAppUrl(waDigits, message),
          rawValue: `+${waDigits}`,
          displayValue: comm.whatsapp.number.trim(),
        });
      }
    }
    return channels;
  }

  // Fallback for legacy settings objects without `communication`
  if (settings.socialLinks?.telegram) {
    const cleanUser = normalizeTelegramUsername(settings.socialLinks.telegram);
    if (cleanUser) {
      channels.push({
        id: 'telegram',
        label: 'Telegram',
        href: buildTelegramUrl(cleanUser, message),
        rawValue: `@${cleanUser}`,
        displayValue: `@${cleanUser}`,
      });
    }
  }

  return channels;
}

export function isLikelyDesktop(): boolean {
  if (typeof navigator === 'undefined') return true;
  const ua = navigator.userAgent || '';
  if (
    /(Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini)/i.test(
      ua,
    )
  ) {
    return false;
  }
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches &&
    window.innerWidth < 1024
  ) {
    return false;
  }
  return true;
}
