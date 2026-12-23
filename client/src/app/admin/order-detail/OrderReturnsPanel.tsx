import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Check, ChevronDown, ChevronUp, Package, Plus, X } from 'lucide-react';
import { retailSelectClass } from '../../../components/admin/RetailFormGuard';
import { ConfirmDialog } from '../../../components/admin/ConfirmDialog';
import { StatusPill, type StatusPillTone } from '../../../components/admin/StatusPill';
import { FieldWrapper } from '../../../components/common/FieldWrapper';
import { Button } from '../../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/card';
import { Checkbox } from '../../../components/ui/checkbox';
import { Input } from '../../../components/ui/input';
import { Textarea } from '../../../components/ui/textarea';
import {
  useAuthorizeRma,
  useBackendOrder,
  useCancelRma,
  useCancelRefund,
  useApproveRefund,
  useExecuteRefund,
  useCompleteRma,
  useCreateRefund,
  useCreateRma,
  useOrderRmas,
  useRecordRmaDispositions,
  useRecordRmaInspection,
  useRecordRmaReceipt,
  useRestockRma,
  useRma,
  useServerReturnEligibility,
} from '../../../features/admin';
import { can } from '../../../lib/permissions';
import { formatMinor } from '../../../lib/minor';
import { formatDateTime, formatShortDate } from '../../../lib/utils';
import { useAuthStore } from '../../../store/authStore';
import { useUiStore } from '../../../store/uiStore';
import type {
  BackendRefund,
  BackendReturnItem,
  BackendReturnRequest,
} from '../../../services/http/commerce';
import type { BackendOrderItem } from '../../../services/http/orders';
import type { Locale, Order } from '../../../services/types';

/**
 * Phase 03 §4 — returns live on the order detail page.
 *
 * This panel replaced the standalone RMA console: every pipeline verb maps to the
 * same ReturnEngine endpoint it used from the console, but the workflow is now
 * order-linked end to end, so nothing deep-links to a separate returns surface.
 *
 * Payload keying is the part that must not be guessed (mirrors the console):
 * `approvedQuantities` and receipt `quantities` are keyed by the ORDER item id,
 * while inspection and disposition rows are keyed by the RETURN item id. Restock
 * takes disposition ids and only `resellable`, not-yet-restocked rows can move —
 * damaged or rejected units never return to sellable stock. Refund money verbs
 * stay gated on `returns.refund`, separate from the `returns` read/operate grant.
 */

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

const REFUND_TONES: Record<string, StatusPillTone> = {
  requested: 'warning',
  pending_execution: 'info',
  processing: 'info',
  succeeded: 'success',
  failed: 'danger',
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
 * Which pipeline verbs the server will actually accept for a given state. Each
 * line mirrors a guard in `ReturnEngine` / `RestockReturnItems` verbatim, so the
 * panel can never offer a verb that only comes back `invalid_state_for_*`.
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

/** Labels resolve against the documented state set; an unknown state is shown verbatim. */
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
 * means "not filled in", so callers refuse to submit rather than silently
 * approving or receiving nothing.
 */
function toQty(raw: string): number | null {
  if (raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/** A line without a snapshot total is unknown money, never zero (§32). */
function formatMinorOrEmpty(minor: number | null | undefined): string {
  return minor === null || minor === undefined ? '—' : formatMinor(minor);
}

/* ─── Pipeline forms (inline, one open verb at a time) ─────────────────── */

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
      className="space-y-3 rounded-control bg-surface-muted p-3"
    >
      <p className="text-caption font-semibold">{t('adminV84.rma.approveTitle')}</p>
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
    <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="space-y-3 rounded-control bg-surface-muted p-3">
      <p className="text-caption font-semibold">{t('adminV84.rma.rejectTitle')}</p>
      <FieldWrapper htmlFor={`reject-reason-${rmaId}`} label={t('adminV84.rma.rejectReason')}>
        <Input
          id={`reject-reason-${rmaId}`}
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

/** Receipt (§36) — keyed by order item id, defaulting to what was approved. */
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
    <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="space-y-3 rounded-control bg-surface-muted p-3">
      <p className="text-caption font-semibold">{t('adminV84.rma.receiptTitle')}</p>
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
 * the server's three-result vocabulary. The result is the operator's statement
 * about whether the unit CAN return to sellable stock; dispositions then record
 * it, and only `resellable` rows are ever restocked.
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
    <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="space-y-3 rounded-control bg-surface-muted p-3">
      <p className="text-caption font-semibold">{t('adminV84.rma.inspectionTitle')}</p>
      {items.length === 0 ? (
        <p className="text-caption text-ink-muted">{t('adminV84.rma.noItems')}</p>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => (
            <li key={item.id} className="space-y-2 rounded-control border border-border-subtle bg-surface p-3">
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
      <FieldWrapper htmlFor={`inspection-overall-${rmaId}`} label={t('adminV84.rma.overallNotes')}>
        <Textarea
          id={`inspection-overall-${rmaId}`}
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
 * Multiple rows for one line are allowed, which is why this is a repeatable list.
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
    <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="space-y-3 rounded-control bg-surface-muted p-3">
      <p className="text-caption font-semibold">{t('adminV84.rma.dispositionTitle')}</p>
      <p className="text-caption text-ink-muted">{t('adminV84.rma.dispositionHint')}</p>
      <ul className="space-y-2">
        {rows.map((row, index) => (
          <li key={index} className="flex flex-wrap items-end gap-2 rounded-control border border-border-subtle bg-surface p-3">
            <FieldWrapper htmlFor={`disp-item-${rmaId}-${index}`} label={t('adminV84.rma.product')} className="min-w-40 flex-1">
              <select
                id={`disp-item-${rmaId}-${index}`}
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
            <FieldWrapper htmlFor={`disp-type-${rmaId}-${index}`} label={t('adminV84.rma.dispositionType')} className="min-w-36">
              <select
                id={`disp-type-${rmaId}-${index}`}
                className={retailSelectClass}
                value={row.dispositionType}
                onChange={(event) => patch(index, { dispositionType: event.target.value })}
              >
                {DISPOSITION_TYPES.map((value) => (
                  <option key={value} value={value}>{t(`adminV84.rma.dispositionTypes.${value}`)}</option>
                ))}
              </select>
            </FieldWrapper>
            <FieldWrapper htmlFor={`disp-qty-${rmaId}-${index}`} label={t('retail.quantity')} className="w-24">
              <Input
                id={`disp-qty-${rmaId}-${index}`}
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
 * move: RestockReturnItems filters on exactly that, so damaged/defective/quarantine
 * rows are never offered as sellable stock. Restock stays possible after completion.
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
      <div className="space-y-2 rounded-control bg-surface-muted p-3">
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
    <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="space-y-3 rounded-control bg-surface-muted p-3">
      <p className="text-caption font-semibold">{t('adminV84.rma.restockTitle')}</p>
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
      <FieldWrapper htmlFor={`restock-warehouse-${data.id}`} label={t('adminV84.rma.warehouseOptional')}>
        <Input
          id={`restock-warehouse-${data.id}`}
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

  return (
    <ConfirmDialog
      open
      onOpenChange={(value) => { if (!value) onDone(); }}
      title={t('adminV84.rma.cancelTitle')}
      description={t('adminV84.rma.cancelDesc', { rma: rmaNumber })}
      confirmLabel={t('adminV84.rma.cancel')}
      loading={cancel.isPending}
      onConfirm={() =>
        cancel.mutate(
          { id, reason: reason.trim() || undefined },
          {
            onSuccess: () => { toast.success(t('adminV84.rma.cancelledToast')); onDone(); },
            onError: fail,
          },
        )
      }
    >
      <FieldWrapper htmlFor={`rma-cancel-reason-${id}`} label={t('adminV84.rma.cancelReason')}>
        <Input
          id={`rma-cancel-reason-${id}`}
          value={reason}
          maxLength={80}
          onChange={(event) => setReason(event.target.value)}
        />
      </FieldWrapper>
    </ConfirmDialog>
  );
}

/* ─── Refund obligations (§4) ───────────────────────────────────────────── */

/**
 * One obligation row with its two-step money verbs. Approve/execute/cancel are
 * the server's state machine (requested → pending_execution → succeeded/failed);
 * they render only for `returns.refund`, and amounts are never edited here —
 * RefundEngine fences against collected − refunded − reserved and rejects an
 * amount above the remaining refundable total.
 */
function ObligationRow({ refund }: { refund: BackendRefund }) {
  const { t } = useTranslation();
  const fail = useFail();
  const role = useAuthStore((state) => state.role);
  const lang = useLocale();
  const canRefund = can(role, 'returns.refund');
  const approve = useApproveRefund();
  const execute = useExecuteRefund();
  const cancel = useCancelRefund();
  const busy = approve.isPending || execute.isPending || cancel.isPending;

  const isTerminal = ['succeeded', 'failed', 'cancelled'].includes(refund.status);
  // The channel follows what the server says exists: a provider refund needs the
  // original intent; without one the settlement is a recorded bank transfer.
  const channel: 'provider' | 'manual_bank' = refund.paymentIntentId ? 'provider' : 'manual_bank';

  return (
    <li className="space-y-2 rounded-control border border-border-subtle p-3">
      <div className="flex flex-wrap items-center gap-2 text-small">
        <span className="font-semibold">#{refund.id}</span>
        <StatusPill tone={REFUND_TONES[refund.status] ?? 'neutral'} dot>
          {t(`adminV84.refunds.status.${refund.status}`)}
        </StatusPill>
        <span className="tabular-nums">{formatMinor(refund.amountMinor)}</span>
        <span className="text-caption text-ink-muted">
          {t(`adminV84.refunds.sources.${refund.source}`)}
        </span>
        {refund.executedAt && (
          <span className="ml-auto text-caption text-ink-muted">
            {formatDateTime(refund.executedAt, lang)}
          </span>
        )}
      </div>
      {refund.executionMethod && (
        <p className="text-caption text-ink-muted">
          {t('adminV84.refunds.executionMethod')}: {t(`adminV84.refunds.execution.${refund.executionMethod}`)}
        </p>
      )}
      {canRefund && !isTerminal && (
        <div className="flex flex-wrap gap-2">
          {refund.status === 'requested' && (
            <Button
              size="sm"
              loading={approve.isPending}
              disabled={busy}
              onClick={() =>
                approve.mutate(refund.id, {
                  onSuccess: () => toast.success(t('adminV84.refunds.approved')),
                  onError: fail,
                })
              }
            >
              {t('adminV84.refunds.approve')}
            </Button>
          )}
          {(refund.status === 'pending_execution' || refund.status === 'processing') && (
            <Button
              size="sm"
              loading={execute.isPending}
              disabled={busy}
              onClick={() =>
                execute.mutate(
                  { id: refund.id, executionMethod: channel },
                  {
                    onSuccess: () => toast.success(t('adminV84.refunds.executed')),
                    onError: fail,
                  },
                )
              }
            >
              {t('adminV84.refunds.execute')}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() =>
              cancel.mutate(
                { id: refund.id, reason: 'staff_cancel' },
                {
                  onSuccess: () => toast.success(t('adminV84.refunds.cancelledToast')),
                  onError: fail,
                },
              )
            }
          >
            {t('adminV84.refunds.cancelObligation')}
          </Button>
        </div>
      )}
      {!canRefund && (
        <p className="text-micro text-ink-muted">{t('adminV84.refunds.readOnlyNotice')}</p>
      )}
    </li>
  );
}

/**
 * Raise an obligation for this return (§4). The amount starts from the server's
 * own refundable figure — the eligibility projection — and the engine fences the
 * rest; the form never estimates money on the client.
 */
function ObligationCreateForm({
  rma,
  numericOrderId,
  refundableMinor,
  onDone,
}: {
  rma: BackendReturnRequest;
  numericOrderId: string;
  refundableMinor: number | null;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const fail = useFail();
  const create = useCreateRefund();
  const [amount, setAmount] = useState(
    refundableMinor === null ? '' : String(refundableMinor / 100),
  );
  const amountMinor = Math.round(Number(amount.replace(/[^\d.]/g, '') || 0) * 100);
  const busy = create.isPending;

  const submit = () => {
    if (!Number.isInteger(amountMinor) || amountMinor <= 0) return;
    create.mutate(
      {
        orderId: Number(numericOrderId),
        source: 'customer_return',
        amountMinor,
        returnRequestId: Number(rma.id),
      },
      {
        onSuccess: (row) => {
          toast.success(t('adminV84.refunds.created', { id: row.refund.id }));
          onDone();
        },
        onError: fail,
      },
    );
  };

  return (
    <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="space-y-3 rounded-control bg-surface-muted p-3">
      <p className="text-caption font-semibold">{t('adminV84.rma.createObligation')}</p>
      <FieldWrapper htmlFor={`obligation-amount-${rma.id}`} label={t('adminV84.common.amount')} required>
        <Input
          id={`obligation-amount-${rma.id}`}
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          placeholder="0.00"
        />
      </FieldWrapper>
      {refundableMinor !== null && (
        <p className="text-caption text-ink-muted">
          {t('adminV84.rma.refundableValue', { amount: formatMinor(refundableMinor) })}
        </p>
      )}
      <p className="text-caption text-ink-muted">{t('adminV84.refunds.amountHint')}</p>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={onDone} disabled={busy}>
          {t('adminV84.common.cancel')}
        </Button>
        <Button type="submit" size="sm" loading={busy} disabled={busy || amountMinor <= 0}>
          {t('adminV84.common.save')}
        </Button>
      </div>
    </form>
  );
}

/* ─── Return detail (expandable) ────────────────────────────────────────── */

function ReturnDetail({ rmaId, numericOrderId }: { rmaId: string; numericOrderId: string }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const qty = useQtyFormat();
  const role = useAuthStore((state) => state.role);
  const canWork = can(role, 'returns');
  const canRefund = can(role, 'returns.refund');
  const rma = useRma(rmaId);
  const eligibility = useServerReturnEligibility(numericOrderId);
  const [verb, setVerb] = useState<RmaVerb | 'obligation' | null>(null);

  const data = rma.data?.return;
  if (rma.isError) {
    return (
      <p className="text-caption text-lumex-error-text" role="alert">
        {t('common.error')}
      </p>
    );
  }
  if (!data) {
    return <p className="text-caption text-ink-muted">{t('common.loading')}</p>;
  }

  const items = data.items ?? [];
  const restockable = (data.dispositions ?? []).some(
    (row) => row.dispositionType === 'resellable' && !row.restockedAt,
  );
  const acts = rmaAffordances(data.status, restockable);
  const canAct = Object.values(acts).some(Boolean);
  const itemName = new Map<string, string>();
  for (const item of items) itemName.set(item.id, item.productName ?? item.sku ?? item.id);

  return (
    <div className="space-y-4">
      {/* Request summary */}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-small md:grid-cols-4">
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
        {data.description && (
          <div className="col-span-2 md:col-span-3">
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
        {data.contactName && (
          <div>
            <dt className="text-caption text-ink-muted">{t('adminV84.rma.contact')}</dt>
            <dd>{[data.contactName, data.contactPhone, data.contactEmail].filter(Boolean).join(' · ')}</dd>
          </div>
        )}
      </dl>

      {/* Items */}
      <section aria-label={t('adminV84.rma.items')} className="space-y-1">
        <p className="text-caption font-semibold text-ink-muted">{t('adminV84.rma.items')}</p>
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
      </section>

      {/* Evidence */}
      {(data.receipts?.length || data.inspections?.length || data.dispositions?.length) ? (
        <section aria-label={t('adminV84.rma.evidence')} className="space-y-3">
          <p className="text-caption font-semibold text-ink-muted">{t('adminV84.rma.evidence')}</p>
          {(data.receipts?.length ?? 0) > 0 && (
            <ul className="space-y-1 text-caption text-ink-muted">
              {(data.receipts ?? []).map((receipt) => (
                <li key={receipt.id}>
                  {t('adminV84.rma.receivedAt', {
                    at: receipt.receivedAt ? formatDateTime(receipt.receivedAt, lang) : '—',
                  })}
                </li>
              ))}
            </ul>
          )}
          {(data.inspections?.length ?? 0) > 0 && (
            <ul className="space-y-1 text-caption">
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
                  {inspection.overallNotes?.summary && <p className="mt-1">{inspection.overallNotes.summary}</p>}
                </li>
              ))}
            </ul>
          )}
          {(data.dispositions?.length ?? 0) > 0 && (
            <table className="w-full text-small">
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
          )}
        </section>
      ) : null}

      {/* Refund obligation (§4) */}
      <section aria-label={t('adminV84.rma.refundObligation')} className="space-y-2">
        <p className="text-caption font-semibold text-ink-muted">{t('adminV84.rma.refundObligation')}</p>
        {data.refund ? (
          <ul className="space-y-2">
            <ObligationRow refund={data.refund} />
          </ul>
        ) : (
          <p className="text-caption text-ink-muted">{t('adminV84.rma.noObligation')}</p>
        )}
        {canRefund && !data.refund && ['completed', 'refund_pending'].includes(data.status) && (
          verb === 'obligation' ? (
            <ObligationCreateForm
              rma={data}
              numericOrderId={numericOrderId}
              refundableMinor={eligibility.data?.refundableMinor ?? null}
              onDone={() => setVerb(null)}
            />
          ) : (
            <Button size="sm" variant="secondary" onClick={() => setVerb('obligation')}>
              {t('adminV84.rma.createObligation')}
            </Button>
          )
        )}
      </section>

      {/* Pipeline actions */}
      <section aria-label={t('adminV84.rma.actions')} className="space-y-3 border-t border-border-subtle pt-3">
        <p className="text-caption font-semibold text-ink-muted">{t('adminV84.rma.actions')}</p>
        {!canWork && (
          <p className="text-micro text-ink-muted">{t('adminV84.rma.readOnlyNotice')}</p>
        )}
        {canWork && !canAct && (
          <p className="text-micro text-ink-muted">{t('adminV84.rma.terminalNotice')}</p>
        )}
        {canWork && canAct && verb === null && (
          <div className="flex flex-wrap gap-2">
            {acts.authorize && (
              <Button size="sm" onClick={() => setVerb('authorize')}>
                <Check className="size-4" aria-hidden="true" />
                {t('adminV84.rma.approve')}
              </Button>
            )}
            {acts.reject && (
              <Button size="sm" variant="secondary" onClick={() => setVerb('reject')}>
                <X className="size-4" aria-hidden="true" />
                {t('adminV84.rma.reject')}
              </Button>
            )}
            {acts.receipt && (
              <Button size="sm" onClick={() => setVerb('receipt')}>
                <Package className="size-4" aria-hidden="true" />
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
        {canWork && verb === 'authorize' && <ApproveForm rmaId={data.id} items={items} onDone={() => setVerb(null)} />}
        {canWork && verb === 'reject' && <RejectForm rmaId={data.id} onDone={() => setVerb(null)} />}
        {canWork && verb === 'receipt' && <ReceiptForm rmaId={data.id} items={items} onDone={() => setVerb(null)} />}
        {canWork && verb === 'inspection' && <InspectionForm rmaId={data.id} items={items} onDone={() => setVerb(null)} />}
        {canWork && verb === 'dispositions' && <DispositionForm rmaId={data.id} items={items} onDone={() => setVerb(null)} />}
        {canWork && verb === 'restock' && <RestockForm data={data} onDone={() => setVerb(null)} />}
        {canWork && verb === 'complete' && (
          <CompleteStep id={data.id} rmaNumber={data.rmaNumber} onDone={() => setVerb(null)} />
        )}
        {canWork && verb === 'cancel' && (
          <CancelStep id={data.id} rmaNumber={data.rmaNumber} onDone={() => setVerb(null)} />
        )}
      </section>
    </div>
  );
}

/* ─── File a return (§34 path, order-linked) ────────────────────────────── */

/**
 * Files an RMA on the customer's behalf. The server validates quantities against
 * `fulfilled_qty` minus what other open RMAs already claim, so the form sends the
 * picked amount and surfaces `quantity_exceeds_eligible` rather than guessing a
 * cap. The reason-code vocabulary is the server's, so the field takes the
 * operator's code verbatim.
 */
function FileReturnForm({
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
        <FieldWrapper htmlFor="ret-return-type" label={t('adminV84.rma.type')}>
          <select
            id="ret-return-type"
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
          htmlFor="ret-reason"
          label={t('adminV84.rma.reason')}
          hint={t('adminV84.rma.reasonCodeHint')}
        >
          <Input
            id="ret-reason"
            value={reasonCode}
            maxLength={40}
            onChange={(event) => setReasonCode(event.target.value)}
          />
        </FieldWrapper>
        <FieldWrapper htmlFor="ret-resolution" label={t('adminV84.rma.resolution')}>
          <select
            id="ret-resolution"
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
                    aria-label={t('adminV84.rma.requestedQtyValue', { qty: String(line.fulfilledQty) })}
                    className="h-11 w-20 text-right"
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

      <FieldWrapper htmlFor="ret-description" label={t('adminV84.rma.description')}>
        <Textarea
          id="ret-description"
          rows={2}
          maxLength={2000}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </FieldWrapper>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <FieldWrapper htmlFor="ret-contact-name" label={t('adminV84.rma.contact')}>
          <Input
            id="ret-contact-name"
            maxLength={120}
            value={contactName}
            onChange={(event) => setContactName(event.target.value)}
          />
        </FieldWrapper>
        <FieldWrapper htmlFor="ret-contact-phone" label={t('adminV84.common.phone')}>
          <Input
            id="ret-contact-phone"
            maxLength={40}
            value={contactPhone}
            onChange={(event) => setContactPhone(event.target.value)}
          />
        </FieldWrapper>
        <FieldWrapper htmlFor="ret-contact-email" label={t('adminV84.common.email')}>
          <Input
            id="ret-contact-email"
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

/* ─── Panel ─────────────────────────────────────────────────────────────── */

export function OrderReturnsPanel({
  routeId,
  order,
}: {
  /** Route value the raw-order query is keyed on (numeric id or order number). */
  routeId: string;
  /** Normalized storefront projection, for the customer contact prefill. */
  order: Order;
}) {
  const { t } = useTranslation();
  const lang = useLocale();
  const label = useRmaStatusLabel();
  const role = useAuthStore((state) => state.role);
  const backendOrder = useBackendOrder(routeId);
  const eligibility = useServerReturnEligibility(routeId);
  const numericId = backendOrder.data?.id;
  const list = useOrderRmas(numericId);
  const [filing, setFiling] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  // The server splits these: reading/operating an RMA needs `returns`, filing one
  // runs through OrderPolicy::view, which the `orders` grant covers.
  const canList = can(role, 'returns');
  const canFile = can(role, 'orders');
  if (!canList && !canFile) return null;

  const rows = list.data?.items ?? [];
  const ineligibleReason = eligibility.data && !eligibility.data.eligible
    ? eligibility.data.reason
    : null;

  return (
    <Card className="no-print rounded-card border-border-subtle bg-surface shadow-1">
      <CardHeader className="border-b border-border-subtle pb-3">
        <CardTitle>{t('adminV84.rma.orderTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 pt-4">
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
          <ul className="space-y-3">
            {rows.map((rma) => {
              const open = expanded === rma.id;
              return (
                <li key={rma.id} className="rounded-control border border-border-subtle">
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setExpanded(open ? null : rma.id)}
                    className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left text-small hover:bg-surface-muted"
                  >
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{rma.rmaNumber}</span>
                      <StatusPill tone={RMA_TONES[rma.status] ?? 'neutral'} dot>{label(rma.status)}</StatusPill>
                      <span className="text-caption text-ink-muted">{t(`adminV84.rma.types.${rma.returnType}`)}</span>
                    </span>
                    <span className="flex items-center gap-2 text-caption text-ink-muted">
                      {rma.createdAt ? formatShortDate(rma.createdAt, lang) : '—'}
                      {open
                        ? <ChevronUp className="size-4" aria-hidden="true" />
                        : <ChevronDown className="size-4" aria-hidden="true" />}
                    </span>
                  </button>
                  {open && numericId && (
                    <div className="border-t border-border-subtle p-3">
                      <ReturnDetail rmaId={rma.id} numericOrderId={numericId} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {canFile && !filing && !ineligibleReason && eligibility.data?.eligible && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="w-full"
            onClick={() => setFiling(true)}
          >
            <Plus className="size-4" aria-hidden="true" />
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

        {canFile && filing && (
          <FileReturnForm
            order={order}
            orderRef={routeId}
            lines={backendOrder.data?.items ?? []}
            windowDays={eligibility.data?.returnWindowDays}
            onClose={() => setFiling(false)}
            onCreated={(id) => {
              setFiling(false);
              setExpanded(id);
              void list.refetch();
            }}
          />
        )}
      </CardContent>
    </Card>
  );
}
