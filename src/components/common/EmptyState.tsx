import type { ReactNode } from 'react';
import { motion } from 'motion/react';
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
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-lumex-mist bg-lumex-white px-6 py-12 text-center">
      <motion.div
        animate={prefersReduced ? undefined : { y: [-3, 3, -3] }}
        transition={
          prefersReduced
            ? undefined
            : { duration: 3, repeat: Infinity, ease: 'easeInOut' }
        }
        className="mb-4"
      >
        <svg
          viewBox="0 0 80 64"
          fill="none"
          aria-hidden="true"
          className="h-16 w-20 text-lumex-stone"
        >
          <rect
            x="10"
            y="16"
            width="60"
            height="38"
            rx="6"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path
            d="M10 26H70"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path
            d="M32 16V11C32 9.34315 33.3431 8 35 8H45C46.6569 8 48 9.34315 48 11V16"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path
            d="M40 33L41.8 38.2L47 40L41.8 41.8L40 47L38.2 41.8L33 40L38.2 38.2L40 33Z"
            className="fill-lumex-mint"
          />
        </svg>
      </motion.div>
      <h2 className="font-heading text-base font-semibold text-lumex-graphite">
        {title ?? t('common.emptyTitle')}
      </h2>
      <p className="mt-1 max-w-sm text-small text-lumex-stone">
        {description ?? t('common.emptyDescription')}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
