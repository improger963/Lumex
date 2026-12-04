import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Truck } from 'lucide-react';
import { toast } from 'sonner';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { usePromisedLabel } from '../../hooks/useDelivery';
import { useAdminAdjustOrderPromise } from '../../hooks/admin/useAdminOrders';
import {
  formatDeliveryDate,
  isPromiseAtRisk,
  isPromiseOverdue,
} from '../../lib/delivery';
import { cn } from '../../lib/utils';
import { ApiError, type Locale, type Order } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { FieldWrapper } from '../common/FieldWrapper';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';

type OrderPromiseCardProps = {
  order: Order;
};

/**
 * Admin view of the frozen delivery promise: shows the stored window, flags a
 * late or at-risk order, and lets a manager/admin move the date with a reason.
 * The adjustment is audited and notifies the customer through the outbox.
 */
export function OrderPromiseCard({ order }: OrderPromiseCardProps) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const { data: settings } = useStoreSettings();
  const adjustMutation = useAdminAdjustOrderPromise();

  const promisedLabel = usePromisedLabel(
    order.promisedMinDate && order.promisedMaxDate
      ? {
          minDate: order.promisedMinDate,
          maxDate: order.promisedMaxDate,
          mode: order.promisedMode,
        }
      : null,
  );

  const isLate = isPromiseOverdue(order, new Date(), settings);
  const atRisk = !isLate && isPromiseAtRisk(order, 2, new Date(), settings);

  const [open, setOpen] = useState(false);
  const [minDate, setMinDate] = useState(order.promisedMinDate ?? '');
  const [maxDate, setMaxDate] = useState(order.promisedMaxDate ?? '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const openDialog = () => {
    setMinDate(order.promisedMinDate ?? '');
    setMaxDate(order.promisedMaxDate ?? '');
    setReason('');
    setError(null);
    setOpen(true);
  };

  const handleSubmit = async () => {
    if (!minDate || !maxDate) {
      setError(t('delivery.order.adjustInvalidRange'));
      return;
    }
    if (minDate > maxDate) {
      setError(t('delivery.order.adjustInvalidRange'));
      return;
    }
    if (reason.trim().length < 3) {
      setError(t('delivery.order.adjustReasonRequired'));
      return;
    }
    try {
      await adjustMutation.mutateAsync({
        id: order.id,
        minDate,
        maxDate,
        reason: reason.trim(),
        expectedVersion: order.version,
      });
      toast.success(t('delivery.order.adjustSuccess'));
      setOpen(false);
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'REASON_REQUIRED'
          ? t('delivery.order.adjustReasonRequired')
          : t('common.error'),
      );
    }
  };

  return (
    <Card
      data-testid="admin-order-promise"
      className="rounded-card border-border-subtle bg-surface shadow-1"
    >
      <CardHeader className="border-b border-border-subtle pb-3">
        <CardTitle className="flex items-center gap-2 font-heading text-base font-bold text-ink">
          <Truck className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />
          <span>{t('delivery.order.promisedTitle')}</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 pt-4 text-small">
        {promisedLabel ? (
          <div className="space-y-1">
            <p className="font-semibold text-ink">{promisedLabel}</p>
            {order.promisedMinDate && order.promisedMaxDate && (
              <p className="text-caption text-ink-muted tabular-nums">
                {formatDeliveryDate(order.promisedMinDate, lang)} –{' '}
                {formatDeliveryDate(order.promisedMaxDate, lang)}
              </p>
            )}
          </div>
        ) : (
          <p className="text-caption text-ink-muted">
            {t('delivery.label.notAvailable')}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {isLate && (
            <Badge variant="destructive" className="text-[11px]">
              {t('delivery.order.late')}
            </Badge>
          )}
          {atRisk && (
            <Badge variant="warning" className="text-[11px]">
              {t('delivery.order.atRisk')}
            </Badge>
          )}
          {order.promisedAdjustedAt && (
            <Badge variant="outline" className="text-[11px]">
              {t('delivery.order.promisedAdjusted')}
            </Badge>
          )}
        </div>

        {order.promisedAdjustmentReason && (
          <p className="rounded-control border border-border-subtle bg-surface-muted px-3 py-2 text-caption text-ink-muted">
            {order.promisedAdjustmentReason}
          </p>
        )}

        <Button
          type="button"
          variant="secondary"
          size="sm"
          className={cn('w-full sm:w-auto')}
          onClick={openDialog}
        >
          {t('delivery.order.adjustTitle')}
        </Button>
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('delivery.order.adjustTitle')}</DialogTitle>
            <DialogDescription>{order.id}</DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FieldWrapper
                label={t('delivery.admin.leadMin')}
                htmlFor="promise-min-date"
              >
                <Input
                  id="promise-min-date"
                  type="date"
                  value={minDate}
                  onChange={(e) => {
                    setMinDate(e.target.value);
                    if (error) setError(null);
                  }}
                  className="h-11"
                />
              </FieldWrapper>
              <FieldWrapper
                label={t('delivery.admin.leadMax')}
                htmlFor="promise-max-date"
              >
                <Input
                  id="promise-max-date"
                  type="date"
                  value={maxDate}
                  onChange={(e) => {
                    setMaxDate(e.target.value);
                    if (error) setError(null);
                  }}
                  className="h-11"
                />
              </FieldWrapper>
            </div>

            <FieldWrapper
              label={t('delivery.order.adjustReason')}
              htmlFor="promise-reason"
            >
              <Textarea
                id="promise-reason"
                rows={3}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={t('delivery.order.adjustReasonPlaceholder')}
              />
            </FieldWrapper>

            {error && <p className="text-caption text-status-danger">{error}</p>}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setOpen(false)}
              disabled={adjustMutation.isPending}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              onClick={() => void handleSubmit()}
              loading={adjustMutation.isPending}
            >
              {t('delivery.order.adjustSubmit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
