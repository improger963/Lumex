import type { LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { cn } from '../../lib/utils';
import { Badge } from '../ui/badge';
import { Card, CardContent } from '../ui/card';

type StatsCardProps = {
  icon: LucideIcon;
  label: string;
  value: string;
  delta?: number | null;
  deltaLabel?: string;
  sublabel?: string;
  to?: string;
};

export function StatsCard({
  icon: Icon,
  label,
  value,
  delta,
  deltaLabel,
  sublabel,
  to,
}: StatsCardProps) {

  const hasDelta = typeof delta === 'number' && !Number.isNaN(delta);
  const isPositive = (delta ?? 0) >= 0;

  return (
    <Card className={cn('relative min-w-0 h-full', to && 'transition-colors duration-150 hover:border-emerald-200')}>
      <CardContent className="min-w-0 p-4 2xl:p-5">
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 flex-1 break-words text-small font-medium text-ink-muted">
            {label}
          </p>
          <div className="flex size-10 shrink-0 items-center justify-center rounded-control border border-emerald-100 bg-emerald-50 text-emerald-700">
            <Icon className="size-5" strokeWidth={1.75} aria-hidden="true" />
          </div>
        </div>

        <p className="mt-3 break-words font-heading text-metric text-ink tabular-nums">
          {value}
        </p>
        {to && <Link to={to} className="absolute inset-0 rounded-card" aria-label={`${label}: ${value}`} />}

        {(hasDelta || sublabel) && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-caption">
            {hasDelta && (
              <Badge
                variant={isPositive ? 'success' : 'destructive'}
                className="font-sans text-micro font-semibold tabular-nums"
              >
                {isPositive ? '+' : ''}
                {Math.round(delta!)}%
              </Badge>
            )}
            {(deltaLabel || sublabel) && (
              <span className="text-ink-muted">{sublabel ?? deltaLabel}</span>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
