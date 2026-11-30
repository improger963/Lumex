import type { LucideIcon } from 'lucide-react';
import { Badge } from '../ui/badge';
import { Card, CardContent } from '../ui/card';
import { cn } from '../../lib/utils';

type StatsCardProps = {
  icon: LucideIcon;
  label: string;
  value: string;
  delta?: number | null;
  deltaLabel?: string;
  sublabel?: string;
};

export function StatsCard({
  icon: Icon,
  label,
  value,
  delta,
  deltaLabel,
  sublabel,
}: StatsCardProps) {
  const hasDelta = typeof delta === 'number' && !Number.isNaN(delta);
  const isPositive = (delta ?? 0) >= 0;

  return (
    <Card className="border-lumex-mist bg-white shadow-soft">
      <CardContent className="p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p className="text-caption font-medium text-lumex-stone truncate">
              {label}
            </p>
            <p className="font-mono text-2xl font-bold text-lumex-graphite tabular-nums">
              {value}
            </p>
          </div>
          <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-lumex-amber-soft text-lumex-graphite">
            <Icon className="size-5" />
          </div>
        </div>

        {(hasDelta || sublabel) && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-caption">
            {hasDelta && (
              <Badge
                variant="outline"
                className={cn(
                  'border font-mono tabular-nums',
                  isPositive
                    ? 'border-lumex-success/35 bg-lumex-success/15 text-lumex-graphite'
                    : 'border-lumex-error/30 bg-lumex-error/15 text-[#8A2B22]',
                )}
              >
                {isPositive ? '+' : ''}
                {Math.round(delta!)}%
              </Badge>
            )}
            {(deltaLabel || sublabel) && (
              <span className="text-lumex-stone">{sublabel ?? deltaLabel}</span>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
