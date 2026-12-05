import type { ReactNode } from 'react';

type EmptyStateAdminProps = {
  title: string;
  description?: string;
  action?: ReactNode;
};

export function EmptyStateAdmin({
  title,
  description,
  action,
}: EmptyStateAdminProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-card border border-dashed border-border-strong bg-surface px-6 py-12 text-center shadow-1">
      <div className="mb-4 flex size-16 items-center justify-center rounded-full bg-surface-muted text-ink-muted">
        <svg
          viewBox="0 0 80 64"
          fill="none"
          aria-hidden="true"
          className="h-11 w-14 text-ink-muted"
        >
          <rect
            x="12"
            y="16"
            width="56"
            height="36"
            rx="8"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path d="M12 26H68" stroke="currentColor" strokeWidth="1.75" />
          <path
            d="M32 16V11C32 9.34315 33.3431 8 35 8H45C46.6569 8 48 9.34315 48 11V16"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path
            d="M40 33L41.8 38.2L47 40L41.8 41.8L40 47L38.2 41.8L33 40L38.2 38.2L40 33Z"
            className="fill-emerald-600"
          />
        </svg>
      </div>
      <h2 className="font-heading text-h4 font-bold text-ink">
        {title}
      </h2>
      {description && (
        <p className="mt-1.5 max-w-sm text-small text-ink-muted">
          {description}
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
