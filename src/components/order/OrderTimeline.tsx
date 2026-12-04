import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  Clock,
  Home,
  Package,
  RotateCcw,
  Truck,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { useLumexReducedMotion } from '../../lib/motion';
import { cn, formatDateTime } from '../../lib/utils';
import type {
  Locale,
  OrderStatus,
  OrderStatusHistoryEntry,
} from '../../services/types';
import { useUiStore } from '../../store/uiStore';

const STEPS: { status: OrderStatus; labelKey: string; icon: LucideIcon }[] = [
  { status: 'new', labelKey: 'order.status.new', icon: Clock },
  { status: 'confirmed', labelKey: 'order.status.confirmed', icon: CheckCircle2 },
  { status: 'packed', labelKey: 'order.status.packed', icon: Package },
  { status: 'shipped', labelKey: 'order.status.shipped', icon: Truck },
  { status: 'delivered', labelKey: 'order.status.delivered', icon: Home },
];

function getStepIndex(status: OrderStatus): number {
  const map: Record<OrderStatus, number> = {
    new: 0,
    confirmed: 1,
    packed: 2,
    shipped: 3,
    delivered: 4,
    cancelled: -1,
    returned: -1,
  };
  return map[status] ?? 0;
}

type OrderTimelineProps = {
  status: OrderStatus;
  note?: string;
  history?: OrderStatusHistoryEntry[];
  /** Frozen promised window, formatted for the current language. */
  promisedLabel?: string;
  /** True when an admin moved the promise after placement. */
  promisedAdjusted?: boolean;
};

export function OrderTimeline({
  status,
  note,
  history,
  promisedLabel,
  promisedAdjusted = false,
}: OrderTimelineProps) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const prefersReduced = useLumexReducedMotion();

  const deliveryCard = promisedLabel ? (
    <div
      data-testid="order-timeline-delivery"
      className="flex items-start gap-3 rounded-card border border-border-subtle bg-surface-muted/70 p-4"
    >
      <Truck className="mt-0.5 size-5 shrink-0 text-emerald-700" strokeWidth={1.75} />
      <div className="min-w-0 space-y-0.5">
        <p className="text-caption font-semibold uppercase tracking-wider text-ink-muted">
          {t(promisedAdjusted ? 'delivery.order.promisedAdjusted' : 'delivery.order.promisedTitle')}
        </p>
        <p className="text-small font-semibold text-ink">
          {t('delivery.order.deliveryEntry', { range: promisedLabel })}
        </p>
      </div>
    </div>
  ) : null;

  if (status === 'cancelled' || status === 'returned') {
    const isReturned = status === 'returned';
    return (
      <div className="space-y-3">
        {deliveryCard}
        <div
          className={cn(
            'flex items-center gap-3 rounded-card border p-4',
            isReturned
              ? 'border-status-warning/30 bg-status-warning/10 text-lumex-warning-text'
              : 'border-status-danger/25 bg-status-danger/10 text-lumex-error-text',
          )}
        >
          {isReturned ? (
            <RotateCcw className="size-6 shrink-0" strokeWidth={1.75} />
          ) : (
            <XCircle className="size-6 shrink-0" strokeWidth={1.75} />
          )}
          <div>
            <p className="font-semibold">
              {t(isReturned ? 'order.status.returned' : 'order.status.cancelled')}
            </p>
            {note && <p className="text-small whitespace-pre-line">{note}</p>}
          </div>
        </div>
        {history && history.length > 0 && (
          <OrderHistoryList history={history} lang={lang} />
        )}
      </div>
    );
  }

  const currentStepIdx = getStepIndex(status);
  const progressPercent = (currentStepIdx / (STEPS.length - 1)) * 100;

  return (
    <div className="space-y-4">
      {deliveryCard}
      <div className="relative py-4">
        <div className="absolute top-1/2 right-8 left-8 hidden h-[2px] -translate-y-1/2 rounded-full bg-border-subtle sm:block" />
        <div
          className={cn(
            'absolute top-1/2 left-8 hidden h-[2px] -translate-y-1/2 rounded-full bg-emerald-600 sm:block',
            !prefersReduced && 'transition-all duration-300',
          )}
          style={{
            width: `calc(${progressPercent}% - 4rem * ${progressPercent / 100})`,
          }}
        />

        <div className="relative z-10 grid grid-cols-1 gap-6 sm:grid-cols-5">
          {STEPS.map((step, idx) => {
            const isDone = idx <= currentStepIdx;
            const isCurrent = idx === currentStepIdx;
            const Icon = step.icon;

            return (
              <div
                key={step.status}
                className="flex items-center gap-4 text-left sm:flex-col sm:gap-2 sm:text-center"
              >
                <div
                  className={cn(
                    'flex size-11 shrink-0 items-center justify-center rounded-full border',
                    !prefersReduced && 'transition-colors duration-200',
                    isDone
                      ? 'border-emerald-700 bg-emerald-700 text-white shadow-1'
                      : 'border-border-strong bg-surface text-ink-muted',
                    isCurrent &&
                      status !== 'delivered' &&
                      'ring-4 ring-emerald-500/20',
                  )}
                >
                  <Icon className="size-5" strokeWidth={1.75} />
                </div>
                <p
                  className={cn(
                    'text-small font-semibold',
                    isCurrent || isDone ? 'text-ink' : 'text-ink-muted',
                  )}
                >
                  {t(step.labelKey)}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {history && history.length > 0 && (
        <OrderHistoryList history={history} lang={lang} />
      )}
    </div>
  );
}

function OrderHistoryList({
  history,
  lang,
}: {
  history: OrderStatusHistoryEntry[];
  lang: Locale;
}) {
  const { t } = useTranslation();
  return (
    <div className="rounded-card border border-border-subtle bg-surface-muted/70 p-4">
      <p className="mb-2 text-caption font-semibold uppercase tracking-wider text-ink-muted">
        {t('accountExtra.statusTimelineTitle')}
      </p>
      <ul className="space-y-1.5 text-caption text-ink">
        {history.map((entry, idx) => {
          const isDelivery = entry.kind === 'delivery';
          return (
            <li
              key={`${entry.kind ?? 'status'}-${entry.status}-${entry.changedAt}-${idx}`}
              className="flex flex-wrap items-center justify-between gap-2"
            >
              <span className={cn('font-medium', isDelivery && 'inline-flex items-center gap-1.5')}>
                {isDelivery && <Truck className="size-3.5 shrink-0 text-emerald-700" aria-hidden="true" />}
                <span>
                  {isDelivery
                    ? entry.note
                      ? t('delivery.order.adjustedEntry', { range: entry.note })
                      : t('delivery.order.promisedTitle')
                    : t(`order.status.${entry.status}`)}
                  {!isDelivery && entry.changedBy ? ` — ${entry.changedBy}` : ''}
                </span>
              </span>
              <span className="text-ink-muted tabular-nums">
                {formatDateTime(entry.changedAt, lang)}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
