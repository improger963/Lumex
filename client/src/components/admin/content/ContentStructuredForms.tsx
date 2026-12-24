import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { MediaPickerField } from './MediaPickerField';
import { Button } from '../../ui/button';
import { useCategories } from '../../../hooks/useCategories';
import { useBanners, useHomeContent } from '../../../hooks/useContent';
import { Input } from '../../ui/input';
import { AlertTriangle } from 'lucide-react';
import { AddRowButton, ItemShell, LocalizedField, NumberField, Section, TextField, ToggleField } from './contentFields';
import { DailyOfferEditor } from './DailyOfferEditor';
import { HeroSlidesEditor } from './HeroSlidesEditor';
import { ProductPickerField } from './ProductPickerField';
import { Label } from '../../ui/label';
import { Textarea } from '../../ui/textarea';
import { plainTextToRichText, richTextToPlainText } from '../../../lib/richText';
import { cn } from '../../../lib/utils';
import type {
  Banner,
  BannerPlacement,
  BannersContent,
  BenefitItem,
  BenefitsContent,
  BenefitsBlock,
  ContentDataByKind,
  ContentKind,
  DailyOfferContent,
  FaqCategory,
  FaqContent,
  FaqItem,
  FooterColumn,
  HeroSlidesContent,
  HomeBlock,
  HomeContent,
  LocalizedRichText,
  LocalizedString,
  NavLink,
  NavigationContent,
  PageContent,
} from '../../../services/types';

const L = (): LocalizedString => ({ hy: '', ru: '' });

function toLocalDateTime(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function uid(prefix: string): string {
  const rnd =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rnd}`;
}

function moveItem<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function RichTextLocalizedField({
  idPrefix,
  label,
  value,
  onChange,
}: {
  idPrefix: string;
  label: string;
  value: LocalizedRichText;
  onChange: (next: LocalizedRichText) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {(['hy', 'ru'] as const).map((lang) => (
        <div key={lang} className="space-y-2">
          <Label htmlFor={`${idPrefix}-${lang}`} className="text-small font-medium text-ink">
            {label} · {lang.toUpperCase()}
          </Label>
          <Textarea
            id={`${idPrefix}-${lang}`}
            rows={6}
            value={richTextToPlainText(value[lang])}
            onChange={(e) =>
              onChange({ ...value, [lang]: plainTextToRichText(e.target.value) })
            }
          />
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------- NAVIGATION

function NavLinkList({
  idPrefix,
  items,
  onChange,
}: {
  idPrefix: string;
  items: NavLink[];
  onChange: (next: NavLink[]) => void;
}) {
  const { t } = useTranslation();
  const update = (index: number, patch: Partial<NavLink>) =>
    onChange(items.map((link, i) => (i === index ? { ...link, ...patch } : link)));
  return (
    <div className="space-y-3">
      {items.map((link, index) => (
        <ItemShell
          key={link.id}
          index={index}
          count={items.length}
          title={link.label.hy || link.url || t('admin.cms.field.link')}
          onMove={(from, to) => onChange(moveItem(items, from, to))}
          onRemove={(i) => onChange(items.filter((_, idx) => idx !== i))}
        >
          <LocalizedField idPrefix={`${idPrefix}-label-${index}`} label={t('admin.cms.field.label')} value={link.label} onChange={(label) => update(index, { label })} />
          <TextField id={`${idPrefix}-url-${index}`} label={t('admin.cms.field.url')} value={link.url} onChange={(url) => update(index, { url })} mono />
          <ToggleField id={`${idPrefix}-en-${index}`} label={t('admin.cms.field.enabled')} checked={link.enabled} onChange={(enabled) => update(index, { enabled })} />
        </ItemShell>
      ))}
      <AddRowButton
        label={t('admin.cms.addRow')}
        onClick={() =>
          onChange([...items, { id: uid('nav'), label: L(), url: '/', enabled: true }])
        }
      />
    </div>
  );
}

function NavigationEditor({ value, onChange }: { value: NavigationContent; onChange: (n: NavigationContent) => void }) {
  const { t } = useTranslation();
  const v = value;
  const set = (patch: Partial<NavigationContent>) => onChange({ ...v, ...patch });
  return (
    <div className="space-y-5">
      <Section title={t('admin.cms.nav.header')}>
        <NavLinkList idPrefix="nav-header" items={v.header} onChange={(header) => set({ header })} />
      </Section>
      <Section title={t('admin.cms.nav.mega')}>
        <NavLinkList idPrefix="nav-mega" items={v.megaMenuFeatured} onChange={(megaMenuFeatured) => set({ megaMenuFeatured })} />
      </Section>
      <Section title={t('admin.cms.nav.footer')}>
        {v.footerColumns.map((col, index) => {
          const updateCol = (patch: Partial<FooterColumn>) =>
            set({ footerColumns: v.footerColumns.map((c, i) => (i === index ? { ...c, ...patch } : c)) });
          return (
            <ItemShell
              key={col.id}
              index={index}
              count={v.footerColumns.length}
              title={col.title.hy || t('admin.cms.nav.footerColumn')}
              onMove={(from, to) => set({ footerColumns: moveItem(v.footerColumns, from, to) })}
              onRemove={(i) => set({ footerColumns: v.footerColumns.filter((_, idx) => idx !== i) })}
            >
              <LocalizedField idPrefix={`footer-title-${index}`} label={t('admin.cms.field.title')} value={col.title} onChange={(title) => updateCol({ title })} />
              <NavLinkList idPrefix={`footer-links-${index}`} items={col.links} onChange={(links) => updateCol({ links })} />
            </ItemShell>
          );
        })}
        <AddRowButton
          label={t('admin.cms.nav.addColumn')}
          onClick={() => set({ footerColumns: [...v.footerColumns, { id: uid('col'), title: L(), links: [] }] })}
        />
      </Section>
      <Section title={t('admin.cms.nav.bottom')}>
        <NavLinkList idPrefix="nav-bottom" items={v.bottomNav} onChange={(bottomNav) => set({ bottomNav })} />
      </Section>
    </div>
  );
}

// ------------------------------------------------------------------- HOME

export function HomeBlockFields({ block, update }: { block: HomeBlock; update: (next: HomeBlock) => void }) {
  const { t } = useTranslation();
  switch (block.kind) {
    case 'hero':
      return (
        <>
          <MediaPickerField id={`hero-image-${block.id}`} label={t('admin.cms.field.image')} value={block.imageMediaId} onChange={(imageMediaId) => update({ ...block, imageMediaId: imageMediaId ?? '' })} />
          <ToggleField id={`hero-bundled-${block.id}`} label={t('admin.cms.hero.bundledImage')} checked={block.bundledImageEnabled ?? true} onChange={(bundledImageEnabled) => update({ ...block, bundledImageEnabled })} />
          <LocalizedField idPrefix={`hero-eyebrow-${block.id}`} label={t('admin.cms.field.eyebrow')} value={block.eyebrow ?? L()} onChange={(eyebrow) => update({ ...block, eyebrow })} />
          <LocalizedField idPrefix={`hero-headline-${block.id}`} label={t('admin.cms.field.headline')} value={block.headline} onChange={(headline) => update({ ...block, headline })} />
          <LocalizedField idPrefix={`hero-subtext-${block.id}`} label={t('admin.cms.field.subtext')} value={block.subtext} onChange={(subtext) => update({ ...block, subtext })} multiline />
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <LocalizedField idPrefix={`hero-cta-${block.id}`} label={t('admin.cms.field.buttonLabel')} value={block.primaryCta.label} onChange={(label) => update({ ...block, primaryCta: { ...block.primaryCta, label } })} />
            <TextField id={`hero-ctaurl-${block.id}`} label={t('admin.cms.field.buttonUrl')} value={block.primaryCta.url} onChange={(url) => update({ ...block, primaryCta: { ...block.primaryCta, url } })} mono />
          </div>
          <LocalizedField idPrefix={`hero-secondary-${block.id}`} label={t('admin.cms.hero.secondaryCta')} value={block.secondaryCta?.label ?? L()} onChange={(label) => update({ ...block, secondaryCta: { url: block.secondaryCta?.url ?? '', label } })} />
          <TextField id={`hero-secondary-url-${block.id}`} label={t('admin.cms.field.buttonUrl')} value={block.secondaryCta?.url ?? ''} onChange={(url) => update({ ...block, secondaryCta: { label: block.secondaryCta?.label ?? L(), url } })} mono />
        </>
      );
    case 'productRail':
      return (
        <>
          <LocalizedField idPrefix={`rail-title-${block.id}`} label={t('admin.cms.field.title')} value={block.title} onChange={(title) => update({ ...block, title })} />
          <div className="space-y-2">
            <label htmlFor={`rail-src-${block.id}`} className="text-small font-medium text-ink">
              {t('admin.cms.field.source')}
            </label>
            <select
              id={`rail-src-${block.id}`}
              value={block.source}
              onChange={(e) => update({ ...block, source: e.target.value as typeof block.source })}
              className="h-11 w-full rounded-control border border-border-strong bg-surface px-3 text-small text-ink sm:h-10"
            >
              <option value="new">{t('admin.cms.rail.new')}</option>
              <option value="popular">{t('admin.cms.rail.popular')}</option>
              <option value="discounted">{t('admin.cms.rail.discounted')}</option>
              <option value="manual">{t('admin.cms.rail.manual')}</option>
            </select>
          </div>
          {/* Popular rails are planned from verified sales; only a manual rail
              lets the operator pick products, so no selection is offered here
              for a source the storefront computes on its own. */}
          {block.source === 'manual' && (
            <ProductPickerField
              id={`rail-products-${block.id}`}
              multiple
              label={t('admin.cms.rail.products')}
              value={block.productIds?.[0]}
              values={block.productIds ?? []}
              onChange={(_id, ids) => update({ ...block, productIds: ids })}
              hint={t('admin.cms.rail.productsHint')}
            />
          )}
        </>
      );
    case 'categoryTiles':
      return <CategoryTilesFields block={block} update={update} />;
    case 'brandsRow':
    case 'testimonials':
      return (
        <LocalizedField idPrefix={`blk-title-${block.id}`} label={t('admin.cms.field.title')} value={block.title ?? L()} onChange={(title) => update({ ...block, title })} />
      );
    case 'benefits':
    case 'darkCta':
      return <div className="space-y-2">
        <p className="text-caption text-ink-muted">{t('admin.cms.home.contentManagedHere')}</p>
        <Link to={`/admin/website?tab=home&section=${block.kind === 'benefits' ? 'benefits' : 'cta'}`} className="inline-flex min-h-11 items-center text-lime-700 underline">{t(`admin.cms.kinds.${block.kind === 'benefits' ? 'benefits' : 'cta'}`)}</Link>
      </div>;
    case 'newsletter':
    case 'callback':
      return (
        <>
          <LocalizedField idPrefix={`nl-title-${block.id}`} label={t('admin.cms.field.title')} value={block.title} onChange={(title) => update({ ...block, title })} />
          <LocalizedField idPrefix={`nl-text-${block.id}`} label={t('admin.cms.field.text')} value={block.text} onChange={(text) => update({ ...block, text })} multiline />
        </>
      );
    case 'faqTeaser':
      return (
        <>
          <LocalizedField idPrefix={`fq-title-${block.id}`} label={t('admin.cms.field.title')} value={block.title ?? L()} onChange={(title) => update({ ...block, title })} />
          <NumberField id={`fq-count-${block.id}`} label={t('admin.cms.home.count')} value={block.count ?? 5} onChange={(count) => update({ ...block, count })} min={1} max={20} />
        </>
      );
    case 'bannerStrip':
      return <BannerStripFields block={block} update={update} />;
    case 'richText':
      return <p className="text-caption text-ink-muted">{t('admin.cms.home.richHint')}</p>;
    default:
      return null;
  }
}

function CategoryTilesFields({ block, update }: { block: Extract<HomeBlock, { kind: 'categoryTiles' }>; update: (next: HomeBlock) => void }) {
  const { t } = useTranslation();
  const categories = useCategories();
  return <div className="space-y-3">
    <LocalizedField idPrefix={`blk-title-${block.id}`} label={t('admin.cms.field.title')} value={block.title ?? L()} onChange={(title) => update({ ...block, title })} />
    <ToggleField id={`categories-auto-${block.id}`} label={t('admin.cms.home.autoCategories')} checked={block.categoryIds === undefined} onChange={(automatic) => update({ ...block, categoryIds: automatic ? undefined : [] })} />
    {block.categoryIds !== undefined && (categories.data ?? []).map((category) => <ToggleField key={category.id} id={`category-${block.id}-${category.id}`} label={category.name.hy || category.name.ru} checked={block.categoryIds!.includes(category.id)} onChange={(selected) => update({ ...block, categoryIds: selected ? [...block.categoryIds!, category.id] : block.categoryIds!.filter((id) => id !== category.id) })} />)}
  </div>;
}

function BannerStripFields({ block, update }: { block: Extract<HomeBlock, { kind: 'bannerStrip' }>; update: (next: HomeBlock) => void }) {
  const { t } = useTranslation();
  const { banners } = useBanners('home');
  return <div className="space-y-3">
    <p className="text-caption text-ink-muted">{t('admin.cms.home.bannerHint')}</p>
    <Link to="/admin/website?tab=sliders&view=banners&placement=home" className="inline-flex min-h-11 items-center text-lime-700 underline">{t('admin.cms.kinds.banners')}</Link>
    <ToggleField id={`banners-all-${block.id}`} label={t('admin.cms.home.allBanners')} checked={block.useAllBanners ?? false} onChange={(useAllBanners) => update({ ...block, useAllBanners })} />
    {!block.useAllBanners && banners.map((banner) => <ToggleField key={banner.id} id={`banner-${block.id}-${banner.id}`} label={banner.title.hy.trim() || banner.title.ru.trim() || t('admin.cms.kinds.banners')} checked={block.bannerIds.includes(banner.id)} onChange={(selected) => update({ ...block, bannerIds: selected ? [...block.bannerIds, banner.id] : block.bannerIds.filter((id) => id !== banner.id) })} />)}
    <p className="text-caption text-ink-muted">{t('admin.cms.home.emptySelection')}</p>
  </div>;
}

function HomeEditor({ value, onChange }: { value: HomeContent; onChange: (n: HomeContent) => void }) {
  const { t } = useTranslation();
  const blocks = [...value.blocks].sort((a, b) => a.order - b.order);
  const setBlocks = (next: HomeBlock[]) => onChange({ ...value, blocks: next.map((block, order) => ({ ...block, order })) });
  const sections = blocks.filter((block) => block.kind !== 'hero');
  return (
    <Section title={t('admin.cms.home.blocks')} description={t('admin.cms.home.blocksHint')}>
      <Link to="/admin/website?tab=sliders&view=hero" className="inline-flex min-h-11 items-center text-lime-700 underline">{t('admin.cms.hero.managedHere')}</Link>
      {sections.map((block, index) => {
        const update = (next: HomeBlock) =>
          setBlocks(blocks.map((b) => (b.id === block.id ? next : b)));
        return (
          <ItemShell
            key={block.id}
            index={index}
            count={sections.length}
            title={t(`admin.cms.block.${block.kind}`)}
            onMove={(from, to) => {
              const moved = moveItem(sections, from, to);
              let i = 0;
              setBlocks(blocks.map((b) => b.kind === 'hero' ? b : moved[i++]));
            }}
            onRemove={() => setBlocks(blocks.filter((b) => b.id !== block.id))}
          >
            <ToggleField id={`blk-en-${block.id}`} label={t('admin.cms.field.enabled')} checked={block.enabled} onChange={(enabled) => update({ ...block, enabled })} />
            <HomeBlockFields block={block} update={update} />
          </ItemShell>
        );
      })}
    </Section>
  );
}

// ---------------------------------------------------------------- BANNERS

/** Placements the storefront actually renders, in the order the editor groups them. */
const PLACEMENT_ORDER: BannerPlacement[] = ['home', 'catalog', 'category', 'cart', 'checkout'];

function BannersEditor({ value, onChange }: { value: BannersContent; onChange: (n: BannersContent) => void }) {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const categories = useCategories();
  const items = value.items;
  const set = (next: Banner[]) => onChange({ items: next });
  const update = (index: number, patch: Partial<Banner>) =>
    set(items.map((b, i) => (i === index ? { ...b, ...patch } : b)));

  // Phase 05 §3 — one banner list organized by placement. The active placement
  // comes from the URL so the sliders tab can deep-link a placement.
  const requested = searchParams.get('placement');
  const placement = PLACEMENT_ORDER.includes(requested as BannerPlacement)
    ? (requested as BannerPlacement)
    : undefined;

  const setPlacement = (next: BannerPlacement | undefined) => {
    setSearchParams((previous) => {
      const params = new URLSearchParams(previous);
      if (next) params.set('placement', next);
      else params.delete('placement');
      return params;
    }, { replace: true });
  };

  type BannerRow = { banner: Banner; index: number };

  /** One placement group, ordered the way the storefront renders it (priority desc). */
  const groupOf = (target: BannerPlacement): BannerRow[] =>
    items
      .map((banner, index) => ({ banner, index }))
      .filter(({ banner }) => banner.placement === target)
      .sort((a, b) => (b.banner.priority ?? 0) - (a.banner.priority ?? 0) || a.index - b.index);

  /**
   * Moving a banner changes its priority, which is what the projection sorts on.
   * Ties are made explicit so the move is always visible to the operator.
   */
  const reorder = (rows: BannerRow[], pos: number, dir: -1 | 1) => {
    const target = pos + dir;
    if (target < 0 || target >= rows.length) return;
    const a = rows[pos].banner;
    const b = rows[target].banner;
    if (a.priority !== b.priority) {
      set(items.map((item) => (item.id === a.id
        ? { ...item, priority: b.priority }
        : item.id === b.id
          ? { ...item, priority: a.priority }
          : item)));
      return;
    }
    const ordered = [...rows];
    const [moved] = ordered.splice(pos, 1);
    ordered.splice(target, 0, moved);
    const ranks = new Map(ordered.map((row, i) => [row.banner.id, ordered.length - i]));
    set(items.map((item) => (ranks.has(item.id) ? { ...item, priority: ranks.get(item.id) ?? item.priority } : item)));
  };

  const groups = (placement ? [placement] : PLACEMENT_ORDER)
    .map((target) => ({ placement: target, rows: groupOf(target) }))
    .filter((group) => group.rows.length > 0 || group.placement === placement);

  return (
    <div className="min-w-0 space-y-4">
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label={t('admin.cms.field.placement')}
      >
        <button
          type="button"
          onClick={() => setPlacement(undefined)}
          aria-current={!placement ? 'true' : undefined}
          className={cn(
            'inline-flex min-h-11 items-center gap-1.5 rounded-control border px-3 text-caption font-semibold transition-colors duration-(--motion-button) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 motion-reduce:transition-none',
            !placement
              ? 'border-lime-700 bg-lime-50 text-lime-800'
              : 'border-border-subtle bg-surface text-ink hover:bg-surface-muted',
          )}
        >
          {t('admin.website.all')}
          <span className="tabular-nums text-ink-muted">{items.length}</span>
        </button>
        {PLACEMENT_ORDER.map((target) => (
          <button
            key={target}
            type="button"
            onClick={() => setPlacement(target)}
            aria-current={placement === target ? 'true' : undefined}
            className={cn(
              'inline-flex min-h-11 items-center gap-1.5 rounded-control border px-3 text-caption font-semibold transition-colors duration-(--motion-button) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 motion-reduce:transition-none',
              placement === target
                ? 'border-lime-700 bg-lime-50 text-lime-800'
                : 'border-border-subtle bg-surface text-ink hover:bg-surface-muted',
            )}
          >
            {t(`admin.cms.placement.${target}`)}
            <span className="tabular-nums text-ink-muted">
              {items.filter((banner) => banner.placement === target).length}
            </span>
          </button>
        ))}
      </div>

      <Section
        title={placement ? t(`admin.cms.placement.${placement}`) : t('admin.cms.kinds.banners')}
        description={placement ? t(`admin.cms.bannerHints.${placement}`) : undefined}
        actions={
          <AddRowButton
            label={t('admin.cms.addRow')}
            onClick={() =>
              set([
                ...items,
                { id: uid('banner'), title: L(), placement: placement ?? 'home', priority: 0, enabled: true },
              ])
            }
          />
        }
      >
        {items.length === 0 ? (
          <p className="text-caption text-ink-muted">{t('admin.cms.empty')}</p>
        ) : (
          groups.map((group) => (
            <div key={group.placement} className="space-y-3">
              {!placement && (
                <h3 className="font-heading text-small font-bold uppercase tracking-wider text-ink-muted">
                  {t(`admin.cms.placement.${group.placement}`)}
                  <span className="ms-2 font-mono text-micro normal-case text-ink-subtle">
                    {group.rows.length}
                  </span>
                </h3>
              )}
              {group.rows.length === 0 ? (
                <p className="text-caption text-ink-muted">{t('admin.cms.empty')}</p>
              ) : (
                group.rows.map(({ banner, index }, pos) => {
          const copy = [
            banner.title.hy,
            banner.title.ru,
            banner.text?.hy ?? '',
            banner.text?.ru ?? '',
          ].join(' ');
          // Discount percentages must come from the pricing engine; manual copy
          // is surfaced as a warning instead of silently drifting out of date.
          const manualPercent = /\d\s*%/.test(copy);
          return (
          <ItemShell
            key={banner.id}
            index={pos}
            count={group.rows.length}
            title={banner.title.hy.trim() || banner.title.ru.trim() || t('admin.cms.kinds.banners')}
            onMove={(from, to) => reorder(group.rows, from, to > from ? 1 : -1)}
            onRemove={() => set(items.filter((item) => item.id !== banner.id))}
          >
            <LocalizedField idPrefix={`bn-title-${index}`} label={t('admin.cms.field.title')} value={banner.title} onChange={(title) => update(index, { title })} />
            <LocalizedField idPrefix={`bn-text-${index}`} label={t('admin.cms.field.text')} value={banner.text ?? L()} onChange={(text) => update(index, { text })} multiline rows={2} />
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="space-y-2">
                <label htmlFor={`bn-place-${index}`} className="text-small font-medium text-ink">
                  {t('admin.cms.field.placement')}
                </label>
                <select
                  id={`bn-place-${index}`}
                  value={banner.placement}
                  onChange={(e) => update(index, { placement: e.target.value as Banner['placement'] })}
                  className="h-11 w-full rounded-control border border-border-strong bg-surface px-3 text-small text-ink sm:h-10"
                >
                  {(['home', 'catalog', 'category', 'cart', 'checkout'] as const).map((p) => (
                    <option key={p} value={p}>
                      {t(`admin.cms.placement.${p}`)}
                    </option>
                  ))}
                </select>
              </div>
              <NumberField id={`bn-prio-${index}`} label={t('admin.cms.field.priority')} value={banner.priority} onChange={(priority) => update(index, { priority })} />
              <TextField id={`bn-link-${index}`} label={t('admin.cms.field.link')} value={banner.link ?? ''} onChange={(link) => update(index, { link })} mono />
            </div>
            <p className="text-caption text-ink-muted">{t(`admin.cms.bannerHints.${banner.placement}`)}</p>
            <Link to={banner.placement === 'home' ? '/' : banner.placement === 'category' ? (categories.data?.[0] ? `/category/${categories.data[0].slug}` : '/catalog') : `/${banner.placement}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-lime-700 underline">{t('admin.cms.viewStore')}</Link>
            <MediaPickerField id={`bn-img-${index}`} label={t('admin.cms.field.image')} value={banner.imageMediaId} onChange={(imageMediaId) => update(index, { imageMediaId: imageMediaId ?? '' })} />
            <div className="grid gap-3 md:grid-cols-2">
              {(['startsAt', 'endsAt'] as const).map((field) => (
                <div key={field} className="space-y-2">
                  <label htmlFor={`bn-${field}-${index}`} className="text-small">{t(`admin.cms.field.${field}`)}</label>
                  <Input id={`bn-${field}-${index}`} type="datetime-local" value={toLocalDateTime(banner[field])} onChange={(event) => update(index, { [field]: event.target.value ? new Date(event.target.value).toISOString() : '' })} />
                </div>
              ))}
            </div>
            <ProductPickerField
              id={`bn-promo-${index}`}
              label={t('admin.cms.banner.promotionLink')}
              value={banner.promotionProductId}
              onChange={(promotionProductId) =>
                update(index, { promotionProductId: promotionProductId || undefined })
              }
              hint={t('admin.cms.banner.promotionHint')}
            />
            {manualPercent && (
              <p
                role="status"
                className="flex items-start gap-2 rounded-control bg-status-warning-soft p-2.5 text-caption text-lumex-warning-text"
              >
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {banner.promotionProductId
                    ? t('admin.cms.banner.promoCopyConflict')
                    : t('admin.cms.banner.promoCopyHint')}
                </span>
              </p>
            )}
            <ToggleField id={`bn-en-${index}`} label={t('admin.cms.field.enabled')} checked={banner.enabled} onChange={(enabled) => update(index, { enabled })} />
          </ItemShell>
          );
                })
              )}
            </div>
          ))
        )}
      </Section>
    </div>
  );
}

// --------------------------------------------------------------- BENEFITS

function BenefitsEditor({ value, onChange }: { value: BenefitsContent; onChange: (n: BenefitsContent) => void }) {
  const { t } = useTranslation();
  const items = value.items;
  const { home } = useHomeContent();
  const legacyBlocks = (home?.blocks ?? []).filter((block): block is BenefitsBlock => block.kind === 'benefits' && (block.title !== undefined || block.items !== undefined));
  const needsChoice = value.contentSource !== 'standalone' && legacyBlocks.length > 0;
  const set = (patch: Partial<BenefitsContent>) => onChange({ ...value, ...patch, contentSource: 'standalone' });
  const update = (index: number, patch: Partial<BenefitItem>) =>
    set({ items: items.map((b, i) => (i === index ? { ...b, ...patch } : b)) });
  return (
    <div className="space-y-5">
      {needsChoice && <div role="status" className="space-y-3 rounded-control border border-status-warning/30 p-3">
        <p className="text-small">{t('admin.cms.home.legacyConflict')}</p>
        {legacyBlocks.map((block) => <div key={block.id} className="space-y-2">
          <p className="whitespace-pre-wrap text-caption">HY: {block.title?.hy}<br />RU: {block.title?.ru}</p>
          {(block.items ?? []).map((item) => <p key={item.id} className="whitespace-pre-wrap text-caption">HY: {item.title.hy} · {item.text.hy}<br />RU: {item.title.ru} · {item.text.ru}</p>)}
          <Button type="button" variant="secondary" onClick={() => set({ contentSource: 'standalone', title: block.title ?? value.title, items: block.items ?? value.items })}>{t('admin.cms.home.adoptInline')}</Button>
        </div>)}
        <Button type="button" variant="secondary" onClick={() => set({ contentSource: 'standalone' })}>{t('admin.cms.identity.useCms')}</Button>
      </div>}
      <fieldset disabled={needsChoice} className="space-y-5">
      <Section title={t('admin.cms.kinds.benefits')}>
        <LocalizedField idPrefix="ben-title" label={t('admin.cms.field.title')} value={value.title ?? L()} onChange={(title) => set({ title })} />
      </Section>
      <Section
        title={t('admin.cms.field.items')}
        actions={
          <AddRowButton
            label={t('admin.cms.addRow')}
            onClick={() => set({ items: [...items, { id: uid('ben'), icon: 'ShieldCheck', title: L(), text: L(), enabled: true }] })}
          />
        }
      >
        {items.map((item, index) => (
          <ItemShell
            key={item.id}
            index={index}
            count={items.length}
            title={item.title.hy || t('admin.cms.field.items')}
            onMove={(from, to) => set({ items: moveItem(items, from, to) })}
            onRemove={(i) => set({ items: items.filter((_, idx) => idx !== i) })}
          >
            <TextField id={`ben-icon-${index}`} label={t('admin.cms.field.icon')} value={item.icon} onChange={(icon) => update(index, { icon })} hint="ShieldCheck, Truck, Headset, BadgeCheck, Sparkles, PackageCheck, Clock, Award" mono />
            <LocalizedField idPrefix={`ben-t-${index}`} label={t('admin.cms.field.title')} value={item.title} onChange={(title) => update(index, { title })} />
            <LocalizedField idPrefix={`ben-x-${index}`} label={t('admin.cms.field.text')} value={item.text} onChange={(text) => update(index, { text })} multiline rows={2} />
            <ToggleField id={`ben-en-${index}`} label={t('admin.cms.field.enabled')} checked={item.enabled} onChange={(enabled) => update(index, { enabled })} />
          </ItemShell>
        ))}
      </Section>
      </fieldset>
    </div>
  );
}

// -------------------------------------------------------------------- FAQ

function FaqEditor({ value, onChange }: { value: FaqContent; onChange: (n: FaqContent) => void }) {
  const { t } = useTranslation();
  const set = (patch: Partial<FaqContent>) => onChange({ ...value, ...patch });
  const updateCat = (index: number, patch: Partial<FaqCategory>) =>
    set({ categories: value.categories.map((c, i) => (i === index ? { ...c, ...patch } : c)) });
  const updateItem = (index: number, patch: Partial<FaqItem>) =>
    set({ items: value.items.map((it, i) => (i === index ? { ...it, ...patch } : it)) });
  return (
    <div className="space-y-5">
      <Section
        title={t('admin.cms.faq.categories')}
        actions={
          <AddRowButton label={t('admin.cms.addRow')} onClick={() => set({ categories: [...value.categories, { id: uid('cat'), title: L(), order: value.categories.length }] })} />
        }
      >
        {value.categories.map((cat, index) => (
          <ItemShell
            key={cat.id}
            index={index}
            count={value.categories.length}
            title={cat.title.hy || t('admin.cms.faq.categories')}
            onMove={(from, to) => set({ categories: moveItem(value.categories, from, to) })}
            onRemove={(i) => set({ categories: value.categories.filter((_, idx) => idx !== i) })}
          >
            <LocalizedField idPrefix={`cat-title-${index}`} label={t('admin.cms.field.title')} value={cat.title} onChange={(title) => updateCat(index, { title })} />
          </ItemShell>
        ))}
      </Section>
      <Section
        title={t('admin.cms.faq.items')}
        actions={
          <AddRowButton
            label={t('admin.cms.addRow')}
            onClick={() => set({ items: [...value.items, { id: uid('faq'), question: L(), answer: { hy: [], ru: [] }, order: value.items.length, enabled: true }] })}
          />
        }
      >
        {value.items.map((item, index) => (
          <ItemShell
            key={item.id}
            index={index}
            count={value.items.length}
            title={item.question.hy || t('admin.cms.faq.items')}
            onMove={(from, to) => set({ items: moveItem(value.items, from, to) })}
            onRemove={(i) => set({ items: value.items.filter((_, idx) => idx !== i) })}
          >
            <LocalizedField idPrefix={`faq-q-${index}`} label={t('admin.cms.faq.question')} value={item.question} onChange={(question) => updateItem(index, { question })} />
            <RichTextLocalizedField idPrefix={`faq-a-${index}`} label={t('admin.cms.faq.answer')} value={item.answer} onChange={(answer) => updateItem(index, { answer })} />
            <div className="space-y-2">
              <label htmlFor={`faq-cat-${index}`} className="text-small font-medium text-ink">
                {t('admin.cms.faq.category')}
              </label>
              <select
                id={`faq-cat-${index}`}
                value={item.categoryId ?? ''}
                onChange={(e) => updateItem(index, { categoryId: e.target.value || undefined })}
                className="h-11 w-full rounded-control border border-border-strong bg-surface px-3 text-small text-ink sm:h-10"
              >
                <option value="">{t('admin.cms.faq.noCategory')}</option>
                {value.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title.hy || c.id}
                  </option>
                ))}
              </select>
            </div>
            <ToggleField id={`faq-en-${index}`} label={t('admin.cms.field.enabled')} checked={item.enabled} onChange={(enabled) => updateItem(index, { enabled })} />
          </ItemShell>
        ))}
      </Section>
    </div>
  );
}

// ------------------------------------------------------------------- PAGE

function PageEditor({ value, onChange }: { value: PageContent; onChange: (n: PageContent) => void }) {
  const { t } = useTranslation();
  const set = (patch: Partial<PageContent>) => onChange({ ...value, ...patch });
  return (
    <div className="space-y-5">
      <Section title={t('admin.cms.page.content')}>
        <TextField id="page-slug" label={t('admin.cms.field.slug')} value={value.slug} onChange={(slug) => set({ slug })} mono hint={t('admin.cms.page.slugHint')} />
        <LocalizedField idPrefix="page-title" label={t('admin.cms.field.title')} value={value.title} onChange={(title) => set({ title })} />
        <RichTextLocalizedField idPrefix="page-body" label={t('admin.cms.field.body')} value={value.body} onChange={(body) => set({ body })} />
      </Section>
      <Section title={t('admin.cms.page.seo')}>
        <LocalizedField idPrefix="page-seo-title" label={t('admin.cms.field.title')} value={value.seo?.title ?? L()} onChange={(title) => set({ seo: { ...value.seo, title } })} />
        <LocalizedField idPrefix="page-seo-desc" label={t('admin.cms.field.description')} value={value.seo?.description ?? L()} onChange={(description) => set({ seo: { ...value.seo, description } })} multiline rows={2} />
      </Section>
    </div>
  );
}

export function StructuredContentForm({
  kind,
  value,
  onChange,
}: {
  kind: ContentKind;
  value: ContentDataByKind[ContentKind];
  onChange: (next: ContentDataByKind[ContentKind]) => void;
}) {
  switch (kind) {
    case 'navigation':
      return <NavigationEditor value={value as NavigationContent} onChange={onChange as (n: NavigationContent) => void} />;
    case 'home':
      return <HomeEditor value={value as HomeContent} onChange={onChange as (n: HomeContent) => void} />;
    case 'banners':
      return <BannersEditor value={value as BannersContent} onChange={onChange as (n: BannersContent) => void} />;
    case 'heroSlides':
      return <HeroSlidesEditor value={value as HeroSlidesContent} onChange={onChange as (n: HeroSlidesContent) => void} />;
    case 'dailyOffer':
      return <DailyOfferEditor value={value as DailyOfferContent} onChange={onChange as (n: DailyOfferContent) => void} />;
    case 'benefits':
      return <BenefitsEditor value={value as BenefitsContent} onChange={onChange as (n: BenefitsContent) => void} />;
    case 'faq':
      return <FaqEditor value={value as FaqContent} onChange={onChange as (n: FaqContent) => void} />;
    case 'page':
      return <PageEditor value={value as PageContent} onChange={onChange as (n: PageContent) => void} />;
    default:
      return null;
  }
}
