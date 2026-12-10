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
    <Card
      className={cn(
        'relative h-full min-h-[9.5rem] min-w-0 shadow-0',
        to &&
          'transition-[transform,border-color,box-shadow] duration-(--motion-hover) hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-1 focus-within:ring-2 focus-within:ring-emerald-600 motion-reduce:hover:translate-y-0',
      )}
    >
      <CardContent className="min-w-0 p-4 2xl:p-5">
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 flex-1 break-words text-small font-medium text-ink-secondary">
            {label}
          </p>
          <div className="shrink-0 pt-0.5 text-brand-800">
            <Icon className="size-5" strokeWidth={1.75} aria-hidden="true" />
          </div>
        </div>

        <p className="mt-4 break-words font-heading text-metric text-ink tabular-nums">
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
