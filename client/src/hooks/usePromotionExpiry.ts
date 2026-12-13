import { useEffect, useState } from 'react';

/**
 * Schedules a single re-render when a promotion window closes.
 *
 * The pricing engine re-evaluates the time window on every render, so an open
 * tab only needs one render at the moment the campaign ends to drop the
 * discounted price and the badge. Without this the page keeps the last priced
 * render until the visitor interacts with it.
 */
export function usePromotionExpiryTick(endsAt?: string | null) {
  const [, setExpiryTick] = useState(0);
  useEffect(() => {
    if (!endsAt) return;
    const remaining = Date.parse(endsAt) - Date.now();
    if (!Number.isFinite(remaining) || remaining <= 0) return;
    const timer = window.setTimeout(
      () => setExpiryTick((tick) => tick + 1),
      Math.min(remaining + 250, 2_147_000_000),
    );
    return () => window.clearTimeout(timer);
  }, [endsAt]);
}
