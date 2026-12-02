import { useEffect, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { useLumexReducedMotion } from '../../lib/motion';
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

function formatAnimatedValue(
  template: string,
  target: number,
  current: number,
  decimals: number,
): string {
  const match = template.match(/[\d\s.,]+/);
  if (!match || target <= 0) return template;
  const raw = match[0];
  if (decimals > 0) {
    const formattedDecimal = current.toFixed(decimals);
    return template.replace(raw.trim(), formattedDecimal);
  }
  const sepMatch = raw.match(/\d([^\d])\d/);
  const sep = sepMatch ? sepMatch[1] : '';
  const rounded = Math.round(current);
  const formattedNum = sep
    ? rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, sep)
    : rounded.toString();
  return template.replace(raw.trim(), formattedNum);
}

export function StatsCard({
  icon: Icon,
  label,
  value,
  delta,
  deltaLabel,
  sublabel,
}: StatsCardProps) {
  const prefersReduced = useLumexReducedMotion();
  const [displayValue, setDisplayValue] = useState(value);

  useEffect(() => {
    const cleanNumeric = value.replace(/[^\d.]/g, '');
    const target = cleanNumeric ? Number.parseFloat(cleanNumeric) : NaN;
    const decimals = cleanNumeric.includes('.')
      ? cleanNumeric.split('.')[1]?.length ?? 0
      : 0;
    if (prefersReduced || !Number.isFinite(target) || target <= 0) {
      setDisplayValue(value);
      return;
    }

    let rafId = 0;
    const duration = 800;
    const start = performance.now();

    const tick = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      if (progress >= 1) {
        setDisplayValue(value);
        return;
      }
      setDisplayValue(
        formatAnimatedValue(value, target, target * eased, decimals),
      );
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, prefersReduced]);

  const hasDelta = typeof delta === 'number' && !Number.isNaN(delta);
  const isPositive = (delta ?? 0) >= 0;

  return (
    <Card className="rounded-xl border-lumex-mist/85 bg-white">
      <CardContent className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <p className="truncate text-eyebrow uppercase text-lumex-stone">
              {label}
            </p>
            <p className="font-heading text-2xl font-bold tracking-tight text-lumex-graphite tabular-nums sm:text-h3">
              {displayValue}
            </p>
          </div>
          <div className="flex size-10 shrink-0 items-center justify-center rounded-md border border-lumex-mint/30 bg-lumex-mint-soft/75 text-lumex-mint-deep">
            <Icon className="size-5" aria-hidden="true" />
          </div>
        </div>

        {(hasDelta || sublabel) && (
          <div className="mt-4 flex flex-wrap items-center gap-2 text-caption">
            {hasDelta && (
              <Badge
                variant="outline"
                className={cn(
                  'border font-mono tabular-nums',
                  isPositive
                    ? 'border-lumex-success/35 bg-lumex-success/12 text-lumex-success-text'
                    : 'border-lumex-error/30 bg-lumex-error/12 text-lumex-error-text',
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
