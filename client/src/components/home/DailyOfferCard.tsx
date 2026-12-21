import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Check, ShoppingCart, Timer } from 'lucide-react';
import { toast } from 'sonner';
import { LumexImage } from '../common/LumexImage';
import { PresenceFade, StateFeedbackSwap } from '../common/MotionPrimitives';
import { PriceBlock } from '../common/PriceBlock';
import { Button } from '../ui/button';
import { useProductDeliveryEstimate } from '../../hooks/useDelivery';
import { useWholesaleTier } from '../../hooks/useCustomerPricingGroup';
import { resolveCatalogPricing } from '../../lib/pricing';
import { overlayAuthoritativePrice, useAuthoritativePriceCard } from '../../hooks/usePricing';
import { resolveStudioImageSrc } from '../../lib/studioImages';
import { cn, getLocalized } from '../../lib/utils';
import type { DailyOfferContent, Locale, PublicProduct } from '../../services/types';
import { useCartStore } from '../../store/cartStore';
import { useUiStore } from '../../store/uiStore';
import { useContentTranslator, useMediaUrl } from '../../hooks/useContent';

/**
 * Premium daily-offer card (Workstream 08A).
 *
 * Prices ALWAYS come from `resolveCatalogPricing` — the same engine the PDP,
 * cart and checkout use — so the card can never advertise a discount the cart
 * does not honour. The countdown only renders when a genuine expiration exists
 * (an active product discount end date or the administered offer end date).
 */

function useCountdown(target: string | undefined): {
  remainingMs: number;
  hours: string;
  minutes: string;
  seconds: string;
} | null {
  const targetMs = target ? new Date(target).getTime() : NaN;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!Number.isFinite(targetMs)) return;
    let timer: number | undefined;
    const tick = () => setNow(Date.now());
    const start = () => {
      if (timer !== undefined) return;
      tick();
      timer = window.setInterval(tick, 1000);
    };
    const stop = () => {
      if (timer === undefined) return;
      window.clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = () => (document.hidden ? stop() : start());
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
    };
  }, [targetMs]);

  if (!Number.isFinite(targetMs)) return null;
  const remainingMs = Math.max(0, targetMs - now);
  const totalSeconds = Math.floor(remainingMs / 1000);
  const hours = String(Math.floor(totalSeconds / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return { remainingMs, hours, minutes, seconds };
}

export function DailyOfferCard({
  offer,
  product,
  loading,
  className,
}: {
  offer: DailyOfferContent;
  product: PublicProduct | null;
  loading?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const tr = useContentTranslator();
  const lang = useUiStore((s) => s.lang) as Locale;
  const addToCart = useCartStore((s) => s.add);
  const inCart = useCartStore((s) =>
    product ? s.items.some((item) => item.productId === product.id) : false,
  );
  const promoImageUrl = useMediaUrl(offer.imageMediaId);
  const deliveryEstimate = useProductDeliveryEstimate(product);
  const wholesaleTier = useWholesaleTier();
  const [justAdded, setJustAdded] = useState(false);
  const addedTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (addedTimerRef.current) clearTimeout(addedTimerRef.current);
    };
  }, []);

  const resolved = product ? resolveCatalogPricing(product, Date.now(), wholesaleTier) : null;
  // V5 §38: overlay the authoritative server card in backend mode so the offer
  // price and discount come from the commercial engine, not local demo logic.
  const { data: priceCard } = useAuthoritativePriceCard('product', product?.id);
  const display = resolved
    ? overlayAuthoritativePrice(
        {
          price: resolved.price,
          basePrice: resolved.pricing.basePrice,
          discountPercent: resolved.discountPercent,
          discountStatus: resolved.discountStatus,
        },
        priceCard,
      )
    : null;
  const hasDiscount = Boolean(
    display &&
      display.discountStatus === 'active' &&
      display.basePrice > display.price,
  );
  const discountPercent = hasDiscount && display ? display.discountPercent : 0;

  const discountEndsAt = hasDiscount && resolved?.pricing.endsAt
    ? resolved.pricing.endsAt
    : undefined;
  // Re-render once the promotion window closes so an expired discount (badge
  // and countdown) disappears even when the countdown itself is hidden.
  const [, setExpiryTick] = useState(0);
  useEffect(() => {
    if (!discountEndsAt) return;
    const remaining = Date.parse(discountEndsAt) - Date.now();
    if (!Number.isFinite(remaining) || remaining <= 0) return;
    const timer = window.setTimeout(
      () => setExpiryTick((tick) => tick + 1),
      Math.min(remaining + 1_000, 2_147_000_000),
    );
    return () => window.clearTimeout(timer);
  }, [discountEndsAt]);
  const countdownTarget = offer.showCountdown
    ? discountEndsAt ?? offer.endsAt
    : undefined;
  const countdown = useCountdown(countdownTarget);
  const showCountdown = Boolean(
    countdown && countdown.remainingMs > 0 && countdownTarget,
  );

  const [priceFlash, setPriceFlash] = useState(false);
  const prevPriceRef = useRef<number | null>(null);
  const resolvedPrice = display?.price ?? null;
  useEffect(() => {
    if (resolvedPrice === null) return;
    if (prevPriceRef.current !== null && prevPriceRef.current !== resolvedPrice) {
      setPriceFlash(true);
      const timer = window.setTimeout(() => setPriceFlash(false), 1400);
      prevPriceRef.current = resolvedPrice;
      return () => window.clearTimeout(timer);
    }
    prevPriceRef.current = resolvedPrice;
  }, [resolvedPrice]);

  const name = product ? getLocalized(product.name, lang) : '';
  const heading = tr(offer.heading, t('home.offer.title'));
  const label = tr(offer.label, t('home.offer.label'));
  const ctaLabel = tr(offer.ctaLabel, t('home.offer.cta'));
  const note = tr(offer.note);

  const imageSrc = useMemo(() => {
    if (offer.imageMediaId !== undefined) return promoImageUrl ?? '';
    if (offer.imageUrl !== undefined) return offer.imageUrl;
    return product?.images.map(resolveStudioImageSrc).find((image) => image.trim()) ?? '';
  }, [promoImageUrl, offer.imageMediaId, offer.imageUrl, product]);

  if (loading) {
    return (
      <div
        className={cn(
          'flex min-h-[460px] flex-col gap-4 rounded-hero border border-lime-200 bg-lime-50 p-5 lg:h-full',
          className,
        )}
      >
        <div className="h-3 w-24 rounded-full bg-surface-muted lumex-shimmer" />
        <div className="min-h-24 flex-1 rounded-card bg-surface-muted lumex-shimmer" />
        <div className="h-4 w-4/5 rounded-full bg-surface-muted lumex-shimmer" />
        <div className="h-6 w-1/2 rounded-full bg-surface-muted lumex-shimmer" />
      </div>
    );
  }

  if (!product || !resolved) {
    return (
      <div
        className={cn(
          'flex h-48 flex-col justify-between rounded-hero border border-border-subtle bg-surface p-5 shadow-1 lg:h-full',
          className,
        )}
      >
        <span className="text-overline uppercase text-lime-700">{label}</span>
        <p className="font-heading text-h4 font-bold text-ink">{heading}</p>
        <Link
          to="/catalog?discounted=true"
          className="inline-flex items-center gap-2 text-small font-semibold text-lime-700 hover:underline"
        >
          {t('home.offer.browse')}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    );
  }

  const productUrl = `/product/${product.slug}`;
  // Discontinued items are never sellable; on-order items stay buyable through the
  // backorder path, everything else needs live stock.
  const available = product.availabilityType !== 'discontinued' &&
    (deliveryEstimate?.available ?? resolved.stock > 0);

  const handleAdd = () => {
    if (!available) return;
    addToCart(product.id, 1, { expectedPrice: display?.price ?? resolved.price });
    setJustAdded(true);
    if (addedTimerRef.current) clearTimeout(addedTimerRef.current);
    addedTimerRef.current = setTimeout(() => setJustAdded(false), 1500);
    toast.success(t('toast.addedToCart'));
  };

  return (
    <article
      className={cn(
        'group flex h-full min-h-[460px] flex-col overflow-hidden rounded-hero border border-lime-200 bg-lime-50 shadow-1 transition-[border-color,box-shadow] duration-(--motion-hover) hover:border-lime-200 hover:shadow-2',
        className,
      )}
    >
      <div className="space-y-1 px-5 pt-5">
        <p className="flex items-center gap-2 text-caption font-semibold text-ink-secondary">
          <span aria-hidden="true" className="h-px w-6 bg-lime-600" />{label}
        </p>
        <h2 className="font-heading text-body font-semibold text-ink">{heading}</h2>
      </div>
      <div className="relative flex min-h-44 w-full flex-1">
        <Link
          to={productUrl}
          className="relative block h-full min-h-44 w-full flex-1 overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lime-600"
        >
          <LumexImage
            src={imageSrc}
            alt={name}
            fit="contain"
            missingKind="product"
            sizes="(max-width: 480px) 100vw, (max-width: 1024px) 45vw, 320px"
            width={720}
            height={720}
            className="absolute inset-0 h-full w-full bg-transparent"
            imgClassName="p-3 sm:p-3 transition-transform duration-(--motion-image) ease-out group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
          />
        </Link>
        {discountPercent > 0 && (
          <span className="pointer-events-none absolute top-3 left-3 inline-flex items-baseline gap-0.5 rounded-small bg-lime-100 px-2.5 py-1 font-sans text-caption font-bold leading-none text-ink tabular-nums">
            -{discountPercent}%
          </span>
        )}
      </div>

      <div className="flex flex-col gap-3 px-5 pb-5">
        <Link
          to={productUrl}
          className="line-clamp-2 min-h-[2.9em] font-heading text-product text-ink transition-colors hover:text-ink"
        >
          {name}
        </Link>

        <div className="mt-auto space-y-2">
          {showCountdown && countdown && (
            <div className="flex flex-wrap items-center gap-x-2 text-caption text-ink-secondary">
              <Timer className="size-3.5 shrink-0 text-lime-700" aria-hidden="true" />
              <span className="shrink-0">{t('home.offer.endsIn')}</span>
              <span className="font-mono text-small font-semibold text-ink tabular-nums">
                {countdown.hours}:{countdown.minutes}:{countdown.seconds}
              </span>
            </div>
          )}

          <div
            className={cn(
              'rounded-control px-1.5 py-0.5 -mx-1.5 transition-colors duration-(--motion-hover) motion-reduce:transition-none',
              priceFlash && 'bg-lime-50 ring-1 ring-lime-600/40',
            )}
          >
            <PriceBlock
              price={display?.price ?? resolved.price}
              originalPrice={hasDiscount && display ? display.basePrice : undefined}
              discountPercent={0}
              size="card"
              layout="row"
            />
          </div>

          {note && <p className="text-caption text-ink-muted">{note}</p>}

          <div className="flex items-center gap-2 pt-1">
            <Button
              type="button"
              onClick={handleAdd}
              disabled={!available}
              className="h-auto min-h-11 min-w-0 flex-1 whitespace-normal px-3 py-2 text-caption"
            >
              <StateFeedbackSwap
                state={justAdded ? 'success' : 'idle'}
                stateKey={justAdded ? 'added' : inCart ? 'in-cart' : 'default'}
              >
                {justAdded || inCart ? (
                  <Check className="size-4 shrink-0" aria-hidden="true" />
                ) : (
                  <ShoppingCart className="size-4 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {available ? t('product.addToCartShort') : t('product.outOfStock')}
                </span>
              </StateFeedbackSwap>
            </Button>
            <Link
              to={productUrl}
              aria-label={ctaLabel ? `${ctaLabel}: ${name}` : name}
              title={ctaLabel}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-control border border-border-strong text-ink transition-[border-color,color,transform] duration-(--motion-button) hover:border-lime-700 hover:text-lime-700 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 motion-reduce:transform-none"
            >
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
          <PresenceFade show={inCart} itemKey="daily-offer-in-cart">
            <p className="text-micro font-medium text-lime-700">
              {t('home.offer.inCart')}
            </p>
          </PresenceFade>
        </div>
      </div>
    </article>
  );
}
