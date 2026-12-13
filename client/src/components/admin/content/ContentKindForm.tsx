import { useTranslation } from 'react-i18next';
import { AddRowButton, ItemShell, LocalizedField, Section, TextField, ToggleField } from './contentFields';
import { DEFAULT_TITLE_TEMPLATE } from '../../../lib/brand';
import { StructuredContentForm } from './ContentStructuredForms';
import type {
  AnnouncementContent,
  ConsentContent,
  ContentDataByKind,
  ContentKind,
  CtaContent,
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
  const v = value as SiteInfoContent;
  const set = (patch: Partial<SiteInfoContent>) => onChange({ ...v, ...patch });
  return (
    <div className="space-y-5">
      <Section title={t('admin.cms.siteInfo.identity')}>
        <LocalizedField
          idPrefix="site-brand"
          label={t('admin.cms.field.brandName')}
          value={v.brandName}
          onChange={(brandName) => set({ brandName })}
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
          onChange={(tagline) => set({ tagline })}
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
      <Section title={t('admin.cms.siteInfo.media')} description={t('admin.cms.field.mediaIdHint')}>
        <TextField id="site-logo" label={t('admin.cms.field.logo')} value={v.logoMediaId ?? ''} onChange={(logoMediaId) => set({ logoMediaId })} mono />
        <TextField id="site-favicon" label={t('admin.cms.field.favicon')} value={v.faviconMediaId ?? ''} onChange={(faviconMediaId) => set({ faviconMediaId })} mono />
        <TextField id="site-og" label={t('admin.cms.field.ogImage')} value={v.ogImageMediaId ?? ''} onChange={(ogImageMediaId) => set({ ogImageMediaId })} mono />
      </Section>
    </div>
  );
}

function CtaEditor({ value, onChange }: FormProps<'cta'>) {
  const { t } = useTranslation();
  const v = value as CtaContent;
  const set = (patch: Partial<CtaContent>) => onChange({ ...v, ...patch });
  return (
    <Section title={t('admin.cms.kinds.cta')}>
      <ToggleField id="cta-enabled" label={t('admin.cms.field.enabled')} checked={v.enabled} onChange={(enabled) => set({ enabled })} />
      <LocalizedField idPrefix="cta-title" label={t('admin.cms.field.title')} value={v.title} onChange={(title) => set({ title })} />
      <LocalizedField idPrefix="cta-text" label={t('admin.cms.field.text')} value={v.text} onChange={(text) => set({ text })} multiline />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <LocalizedField idPrefix="cta-btn" label={t('admin.cms.field.buttonLabel')} value={v.button.label} onChange={(label) => set({ button: { ...v.button, label } })} />
        <TextField id="cta-url" label={t('admin.cms.field.buttonUrl')} value={v.button.url} onChange={(url) => set({ button: { ...v.button, url } })} mono />
      </div>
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

function SeoEditor({ value, onChange }: FormProps<'seo'>) {
  const { t } = useTranslation();
  const v = value as SeoDefaultsContent;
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
        <TextField id="seo-og" label={t('admin.cms.field.ogImage')} value={v.ogImageMediaId ?? ''} onChange={(ogImageMediaId) => set({ ogImageMediaId })} mono />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <TextField id="seo-hreflang-hy" label={t('admin.cms.field.hreflangHy')} value={v.hreflang.hy} onChange={(hy) => set({ hreflang: { ...v.hreflang, hy } })} mono />
          <TextField id="seo-hreflang-ru" label={t('admin.cms.field.hreflangRu')} value={v.hreflang.ru} onChange={(ru) => set({ hreflang: { ...v.hreflang, ru } })} mono />
        </div>
      </Section>
      <Section
        title={t('admin.cms.field.overrides')}
        actions={
          <AddRowButton
            label={t('admin.cms.addRow')}
            onClick={() => set({ overrides: [...v.overrides, { path: '/', title: L(), description: L() }] })}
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
              <TextField id={`seo-path-${index}`} label={t('admin.cms.field.path')} value={o.path} onChange={(path) => set({ overrides: v.overrides.map((x, idx) => (idx === index ? { ...x, path } : x)) })} mono />
              <LocalizedField idPrefix={`seo-otitle-${index}`} label={t('admin.cms.field.title')} value={o.title ?? L()} onChange={(title) => set({ overrides: v.overrides.map((x, idx) => (idx === index ? { ...x, title } : x)) })} />
              <LocalizedField idPrefix={`seo-odesc-${index}`} label={t('admin.cms.field.description')} value={o.description ?? L()} onChange={(description) => set({ overrides: v.overrides.map((x, idx) => (idx === index ? { ...x, description } : x)) })} multiline rows={2} />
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
