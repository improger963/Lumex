import { useTranslation } from 'react-i18next';
import { CheckCircle2, Clock, Home, Truck, XCircle, type LucideIcon } from 'lucide-react';
import { useLumexReducedMotion } from '../../lib/motion';
import { cn } from '../../lib/utils';
import type { OrderStatus } from '../../services/types';

const STEPS: { status: OrderStatus; labelKey: string; icon: LucideIcon }[] = [
  { status: 'new', labelKey: 'order.status.new', icon: Clock },
  { status: 'confirmed', labelKey: 'order.status.confirmed', icon: CheckCircle2 },
  { status: 'shipped', labelKey: 'order.status.shipped', icon: Truck },
  { status: 'delivered', labelKey: 'order.status.delivered', icon: Home },
];

function getStepIndex(status: OrderStatus): number {
  if (status === 'cancelled') return -1;
  const map: Record<OrderStatus, number> = {
    new: 0,
    confirmed: 1,
    shipped: 2,
    delivered: 3,
    cancelled: -1,
  };
  return map[status] ?? 0;
}

type OrderTimelineProps = {
  status: OrderStatus;
  note?: string;
};

export function OrderTimeline({ status, note }: OrderTimelineProps) {
  const { t } = useTranslation();
  const prefersReduced = useLumexReducedMotion();

  if (status === 'cancelled') {
    return (
      <div className="flex items-center gap-3 rounded-md border border-status-danger/25 bg-status-danger/10 p-4 text-status-danger">
        <XCircle className="size-6 shrink-0" strokeWidth={1.5} />
        <div>
          <p className="font-semibold">{t('order.status.cancelled')}</p>
          {note && <p className="text-small">{note}</p>}
        </div>
      </div>
    );
  }

  const currentStepIdx = getStepIndex(status);
  const progressPercent = (currentStepIdx / (STEPS.length - 1)) * 100;

  return (
    <div className="relative py-4">
      <div className="absolute top-1/2 right-8 left-8 hidden h-[2px] -translate-y-1/2 bg-alabaster-200 sm:block" />
      <div
        className={cn(
          'absolute top-1/2 left-8 hidden h-[2px] -translate-y-1/2 bg-emerald-600 sm:block',
          !prefersReduced && 'transition-all duration-300',
        )}
        style={{ width: `calc(${progressPercent}% - 4rem * ${progressPercent / 100})` }}
      />

      <div className="relative z-10 grid grid-cols-1 gap-6 sm:grid-cols-4">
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
                  'flex size-12 shrink-0 items-center justify-center rounded-md border',
                  !prefersReduced && 'transition-colors duration-200',
                  isDone
                    ? 'border-emerald-600 bg-emerald-600 text-alabaster-50 shadow-1'
                    : 'border-alabaster-300 bg-alabaster-50 text-ink-muted',
                  isCurrent &&
                    status !== 'delivered' &&
                    'ring-4 ring-emerald-500/20',
                )}
              >
                <Icon className="size-5" strokeWidth={1.5} />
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
  );
}
