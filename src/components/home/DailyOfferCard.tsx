import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, ShoppingCart, Timer } from 'lucide-react';
import { toast } from 'sonner';
import { LumexImage } from '../common/LumexImage';
import { PriceBlock } from '../common/PriceBlock';
import { resolveProductPricing } from '../../lib/pricing';
import { cn, getLocalized } from '../../lib/utils';
import type { DailyOfferContent, Locale, PublicProduct } from '../../services/types';
import { useCartStore } from '../../store/cartStore';
import { useUiStore } from '../../store/uiStore';
import { useContentTranslator, useMediaUrl } from '../../hooks/useContent';

/**
 * Premium daily-offer card (Workstream 08A).
 *
 * Prices ALWAYS come from `resolveProductPricing` — the same engine the PDP,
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

  const resolved = product ? resolveProductPricing(product) : null;
  const hasDiscount = Boolean(
    resolved &&
      resolved.discountStatus === 'active' &&
      typeof product?.originalPrice === 'number' &&
      product.originalPrice > resolved.price,
  );
  const discountPercent = hasDiscount && resolved ? resolved.discountPercent : 0;

  const discountEndsAt =
    hasDiscount && product?.discount?.endsAt ? product.discount.endsAt : undefined;
  const countdownTarget = offer.showCountdown
    ? discountEndsAt ?? offer.endsAt
    : undefined;
  const countdown = useCountdown(countdownTarget);
  const showCountdown = Boolean(
    countdown && hasDiscount && countdown.remainingMs > 0 && countdownTarget,
  );

  const name = product ? getLocalized(product.name, lang) : '';
  const heading = tr(offer.heading) || t('home.offer.title');
  const label = tr(offer.label) || t('home.offer.label');
  const ctaLabel = tr(offer.ctaLabel) || t('home.offer.cta');
  const note = tr(offer.note);

  const imageSrc = useMemo(() => {
    if (promoImageUrl) return promoImageUrl;
    if (offer.imageUrl) return offer.imageUrl;
    return product?.images.find((image) => image.trim()) ?? '';
  }, [promoImageUrl, offer.imageUrl, product]);

  if (loading) {
    return (
      <div
        className={cn(
          'flex h-48 min-h-0 flex-col gap-3 rounded-hero border border-border-subtle bg-surface p-4 shadow-1 lg:h-full',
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
        <span className="text-overline uppercase text-emerald-800">{label}</span>
        <p className="font-heading text-h4 font-bold text-ink">{heading}</p>
        <Link
          to="/catalog?discounted=true"
          className="inline-flex items-center gap-2 text-small font-semibold text-emerald-800 hover:underline"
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
  const available =
    product.availabilityType === 'discontinued'
      ? false
      : product.availabilityType === 'on_order'
        ? true
        : resolved.stock > 0;

  const handleAdd = () => {
    addToCart(product.id, 1, { expectedPrice: resolved.price });
    toast.success(t('toast.addedToCart'));
  };

  return (
    <article
      className={cn(
        'group flex min-h-0 flex-col overflow-hidden rounded-hero bg-surface shadow-1 ring-1 ring-border-subtle transition-shadow duration-300 ease-out hover:shadow-3 lg:h-full',
        className,
      )}
    >
      <Link
        to={productUrl}
        className="relative block h-40 w-full shrink-0 overflow-hidden bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600 sm:h-44 lg:h-auto lg:min-h-0 lg:flex-1"
        aria-label={name}
      >
        <LumexImage
          src={imageSrc}
          alt={name}
          fit="cover"
          sizes="(max-width: 480px) 100vw, (max-width: 1024px) 45vw, 320px"
          width={720}
          height={720}
          className="h-full w-full"
          imgClassName="transition-transform duration-300 ease-out group-hover:scale-[1.04] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
        />
        {discountPercent > 0 && (
          <span className="pointer-events-none absolute top-3 left-3 inline-flex items-baseline gap-0.5 rounded-full bg-obsidian-900/85 px-2.5 py-1 font-sans text-micro font-bold leading-none text-white tabular-nums backdrop-blur-sm">
            -{discountPercent}%
          </span>
        )}
        <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-obsidian-900/60 to-transparent p-3">
          <span className="text-overline uppercase text-white">{label}</span>
        </span>
      </Link>

      <div className="flex min-h-0 flex-col gap-2 p-3.5 sm:p-4">
        <h2 className="line-clamp-2 font-heading text-small leading-snug font-semibold text-ink sm:text-body">
          {heading}
        </h2>
        <Link
          to={productUrl}
          className="line-clamp-1 text-caption text-ink-muted transition-colors hover:text-emerald-800"
        >
          {name}
        </Link>

        <div className="mt-auto space-y-2">
          {showCountdown && countdown && (
            <div className="flex items-center gap-2 text-caption text-ink-muted">
              <Timer className="size-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
              <span className="shrink-0">{t('home.offer.endsIn')}</span>
              <span className="font-mono text-small font-semibold text-ink tabular-nums">
                {countdown.hours}:{countdown.minutes}:{countdown.seconds}
              </span>
            </div>
          )}

          <PriceBlock
            price={resolved.price}
            originalPrice={hasDiscount ? product.originalPrice : undefined}
            discountPercent={0}
            size="card"
            layout="row"
          />

          {note && <p className="text-caption text-ink-muted">{note}</p>}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleAdd}
              disabled={!available}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-control bg-emerald-800 px-3 text-caption font-bold text-white shadow-1 transition-[background-color,transform] duration-150 hover:bg-emerald-900 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-muted disabled:shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 motion-reduce:transform-none"
            >
              <ShoppingCart className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {available ? t('product.addToCartShort') : t('product.outOfStock')}
              </span>
            </button>
            <Link
              to={productUrl}
              aria-label={`${ctaLabel}: ${name}`}
              title={ctaLabel}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-control border border-border-strong text-ink transition-colors duration-150 hover:border-emerald-600 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
          {inCart && (
            <p className="text-micro font-medium text-emerald-800">
              {t('home.offer.inCart')}
            </p>
          )}
        </div>
      </div>
    </article>
  );
}
