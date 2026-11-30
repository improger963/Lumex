import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { Locale, LocalizedString } from '../services/types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatAmd(amount: number): string {
  const rounded = Math.round(amount);
  return `${rounded.toLocaleString('en-US')} ֏`;
}

export function getLocalized(
  value: LocalizedString | string,
  locale: Locale,
): string {
  if (typeof value === 'string') return value;
  return value[locale] || value.hy || value.ru;
}

export function formatShortDate(isoDate: string, locale: Locale): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'hy-AM', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}
