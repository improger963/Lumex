import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AdminPage } from '../../components/admin/AdminPage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { Tabs, TabsList, TabsTrigger } from '../../components/ui/tabs';
import {
  WEBSITE_TABS,
  WEBSITE_TAB_CAPABILITIES,
  type WebsiteTab,
} from '../../lib/contentRules';
import { can } from '../../lib/permissions';
import { useAuthStore } from '../../store/authStore';
import { HomepagePanel } from './website/HomepagePanel';
import { ContentHealthCard } from './website/ContentHealthCard';
import { SlidersPanel } from './website/SlidersPanel';
import { PagesPanel } from './website/PagesPanel';
import { MediaPanel } from './website/MediaPanel';
import { SimpleRecordPanel, type SimpleTab } from './website/SimpleRecordPanel';

/**
 * Phase 05 §1 — the single Website Management workspace.
 *
 * The CMS hub, the segmented editor page, the pages screen and the media
 * library are one organised surface with eight tabs. Every business setting has
 * exactly one authoritative editing location here: a tab either owns a content
 * record or links to the workspace that does (the daily offer stays in
 * Marketing). Only the active tab mounts, so opening SEO never fetches the
 * homepage, and the tab lives in the `tab` URL param so a reload — or a browser
 * back/forward — lands on the same editor.
 *
 * Tab visibility mirrors the capability the old standalone route required, so a
 * staff member who could not reach a screen still cannot reach its tab.
 */

export function WebsiteWorkspacePage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const role = useAuthStore((s) => s.role);
  const [dirty, setDirty] = useState(false);
  const [pendingTab, setPendingTab] = useState<WebsiteTab | null>(null);

  const visibleTabs = WEBSITE_TABS.filter((value) =>
    WEBSITE_TAB_CAPABILITIES[value].some((capability) => can(role, capability)),
  );

  const tabParam = searchParams.get('tab') ?? '';
  const tab: WebsiteTab = visibleTabs.includes(tabParam as WebsiteTab)
    ? (tabParam as WebsiteTab)
    : (visibleTabs[0] ?? 'home');

  const applyTab = (next: WebsiteTab) => {
    // Switching tabs drops the mounted editor, so an uncommitted draft would be
    // lost silently: ask first and keep the editor when the operator stays.
    setSearchParams((previous) => {
      const params = new URLSearchParams(previous);
      params.set('tab', next);
      // Tab-local views belong to the tab that created them.
      params.delete('section');
      params.delete('view');
      params.delete('placement');
      params.delete('page');
      return params;
    }, { replace: true });
    setDirty(false);
  };

  const requestTab = (next: WebsiteTab) => {
    if (next === tab) return;
    if (dirty) {
      setPendingTab(next);
      return;
    }
    applyTab(next);
  };

  return (
    <AdminPage
      title={t('admin.website.title')}
      subtitle={t('admin.website.subtitle')}
      actions={
        <Link
          to="/"
          className="inline-flex min-h-11 items-center text-small font-semibold text-lime-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
        >
          {t('admin.cms.viewStore')}
        </Link>
      }
    >
      {visibleTabs.length === 0 ? (
        <p className="text-small text-ink-muted">{t('admin.website.noAccess')}</p>
      ) : (
        <>
          <Tabs
            value={tab}
            onValueChange={(value) => requestTab(value as WebsiteTab)}
          >
            <TabsList className="w-full max-w-full overflow-x-auto sm:w-fit">
              {visibleTabs.map((value) => (
                <TabsTrigger key={value} value={value}>
                  {t(`admin.website.tabs.${value}`)}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          {tab === 'home' && <HomepagePanel onDirtyChange={setDirty} />}
          {tab === 'sliders' && <SlidersPanel onDirtyChange={setDirty} />}
          {tab === 'branding' && (
            <SimpleRecordPanel tab="branding" onDirtyChange={setDirty} />
          )}
          {tab === 'navigation' && (
            <SimpleRecordPanel tab="navigation" onDirtyChange={setDirty} />
          )}
          {tab === 'pages' && <PagesPanel onDirtyChange={setDirty} />}
          {tab === 'faq' && <SimpleRecordPanel tab="faq" onDirtyChange={setDirty} />}
          {tab === 'seo' && <SimpleRecordPanel tab="seo" onDirtyChange={setDirty} />}
          {tab === 'media' && <MediaPanel />}

          <ContentHealthCard />
        </>
      )}

      <ConfirmDialog
        open={pendingTab !== null}
        onOpenChange={(open) => {
          if (!open) setPendingTab(null);
        }}
        title={t('admin.website.unsavedTitle')}
        description={t('admin.website.unsavedText')}
        confirmLabel={t('admin.website.unsavedLeave')}
        cancelLabel={t('admin.website.unsavedStay')}
        loading={false}
        onConfirm={() => {
          if (pendingTab) applyTab(pendingTab);
          setPendingTab(null);
        }}
      />
    </AdminPage>
  );
}

/** Typed exports so panels, the sidebar and tests name the same tab set. */
export type { SimpleTab, WebsiteTab };
