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
    <Card className="rounded-md border-alabaster-200 bg-alabaster-50 shadow-1">
      <CardContent className="p-4 2xl:p-5">
        <div className="flex items-start justify-between gap-2.5">
          <p className="text-overline uppercase leading-snug text-ink-muted">
            {label}
          </p>
          <div className="flex size-8 shrink-0 items-center justify-center rounded-md border border-emerald-600/20 bg-emerald-50 text-emerald-700 2xl:size-9">
            <Icon className="size-4 2xl:size-[18px]" aria-hidden="true" />
          </div>
        </div>

        <p className="mt-2.5 font-mono text-[clamp(1.125rem,1.35vw,1.5rem)] leading-tight font-semibold tracking-tight whitespace-nowrap text-ink tabular-nums">
          {displayValue}
        </p>

        {(hasDelta || sublabel) && (
          <div className="mt-3.5 flex flex-wrap items-center gap-2 text-caption">
            {hasDelta && (
              <Badge
                variant="outline"
                className={cn(
                  'rounded-xs border font-mono tabular-nums',
                  isPositive
                    ? 'border-status-success/30 bg-status-success/10 text-status-success'
                    : 'border-status-danger/30 bg-status-danger/10 text-status-danger',
                )}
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
