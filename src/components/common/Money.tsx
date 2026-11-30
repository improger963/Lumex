import { formatAmd, cn } from '../../lib/utils';

type MoneyProps = {
  amount: number;
  className?: string;
};

export function Money({ amount, className }: MoneyProps) {
  return (
    <span className={cn('font-mono tabular-nums', className)}>
      {formatAmd(amount)}
    </span>
  );
}
