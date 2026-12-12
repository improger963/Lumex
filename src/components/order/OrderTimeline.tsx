import { useState } from 'react';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  Home,
  Package,
  RotateCcw,
  Truck,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { LUMEX_SPRING, useLumexReducedMotion } from '../../lib/motion';
import { cn, formatDateTime } from '../../lib/utils';
import { CollapseRegion } from '../common/MotionPrimitives';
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
      <Truck className="mt-1 size-5 shrink-0 text-emerald-700" strokeWidth={1.75} aria-hidden="true" />
      <div className="min-w-0 space-y-1">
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
        <div
          className={cn(
            'flex items-center gap-3 rounded-card border p-4',
            isReturned
              ? 'border-status-warning/30 bg-status-warning/10 text-lumex-warning-text'
              : 'border-status-danger/25 bg-status-danger/10 text-lumex-error-text',
          )}
        >
          {isReturned ? (
            <RotateCcw className="size-6 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <XCircle className="size-6 shrink-0" strokeWidth={1.75} aria-hidden="true" />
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
        <div aria-hidden="true" className="absolute top-[38px] right-[10%] left-[10%] hidden h-[2px] rounded-full bg-border-subtle sm:block" />
        <div
          className={cn(
            'absolute top-[38px] left-[10%] hidden h-[2px] rounded-full bg-emerald-700 sm:block',
            !prefersReduced && 'transition-[width] duration-(--motion-standard)',
          )}
          aria-hidden="true"
          style={{
            width: `calc(${progressPercent}% * 0.8)`,
          }}
        />

        <ol className="relative z-10 grid grid-cols-1 gap-4 sm:grid-cols-5 sm:gap-0">
          {STEPS.map((step, idx) => {
            const isDone = idx <= currentStepIdx;
            const isCurrent = idx === currentStepIdx;
            const Icon = step.icon;
            const event = history?.slice().reverse().find((entry) => entry.kind !== 'delivery' && entry.status === step.status);

            return (
              <li
                key={step.status}
                aria-current={isCurrent ? 'step' : undefined}
                className="flex items-center gap-4 text-left sm:flex-col sm:gap-2 sm:px-1 sm:text-center"
              >
                <motion.div
                  initial={false}
                  animate={isCurrent && !prefersReduced ? { scale: 1.06 } : { scale: 1 }}
                  transition={prefersReduced ? { duration: 0 } : LUMEX_SPRING.snappy}
                  className={cn(
                    'flex size-11 shrink-0 items-center justify-center rounded-full border',
                    !prefersReduced && 'transition-colors duration-(--motion-standard)',
                    isCurrent
                      ? 'border-emerald-700 bg-emerald-700 text-white shadow-1'
                      : isDone
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-border-strong bg-surface text-ink-muted',
                    isCurrent &&
                      status !== 'delivered' &&
                      'ring-4 ring-emerald-500/20',
                  )}
                >
                  <Icon className="size-5" strokeWidth={1.75} aria-hidden="true" />
                </motion.div>
                <div className="min-w-0 space-y-1">
                  <p className={cn('text-small font-semibold', isCurrent || isDone ? 'text-ink' : 'text-ink-muted')}>
                    {t(step.labelKey)}
                  </p>
                  {event && <time dateTime={event.changedAt} className="block text-caption text-ink-muted tabular-nums">{formatDateTime(event.changedAt, lang)}</time>}
                </div>
              </li>
            );
          })}
        </ol>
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
  const [expanded, setExpanded] = useState(true);
  return (
    <div className="rounded-card border border-border-subtle bg-surface-muted/70 p-4">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-caption font-semibold uppercase tracking-wider text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
      >
        <span>{t('accountExtra.statusTimelineTitle')}</span>
        <ChevronDown
          className={cn(
            'size-4 shrink-0 transition-transform duration-(--motion-standard) ease-out motion-reduce:transition-none',
            expanded && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>
      <CollapseRegion open={expanded} initial={false}>
        <ul className="mt-2 divide-y divide-border-subtle text-small text-ink">
          {history.map((entry, idx) => {
            const isDelivery = entry.kind === 'delivery';
            return (
              <li
                key={`${entry.kind ?? 'status'}-${entry.status}-${entry.changedAt}-${idx}`}
                className="flex flex-wrap items-start justify-between gap-2 py-3 first:pt-0 last:pb-0"
              >
                <span className={cn('font-medium', isDelivery && 'inline-flex items-center gap-2')}>
                  {isDelivery && <Truck className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />}
                  <span>
                    {isDelivery
                      ? entry.note
                        ? t('delivery.order.adjustedEntry', { range: entry.note })
                        : t('delivery.order.promisedTitle')
                      : t(`order.status.${entry.status}`)}
                    {!isDelivery && entry.changedBy ? ` — ${entry.changedBy}` : ''}
                  </span>
                </span>
                <time dateTime={entry.changedAt} className="text-caption text-ink-muted tabular-nums">
                  {formatDateTime(entry.changedAt, lang)}
                </time>
              </li>
            );
          })}
        </ul>
      </CollapseRegion>
    </div>
  );
}
