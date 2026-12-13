import type { ReactNode } from 'react';
import { PackageOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/utils';

type EmptyStateProps = {
  title?: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
  compact?: boolean;
};

export function EmptyState({ title, description, action, icon, compact = false }: EmptyStateProps) {
  const { t } = useTranslation();

  return (
    <div className={cn('flex flex-col items-center justify-center rounded-card bg-surface-muted px-6 text-center animate-in fade-in-0 duration-(--motion-hover) motion-reduce:animate-none', compact ? 'py-8' : 'py-12')}>
      <div className="mb-5 text-ink-muted">
        {icon ?? <PackageOpen className="size-7" aria-hidden="true" />}
      </div>
      <h2 className="font-heading text-h4 font-bold text-ink">
        {title ?? t('common.emptyTitle')}
      </h2>
      <p className="mt-2 max-w-sm text-small text-ink-muted">
        {description ?? t('common.emptyDescription')}
      </p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
