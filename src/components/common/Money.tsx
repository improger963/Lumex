import { formatAmd, cn } from '../../lib/utils';

type MoneyProps = {
  amount?: number;
  value?: number;
  className?: string;
};

export function Money({ amount, value, className }: MoneyProps) {
  const resolved = amount ?? value ?? 0;
  return (
    <span
      className={cn('font-sans tabular-nums', className)}
      data-amd={Math.round(resolved)}
    >
      {formatAmd(resolved)}
    </span>
  );
}
