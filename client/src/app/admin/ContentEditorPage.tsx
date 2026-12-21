import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft } from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
import { ContentEditorShell } from '../../components/admin/content/ContentEditorShell';
import { ContentKindForm } from '../../components/admin/content/ContentKindForm';
import { HomeBlockFields } from '../../components/admin/content/ContentStructuredForms';
import { AddRowButton, ItemShell, Section, ToggleField } from '../../components/admin/content/contentFields';
import { can } from '../../lib/permissions';
import { useAuthStore } from '../../store/authStore';
import { SparkSpinner } from '../../components/common/SparkSpinner';
import { ErrorState } from '../../components/common/ErrorState';
import { InlineProgressTrack } from '../../components/common/MotionPrimitives';
import { useContentRecord } from '../../hooks/useContent';
import { SINGLETON_CONTENT_KEYS } from '../../lib/contentRules';
import type {
  ContentDataByKind,
  ContentKind,
  HomeContent,
  HeroBlock,
} from '../../services/types';

type EditorConfig = {
  kind: ContentKind;
  key: string;
  titleKey: string;
};

/**
 * URL segment → content record. Only singleton records get a dedicated editor
 * page; page documents live in /admin/content/pages and media in
 * /admin/content/media.
 */
const EDITOR_SEGMENTS: Record<string, EditorConfig> = {
  'site-info': {
    kind: 'siteInfo',
    key: SINGLETON_CONTENT_KEYS.siteInfo,
    titleKey: 'siteInfo',
  },
  navigation: {
    kind: 'navigation',
    key: SINGLETON_CONTENT_KEYS.navigation,
    titleKey: 'navigation',
  },
  home: {
    kind: 'home',
    key: SINGLETON_CONTENT_KEYS.home,
    titleKey: 'home',
  },
  banners: {
    kind: 'banners',
    key: SINGLETON_CONTENT_KEYS.banners,
    titleKey: 'banners',
  },
  slider: {
    kind: 'heroSlides',
    key: SINGLETON_CONTENT_KEYS.heroSlides,
    titleKey: 'slider',
  },
  'daily-offer': {
    kind: 'dailyOffer',
    key: SINGLETON_CONTENT_KEYS.dailyOffer,
    titleKey: 'dailyOffer',
  },
  announcement: {
    kind: 'announcement',
    key: SINGLETON_CONTENT_KEYS.announcement,
    titleKey: 'announcement',
  },
  benefits: {
    kind: 'benefits',
    key: SINGLETON_CONTENT_KEYS.benefits,
    titleKey: 'benefits',
  },
  cta: {
    kind: 'cta',
    key: SINGLETON_CONTENT_KEYS.cta,
    titleKey: 'cta',
  },
  faq: {
    kind: 'faq',
    key: SINGLETON_CONTENT_KEYS.faq,
    titleKey: 'faq',
  },
  seo: {
    kind: 'seo',
    key: SINGLETON_CONTENT_KEYS.seo,
    titleKey: 'seo',
  },
  legal: {
    kind: 'consent',
    key: SINGLETON_CONTENT_KEYS.consent,
    titleKey: 'legal',
  },
};

/** Keep the legacy home record and its lifecycle; only its hero fields are edited here. */
function HeroFallbackEditor() {
  const { t } = useTranslation();
  const query = useContentRecord(SINGLETON_CONTENT_KEYS.home);
  const record = query.data;
  const [draft, setDraft] = useState<HomeContent | null>(null);
  useEffect(() => { if (record) setDraft(record.data as HomeContent); }, [record]);
  const dirty = Boolean(record && draft && JSON.stringify(draft) !== JSON.stringify(record.data));
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  if (query.isLoading) return <SparkSpinner size={22} />;
  if (query.isError) return <ErrorState onRetry={() => void query.refetch()} />;
  if (!record || !draft) return <p>{t('admin.cms.notFound')}</p>;
  const orderedBlocks = [...draft.blocks].sort((a, b) => a.order - b.order);
  const heroes = orderedBlocks.filter((block): block is HeroBlock => block.kind === 'hero');
  return (
    <Section title={t('admin.cms.hero.fallback')} description={t('admin.cms.hero.fallbackHint')}>
      <ContentEditorShell record={record} draft={draft} dirty={dirty} stickySave={false}>
        {heroes.map((hero, index) => (
          <ItemShell key={hero.id} index={index} count={heroes.length} title={t('admin.cms.hero.fallback')}
            onMove={(from, to) => {
              const next = [...heroes];
              const [moved] = next.splice(from, 1);
              next.splice(to, 0, moved);
              let i = 0;
              setDraft({ ...draft, blocks: orderedBlocks.map((b, order) => ({ ...(b.kind === 'hero' ? next[i++] : b), order })) });
            }}
            onRemove={() => setDraft({ ...draft, blocks: draft.blocks.filter((b) => b.id !== hero.id) })}>
            <ToggleField id={`fallback-enabled-${hero.id}`} label={t('admin.cms.field.enabled')} checked={hero.enabled} onChange={(enabled) => setDraft({ ...draft, blocks: draft.blocks.map((b) => b.id === hero.id ? { ...hero, enabled } : b) })} />
            <HomeBlockFields block={hero} update={(next) => setDraft({ ...draft, blocks: draft.blocks.map((b) => b.id === hero.id ? next : b) })} />
          </ItemShell>
        ))}
        <AddRowButton label={t('admin.cms.addRow')} onClick={() => setDraft({ ...draft, blocks: [...draft.blocks, {
          id: crypto.randomUUID(), kind: 'hero', enabled: heroes.length === 0, order: draft.blocks.length,
          headline: { hy: '', ru: '' }, subtext: { hy: '', ru: '' }, primaryCta: { label: { hy: '', ru: '' }, url: '' }, bundledImageEnabled: false,
        }] })} />
      </ContentEditorShell>
    </Section>
  );
}

export function ContentEditorPage() {
  const { kind: segment } = useParams<{ kind: string }>();
  const { t } = useTranslation();
  const role = useAuthStore((s) => s.role);
  const config = segment ? EDITOR_SEGMENTS[segment] : undefined;
  const recordQuery = useContentRecord(config?.key);
  const record = recordQuery.data ?? null;

  const [draft, setDraft] = useState<ContentDataByKind[ContentKind] | null>(null);

  // Seed the local draft from the server record; re-seed on every committed
  // version so a save/revert replaces the in-progress edits.
  useEffect(() => {
    if (record) setDraft(record.data);
  }, [record]);

  const dirty = Boolean(
    record && draft && JSON.stringify(draft) !== JSON.stringify(record.data),
  );

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const backLink = (
    <Link
      to="/admin/content"
      className="inline-flex min-h-11 items-center gap-1.5 text-small font-semibold text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      {t('admin.cms.backToContent')}
    </Link>
  );

  if (!config) {
    return (
      <AdminPage title={t('admin.sidebar.cms')}>
        <div className="space-y-4 rounded-card border border-border-subtle bg-surface p-6">
          <p className="text-small text-ink-muted">{t('admin.cms.notFound')}</p>
          {backLink}
        </div>
      </AdminPage>
    );
  }

  return (
    <AdminPage
      title={t(`admin.cms.kinds.${config.titleKey}`)}
      subtitle={t('admin.cms.editorHint')}
      actions={backLink}
    >
      {config.kind === 'heroSlides' && <p className="text-small text-ink-muted">{t('admin.cms.hero.precedence')}</p>}
      <p className="text-caption text-ink-muted">{t(`admin.cms.hints.${config.titleKey}`)}</p>
      <InlineProgressTrack active={recordQuery.isFetching && !recordQuery.isLoading} />
      {recordQuery.isLoading ? (
        <div className="flex justify-center py-12">
          <SparkSpinner size={22} />
        </div>
      ) : recordQuery.isError ? (
        <ErrorState onRetry={() => void recordQuery.refetch()} />
      ) : !record || !draft ? (
        <div className="space-y-4 rounded-card border border-border-subtle bg-surface p-6">
          <p className="text-small text-ink-muted">{t('admin.cms.notFound')}</p>
          {backLink}
        </div>
      ) : (
        <ContentEditorShell record={record} draft={draft} dirty={dirty}>
          <ContentKindForm
            kind={record.kind}
            value={draft}
            onChange={(next) => setDraft(next)}
          />
        </ContentEditorShell>
      )}
      {config.kind === 'heroSlides' && can(role, 'content.homeBuilder') && <HeroFallbackEditor />}
    </AdminPage>
  );
}
