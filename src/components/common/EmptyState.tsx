import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { PackageOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLumexReducedMotion } from '../../lib/motion';

type EmptyStateProps = {
  title?: string;
  description?: string;
  action?: ReactNode;
};

export function EmptyState({ title, description, action }: EmptyStateProps) {
  const { t } = useTranslation();
  const prefersReduced = useLumexReducedMotion();

  return (
    <div className="flex flex-col items-center justify-center rounded-card border border-dashed border-border-strong bg-surface px-6 py-16 text-center shadow-1">
      <motion.div
        animate={prefersReduced ? undefined : { y: [-3, 3, -3] }}
        transition={
          prefersReduced
            ? undefined
            : { duration: 3, repeat: Infinity, ease: 'easeInOut' }
        }
        className="mb-4 flex size-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-700"
      >
        <PackageOpen className="size-7" aria-hidden="true" />
      </motion.div>
      <h2 className="font-heading text-h4 font-bold text-ink">
        {title ?? t('common.emptyTitle')}
      </h2>
      <p className="mt-1.5 max-w-sm text-small text-ink-muted">
        {description ?? t('common.emptyDescription')}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
