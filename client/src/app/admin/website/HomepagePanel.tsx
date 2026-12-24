import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Megaphone, Sparkles } from 'lucide-react';
import { Badge } from '../../../components/ui/badge';
import { ContentRecordEditor } from '../../../components/admin/content/ContentRecordEditor';
import { SINGLETON_CONTENT_KEYS } from '../../../lib/contentRules';
import { can, type Capability } from '../../../lib/permissions';
import { useAuthStore } from '../../../store/authStore';
import { useContentList, useContentRecord } from '../../../hooks/useContent';
import { cn } from '../../../lib/utils';
import type { ContentKind, ContentStatus, HomeBlock, HomeContent } from '../../../services/types';

/**
 * Phase 05 §2 — homepage management that mirrors the real storefront.
 *
 * The order list below is derived from the same records the storefront renders:
 * the announcement bar, the campaign carousel, the daily offer and the ordered
 * blocks of the `home` record. A row never edits a section in place; it points
 * at the single authoritative editor for it (the sliders tab for hero and
 * banners, the Marketing workspace for the daily offer), so no editor exists
 * twice. Only the four homepage surfaces this tab actually owns are edited
 * here: the block list, the announcement bar, the benefits record and the CTA
 * record.
 */

type HomeSection = 'blocks' | 'announcement' | 'benefits' | 'cta';

const SECTION_ORDER: HomeSection[] = ['blocks', 'announcement', 'benefits', 'cta'];

const SECTION_EDITORS: Record<
  HomeSection,
  {
    kind: ContentKind;
    recordKey: string;
    titleKey: string;
    hintKey: string;
    capability: Capability;
  }
> = {
  blocks: {
    kind: 'home',
    recordKey: SINGLETON_CONTENT_KEYS.home,
    titleKey: 'home',
    hintKey: 'home',
    capability: 'content.homeBuilder',
  },
  announcement: {
    kind: 'announcement',
    recordKey: SINGLETON_CONTENT_KEYS.announcement,
    titleKey: 'announcement',
    hintKey: 'announcement',
    capability: 'content.announcement',
  },
  benefits: {
    kind: 'benefits',
    recordKey: SINGLETON_CONTENT_KEYS.benefits,
    titleKey: 'benefits',
    hintKey: 'benefits',
    capability: 'content.benefits',
  },
  cta: {
    kind: 'cta',
    recordKey: SINGLETON_CONTENT_KEYS.cta,
    titleKey: 'cta',
    hintKey: 'cta',
    capability: 'content.cta',
  },
};

type PlacementRow = {
  id: string;
  label: string;
  detail?: string;
  to: string;
  status: ContentStatus | 'disabled' | 'unknown';
};

function statusVariant(status: PlacementRow['status']) {
  if (status === 'published') return 'success' as const;
  if (status === 'scheduled') return 'warning' as const;
  if (status === 'disabled') return 'destructive' as const;
  return 'secondary' as const;
}

/** Where the authoritative editor for one home block lives. */
function blockTarget(block: HomeBlock): string {
  if (block.kind === 'bannerStrip') {
    return '/admin/website?tab=sliders&view=banners&placement=home';
  }
  if (block.kind === 'faqTeaser') return '/admin/website?tab=faq';
  if (block.kind === 'benefits') return '/admin/website?tab=home&section=benefits';
  if (block.kind === 'darkCta') return '/admin/website?tab=home&section=cta';
  return '/admin/website?tab=home&section=blocks';
}

function blockDetail(
  block: HomeBlock,
  tr: { t: (key: string, options: Record<string, unknown>) => string },
): string | undefined {
  switch (block.kind) {
    case 'productRail':
      return tr.t(`admin.cms.rail.${block.source}`, {});
    case 'categoryTiles':
      return block.categoryIds === undefined
        ? tr.t('admin.cms.home.autoCategories', {})
        : tr.t('admin.cms.home.count', { count: block.categoryIds.length });
    case 'bannerStrip':
      return block.useAllBanners
        ? tr.t('admin.cms.home.allBanners', {})
        : tr.t('admin.cms.home.count', { count: block.bannerIds.length });
    case 'faqTeaser':
      return tr.t('admin.cms.home.count', { count: block.count ?? 5 });
    default:
      return undefined;
  }
}

export function HomepagePanel({
  onDirtyChange,
}: {
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const role = useAuthStore((s) => s.role);

  const listQuery = useContentList();
  const homeQuery = useContentRecord(SINGLETON_CONTENT_KEYS.home);

  const sections = SECTION_ORDER.filter(
    (value) => value !== 'blocks' || can(role, 'content.homeBuilder'),
  ).filter((value) => can(role, SECTION_EDITORS[value].capability));

  const requested = (searchParams.get('section') ?? 'blocks') as HomeSection;
  const activeSection = sections.includes(requested) ? requested : (sections[0] ?? 'blocks');

  const setSection = (next: HomeSection) => {
    setSearchParams(
      (previous) => {
        const params = new URLSearchParams(previous);
        params.set('tab', 'home');
        params.set('section', next);
        return params;
      },
      { replace: true },
    );
  };

  const rows = useMemo<PlacementRow[]>(() => {
    const entries = listQuery.data ?? [];
    const statusOf = (key: string): ContentStatus | 'unknown' =>
      entries.find((entry) => entry.key === key)?.status ?? 'unknown';

    const list: PlacementRow[] = [];
    if (can(role, 'content.announcement')) {
      list.push({
        id: 'announcement',
        label: t('admin.cms.kinds.announcement'),
        detail: t('admin.cms.hints.announcement'),
        to: '/admin/website?tab=home&section=announcement',
        status: statusOf(SINGLETON_CONTENT_KEYS.announcement),
      });
    }
    if (can(role, 'content.merchandising')) {
      list.push({
        id: 'hero',
        label: t('admin.cms.hero.slides'),
        detail: t('admin.cms.hints.slider'),
        to: '/admin/website?tab=sliders&view=hero',
        status: statusOf(SINGLETON_CONTENT_KEYS.heroSlides),
      });
    }
    list.push({
      id: 'daily-offer',
      label: t('admin.cms.kinds.dailyOffer'),
      detail: t('admin.website.dailyOfferNote'),
      to: '/admin/marketing?view=daily-offer',
      status: statusOf(SINGLETON_CONTENT_KEYS.dailyOffer),
    });

    const blocks = [...((homeQuery.data?.data as HomeContent | undefined)?.blocks ?? [])]
      .filter((block) => block.kind !== 'hero')
      .sort((a, b) => a.order - b.order);
    const homeStatus = statusOf(SINGLETON_CONTENT_KEYS.home);
    for (const block of blocks) {
      list.push({
        id: block.id,
        label: t(`admin.cms.block.${block.kind}`),
        detail: blockDetail(block, { t }),
        to: blockTarget(block),
        status: block.enabled ? homeStatus : 'disabled',
      });
    }
    return list;
  }, [homeQuery.data, listQuery.data, role, t]);

  const editor = SECTION_EDITORS[activeSection];

  return (
    <div className="min-w-0 space-y-5">
      <section
        aria-label={t('admin.website.layout.title')}
        className="rounded-card border border-border-subtle bg-surface p-4 sm:p-5"
      >
        <h2 className="font-heading text-h4 font-bold tracking-[-0.01em] text-ink">
          {t('admin.website.layout.title')}
        </h2>
        <p className="mt-1 text-caption text-ink-muted">
          {t('admin.website.layout.hint')}
        </p>
        {rows.length === 0 ? (
          <p className="mt-3 text-small text-ink-muted">{t('admin.cms.empty')}</p>
        ) : (
          <ol className="mt-3 divide-y divide-border-subtle">
            {rows.map((row, index) => (
              <li key={row.id}>
                <Link
                  to={row.to}
                  className="group flex min-h-11 items-center justify-between gap-3 rounded-control px-2 py-3 transition-colors duration-(--motion-button) hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 motion-reduce:transition-none"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border-subtle text-micro font-semibold tabular-nums text-ink-muted">
                      {index + 1}
                    </span>
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="break-words text-small font-semibold text-ink">
                          {row.label}
                        </span>
                        <Badge variant={statusVariant(row.status)} className="text-micro">
                          {row.status === 'disabled'
                            ? t('admin.website.statusDisabled')
                            : row.status === 'unknown'
                              ? t('customerSpace.dataUnavailable')
                              : t(`admin.cms.status.${row.status}`)}
                        </Badge>
                      </span>
                      {row.detail && (
                        <span className="mt-0.5 block break-words text-caption text-ink-muted">
                          {row.detail}
                        </span>
                      )}
                    </span>
                  </span>
                  <ChevronRight
                    className="size-4 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ol>
        )}
        <p className="mt-3 flex items-start gap-2 text-caption text-ink-muted">
          <Sparkles className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {t('admin.website.layout.salesNote')}
        </p>
      </section>

      {sections.length > 1 && (
        <nav
          aria-label={t('admin.website.sectionsNav')}
          className="flex flex-wrap items-center gap-2"
        >
          {sections.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setSection(value)}
              aria-current={value === activeSection ? 'true' : undefined}
              className={cn(
                'inline-flex min-h-11 items-center gap-1.5 rounded-control border px-3 text-small font-semibold transition-colors duration-(--motion-button) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 motion-reduce:transition-none',
                value === activeSection
                  ? 'border-lime-700 bg-lime-50 text-lime-800'
                  : 'border-border-subtle bg-surface text-ink hover:bg-surface-muted',
              )}
            >
              {value === 'announcement' && (
                <Megaphone className="size-4" aria-hidden="true" />
              )}
              {t(`admin.cms.kinds.${SECTION_EDITORS[value].titleKey}`)}
            </button>
          ))}
        </nav>
      )}

      <ContentRecordEditor
        kind={editor.kind}
        recordKey={editor.recordKey}
        titleKey={editor.titleKey}
        hintKey={editor.hintKey}
        onDirtyChange={onDirtyChange}
      />
    </div>
  );
}
