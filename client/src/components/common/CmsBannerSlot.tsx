import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import { LumexImage } from './LumexImage';
import { useBanners, useContentTranslator, useMediaMap } from '../../hooks/useContent';
import { useProductsByIds } from '../../hooks/useProducts';
import { useWholesaleTier } from '../../hooks/useCustomerPricingGroup';
import { resolveCatalogPricing } from '../../lib/pricing';
import { isAllowedUrl, isExternalUrl, safeUrl } from '../../lib/richText';
import { cn } from '../../lib/utils';
import type { Banner, BannerPlacement } from '../../services/types';

export function BannerLink({ href, className, children }: { href?: string; className: string; children: ReactNode }) {
  const clean = href?.trim();
  if (!clean || !isAllowedUrl(clean)) return <div className={className}>{children}</div>;
  const safe = safeUrl(clean);
  if (isExternalUrl(safe)) return <a href={safe} target="_blank" rel="noopener noreferrer" className={className}>{children}</a>;
  return <Link to={safe} className={className}>{children}</Link>;
}

/** The existing promotion badge reads resolved prices; CMS never computes discounts. */
function BannerPromotionBadge({ productId }: { productId: string }) {
  const wholesaleTier = useWholesaleTier();
  const query = useProductsByIds([productId], true);
  const product = query.data?.[0];
  const resolved = product ? resolveCatalogPricing(product, Date.now(), wholesaleTier) : null;
  const endsAt = resolved?.pricing.endsAt;
  const [, setExpiryTick] = useState(0);
  useEffect(() => {
    if (!endsAt) return;
    const remaining = Date.parse(endsAt) - Date.now();
    if (!Number.isFinite(remaining) || remaining <= 0) return;
    const timer = window.setTimeout(() => setExpiryTick((tick) => tick + 1), Math.min(remaining + 1_000, 2_147_000_000));
    return () => window.clearTimeout(timer);
  }, [endsAt]);
  if (!resolved || resolved.discountStatus !== 'active' || resolved.pricing.basePrice <= resolved.price) return null;
  return <span className="inline-flex w-fit items-center rounded-small bg-lime-100 px-2.5 py-1 text-caption font-bold text-ink tabular-nums">-{Math.round(resolved.discountPercent)}%</span>;
}

/** Presentation shared by the existing home strip and the four other CMS placements. */
export function BannerList({ banners, compact = false }: { banners: Banner[]; compact?: boolean }) {
  const { t } = useTranslation();
  const tr = useContentTranslator();
  const mediaMap = useMediaMap();
  if (banners.length === 0) return null;
  return (
    <div className={cn('grid grid-cols-1 gap-5', !compact && banners.length > 1 && 'md:grid-cols-2')}>
      {banners.map((banner) => {
        const mediaUrl = banner.imageMediaId ? mediaMap[banner.imageMediaId]?.url : undefined;
        const title = tr(banner.title);
        const subtitle = tr(banner.text);
        if (!title && !subtitle && !mediaUrl) return null;
        // Checkout is a quiet inline note: no animation, modal, linked artwork or upsell badge.
        if (compact) return (
          <div key={banner.id} className="flex items-start gap-3 rounded-control border border-border-subtle bg-surface-muted p-3">
            {mediaUrl && <LumexImage src={mediaUrl} alt="" width={80} height={80} sizes="48px" className="size-12 shrink-0" />}
            <div className="min-w-0">
              {title && <p className="break-words text-small font-semibold text-ink">{title}</p>}
              {subtitle && <p className="break-words text-caption text-ink-muted">{subtitle}</p>}
              {banner.link && isAllowedUrl(banner.link) && <BannerLink href={banner.link} className="inline-flex min-h-11 items-center text-caption text-lime-700 underline">{t('common.viewAll')}</BannerLink>}
            </div>
          </div>
        );
        return (
          <BannerLink key={banner.id} href={banner.link} className="group relative isolate flex min-h-64 items-end overflow-hidden rounded-hero bg-surface-dark p-6 text-white sm:min-h-80 sm:p-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-600">
            {mediaUrl && <div aria-hidden="true" className="absolute inset-0 -z-10">
              <LumexImage src={mediaUrl} alt="" width={2400} height={800} sizes="(max-width: 767px) 100vw, 1280px" className="h-full w-full" imgClassName="transition-transform duration-(--motion-image) group-hover:scale-[1.03] motion-reduce:transform-none" />
              {(title || subtitle) && <div className="absolute inset-0 bg-gradient-to-r from-surface-dark/90 via-surface-dark/50 to-transparent" />}
            </div>}
            <div className="max-w-lg space-y-3">
              {banner.promotionProductId && <BannerPromotionBadge productId={banner.promotionProductId} />}
              {title && <p className="text-balance font-heading text-section font-bold text-white">{title}</p>}
              {subtitle && <p className="text-pretty text-body text-ink-inverse-secondary">{subtitle}</p>}
              {banner.link && isAllowedUrl(banner.link) && <span className="inline-flex min-h-11 items-center gap-2 border-b border-lime-300 pt-1 text-small font-semibold text-white"><span>{t('common.viewAll')}</span><ArrowRight className="size-3.5" aria-hidden="true" /></span>}
            </div>
          </BannerLink>
        );
      })}
    </div>
  );
}

export function CmsBannerSlot({ placement }: { placement: BannerPlacement }) {
  const { banners } = useBanners(placement);
  if (banners.length === 0) return null;
  return <div data-cms-banner-placement={placement}><BannerList banners={banners} compact={placement === 'checkout'} /></div>;
}
