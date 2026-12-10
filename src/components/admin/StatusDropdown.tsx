import { Check, ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ORDER_STATUSES, ORDER_TRANSITIONS } from '../../lib/constants';
import { cn, getLocalized } from '../../lib/utils';
import type { Locale, OrderStatus } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { StatusBadge } from './StatusBadge';

type StatusDropdownProps = {
  status: OrderStatus;
  onSelect: (nextStatus: OrderStatus) => void;
  disabled?: boolean;
};

const ALL_STATUSES: OrderStatus[] = [
  'new',
  'confirmed',
  'packed',
  'shipped',
  'delivered',
  'cancelled',
  'returned',
];

export function StatusDropdown({
  status,
  onSelect,
  disabled = false,
}: StatusDropdownProps) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const allowedNext = ORDER_TRANSITIONS[status] ?? [];

  if (disabled || allowedNext.length === 0) {
    return <StatusBadge status={status} dot />;
  }

  return (
    <div data-stop-row-click>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              data-stop-row-click
              className="group inline-flex min-h-9 items-center gap-1 rounded-full pr-2 transition-colors duration-(--motion-button) hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 motion-reduce:transition-none [@media(pointer:coarse)]:min-h-11"
            />
          }
        >
          <StatusBadge status={status} dot />
          <ChevronDown
            className="size-4 text-ink-muted transition-transform duration-(--motion-button) group-data-[state=open]:rotate-180 motion-reduce:transition-none motion-reduce:transform-none"
            aria-hidden="true"
          />
          <span className="sr-only"> — {t('admin.orders.detail.changeStatus')}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-48">
          {ALL_STATUSES.map((candidate) => {
            const isCurrent = candidate === status;
            const isAllowed = allowedNext.includes(candidate);
            const label = getLocalized(ORDER_STATUSES[candidate].label, lang);

            return (
              <DropdownMenuItem
                key={candidate}
                disabled={isCurrent || !isAllowed}
                title={
                  isCurrent
                    ? undefined
                    : !isAllowed
                      ? t('admin.orders.invalidTransition')
                      : undefined
                }
                onClick={() => {
                  if (isAllowed && !isCurrent) {
                    onSelect(candidate);
                  }
                }}
                className={cn(
                  'justify-between',
                  !isAllowed && !isCurrent && 'opacity-45',
                )}
              >
                <span className="truncate">{label}</span>
                {isCurrent && (
                  <Check className="size-3.5 shrink-0 text-emerald-700" />
                )}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
