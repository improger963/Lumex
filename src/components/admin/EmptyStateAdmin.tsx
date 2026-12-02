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
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-lumex-mist bg-white px-6 py-12 text-center shadow-soft">
      <svg
        viewBox="0 0 80 64"
        fill="none"
        aria-hidden="true"
        className="mb-4 h-14 w-18 text-lumex-stone"
      >
        <rect
          x="12"
          y="16"
          width="56"
          height="36"
          rx="6"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path d="M12 26H68" stroke="currentColor" strokeWidth="1.5" />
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
      <h2 className="font-heading text-base font-semibold text-lumex-graphite">
        {title}
      </h2>
      {description && (
        <p className="mt-1 max-w-sm text-small text-lumex-stone">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
