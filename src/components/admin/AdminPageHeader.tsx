import type { ReactNode } from 'react';

type AdminPageHeaderProps = {
  title: string;
  subtitle?: string;
  breadcrumb?: ReactNode;
  actions?: ReactNode;
};

export function AdminPageHeader({
  title,
  subtitle,
  breadcrumb,
  actions,
}: AdminPageHeaderProps) {
  return (
    <div className="space-y-2 border-b border-border-subtle pb-5">
      {breadcrumb && <div>{breadcrumb}</div>}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h1 className="break-words font-heading text-2xl font-extrabold tracking-[-0.02em] text-ink sm:text-3xl">
            {title}
          </h1>
          {subtitle && (
            <p className="break-words text-small text-ink-muted">{subtitle}</p>
          )}
        </div>
        {actions && (
          <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-2">{actions}</div>
        )}
      </div>
    </div>
  );
}
