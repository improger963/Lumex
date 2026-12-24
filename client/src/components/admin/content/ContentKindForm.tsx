import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { MediaPickerField } from './MediaPickerField';
import { useStoreSettings } from '../../../hooks/useStoreSettings';
import { useContentList, useHomeContent, useSiteBrand, useSiteInfo } from '../../../hooks/useContent';
import { useCategories } from '../../../hooks/useCategories';
import { useBrands } from '../../../hooks/useBrands';
import { useUiStore } from '../../../store/uiStore';
import { getLocalized } from '../../../lib/utils';
import { DEFAULT_TITLE_TEMPLATE, resolveBrandTitle } from '../../../lib/brand';
import { PRODUCTION_ORIGIN } from '../../../lib/seoConfig';
import { isSeoOverridePath, STOREFRONT_SEO_PATHS } from '../../../lib/contentRules';
import { AddRowButton, ItemShell, LocalizedField, Section, TextField, ToggleField } from './contentFields';
import { StructuredContentForm } from './ContentStructuredForms';
import type {
  AnnouncementContent,
  ConsentContent,
  ContentDataByKind,
  ContentKind,
  CtaContent,
  DarkCtaBlock,
  SeoDefaultsContent,
  SiteInfoContent,
} from '../../../services/types';

const L = () => ({ hy: '', ru: '' });

type FormProps<K extends ContentKind> = {
  value: ContentDataByKind[K];
  onChange: (next: ContentDataByKind[K]) => void;
};

function SiteInfoEditor({ value, onChange }: FormProps<'siteInfo'>) {
  const { t } = useTranslation();
  const { data: settings } = useStoreSettings();
  const v = value as SiteInfoContent;
  const set = (patch: Partial<SiteInfoContent>) => onChange({ ...v, ...patch });
  return (
    <div className="space-y-5">
      <Section title={t('admin.cms.siteInfo.identity')}>
        <p className="text-small text-ink-muted">{t('admin.cms.identity.settingsHint')}</p>
        {settings && (['brandName', 'tagline'] as const).map((field) => {
          const legacy = field === 'brandName' ? settings.storeName : settings.tagline;
          const differs = JSON.stringify(v[field]) !== JSON.stringify(legacy);
          return (differs || (field === 'tagline' && v.taglineSource !== 'cms')) ? (
            <div key={field} role="status" className="space-y-2 rounded-control border border-status-warning/30 p-3">
              <p className="text-small">{t('admin.cms.identity.conflict', { field: t(`admin.cms.field.${field}`) })}</p>
              <p className="whitespace-pre-wrap text-caption">HY: {legacy.hy}<br />RU: {legacy.ru}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" onClick={() => set(field === 'brandName' ? { brandName: legacy, brandNameSource: 'cms' } : { tagline: legacy, taglineSource: 'cms' })}>{t('admin.cms.identity.adoptLegacy')}</Button>
                <Button type="button" variant="secondary" onClick={() => set(field === 'brandName' ? { brandNameSource: 'cms' } : { taglineSource: 'cms' })}>{t('admin.cms.identity.useCms')}</Button>
              </div>
            </div>
          ) : null;
        })}
        <LocalizedField
          idPrefix="site-brand"
          label={t('admin.cms.field.brandName')}
          value={v.brandName}
          onChange={(brandName) => set({ brandName, brandNameSource: 'cms' })}
          required
        />
        <LocalizedField
          idPrefix="site-legal"
          label={t('admin.cms.field.legalName')}
          value={v.legalName ?? L()}
          onChange={(legalName) => set({ legalName })}
        />
        <LocalizedField
          idPrefix="site-tagline"
          label={t('admin.cms.field.tagline')}
          value={v.tagline}
          onChange={(tagline) => set({ tagline, taglineSource: 'cms' })}
        />
        <LocalizedField
          idPrefix="site-description"
          label={t('admin.cms.field.description')}
          value={v.description}
          onChange={(description) => set({ description })}
          multiline
        />
      </Section>
      <Section title={t('admin.cms.siteInfo.legal')}>
        <TextField
          id="site-tax"
          label={t('admin.cms.field.taxId')}
          value={v.taxId ?? ''}
          onChange={(taxId) => set({ taxId })}
          hint={t('admin.cms.field.taxIdHint')}
          mono
        />
        <LocalizedField
          idPrefix="site-copyright"
          label={t('admin.cms.field.copyright')}
          value={v.copyright}
          onChange={(copyright) => set({ copyright })}
        />
      </Section>
      <Section title={t('admin.cms.siteInfo.media')}>
        <MediaPickerField id="site-logo" label={t('admin.cms.field.logo')} value={v.logoMediaId} onChange={(logoMediaId) => set({ logoMediaId: logoMediaId ?? '' })} />
        <MediaPickerField id="site-favicon" label={t('admin.cms.field.favicon')} value={v.faviconMediaId} onChange={(faviconMediaId) => set({ faviconMediaId: faviconMediaId ?? '' })} previewClassName="aspect-square" />
        <p className="text-caption text-ink-muted">{t('admin.cms.identity.ogHint')}</p>
        <Link to="/admin/website?tab=seo" className="inline-flex min-h-11 items-center text-lime-700 underline">{t('admin.cms.kinds.seo')}</Link>
      </Section>
    </div>
  );
}

function CtaEditor({ value, onChange }: FormProps<'cta'>) {
  const { t } = useTranslation();
  const v = value as CtaContent;
  const { home } = useHomeContent();
  const legacyBlocks = (home?.blocks ?? []).filter((block): block is DarkCtaBlock => block.kind === 'darkCta' && (block.title !== undefined || block.text !== undefined || block.button !== undefined));
  const needsChoice = v.contentSource !== 'standalone' && legacyBlocks.length > 0;
  const set = (patch: Partial<CtaContent>) => onChange({ ...v, ...patch, contentSource: 'standalone' });
  return (
    <Section title={t('admin.cms.kinds.cta')}>
      {needsChoice && <div role="status" className="space-y-3 rounded-control border border-status-warning/30 p-3">
        <p className="text-small">{t('admin.cms.home.legacyConflict')}</p>
        {legacyBlocks.map((block) => <div key={block.id} className="space-y-2">
          <p className="whitespace-pre-wrap text-caption">HY: {block.title?.hy} · {block.text?.hy} · {block.button?.label.hy}<br />RU: {block.title?.ru} · {block.text?.ru} · {block.button?.label.ru}<br />{block.button?.url}</p>
          <Button type="button" variant="secondary" onClick={() => set({ contentSource: 'standalone', title: block.title ?? v.title, text: block.text ?? v.text, button: block.button ?? v.button })}>{t('admin.cms.home.adoptInline')}</Button>
        </div>)}
        <Button type="button" variant="secondary" onClick={() => set({ contentSource: 'standalone' })}>{t('admin.cms.identity.useCms')}</Button>
      </div>}
      <fieldset disabled={needsChoice} className="space-y-3">
      <ToggleField id="cta-enabled" label={t('admin.cms.field.enabled')} checked={v.enabled} onChange={(enabled) => set({ enabled })} />
      <LocalizedField idPrefix="cta-title" label={t('admin.cms.field.title')} value={v.title} onChange={(title) => set({ title })} />
      <LocalizedField idPrefix="cta-text" label={t('admin.cms.field.text')} value={v.text} onChange={(text) => set({ text })} multiline />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <LocalizedField idPrefix="cta-btn" label={t('admin.cms.field.buttonLabel')} value={v.button.label} onChange={(label) => set({ button: { ...v.button, label } })} />
        <TextField id="cta-url" label={t('admin.cms.field.buttonUrl')} value={v.button.url} onChange={(url) => set({ button: { ...v.button, url } })} mono />
      </div>
      </fieldset>
    </Section>
  );
}

function AnnouncementEditor({ value, onChange }: FormProps<'announcement'>) {
  const { t } = useTranslation();
  const v = value as AnnouncementContent;
  const set = (patch: Partial<AnnouncementContent>) => onChange({ ...v, ...patch });
  return (
    <Section title={t('admin.cms.kinds.announcement')}>
      <ToggleField id="ann-enabled" label={t('admin.cms.field.enabled')} checked={v.enabled} onChange={(enabled) => set({ enabled })} />
      <LocalizedField idPrefix="ann-text" label={t('admin.cms.field.text')} value={v.text} onChange={(text) => set({ text })} multiline rows={2} />
      <TextField id="ann-link" label={t('admin.cms.field.link')} value={v.link ?? ''} onChange={(link) => set({ link })} mono hint={t('admin.cms.field.linkHint')} />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="space-y-2">
          <label htmlFor="ann-tone" className="text-small font-medium text-ink">
            {t('admin.cms.field.tone')}
          </label>
          <select
            id="ann-tone"
            value={v.tone ?? 'info'}
            onChange={(e) => set({ tone: e.target.value as AnnouncementContent['tone'] })}
            className="h-11 w-full rounded-control border border-border-strong bg-surface px-3 text-small text-ink sm:h-10"
          >
            <option value="info">{t('admin.cms.tone.info')}</option>
            <option value="success">{t('admin.cms.tone.success')}</option>
            <option value="warning">{t('admin.cms.tone.warning')}</option>
          </select>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="space-y-2">
          <label htmlFor="ann-start" className="text-small font-medium text-ink">
            {t('admin.cms.field.startsAt')}
          </label>
          <input
            id="ann-start"
            type="datetime-local"
            value={v.startsAt ? v.startsAt.slice(0, 16) : ''}
            onChange={(e) => set({ startsAt: e.target.value ? new Date(e.target.value).toISOString() : undefined })}
            className="h-11 w-full rounded-control border border-border-strong bg-surface px-3 text-small text-ink sm:h-10"
          />
        </div>
        <div className="space-y-2">
          <label htmlFor="ann-end" className="text-small font-medium text-ink">
            {t('admin.cms.field.endsAt')}
          </label>
          <input
            id="ann-end"
            type="datetime-local"
            value={v.endsAt ? v.endsAt.slice(0, 16) : ''}
            onChange={(e) => set({ endsAt: e.target.value ? new Date(e.target.value).toISOString() : undefined })}
            className="h-11 w-full rounded-control border border-border-strong bg-surface px-3 text-small text-ink sm:h-10"
          />
        </div>
      </div>
    </Section>
  );
}

function ConsentEditor({ value, onChange }: FormProps<'consent'>) {
  const { t } = useTranslation();
  const v = value as ConsentContent;
  const banner = v.cookieBanner;
  const setBanner = (patch: Partial<ConsentContent['cookieBanner']>) =>
    onChange({ cookieBanner: { ...banner, ...patch } });
  return (
    <Section title={t('admin.cms.kinds.consent')} description={t('admin.cms.consentHint')}>
      <LocalizedField idPrefix="consent-title" label={t('admin.cms.field.title')} value={banner.title} onChange={(title) => setBanner({ title })} />
      <LocalizedField idPrefix="consent-text" label={t('admin.cms.field.text')} value={banner.text} onChange={(text) => setBanner({ text })} multiline />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <LocalizedField idPrefix="consent-accept" label={t('admin.cms.field.acceptLabel')} value={banner.acceptLabel} onChange={(acceptLabel) => setBanner({ acceptLabel })} />
        <LocalizedField idPrefix="consent-reject" label={t('admin.cms.field.rejectLabel')} value={banner.rejectLabel} onChange={(rejectLabel) => setBanner({ rejectLabel })} />
      </div>
      <TextField id="consent-policy" label={t('admin.cms.field.policyLink')} value={banner.policyLink ?? ''} onChange={(policyLink) => setBanner({ policyLink })} mono />
    </Section>
  );
}

/**
 * Phase 05 §6 — what the row will look like in search results. Same resolution
 * order as `usePageSeo`: an override title wins, otherwise the page title is
 * rendered through the configured brand template. Nothing here reaches the
 * document; it is a read-only mirror of the draft.
 */
function SeoPreviewCard({
  brandName,
  path,
  title,
  description,
}: {
  brandName: string;
  path: string;
  title: string;
  description: string;
}) {
  const { t } = useTranslation();
  const host = PRODUCTION_ORIGIN.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const resolvedTitle = resolveBrandTitle(title, brandName);
  return (
    <div className="min-w-0 space-y-1 rounded-control border border-border-subtle bg-surface-muted/40 p-3">
      <p className="text-micro uppercase text-ink-muted">
        {t('admin.website.seo.previewLabel')}
      </p>
      <p className="truncate font-mono text-caption text-ink-muted">
        {host}
        {path}
      </p>
      <p className="break-words text-small font-semibold text-lime-700">
        {resolvedTitle || t('admin.website.seo.previewNoTitle')}
      </p>
      <p className="line-clamp-2 break-words text-caption text-ink-secondary">
        {description.trim() || t('admin.website.seo.previewNoDescription')}
      </p>
    </div>
  );
}

function SeoEditor({ value, onChange }: FormProps<'seo'>) {
  const { t } = useTranslation();
  const v = value as SeoDefaultsContent;
  const lang = useUiStore((state) => state.lang);
  const { siteInfo } = useSiteInfo();
  const { brandName } = useSiteBrand();
  const pages = useContentList('page');
  const categories = useCategories();
  const brands = useBrands();
  const suggestions = [...new Set([
    ...STOREFRONT_SEO_PATHS,
    ...(categories.data ?? []).map((category) => `/category/${category.slug}`),
    ...(brands.data ?? []).map((brand) => `/brand/${brand.slug}`),
    ...(pages.data ?? []).flatMap((page) => page.key.startsWith('page:') ? [`/page/${page.key.slice(5)}`, `/legal/${page.key.slice(5)}`] : []),
  ])];
  const set = (patch: Partial<SeoDefaultsContent>) => onChange({ ...v, ...patch });
  const move = (from: number, to: number) => {
    const next = [...v.overrides];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    set({ overrides: next });
  };
  return (
    <div className="space-y-5">
      <Section title={t('admin.cms.kinds.seo')}>
        <TextField id="seo-template" label={t('admin.cms.field.titleTemplate')} value={v.titleTemplate} onChange={(titleTemplate) => set({ titleTemplate })} hint={DEFAULT_TITLE_TEMPLATE} mono />
        <LocalizedField idPrefix="seo-desc" label={t('admin.cms.field.defaultDescription')} value={v.defaultDescription} onChange={(defaultDescription) => set({ defaultDescription })} multiline />
        {siteInfo?.ogImageMediaId && siteInfo.ogImageMediaId !== v.ogImageMediaId && (
          <div role="status" className="space-y-2 rounded-control border border-status-warning/30 p-3">
            <p className="text-small">{t('admin.cms.seo.legacyImageHint')}</p>
            <Button type="button" variant="secondary" onClick={() => set({ ogImageMediaId: siteInfo.ogImageMediaId })}>{t('admin.cms.identity.adoptLegacy')}</Button>
          </div>
        )}
        <MediaPickerField id="seo-og" label={t('admin.cms.field.ogImage')} value={v.ogImageMediaId ?? siteInfo?.ogImageMediaId} onChange={(ogImageMediaId) => set({ ogImageMediaId: ogImageMediaId ?? '' })} />
        <SeoPreviewCard
          brandName={brandName}
          path="/"
          title={t('pages.homeSeoTitle')}
          description={getLocalized(v.defaultDescription, lang)}
        />
        <details className="rounded-control border border-border-subtle bg-surface-muted/40 p-3">
          <summary className="cursor-pointer text-small font-semibold text-ink">
            {t('admin.website.seo.advanced')}
          </summary>
          <p className="mt-2 text-caption text-ink-muted">{t('admin.website.seo.advancedHint')}</p>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            <TextField id="seo-hreflang-hy" label={t('admin.cms.field.hreflangHy')} value={v.hreflang.hy} onChange={(hy) => set({ hreflang: { ...v.hreflang, hy } })} mono />
            <TextField id="seo-hreflang-ru" label={t('admin.cms.field.hreflangRu')} value={v.hreflang.ru} onChange={(ru) => set({ hreflang: { ...v.hreflang, ru } })} mono />
          </div>
        </details>
      </Section>
      <datalist id="seo-storefront-paths">{suggestions.map((path) => <option key={path} value={path} />)}</datalist>
      <Section
        title={t('admin.cms.field.overrides')}
        actions={
          <AddRowButton
            label={t('admin.cms.addRow')}
            onClick={() => set({ overrides: [...v.overrides, { path: suggestions.find((path) => !v.overrides.some((override) => override.path === path)) ?? '', title: L(), description: L() }] })}
          />
        }
      >
        {v.overrides.length === 0 ? (
          <p className="text-caption text-ink-muted">{t('admin.cms.empty')}</p>
        ) : (
          v.overrides.map((o, index) => (
            <ItemShell
              key={index}
              index={index}
              count={v.overrides.length}
              title={o.path || t('admin.cms.field.path')}
              onMove={move}
              onRemove={(i) => set({ overrides: v.overrides.filter((_, idx) => idx !== i) })}
            >
              <label htmlFor={`seo-path-${index}`} className="text-small font-medium">{t('admin.cms.field.path')}</label>
              <Input id={`seo-path-${index}`} list="seo-storefront-paths" value={o.path} aria-invalid={!isSeoOverridePath(o.path) || v.overrides.some((x, idx) => idx !== index && x.path === o.path)} onChange={(event) => set({ overrides: v.overrides.map((x, idx) => idx === index ? { ...x, path: event.target.value } : x) })} className="font-mono" />
              <p className="text-caption text-ink-muted">{t('admin.cms.seo.pathHint')}</p>
              {(!isSeoOverridePath(o.path) || v.overrides.some((x, idx) => idx !== index && x.path === o.path)) && <p role="alert" className="text-caption text-status-danger">{t('admin.cms.seo.pathInvalid')}</p>}
              {isSeoOverridePath(o.path) && <Link to={o.path} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-lime-700 underline">{t('admin.cms.viewStore')}</Link>}
              <LocalizedField idPrefix={`seo-otitle-${index}`} label={t('admin.cms.field.title')} value={o.title ?? L()} onChange={(title) => set({ overrides: v.overrides.map((x, idx) => (idx === index ? { ...x, title } : x)) })} />
              <LocalizedField idPrefix={`seo-odesc-${index}`} label={t('admin.cms.field.description')} value={o.description ?? L()} onChange={(description) => set({ overrides: v.overrides.map((x, idx) => (idx === index ? { ...x, description } : x)) })} multiline rows={2} />
              <SeoPreviewCard
                brandName={brandName}
                path={o.path}
                title={getLocalized(o.title ?? L(), lang)}
                description={getLocalized(o.description ?? L(), lang)}
              />
            </ItemShell>
          ))
        )}
      </Section>
    </div>
  );
}

const STRUCTURED: ContentKind[] = [
  'navigation',
  'home',
  'banners',
  'heroSlides',
  'dailyOffer',
  'benefits',
  'faq',
  'page',
];

export function ContentKindForm({
  kind,
  value,
  onChange,
}: {
  kind: ContentKind;
  value: ContentDataByKind[ContentKind];
  onChange: (next: ContentDataByKind[ContentKind]) => void;
}) {
  if (STRUCTURED.includes(kind)) {
    return <StructuredContentForm kind={kind} value={value} onChange={onChange} />;
  }
  switch (kind) {
    case 'siteInfo':
      return <SiteInfoEditor value={value as SiteInfoContent} onChange={onChange as (n: SiteInfoContent) => void} />;
    case 'cta':
      return <CtaEditor value={value as CtaContent} onChange={onChange as (n: CtaContent) => void} />;
    case 'announcement':
      return <AnnouncementEditor value={value as AnnouncementContent} onChange={onChange as (n: AnnouncementContent) => void} />;
    case 'consent':
      return <ConsentEditor value={value as ConsentContent} onChange={onChange as (n: ConsentContent) => void} />;
    case 'seo':
      return <SeoEditor value={value as SeoDefaultsContent} onChange={onChange as (n: SeoDefaultsContent) => void} />;
    default:
      return null;
  }
}
