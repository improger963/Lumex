import { PAYMENT_METHODS } from './constants';

/**
 * The one source of truth for which payment methods checkout (and the staff
 * manual-order form) may offer. Providers that are not implemented stay OUT of
 * this list unless the store settings explicitly enable them — an operator
 * cannot pay for, or simulate, a channel the platform does not support.
 * Mirrors the server's `settings.enabledPaymentMethods` contract (§3).
 */
export function visiblePaymentMethodsFor(
  enabled?: readonly string[] | null,
): typeof PAYMENT_METHODS {
  if (!enabled || enabled.length === 0) return PAYMENT_METHODS;
  const set = new Set(enabled);
  const filtered = PAYMENT_METHODS.filter((m) => set.has(m.id));
  return filtered.length > 0 ? filtered : PAYMENT_METHODS;
}
