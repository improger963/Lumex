import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ContentRecordEditor } from '../../../components/admin/content/ContentRecordEditor';
import { SINGLETON_CONTENT_KEYS } from '../../../lib/contentRules';
import { can } from '../../../lib/permissions';
import { useAuthStore } from '../../../store/authStore';
import type { ContentKind } from '../../../services/types';

/**
 * Phase 05 §1 — the plain single-record tabs of the Website workspace.
 *
 * Branding, navigation, FAQ, SEO and the consent record each own exactly one
 * content record, so one declarative map replaces one page per record. The
 * active tab is the only record fetched.
 */

export type SimpleTab = 'branding' | 'navigation' | 'faq' | 'seo' | 'consent';

const SIMPLE_TABS: Record<
  SimpleTab,
  { kind: ContentKind; recordKey: string; titleKey: string; hintKey: string }
> = {
  branding: {
    kind: 'siteInfo',
    recordKey: SINGLETON_CONTENT_KEYS.siteInfo,
    titleKey: 'siteInfo',
    hintKey: 'siteInfo',
  },
  navigation: {
    kind: 'navigation',
    recordKey: SINGLETON_CONTENT_KEYS.navigation,
    titleKey: 'navigation',
    hintKey: 'navigation',
  },
  faq: {
    kind: 'faq',
    recordKey: SINGLETON_CONTENT_KEYS.faq,
    titleKey: 'faq',
    hintKey: 'faq',
  },
  seo: {
    kind: 'seo',
    recordKey: SINGLETON_CONTENT_KEYS.seo,
    titleKey: 'seo',
    hintKey: 'seo',
  },
  consent: {
    kind: 'consent',
    recordKey: SINGLETON_CONTENT_KEYS.consent,
    titleKey: 'legal',
    hintKey: 'legal',
  },
};

export function SimpleRecordPanel({
  tab,
  onDirtyChange,
}: {
  tab: SimpleTab;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { t } = useTranslation();
  const role = useAuthStore((s) => s.role);
  const config = SIMPLE_TABS[tab];

  return (
    <div className="min-w-0 space-y-4">
      {tab === 'branding' && (
        <div className="space-y-2 rounded-card border border-lime-200 bg-lime-50 p-4 text-small text-lime-800">
          <p>{t('admin.website.branding.contactNote')}</p>
          {can(role, 'settings') && (
            <Link
              to="/admin/settings?tab=store"
              className="inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
            >
              {t('admin.website.branding.settingsLink')}
            </Link>
          )}
        </div>
      )}
      {tab === 'seo' && (
        <p className="text-caption text-ink-muted">{t('admin.website.seo.pageNote')}</p>
      )}
      <ContentRecordEditor
        kind={config.kind}
        recordKey={config.recordKey}
        titleKey={config.titleKey}
        hintKey={config.hintKey}
        onDirtyChange={onDirtyChange}
      />
      {tab === 'navigation' && (
        <Link
          to="/admin/website?tab=pages"
          className="inline-flex min-h-11 items-center text-small font-semibold text-lime-700 underline underline-offset-4 hover:text-lime-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
        >
          {t('admin.website.navigation.pagesLink')}
        </Link>
      )}
    </div>
  );
}
