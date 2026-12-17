import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft, Check, Package, X } from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { DataTable } from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { retailSelectClass } from '../../components/admin/RetailFormGuard';
import { StatusPill, type StatusPillTone } from '../../components/admin/StatusPill';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { SectionCard } from './finance/shared';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import {
  useAuthorizeRma,
  useBackendOrder,
  useCancelRma,
  useCompleteRma,
  useCreateRma,
  useOrderRmas,
  useRecordRmaDispositions,
  useRecordRmaInspection,
  useRecordRmaReceipt,
  useRestockRma,
  useServerReturnEligibility,
  useRma,
  useRmas,
} from '../../features/admin';
import { can } from '../../lib/permissions';
import { formatMinor } from '../../lib/minor';
import { formatDateTime, formatShortDate } from '../../lib/utils';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import type { BackendReturnItem, BackendReturnRequest } from '../../services/http/commerce';
import type { BackendOrderItem } from '../../services/http/orders';
import type { Locale, Order } from '../../services/types';

/**
 * V8.3.4 §01 — backend RMA console (Backend V7 §32–§43).
 *
 * Before this file the admin `returns` screens read IndexedDB even when
 * `VITE_API_TRANSPORT=http`, so staff "approved" a return that the server never
 * heard about, and the real `ReturnEngine` state machine stayed unreachable from
 * the UI. These two components are the server-driven counterpart: every verb maps
 * to one endpoint, and every quantity/amount on screen is the server's projection.
 *
 * The payload keying is the part that must not be guessed: `approvedQuantities`
 * and receipt `quantities` are keyed by the ORDER item id (ReturnEngine matches on
 * `order_item_id`), while inspection and disposition rows are keyed by the RETURN
 * item id. Restock then takes disposition ids, and only `resellable` rows that have
 * no `restockedAt` can actually move stock.
 */

/** Every state the schema documents, including the two legacy ones the engine
 *  still tolerates on receipt (§36) but no longer writes. */
const RMA_STATUSES = [
  'pending_review',
  'approved',
  'partially_approved',
  'awaiting_receipt',
  'received',
  'under_inspection',
  'refund_pending',
  'completed',
  'rejected',
  'cancelled',
] as const;

/** Filter choices limited to the states ReturnEngine can actually reach. The three
 *  others (`approved`, `partially_approved`, `refund_pending`) are still labelled
 *  above because the schema tolerates them, but no server code path writes them, so
 *  offering them as filters would only ever produce an empty table. */
const RMA_FILTER_STATUSES = [
  'pending_review',
  'awaiting_receipt',
  'received',
  'under_inspection',
  'completed',
  'rejected',
  'cancelled',
] as const;

const RMA_TYPES = ['commercial', 'defective', 'damaged_delivery', 'incorrect_product', 'warranty'] as const;

const DISPOSITION_TYPES = [
  'resellable',
  'damaged',
  'defective',
  'quarantine',
  'supplier_return',
  'disposal',
] as const;

const INSPECTION_RESULTS = ['resellable', 'repairable', 'write_off'] as const;

/** `ReturnEngine::checkEligibility` returns one of these three codes, or none. */
const INELIGIBLE_REASONS = ['order_terminal', 'returns_disabled', 'return_window_expired'];

const RMA_TONES: Record<string, StatusPillTone> = {
  pending_review: 'warning',
  approved: 'info',
  partially_approved: 'info',
  awaiting_receipt: 'info',
  received: 'info',
  under_inspection: 'warning',
  refund_pending: 'warning',
  completed: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
};

/** States after which no further pipeline verb is offered. */
const TERMINAL = ['completed', 'rejected', 'cancelled'];

export type RmaVerb =
  | 'authorize'
  | 'reject'
  | 'receipt'
  | 'inspection'
  | 'dispositions'
  | 'restock'
  | 'complete'
  | 'cancel';

/**
 * Which pipeline verbs the server will actually accept for a given state.
 *
 * Each line mirrors a guard in `ReturnEngine` / `RestockReturnItems` verbatim, because
 * offering a verb the engine refuses is a dead-end control that can only come back
 * `invalid_state_for_*` (§01). Notably: `recordReceipt` rejects `partially_approved`
 * even though the schema lists it, and `cancel` rejects `received`/`under_inspection`
 * even though neither is terminal. Restock is the one verb that stays available after
 * completion, since a closed RMA with un-restocked resellable rows is a real
 * warehouse correction (`RestockReturnItems` accepts `under_inspection|completed`).
 */
export function rmaAffordances(status: string, restockable = false): Record<RmaVerb, boolean> {
  return {
    authorize: status === 'pending_review',
    reject: status === 'pending_review',
    receipt: status === 'awaiting_receipt' || status === 'approved',
    inspection: status === 'received',
    dispositions: status === 'under_inspection',
    restock: restockable && (status === 'under_inspection' || status === 'completed'),
    complete: status === 'under_inspection' || status === 'refund_pending',
    cancel: !TERMINAL.includes(status) && !['received', 'under_inspection'].includes(status),
  };
}

function useLocale(): Locale {
  return useUiStore((state) => state.lang) as Locale;
}

function useFail() {
  const { t } = useTranslation();
  return (error: unknown) =>
    toast.error(error instanceof Error ? error.message : t('adminV84.common.saveFailed'));
}

/** Labels resolve against the documented state set; a state the server invents is
 *  shown verbatim instead of as a missing-translation key. */
function useRmaStatusLabel() {
  const { t } = useTranslation();
  return (status: string): string =>
    (RMA_STATUSES as readonly string[]).includes(status)
      ? t(`adminV84.rma.status.${status}`)
      : status;
}

/** Quantities are decimal(14,3) strings on the wire; "1.000" reads as "1". */
function useQtyFormat() {
  const { t } = useTranslation();
  return (raw: string | number | null | undefined): string => {
    if (raw === null || raw === undefined || raw === '') return t('adminV84.rma.notRecorded');
    const value = Number(raw);
    return Number.isFinite(value) ? String(value) : String(raw);
  };
}

/**
 * Numeric input → the decimal the engine expects. An empty field is NOT zero: it
 * means "not filled in", so the caller refuses to submit rather than silently
 * approving or receiving nothing.
 */
function toQty(raw: string): number | null {
  if (raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/* ─── List console ─────────────────────────────────────────────────────── */

export function RmaConsole() {
  const { t } = useTranslation();
  const lang = useLocale();
  const label = useRmaStatusLabel();
  const [searchParams] = useSearchParams();
  const orderFilter = searchParams.get('orderId') ?? undefined;
  const [status, setStatus] = useState<'all' | (typeof RMA_FILTER_STATUSES)[number]>(
    normalizeStatus(searchParams.get('status')),
  );
  const [returnType, setReturnType] = useState<'all' | (typeof RMA_TYPES)[number]>('all');
  const [rmaQuery, setRmaQuery] = useState('');
  const [page, setPage] = useState(1);

  const query = useMemo(() => ({
    page,
    pageSize: 25,
    ...(status !== 'all' ? { status } : {}),
    ...(returnType !== 'all' ? { returnType } : {}),
    ...(rmaQuery.trim() ? { rma: rmaQuery.trim() } : {}),
    ...(orderFilter ? { orderId: orderFilter } : {}),
  }), [page, status, returnType, rmaQuery, orderFilter]);

  const rmas = useRmas(query);

  const columns = useMemo<ColumnDef<BackendReturnRequest, unknown>[]>(() => [
    { accessorKey: 'rmaNumber', header: t('adminV84.rma.rmaNumber') },
    {
      accessorKey: 'orderNumber',
      header: t('adminV84.common.order'),
      cell: ({ row }) => (
        <Link to={`/admin/orders/${row.original.orderId}`} className="text-ink underline-offset-4 hover:underline">
          {row.original.orderNumber ?? row.original.orderId}
        </Link>
      ),
    },
    {
      accessorKey: 'status',
      header: t('adminV84.common.status'),
      cell: ({ row }) => (
        <StatusPill tone={RMA_TONES[row.original.status] ?? 'neutral'} dot>
          {label(row.original.status)}
        </StatusPill>
      ),
    },
    {
      accessorKey: 'returnType',
      header: t('adminV84.rma.type'),
      cell: ({ row }) => t(`adminV84.rma.types.${row.original.returnType}`),
    },
    {
      accessorKey: 'reasonCode',
      header: t('adminV84.rma.reason'),
      cell: ({ row }) => row.original.reasonCode ?? '—',
    },
    {
      accessorKey: 'createdAt',
      header: t('adminV84.common.date'),
      cell: ({ row }) => (row.original.createdAt ? formatDateTime(row.original.createdAt, lang) : '—'),
    },
    {
      id: 'actions',
      header: t('adminV84.common.actions'),
      cell: ({ row }) => (
        <Button size="sm" variant="secondary" nativeButton={false} render={<Link to={`/admin/returns/${row.original.id}`} />}>
          {t('adminV84.rma.openRma')}
        </Button>
      ),
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [t, lang, label]);

  const total = rmas.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / 25));

  return (
    <AdminPage
      title={t('adminV84.rma.title')}
      subtitle={t('adminV84.rma.subtitle')}
      actions={(
        <Button variant="secondary" size="sm" nativeButton={false} render={<Link to="/admin/orders" />}>
          <ArrowLeft className="size-4 mr-1" aria-hidden="true" />
          {t('retail.backToOrders')}
        </Button>
      )}
    >
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <FieldWrapper htmlFor="rma-status" label={t('adminV84.common.status')}>
          <select
            id="rma-status"
            className={retailSelectClass}
            value={status}
            onChange={(event) => { setStatus(event.target.value as typeof status); setPage(1); }}
          >
            <option value="all">{t('adminV84.common.all')}</option>
            {RMA_FILTER_STATUSES.map((value) => (
              <option key={value} value={value}>{t(`adminV84.rma.status.${value}`)}</option>
            ))}
          </select>
        </FieldWrapper>
        <FieldWrapper htmlFor="rma-type" label={t('adminV84.rma.type')}>
          <select
            id="rma-type"
            className={retailSelectClass}
            value={returnType}
            onChange={(event) => { setReturnType(event.target.value as typeof returnType); setPage(1); }}
          >
            <option value="all">{t('adminV84.common.all')}</option>
            {RMA_TYPES.map((value) => (
              <option key={value} value={value}>{t(`adminV84.rma.types.${value}`)}</option>
            ))}
          </select>
        </FieldWrapper>
        <FieldWrapper htmlFor="rma-number" label={t('adminV84.rma.rmaNumber')}>
          <Input
            id="rma-number"
            value={rmaQuery}
            onChange={(event) => { setRmaQuery(event.target.value); setPage(1); }}
            placeholder={t('adminV84.rma.rmaSearchHint')}
            className="w-44"
          />
        </FieldWrapper>
        {orderFilter && (
          <span className="text-caption text-ink-muted">
            {t('adminV84.common.order')}: {orderFilter}
          </span>
        )}
      </div>

      {rmas.isError ? (
        <ErrorState onRetry={() => void rmas.refetch()} />
      ) : (
        <DataTable
          data={rmas.data?.items ?? []}
          columns={columns}
          getRowId={(row) => row.id}
          isLoading={rmas.isLoading}
          isFetching={rmas.isFetching}
          density="compact"
          emptyState={
            <EmptyStateAdmin
              title={t('adminV84.rma.empty')}
              description={t('adminV84.rma.emptyHint')}
            />
          }
        />
      )}

      {pages > 1 && (
        <div className="mt-4 flex items-center justify-between gap-3">
          <span className="text-caption text-ink-muted">
            {t('adminV84.common.pageOf', { page, pages, total })}
          </span>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              {t('adminV84.common.prev')}
            </Button>
            <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              {t('adminV84.common.next')}
            </Button>
          </div>
        </div>
      )}
    </AdminPage>
  );
}

/**
 * The dashboard action centre and the demo console name the first state
 * `requested` and the approved one `approved`; the server calls them
 * `pending_review` / `awaiting_receipt`. A name the filter list does not know
 * falls back to "all" rather than quietly returning nothing.
 */
function normalizeStatus(raw: string | null): 'all' | (typeof RMA_FILTER_STATUSES)[number] {
  if (!raw) return 'all';
  if (raw === 'requested') return 'pending_review';
  return (RMA_FILTER_STATUSES as readonly string[]).includes(raw)
    ? raw as (typeof RMA_FILTER_STATUSES)[number]
    : 'all';
}

/* ─── Detail console ───────────────────────────────────────────────────── */

export function RmaDetailConsole({ id }: { id: string }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const label = useRmaStatusLabel();
  const role = useAuthStore((state) => state.role);
  const rma = useRma(id);
  const [verb, setVerb] = useState<RmaVerb | null>(null);

  const data = rma.data?.return;
  const canWork = can(role, 'returns');

  if (rma.isError) return <ErrorState onRetry={() => void rma.refetch()} />;
  if (!data) return <AdminPage title="...">{null}</AdminPage>;

  const items = data.items ?? [];
  const status = data.status;
  // Restock stays possible after completion: RestockReturnItems accepts
  // `under_inspection` or `completed`, and a closed RMA with resellable rows that
  // were never put back is exactly what the warehouse has to be able to fix.
  const restockable = (data.dispositions ?? []).some(
    (row) => row.dispositionType === 'resellable' && !row.restockedAt,
  );

  /* Every affordance comes from the shared guard map so the console can never offer a
   * verb the server would answer with `invalid_state_for_*`. */
  const acts = rmaAffordances(status, restockable);
  const canAct = Object.values(acts).some(Boolean);

  return (
    <AdminPage
      title={`${t('adminV84.rma.title')}: ${data.rmaNumber}`}
      subtitle={label(data.status)}
      actions={(
        <Button variant="secondary" size="sm" nativeButton={false} render={<Link to="/admin/returns" />}>
          <ArrowLeft className="size-4 mr-1" aria-hidden="true" />
          {t('adminV84.rma.backToRmas')}
        </Button>
      )}
    >
      <SectionCard title={t('adminV84.rma.summary')} className="mb-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-small md:grid-cols-3">
          <div>
            <dt className="text-caption text-ink-muted">{t('adminV84.common.order')}</dt>
            <dd>
              <Link to={`/admin/orders/${data.orderId}`} className="text-ink underline-offset-4 hover:underline">
                {data.orderNumber ?? data.orderId}
              </Link>
            </dd>
          </div>
          <div>
            <dt className="text-caption text-ink-muted">{t('adminV84.common.status')}</dt>
            <dd>
              <StatusPill tone={RMA_TONES[data.status] ?? 'neutral'} dot>{label(data.status)}</StatusPill>
            </dd>
          </div>
          <div>
            <dt className="text-caption text-ink-muted">{t('adminV84.rma.type')}</dt>
            <dd>{t(`adminV84.rma.types.${data.returnType}`)}</dd>
          </div>
          <div>
            <dt className="text-caption text-ink-muted">{t('adminV84.rma.reason')}</dt>
            <dd>{data.reasonCode ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-caption text-ink-muted">{t('adminV84.rma.resolution')}</dt>
            <dd>
              {data.resolutionRequested
                ? t(`adminV84.rma.resolutions.${data.resolutionRequested}`)
                : t('adminV84.rma.resolutions.none')}
            </dd>
          </div>
          <div>
            <dt className="text-caption text-ink-muted">{t('adminV84.common.date')}</dt>
            <dd>{data.createdAt ? formatDateTime(data.createdAt, lang) : '—'}</dd>
          </div>
          {data.contactName && (
            <div>
              <dt className="text-caption text-ink-muted">{t('adminV84.rma.contact')}</dt>
              <dd>{[data.contactName, data.contactPhone, data.contactEmail].filter(Boolean).join(' · ')}</dd>
            </div>
          )}
          {data.description && (
            <div className="md:col-span-2">
              <dt className="text-caption text-ink-muted">{t('adminV84.rma.description')}</dt>
              <dd>{data.description}</dd>
            </div>
          )}
          {data.rejectionReasonCode && (
            <div>
              <dt className="text-caption text-ink-muted">{t('adminV84.rma.rejectionReason')}</dt>
              <dd>{data.rejectionReasonCode}</dd>
            </div>
          )}
        </dl>
      </SectionCard>

      <RmaItems items={items} />

      {(data.receipts?.length || data.inspections?.length || data.dispositions?.length) ? (
        <RmaEvidence data={data} />
      ) : null}

      {data.refund && (
        <SectionCard title={t('adminV84.rma.refundObligation')} className="mb-4">
          <p className="text-small">
            {t('adminV84.rma.refundLine', {
              id: data.refund.id,
              amount: formatMinor(data.refund.amountMinor),
              status: t(`adminV84.refunds.status.${data.refund.status}`),
            })}
          </p>
          <Button
            size="sm"
            variant="secondary"
            className="mt-2"
            nativeButton={false}
            render={<Link to={`/admin/refunds?orderId=${data.orderId}`} />}
          >
            {t('adminV84.rma.openRefunds')}
          </Button>
        </SectionCard>
      )}

      <SectionCard title={t('adminV84.rma.actions')} className="mb-4">
        {!canWork && (
          <p className="text-caption text-ink-muted">{t('adminV84.rma.readOnlyNotice')}</p>
        )}
        {canWork && !canAct && (
          <p className="text-caption text-ink-muted">{t('adminV84.rma.terminalNotice')}</p>
        )}
        {canWork && canAct && (
          <div className="flex flex-wrap gap-2">
            {acts.authorize && (
              <>
                <Button size="sm" onClick={() => setVerb('authorize')}>
                  <Check className="size-4 mr-1" aria-hidden="true" />
                  {t('adminV84.rma.approve')}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setVerb('reject')}>
                  <X className="size-4 mr-1" aria-hidden="true" />
                  {t('adminV84.rma.reject')}
                </Button>
              </>
            )}
            {acts.receipt && (
              <Button size="sm" onClick={() => setVerb('receipt')}>
                <Package className="size-4 mr-1" aria-hidden="true" />
                {t('adminV84.rma.recordReceipt')}
              </Button>
            )}
            {acts.inspection && (
              <Button size="sm" onClick={() => setVerb('inspection')}>
                {t('adminV84.rma.recordInspection')}
              </Button>
            )}
            {acts.dispositions && (
              <Button size="sm" onClick={() => setVerb('dispositions')}>
                {t('adminV84.rma.recordDispositions')}
              </Button>
            )}
            {acts.restock && (
              <Button size="sm" variant="secondary" onClick={() => setVerb('restock')}>
                {t('adminV84.rma.restock')}
              </Button>
            )}
            {acts.complete && (
              <Button size="sm" variant="secondary" onClick={() => setVerb('complete')}>
                {t('adminV84.rma.complete')}
              </Button>
            )}
            {acts.cancel && (
              <Button size="sm" variant="ghost" onClick={() => setVerb('cancel')}>
                {t('adminV84.rma.cancel')}
              </Button>
            )}
          </div>
        )}
      </SectionCard>

      <Dialog open={verb !== null && verb !== 'complete' && verb !== 'cancel'} onOpenChange={(value) => { if (!value) setVerb(null); }}>
        <DialogContent width="md" className="lumex-admin-surface">
          <DialogHeader>
            <DialogTitle>
              {verb === 'authorize' && t('adminV84.rma.approveTitle')}
              {verb === 'reject' && t('adminV84.rma.rejectTitle')}
              {verb === 'receipt' && t('adminV84.rma.receiptTitle')}
              {verb === 'inspection' && t('adminV84.rma.inspectionTitle')}
              {verb === 'dispositions' && t('adminV84.rma.dispositionTitle')}
              {verb === 'restock' && t('adminV84.rma.restockTitle')}
            </DialogTitle>
          </DialogHeader>
          <DialogBody className="pt-0">
            <>
              {verb === 'authorize' && <ApproveForm rmaId={data.id} items={items} onDone={() => setVerb(null)} />}
              {verb === 'reject' && <RejectForm rmaId={data.id} onDone={() => setVerb(null)} />}
              {verb === 'receipt' && <ReceiptForm rmaId={data.id} items={items} onDone={() => setVerb(null)} />}
              {verb === 'inspection' && <InspectionForm rmaId={data.id} items={items} onDone={() => setVerb(null)} />}
              {verb === 'dispositions' && <DispositionForm rmaId={data.id} items={items} onDone={() => setVerb(null)} />}
              {verb === 'restock' && <RestockForm data={data} onDone={() => setVerb(null)} />}
            </>
          </DialogBody>
        </DialogContent>
      </Dialog>

      {verb === 'complete' && (
        <CompleteStep id={data.id} rmaNumber={data.rmaNumber} onDone={() => setVerb(null)} />
      )}

      {verb === 'cancel' && (
        <CancelStep id={data.id} rmaNumber={data.rmaNumber} onDone={() => setVerb(null)} />
      )}
    </AdminPage>
  );
}

/* ─── Items ────────────────────────────────────────────────────────────── */

function RmaItems({ items }: { items: BackendReturnItem[] }) {
  const { t } = useTranslation();
  const qty = useQtyFormat();

  return (
    <SectionCard title={t('adminV84.rma.items')} className="mb-4">
      {items.length === 0 ? (
        <p className="text-caption text-ink-muted">{t('adminV84.rma.noItems')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-small">
            <thead>
              <tr>
                <th className="py-1 text-left font-medium">{t('adminV84.rma.product')}</th>
                <th className="py-1 text-left font-medium">{t('adminV84.rma.sku')}</th>
                <th className="py-1 text-right font-medium">{t('adminV84.rma.requested')}</th>
                <th className="py-1 text-right font-medium">{t('adminV84.rma.approvedQty')}</th>
                <th className="py-1 text-right font-medium">{t('adminV84.rma.receivedQty')}</th>
                <th className="py-1 text-right font-medium">{t('adminV84.rma.lineTotal')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="border-t border-border-subtle">
                  <td className="py-1">{item.productName ?? t('adminV84.common.unknownProduct')}</td>
                  <td className="py-1 text-ink-muted">{item.sku ?? '—'}</td>
                  <td className="py-1 text-right tabular-nums">{qty(item.requestedQty)}</td>
                  <td className="py-1 text-right tabular-nums">{qty(item.approvedQty)}</td>
                  <td className="py-1 text-right tabular-nums">{qty(item.receivedQty)}</td>
                  <td className="py-1 text-right tabular-nums">{formatMinorOrEmpty(item.lineTotalMinor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}

/** A line without a snapshot total is unknown money, never zero (§32). */
function formatMinorOrEmpty(minor: number | null | undefined): string {
  return minor === null || minor === undefined ? '—' : formatMinor(minor);
}

/* ─── Evidence (receipts, inspections, dispositions) ───────────────────── */

function RmaEvidence({ data }: { data: BackendReturnRequest }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const qty = useQtyFormat();
  const itemName = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of data.items ?? []) map.set(item.id, item.productName ?? item.sku ?? item.id);
    return map;
  }, [data.items]);

  return (
    <SectionCard title={t('adminV84.rma.evidence')} className="mb-4">
      <div className="space-y-4">
        {(data.receipts?.length ?? 0) > 0 && (
          <div>
            <h3 className="text-small font-semibold">{t('adminV84.rma.receipts')}</h3>
            <ul className="mt-1 space-y-1 text-caption text-ink-muted">
              {(data.receipts ?? []).map((receipt) => (
                <li key={receipt.id}>
                  {t('adminV84.rma.receivedAt', {
                    at: receipt.receivedAt ? formatDateTime(receipt.receivedAt, lang) : '—',
                  })}
                </li>
              ))}
            </ul>
          </div>
        )}

        {(data.inspections?.length ?? 0) > 0 && (
          <div>
            <h3 className="text-small font-semibold">{t('adminV84.rma.inspections')}</h3>
            <ul className="mt-1 space-y-2 text-caption">
              {(data.inspections ?? []).map((inspection) => (
                <li key={inspection.id} className="text-ink-muted">
                  {t('adminV84.rma.inspectedAt', {
                    at: inspection.inspectedAt ? formatDateTime(inspection.inspectedAt, lang) : '—',
                  })}
                  {' — '}
                  {(inspection.itemsResult ?? []).map((row, index) => (
                    <span key={index} className="mr-2">
                      {itemName.get(String(row.return_item_id ?? '')) ?? String(row.return_item_id ?? '—')}
                      : {String(row.result ?? row.condition ?? '—')}
                    </span>
                  ))}
                  {inspection.overallNotes?.summary && (
                    <p className="mt-1">{inspection.overallNotes.summary}</p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {(data.dispositions?.length ?? 0) > 0 && (
          <div>
            <h3 className="text-small font-semibold">{t('adminV84.rma.dispositions')}</h3>
            <table className="mt-1 w-full text-small">
              <tbody>
                {(data.dispositions ?? []).map((disposition) => (
                  <tr key={disposition.id} className="border-t border-border-subtle">
                    <td className="py-1">
                      {itemName.get(disposition.returnItemId) ?? disposition.returnItemId}
                    </td>
                    <td className="py-1">
                      <StatusPill tone={disposition.dispositionType === 'resellable' ? 'success' : 'neutral'}>
                        {t(`adminV84.rma.dispositionTypes.${disposition.dispositionType}`)}
                      </StatusPill>
                    </td>
                    <td className="py-1 text-right tabular-nums">{qty(disposition.quantity)}</td>
                    <td className="py-1 text-right text-caption text-ink-muted">
                      {disposition.restockedAt
                        ? t('adminV84.rma.restocked')
                        : disposition.dispositionType === 'resellable'
                          ? t('adminV84.rma.notRestocked')
                          : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </SectionCard>
  );
}

/* ─── Pipeline forms ───────────────────────────────────────────────────── */

/**
 * Approval (§35). The quantity map is keyed by the ORDER item id — ReturnEngine
 * looks it up as `$approvedQtyByItem[$item->order_item_id]`, so keying it by the
 * return line id would approve nothing at all and silently reject the RMA.
 */
function ApproveForm({ rmaId, items, onDone }: { rmaId: string; items: BackendReturnItem[]; onDone: () => void }) {
  const { t } = useTranslation();
  const fail = useFail();
  const authorize = useAuthorizeRma();
  const [quantities, setQuantities] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.map((item) => [item.orderItemId, String(toQty(item.requestedQty) ?? 0)])),
  );
  const busy = authorize.isPending;

  const submit = () => {
    const approvedQuantities: Record<string, number> = {};
    for (const item of items) {
      const value = toQty(quantities[item.orderItemId] ?? '');
      if (value === null) return;
      approvedQuantities[item.orderItemId] = value;
    }
    authorize.mutate(
      { id: rmaId, input: { approved: true, approvedQuantities } },
      {
        onSuccess: () => { toast.success(t('adminV84.rma.approvedToast')); onDone(); },
        onError: fail,
      },
    );
  };

  return (
    <form
      onSubmit={(event) => { event.preventDefault(); submit(); }}
      className="space-y-3"
    >
      <p className="text-caption text-ink-muted">{t('adminV84.rma.approveHint')}</p>
      {items.length === 0 ? (
        <p className="text-caption text-ink-muted">{t('adminV84.rma.noItems')}</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item.id} className="flex items-end gap-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-small">{item.productName ?? item.sku ?? item.orderItemId}</p>
                <p className="text-caption text-ink-muted">
                  {t('adminV84.rma.requestedQtyValue', { qty: String(toQty(item.requestedQty) ?? 0) })}
                </p>
              </div>
              <FieldWrapper htmlFor={`approve-${item.orderItemId}`} label={t('adminV84.rma.approvedQty')} className="w-28">
                <Input
                  id={`approve-${item.orderItemId}`}
                  type="number"
                  min="0"
                  step="0.001"
                  value={quantities[item.orderItemId] ?? ''}
                  onChange={(event) => setQuantities((prev) => ({ ...prev, [item.orderItemId]: event.target.value }))}
                />
              </FieldWrapper>
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={onDone} disabled={busy}>
          {t('adminV84.common.cancel')}
        </Button>
        <Button type="submit" size="sm" loading={busy} disabled={busy || items.length === 0}>
          {t('adminV84.common.save')}
        </Button>
      </div>
    </form>
  );
}

/** Rejection needs a reason code (§35); the column is string(40). */
function RejectForm({ rmaId, onDone }: { rmaId: string; onDone: () => void }) {
  const { t } = useTranslation();
  const fail = useFail();
  const authorize = useAuthorizeRma();
  const [reason, setReason] = useState('');

  const submit = () => {
    const code = reason.trim();
    if (!code) return;
    authorize.mutate(
      { id: rmaId, input: { approved: false, rejectionReasonCode: code } },
      {
        onSuccess: () => { toast.success(t('adminV84.rma.rejectedToast')); onDone(); },
        onError: fail,
      },
    );
  };

  return (
    <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="space-y-3">
      <FieldWrapper htmlFor="reject-reason" label={t('adminV84.rma.rejectReason')}>
        <Input
          id="reject-reason"
          value={reason}
          maxLength={40}
          onChange={(event) => setReason(event.target.value)}
        />
      </FieldWrapper>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={onDone} disabled={authorize.isPending}>
          {t('adminV84.common.cancel')}
        </Button>
        <Button type="submit" size="sm" loading={authorize.isPending} disabled={authorize.isPending || reason.trim() === ''}>
          {t('adminV84.rma.reject')}
        </Button>
      </div>
    </form>
  );
}

/** Receipt (§36) — again keyed by order item id, defaulting to what was approved. */
function ReceiptForm({ rmaId, items, onDone }: { rmaId: string; items: BackendReturnItem[]; onDone: () => void }) {
  const { t } = useTranslation();
  const fail = useFail();
  const receipt = useRecordRmaReceipt();
  const [quantities, setQuantities] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      items.map((item) => [item.orderItemId, String(toQty(item.approvedQty ?? item.requestedQty) ?? 0)]),
    ),
  );
  const busy = receipt.isPending;

  const submit = () => {
    const payload: Record<string, number> = {};
    for (const item of items) {
      const value = toQty(quantities[item.orderItemId] ?? '');
      if (value === null) return;
      payload[item.orderItemId] = value;
    }
    receipt.mutate(
      { id: rmaId, quantities: payload },
      {
        onSuccess: () => { toast.success(t('adminV84.rma.receiptRecordedToast')); onDone(); },
        onError: fail,
      },
    );
  };

  return (
    <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="space-y-3">
      <p className="text-caption text-ink-muted">{t('adminV84.rma.receiptHint')}</p>
      {items.length === 0 ? (
        <p className="text-caption text-ink-muted">{t('adminV84.rma.noItems')}</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item.id} className="flex items-end gap-3">
              <p className="min-w-0 flex-1 truncate text-small">
                {item.productName ?? item.sku ?? item.orderItemId}
              </p>
              <FieldWrapper htmlFor={`receipt-${item.orderItemId}`} label={t('adminV84.rma.receivedQty')} className="w-28">
                <Input
                  id={`receipt-${item.orderItemId}`}
                  type="number"
                  min="0"
                  step="0.001"
                  value={quantities[item.orderItemId] ?? ''}
                  onChange={(event) => setQuantities((prev) => ({ ...prev, [item.orderItemId]: event.target.value }))}
                />
              </FieldWrapper>
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={onDone} disabled={busy}>
          {t('adminV84.common.cancel')}
        </Button>
        <Button type="submit" size="sm" loading={busy} disabled={busy || items.length === 0}>
          {t('adminV84.common.save')}
        </Button>
      </div>
    </form>
  );
}

/**
 * Inspection (§36): one row per RETURN item id, condition free text (max 40) and
 * the server's three-result vocabulary. Nothing here invents a condition list the
 * engine does not define.
 */
function InspectionForm({ rmaId, items, onDone }: { rmaId: string; items: BackendReturnItem[]; onDone: () => void }) {
  const { t } = useTranslation();
  const fail = useFail();
  const inspection = useRecordRmaInspection();
  const [rows, setRows] = useState<Record<string, { condition: string; result: string; notes: string }>>(() =>
    Object.fromEntries(items.map((item) => [item.id, { condition: '', result: 'resellable', notes: '' }])),
  );
  const [overall, setOverall] = useState('');
  const busy = inspection.isPending;

  const submit = () => {
    const payload = items
      .map((item) => {
        const row = rows[item.id];
        if (!row || row.condition.trim() === '') return null;
        return {
          returnItemId: item.id,
          condition: row.condition.trim(),
          result: row.result as 'resellable' | 'repairable' | 'write_off',
          notes: row.notes.trim() || undefined,
        };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null);
    if (payload.length === 0) return;
    inspection.mutate(
      { id: rmaId, items: payload, overallNotes: overall.trim() || undefined },
      {
        onSuccess: () => { toast.success(t('adminV84.rma.inspectionRecordedToast')); onDone(); },
        onError: fail,
      },
    );
  };

  return (
    <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="space-y-3">
      {items.length === 0 ? (
        <p className="text-caption text-ink-muted">{t('adminV84.rma.noItems')}</p>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => (
            <li key={item.id} className="space-y-2 rounded-control border border-border-subtle p-3">
              <p className="text-small font-medium">{item.productName ?? item.sku ?? item.id}</p>
              <div className="flex flex-wrap items-end gap-3">
                <FieldWrapper htmlFor={`cond-${item.id}`} label={t('adminV84.rma.condition')}>
                  <Input
                    id={`cond-${item.id}`}
                    value={rows[item.id]?.condition ?? ''}
                    maxLength={40}
                    onChange={(event) =>
                      setRows((prev) => ({ ...prev, [item.id]: { ...(prev[item.id] ?? { condition: '', result: 'resellable', notes: '' }), condition: event.target.value } }))
                    }
                  />
                </FieldWrapper>
                <FieldWrapper htmlFor={`res-${item.id}`} label={t('adminV84.rma.result')}>
                  <select
                    id={`res-${item.id}`}
                    className={retailSelectClass}
                    value={rows[item.id]?.result ?? 'resellable'}
                    onChange={(event) =>
                      setRows((prev) => ({ ...prev, [item.id]: { ...(prev[item.id] ?? { condition: '', result: 'resellable', notes: '' }), result: event.target.value } }))
                    }
                  >
                    {INSPECTION_RESULTS.map((value) => (
                      <option key={value} value={value}>{t(`adminV84.rma.results.${value}`)}</option>
                    ))}
                  </select>
                </FieldWrapper>
              </div>
              <FieldWrapper htmlFor={`note-${item.id}`} label={t('adminV84.rma.notes')}>
                <Input
                  id={`note-${item.id}`}
                  value={rows[item.id]?.notes ?? ''}
                  maxLength={1000}
                  onChange={(event) =>
                    setRows((prev) => ({ ...prev, [item.id]: { ...(prev[item.id] ?? { condition: '', result: 'resellable', notes: '' }), notes: event.target.value } }))
                  }
                />
              </FieldWrapper>
            </li>
          ))}
        </ul>
      )}
      <FieldWrapper htmlFor="inspection-overall" label={t('adminV84.rma.overallNotes')}>
        <Textarea
          id="inspection-overall"
          value={overall}
          maxLength={2000}
          rows={3}
          onChange={(event) => setOverall(event.target.value)}
        />
      </FieldWrapper>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={onDone} disabled={busy}>
          {t('adminV84.common.cancel')}
        </Button>
        <Button type="submit" size="sm" loading={busy} disabled={busy || items.length === 0}>
          {t('adminV84.common.save')}
        </Button>
      </div>
    </form>
  );
}

/**
 * Dispositions (§37): rows keyed by RETURN item id, with the six server types.
 * Multiple rows for one line are allowed, which is why this is a repeatable list
 * rather than one select per line.
 */
type DispositionRow = { returnItemId: string; dispositionType: string; quantity: string; notes: string };

function DispositionForm({ rmaId, items, onDone }: { rmaId: string; items: BackendReturnItem[]; onDone: () => void }) {
  const { t } = useTranslation();
  const fail = useFail();
  const dispositions = useRecordRmaDispositions();
  const [rows, setRows] = useState<DispositionRow[]>(() =>
    items.map((item) => ({
      returnItemId: item.id,
      dispositionType: 'resellable',
      quantity: String(toQty(item.receivedQty ?? item.approvedQty ?? item.requestedQty) ?? 0),
      notes: '',
    })),
  );
  const busy = dispositions.isPending;

  const patch = (index: number, next: Partial<DispositionRow>) =>
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...next } : row)));

  const submit = () => {
    const payload = rows
      .map((row) => {
        const quantity = toQty(row.quantity);
        if (quantity === null || quantity <= 0) return null;
        return {
          returnItemId: row.returnItemId,
          dispositionType: row.dispositionType,
          quantity,
          notes: row.notes.trim() || undefined,
        };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null);
    if (payload.length === 0) return;
    dispositions.mutate(
      { id: rmaId, dispositions: payload },
      {
        onSuccess: () => { toast.success(t('adminV84.rma.dispositionsRecordedToast')); onDone(); },
        onError: fail,
      },
    );
  };

  if (items.length === 0) {
    return <p className="text-caption text-ink-muted">{t('adminV84.rma.noItems')}</p>;
  }

  return (
    <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="space-y-3">
      <p className="text-caption text-ink-muted">{t('adminV84.rma.dispositionHint')}</p>
      <ul className="space-y-2">
        {rows.map((row, index) => (
          <li key={index} className="flex flex-wrap items-end gap-2 rounded-control border border-border-subtle p-3">
            <FieldWrapper htmlFor={`disp-item-${index}`} label={t('adminV84.rma.product')} className="min-w-40 flex-1">
              <select
                id={`disp-item-${index}`}
                className={retailSelectClass}
                value={row.returnItemId}
                onChange={(event) => patch(index, { returnItemId: event.target.value })}
              >
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.productName ?? item.sku ?? item.id}
                  </option>
                ))}
              </select>
            </FieldWrapper>
            <FieldWrapper htmlFor={`disp-type-${index}`} label={t('adminV84.rma.dispositionType')} className="min-w-36">
              <select
                id={`disp-type-${index}`}
                className={retailSelectClass}
                value={row.dispositionType}
                onChange={(event) => patch(index, { dispositionType: event.target.value })}
              >
                {DISPOSITION_TYPES.map((value) => (
                  <option key={value} value={value}>{t(`adminV84.rma.dispositionTypes.${value}`)}</option>
                ))}
              </select>
            </FieldWrapper>
            <FieldWrapper htmlFor={`disp-qty-${index}`} label={t('retail.quantity')} className="w-24">
              <Input
                id={`disp-qty-${index}`}
                type="number"
                min="0"
                step="0.001"
                value={row.quantity}
                onChange={(event) => patch(index, { quantity: event.target.value })}
              />
            </FieldWrapper>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={t('adminV84.rma.removeLine')}
              onClick={() => setRows((prev) => prev.filter((_, i) => i !== index))}
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() =>
          setRows((prev) => [...prev, { returnItemId: items[0]?.id ?? '', dispositionType: 'resellable', quantity: '1', notes: '' }])
        }
      >
        {t('adminV84.rma.addLine')}
      </Button>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={onDone} disabled={busy}>
          {t('adminV84.common.cancel')}
        </Button>
        <Button type="submit" size="sm" loading={busy} disabled={busy || rows.length === 0}>
          {t('adminV84.common.save')}
        </Button>
      </div>
    </form>
  );
}

/**
 * Restock (V8.3.2 §2). Only `resellable` dispositions without `restockedAt` can
 * move: RestockReturnItems filters on exactly that, so the list shows the eligible
 * rows and marks the rest as already executed instead of offering a dead button.
 */
function RestockForm({ data, onDone }: { data: BackendReturnRequest; onDone: () => void }) {
  const { t } = useTranslation();
  const fail = useFail();
  const lang = useLocale();
  const restock = useRestockRma();
  const eligible = (data.dispositions ?? []).filter(
    (row) => row.dispositionType === 'resellable' && !row.restockedAt,
  );
  const done = (data.dispositions ?? []).filter((row) => row.dispositionType === 'resellable' && row.restockedAt);
  const [selected, setSelected] = useState<string[]>(() => eligible.map((row) => row.id));
  const [warehouse, setWarehouse] = useState('');
  const busy = restock.isPending;

  const submit = () => {
    if (selected.length === 0) return;
    const raw = warehouse.trim();
    const warehouseId = raw === '' ? undefined : Number(raw);
    if (warehouseId !== undefined && (!Number.isInteger(warehouseId) || warehouseId <= 0)) return;
    restock.mutate(
      { id: data.id, input: { dispositionIds: selected, ...(warehouseId ? { warehouseId } : {}) } },
      {
        onSuccess: (result) => {
          // The cost is a sum over the restocked rows, and an uncosted order line
          // contributes 0 instead of an unknown — so a zero says nothing about value.
          // Only a positive figure is quoted; otherwise the toast states the quantity.
          toast.success(
            result.restock_cost_minor > 0
              ? t('adminV84.rma.restockedCostToast', {
                qty: result.restocked_qty,
                cost: formatMinor(result.restock_cost_minor),
              })
              : t('adminV84.rma.restockedToast', { qty: result.restocked_qty }),
          );
          onDone();
        },
        onError: fail,
      },
    );
  };

  if (eligible.length === 0) {
    return (
      <div className="space-y-2">
        <p className="text-caption text-ink-muted">{t('adminV84.rma.restockNothingEligible')}</p>
        {done.length > 0 && (
          <ul className="space-y-1 text-caption">
            {done.map((row) => (
              <li key={row.id} className="text-ink-muted">
                {t('adminV84.rma.restockedAt', { at: row.restockedAt ? formatDateTime(row.restockedAt, lang) : '—' })}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="space-y-3">
      <p className="text-caption text-ink-muted">{t('adminV84.rma.restockHint')}</p>
      <ul className="space-y-2">
        {eligible.map((row) => (
          <li key={row.id} className="flex items-center gap-2">
            <Checkbox
              id={`restock-${row.id}`}
              checked={selected.includes(row.id)}
              onCheckedChange={(value) =>
                setSelected((prev) => (value ? [...prev, row.id] : prev.filter((id) => id !== row.id)))
              }
            />
            <label htmlFor={`restock-${row.id}`} className="text-small">
              {t('adminV84.rma.dispositionRow', {
                type: t(`adminV84.rma.dispositionTypes.${row.dispositionType}`),
                qty: row.quantity,
              })}
            </label>
          </li>
        ))}
      </ul>
      <FieldWrapper htmlFor="restock-warehouse" label={t('adminV84.rma.warehouseOptional')}>
        <Input
          id="restock-warehouse"
          type="number"
          min="1"
          step="1"
          value={warehouse}
          onChange={(event) => setWarehouse(event.target.value)}
          placeholder={t('adminV84.rma.warehouseDefaultHint')}
          className="w-40"
        />
      </FieldWrapper>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={onDone} disabled={busy}>
          {t('adminV84.common.cancel')}
        </Button>
        <Button type="submit" size="sm" loading={busy} disabled={busy || selected.length === 0}>
          {t('adminV84.rma.restock')}
        </Button>
      </div>
    </form>
  );
}

/** Closing the RMA (§32/§39). The refund obligation is the server's decision. */
function CompleteStep({ id, rmaNumber, onDone }: { id: string; rmaNumber: string; onDone: () => void }) {
  const { t } = useTranslation();
  const fail = useFail();
  const complete = useCompleteRma();

  return (
    <ConfirmDialog
      open
      onOpenChange={(value) => { if (!value) onDone(); }}
      title={t('adminV84.rma.completeTitle')}
      description={t('adminV84.rma.completeDesc', { rma: rmaNumber })}
      loading={complete.isPending}
      onConfirm={() =>
        complete.mutate(id, {
          onSuccess: () => { toast.success(t('adminV84.rma.completedToast')); onDone(); },
          onError: fail,
        })
      }
    />
  );
}

/** Staff cancellation with a reason (§35). */
function CancelStep({ id, rmaNumber, onDone }: { id: string; rmaNumber: string; onDone: () => void }) {
  const { t } = useTranslation();
  const fail = useFail();
  const cancel = useCancelRma();
  const [reason, setReason] = useState('');

  const submit = () => {
    cancel.mutate(
      { id, reason: reason.trim() || undefined },
      {
        onSuccess: () => { toast.success(t('adminV84.rma.cancelledToast')); onDone(); },
        onError: fail,
      },
    );
  };

  return (
    <Dialog open onOpenChange={(value) => { if (!value) onDone(); }}>
      <DialogContent width="sm" className="lumex-admin-surface">
        <DialogHeader>
          <DialogTitle>{t('adminV84.rma.cancelTitle')}</DialogTitle>
        </DialogHeader>
        <DialogBody className="pt-0">
          <p className="mb-3 text-caption text-ink-muted">{t('adminV84.rma.cancelDesc', { rma: rmaNumber })}</p>
          <FieldWrapper htmlFor="rma-cancel-reason" label={t('adminV84.rma.cancelReason')}>
            <Input
              id="rma-cancel-reason"
              value={reason}
              maxLength={80}
              onChange={(event) => setReason(event.target.value)}
            />
          </FieldWrapper>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onDone} disabled={cancel.isPending}>
            {t('adminV84.common.close')}
          </Button>
          <Button type="button" loading={cancel.isPending} disabled={cancel.isPending} onClick={submit}>
            {t('adminV84.rma.cancel')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ─── Order-scoped panel (backend order detail) ────────────────────────── */

/**
 * The returns block of the backend order detail.
 *
 * `ReturnsSection` below it in OrderDetailPage writes the IndexedDB `returns`
 * collection, which is invisible to `ReturnEngine` and would leave the ledger, the
 * refund obligation and the restock untouched — exactly the silent mock fallback §01
 * forbids. This panel is the server-driven equivalent: it lists the order's real
 * RMAs and files a new one through the documented create path.
 *
 * Both halves need data the storefront `Order` shape does not carry, so they read the
 * raw projection: the list filter wants the NUMERIC order id, and the create payload
 * is keyed on `order_items.id`.
 */
export function BackendOrderReturnsPanel({ order, routeId }: { order: Order; routeId: string }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const label = useRmaStatusLabel();
  const role = useAuthStore((state) => state.role);
  const navigate = useNavigate();
  // Addressed by the route value (number OR order number, per Order::resolveRouteBinding)
  // so this reuses the raw-order query the page already warmed.
  const backendOrder = useBackendOrder(routeId);
  const eligibility = useServerReturnEligibility(routeId);
  const numericId = backendOrder.data?.id;
  const list = useOrderRmas(numericId);
  const [open, setOpen] = useState(false);

  // The server splits these: reading an RMA needs `returns`, filing one runs through
  // OrderPolicy::view, which the `orders` grant covers.
  const canList = can(role, 'returns');
  const canFile = can(role, 'orders');
  if (!canList && !canFile) return null;

  const rows = list.data?.items ?? [];
  const ineligibleReason = eligibility.data && !eligibility.data.eligible
    ? eligibility.data.reason
    : null;

  return (
    <div className="space-y-3 border-t border-border-subtle pt-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-caption font-semibold text-ink-muted">{t('adminV84.rma.orderTitle')}</p>
        {numericId && (
          <Button
            variant="ghost"
            size="sm"
            nativeButton={false}
            render={<Link to={`/admin/returns?orderId=${numericId}`} />}
            className="h-7 px-2 text-micro"
          >
            {t('adminV84.rma.viewOrderRmas')}
          </Button>
        )}
      </div>

      {!canList && (
        <p className="text-micro text-ink-muted">{t('adminV84.rma.readOnlyNotice')}</p>
      )}

      {canList && list.isPending && (
        <p className="text-micro text-ink-muted">{t('common.loading')}</p>
      )}

      {canList && !list.isPending && rows.length === 0 && (
        <p className="text-micro text-ink-muted">{t('adminV84.rma.orderEmpty')}</p>
      )}

      {canList && rows.length > 0 && (
        <ul className="space-y-1">
          {rows.map((rma) => (
            <li key={rma.id}>
              <Link
                to={`/admin/returns/${rma.id}`}
                className="flex items-center justify-between gap-2 rounded-control border border-border-subtle px-2 py-1.5 text-small hover:bg-surface-muted"
              >
                <span className="font-medium">{rma.rmaNumber}</span>
                <span className="flex items-center gap-2 text-micro text-ink-muted">
                  {rma.createdAt ? formatShortDate(rma.createdAt, lang) : '—'}
                  <StatusPill tone={RMA_TONES[rma.status] ?? 'neutral'}>{label(rma.status)}</StatusPill>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {canFile && !open && !ineligibleReason && eligibility.data?.eligible && (
        <Button type="button" variant="secondary" size="sm" className="w-full" onClick={() => setOpen(true)}>
          {t('adminV84.rma.createRma')}
        </Button>
      )}

      {canFile && ineligibleReason && (
        <p className="text-micro text-ink-muted">
          {t('adminV84.rma.ineligiblePrefix')}{' '}
          {INELIGIBLE_REASONS.includes(ineligibleReason)
            ? t(`adminV84.rma.ineligible.${ineligibleReason}`)
            : ineligibleReason}
          {typeof eligibility.data?.returnWindowDays === 'number' && eligibility.data.returnWindowDays > 0
            ? ` · ${t('adminV84.rma.windowDays', { days: eligibility.data.returnWindowDays })}`
            : ''}
        </p>
      )}

      {open && (
        <CreateRmaForm
          order={order}
          orderRef={routeId}
          lines={backendOrder.data?.items ?? []}
          windowDays={eligibility.data?.returnWindowDays}
          onClose={() => setOpen(false)}
          onCreated={(id) => { setOpen(false); navigate(`/admin/returns/${id}`); }}
        />
      )}
    </div>
  );
}

/**
 * Files an RMA on the customer's behalf (§34). The server validates quantities
 * against `fulfilled_qty` minus what other open RMAs already claim, which the client
 * cannot see from the list projection (it carries no items), so the form sends the
 * fulfilled amount and surfaces `quantity_exceeds_eligible` rather than guessing a cap.
 * The server also owns the reason-code vocabulary, so the field takes the operator's
 * code verbatim instead of offering a list the API does not define.
 */
function CreateRmaForm({
  order,
  orderRef,
  lines,
  windowDays,
  onClose,
  onCreated,
}: {
  order: Order;
  orderRef: string;
  lines: BackendOrderItem[];
  windowDays?: number;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { t } = useTranslation();
  const fail = useFail();
  const create = useCreateRma();
  const [returnType, setReturnType] = useState<(typeof RMA_TYPES)[number]>('commercial');
  const [reasonCode, setReasonCode] = useState('');
  const [resolution, setResolution] = useState<'' | 'refund' | 'exchange'>('refund');
  const [description, setDescription] = useState('');
  const [contactName, setContactName] = useState(order.customer.name ?? '');
  const [contactPhone, setContactPhone] = useState(order.customer.phone ?? '');
  const [contactEmail, setContactEmail] = useState(order.customer.email ?? '');
  const [picked, setPicked] = useState<Record<string, string>>({});

  const chosen = lines
    .filter((line) => picked[line.id] !== undefined && picked[line.id] !== '')
    .map((line) => ({ line, qty: toQty(picked[line.id]) }));

  // Contact is prefilled from the order, not left out: the endpoint falls back to
  // the acting user's own name and email, which on a staff filing would store the
  // operator instead of the customer.
  const canSubmit = reasonCode.trim().length > 0
    && chosen.length > 0
    && chosen.every((row) => row.qty !== null && row.qty > 0)
    && !create.isPending;

  const submit = () => {
    create.mutate(
      {
        orderId: orderRef,
        input: {
          returnType,
          reasonCode: reasonCode.trim(),
          items: chosen.map((row) => ({
            orderItemId: Number(row.line.id),
            requestedQty: row.qty as number,
          })),
          ...(resolution ? { resolutionRequested: resolution } : {}),
          ...(description.trim() ? { description: description.trim() } : {}),
          ...(contactName.trim() ? { contactName: contactName.trim() } : {}),
          ...(contactPhone.trim() ? { contactPhone: contactPhone.trim() } : {}),
          ...(contactEmail.trim() ? { contactEmail: contactEmail.trim() } : {}),
        },
      },
      {
        onSuccess: (result) => {
          toast.success(t('adminV84.rma.createdToast', { rma: result.return.rmaNumber }));
          onCreated(result.return.id);
        },
        onError: fail,
      },
    );
  };

  return (
    <form
      className="space-y-3 rounded-control border border-border-subtle p-3"
      onSubmit={(event) => { event.preventDefault(); if (canSubmit) submit(); }}
    >
      <p className="text-caption font-semibold text-ink-muted">{t('adminV84.rma.createTitle')}</p>
      {typeof windowDays === 'number' && windowDays > 0 && (
        <p className="text-micro text-ink-muted">{t('adminV84.rma.windowDays', { days: windowDays })}</p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FieldWrapper htmlFor="rma-create-type" label={t('adminV84.rma.type')}>
          <select
            id="rma-create-type"
            className={retailSelectClass}
            value={returnType}
            onChange={(event) => setReturnType(event.target.value as (typeof RMA_TYPES)[number])}
          >
            {RMA_TYPES.map((type) => (
              <option key={type} value={type}>{t(`adminV84.rma.types.${type}`)}</option>
            ))}
          </select>
        </FieldWrapper>
        <FieldWrapper
          htmlFor="rma-create-reason"
          label={t('adminV84.rma.reason')}
          hint={t('adminV84.rma.reasonCodeHint')}
        >
          <Input
            id="rma-create-reason"
            value={reasonCode}
            maxLength={40}
            onChange={(event) => setReasonCode(event.target.value)}
          />
        </FieldWrapper>
        <FieldWrapper htmlFor="rma-create-resolution" label={t('adminV84.rma.resolution')}>
          <select
            id="rma-create-resolution"
            className={retailSelectClass}
            value={resolution}
            onChange={(event) => setResolution(event.target.value as '' | 'refund' | 'exchange')}
          >
            <option value="">{t('adminV84.rma.resolutions.none')}</option>
            <option value="refund">{t('adminV84.rma.resolutions.refund')}</option>
            <option value="exchange">{t('adminV84.rma.resolutions.exchange')}</option>
          </select>
        </FieldWrapper>
      </div>

      <p className="text-caption font-semibold text-ink-muted">{t('adminV84.rma.createLinesHint')}</p>
      {lines.length === 0 ? (
        <p className="text-micro text-ink-muted">{t('adminV84.rma.noLines')}</p>
      ) : (
        <ul className="space-y-1">
          {lines.map((line) => {
            const selected = picked[line.id] !== undefined;
            return (
              <li key={line.id} className="flex items-center justify-between gap-2">
                <span className="min-w-0 flex-1 truncate text-small">
                  {line.name ?? line.sku ?? t('adminV84.common.unknownProduct')}
                  <span className="ml-1 text-micro text-ink-muted">
                    {t('adminV84.rma.fulfilledQtyValue', { qty: String(line.fulfilledQty) })}
                  </span>
                </span>
                {selected ? (
                  <Input
                    aria-label={t('adminV84.rma.requestedQtyValue', { product: line.name ?? line.sku ?? '' })}
                    className="h-8 w-20 text-right"
                    inputMode="decimal"
                    value={picked[line.id]}
                    onChange={(event) => setPicked((prev) => ({ ...prev, [line.id]: event.target.value }))}
                  />
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setPicked((prev) => ({ ...prev, [line.id]: String(line.fulfilledQty) }))}
                  >
                    {t('adminV84.rma.addLine')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <FieldWrapper htmlFor="rma-create-notes" label={t('adminV84.rma.description')}>
        <Textarea
          id="rma-create-notes"
          rows={2}
          maxLength={2000}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </FieldWrapper>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <FieldWrapper htmlFor="rma-create-name" label={t('adminV84.rma.contact')}>
          <Input
            id="rma-create-name"
            maxLength={120}
            value={contactName}
            onChange={(event) => setContactName(event.target.value)}
          />
        </FieldWrapper>
        <FieldWrapper htmlFor="rma-create-phone" label={t('adminV84.common.phone')}>
          <Input
            id="rma-create-phone"
            maxLength={40}
            value={contactPhone}
            onChange={(event) => setContactPhone(event.target.value)}
          />
        </FieldWrapper>
        <FieldWrapper htmlFor="rma-create-email" label={t('adminV84.common.email')}>
          <Input
            id="rma-create-email"
            type="email"
            maxLength={180}
            value={contactEmail}
            onChange={(event) => setContactEmail(event.target.value)}
          />
        </FieldWrapper>
      </div>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={create.isPending}>
          {t('adminV84.common.cancel')}
        </Button>
        <Button type="button" size="sm" loading={create.isPending} disabled={!canSubmit} onClick={submit}>
          {t('adminV84.rma.createRma')}
        </Button>
      </div>
    </form>
  );
}
