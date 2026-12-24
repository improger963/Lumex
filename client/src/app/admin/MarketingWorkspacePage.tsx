import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AdminPage } from '../../components/admin/AdminPage';
import { Tabs, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { CouponsPanel } from './CouponsPage';
import { DailyOfferPanel } from '../../components/admin/marketing/DailyOfferPanel';
import { PromotionsPanel } from './PromotionsPage';

/**
 * Phase 04 §5 — the single marketing workspace.
 *
 * One page, three tabs, one authoritative record set: promotions, coupons and
 * the daily offer all live here and all price through the same commercial
 * engine (the daily offer is a flagged promotion; the CMS record keeps only
 * presentation). Only the active tab is mounted, so switching tabs never
 * fetches the other surfaces.
 *
 * The tab lives in the `view` URL param, deliberately distinct from the
 * promotions panel's own `tab` status filter so both survive a reload.
 */

type WorkspaceTab = 'promotions' | 'coupons' | 'daily-offer';

const TAB_VALUES: WorkspaceTab[] = ['promotions', 'coupons', 'daily-offer'];

function tabLabelKey(tab: WorkspaceTab): string {
  // `daily-offer` is the URL value; the dictionary leaf stays camelCase.
  return `admin.marketing.tabs.${tab === 'daily-offer' ? 'dailyOffer' : tab}`;
}

export function MarketingWorkspacePage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();

  const viewParam = searchParams.get('view') ?? 'promotions';
  const tab: WorkspaceTab = TAB_VALUES.includes(viewParam as WorkspaceTab)
    ? (viewParam as WorkspaceTab)
    : 'promotions';

  const setTab = (next: WorkspaceTab) => {
    setSearchParams((previous) => {
      const params = new URLSearchParams(previous);
      params.set('view', next);
      return params;
    }, { replace: true });
  };

  return (
    <AdminPage
      title={t('admin.marketing.title')}
      subtitle={t('admin.marketing.subtitle')}
    >
      <Tabs value={tab} onValueChange={(value) => setTab(value as WorkspaceTab)}>
        <TabsList className="w-full max-w-full overflow-x-auto sm:w-fit">
          {TAB_VALUES.map((value) => (
            <TabsTrigger key={value} value={value}>
              {t(tabLabelKey(value))}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {tab === 'promotions' && <PromotionsPanel />}
      {tab === 'coupons' && <CouponsPanel />}
      {tab === 'daily-offer' && <DailyOfferPanel />}
    </AdminPage>
  );
}