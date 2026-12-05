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
    <div className="space-y-3 border-b border-border-subtle pb-6">
      {breadcrumb && <div>{breadcrumb}</div>}
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="min-w-0 flex-1 space-y-1.5 sm:min-w-[16rem]">
          <h1 className="text-balance break-words font-heading text-h2 font-extrabold tracking-[-0.025em] text-ink">
            {title}
          </h1>
          {subtitle && (
            <p className="text-pretty break-words text-body text-ink-muted">{subtitle}</p>
          )}
        </div>
        {actions && (
          <div className="ml-auto flex min-w-0 shrink-0 flex-wrap items-center gap-2 sm:justify-end">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}
