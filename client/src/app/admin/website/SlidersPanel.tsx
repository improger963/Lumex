import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge } from '../../../components/ui/badge';
import { ContentRecordEditor } from '../../../components/admin/content/ContentRecordEditor';
import { SINGLETON_CONTENT_KEYS } from '../../../lib/contentRules';
import { can } from '../../../lib/permissions';
import { useAuthStore } from '../../../store/authStore';
import { useContentList } from '../../../hooks/useContent';
import { cn } from '../../../lib/utils';
import type { BannerPlacement, ContentStatus } from '../../../services/types';

/**
 * Phase 05 §3 — one place for every hero slide and promotional banner.
 *
 * The tab carries the two records that own them (the campaign carousel and the
 * banner collection) and a placement index that maps each placement onto the
 * storefront route that renders it, so a placement without a consumer can never
 * be offered. Only the selected view is mounted: opening the carousel does not
 * fetch the banner record and the other way round.
 */

type SlidersView = 'hero' | 'banners';

/** Every placement here has a real storefront consumer (CmsBannerSlot). */
const PLACEMENTS: Array<{ value: BannerPlacement; to: string }> = [
  { value: 'home', to: '/' },
  { value: 'catalog', to: '/catalog' },
  { value: 'category', to: '/catalog' },
  { value: 'cart', to: '/cart' },
  { value: 'checkout', to: '/checkout' },
];

export function SlidersPanel({
  onDirtyChange,
}: {
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const role = useAuthStore((s) => s.role);

  const mayEditHero = can(role, 'content.merchandising');
  const mayEditBanners = can(role, 'content.banners');

  const requested = (searchParams.get('view') ?? '') as SlidersView;
  const view: SlidersView =
    requested === 'banners' && mayEditBanners
      ? 'banners'
      : requested === 'hero' && mayEditHero
        ? 'hero'
        : mayEditHero
          ? 'hero'
          : 'banners';

  const placementParam = searchParams.get('placement');
  const placement = PLACEMENTS.some((item) => item.value === placementParam)
    ? (placementParam as BannerPlacement)
    : undefined;

  const patchParams = (patch: Record<string, string>, del?: string) => {
    setSearchParams(
      (previous) => {
        const params = new URLSearchParams(previous);
        if (del) params.delete(del);
        for (const [key, value] of Object.entries(patch)) params.set(key, value);
        return params;
      },
      { replace: true },
    );
  };

  const listQuery = useContentList();
  const heroStatus: ContentStatus | undefined = listQuery.data?.find(
    (entry) => entry.key === SINGLETON_CONTENT_KEYS.heroSlides,
  )?.status;

  return (
    <div className="min-w-0 space-y-5">
      <section
        aria-label={t('admin.website.placements.title')}
        className="rounded-card border border-border-subtle bg-surface p-4 sm:p-5"
      >
        <h2 className="font-heading text-h4 font-bold tracking-[-0.01em] text-ink">
          {t('admin.website.placements.title')}
        </h2>
        <p className="mt-1 text-caption text-ink-muted">{t('admin.website.placements.hint')}</p>
        <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {mayEditHero && (
            <li className="flex min-w-0 flex-col justify-between gap-3 rounded-control border border-border-subtle bg-surface p-3">
              <div className="min-w-0">
                <p className="text-small font-semibold text-ink">
                  {t('admin.website.placements.hero')}
                </p>
                <p className="mt-0.5 break-words text-caption text-ink-muted">
                  {t('admin.cms.hero.slidesHint')}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge
                  variant={heroStatus === 'published' ? 'success' : heroStatus === 'scheduled' ? 'warning' : 'secondary'}
                  className="text-micro"
                >
                  {heroStatus ? t(`admin.cms.status.${heroStatus}`) : t('customerSpace.dataUnavailable')}
                </Badge>
                <div className="flex flex-wrap items-center gap-1">
                  <Link
                    to="/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center px-2 text-caption font-semibold text-lime-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
                  >
                    {t('admin.cms.viewStore')}
                  </Link>
                  <button
                    type="button"
                    onClick={() => patchParams({ tab: 'sliders', view: 'hero' }, 'placement')}
                    aria-current={view === 'hero' ? 'true' : undefined}
                    className={cn(
                      'inline-flex min-h-11 items-center rounded-control border px-3 text-small font-semibold transition-colors duration-(--motion-button) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 motion-reduce:transition-none',
                      view === 'hero'
                        ? 'border-lime-700 bg-lime-50 text-lime-800'
                        : 'border-border-subtle text-ink hover:bg-surface-muted',
                    )}
                  >
                    {t('admin.website.openEditor')}
                  </button>
                </div>
              </div>
            </li>
          )}
          {mayEditBanners &&
            PLACEMENTS.map((item) => (
              <li
                key={item.value}
                className="flex min-w-0 flex-col justify-between gap-3 rounded-control border border-border-subtle bg-surface p-3"
              >
                <div className="min-w-0">
                  <p className="text-small font-semibold text-ink">
                    {t(`admin.cms.placement.${item.value}`)}
                  </p>
                  <p className="mt-0.5 break-words text-caption text-ink-muted">
                    {t(`admin.cms.bannerHints.${item.value}`)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    to={item.to}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center px-2 font-mono text-caption font-semibold text-lime-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
                  >
                    {item.to}
                  </Link>
                  <button
                    type="button"
                    onClick={() => patchParams({ tab: 'sliders', view: 'banners', placement: item.value })}
                    aria-current={view === 'banners' && placement === item.value ? 'true' : undefined}
                    className={cn(
                      'inline-flex min-h-11 items-center rounded-control border px-3 text-small font-semibold transition-colors duration-(--motion-button) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 motion-reduce:transition-none',
                      view === 'banners' && placement === item.value
                        ? 'border-lime-700 bg-lime-50 text-lime-800'
                        : 'border-border-subtle text-ink hover:bg-surface-muted',
                    )}
                  >
                    {t('admin.website.openEditor')}
                  </button>
                </div>
              </li>
            ))}
        </ul>
      </section>

      {view === 'hero' && mayEditHero && (
        <ContentRecordEditor
          kind="heroSlides"
          recordKey={SINGLETON_CONTENT_KEYS.heroSlides}
          titleKey="slider"
          hintKey="slider"
          onDirtyChange={onDirtyChange}
        />
      )}

      {view === 'banners' && mayEditBanners && (
        <ContentRecordEditor
          kind="banners"
          recordKey={SINGLETON_CONTENT_KEYS.banners}
          titleKey="banners"
          hintKey="banners"
          onDirtyChange={onDirtyChange}
        />
      )}
    </div>
  );
}
