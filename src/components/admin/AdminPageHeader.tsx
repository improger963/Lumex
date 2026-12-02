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
    <div className="space-y-2 border-b border-lumex-mist pb-5">
      {breadcrumb && <div>{breadcrumb}</div>}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-lumex-graphite sm:text-4xl">
            {title}
          </h1>
          {subtitle && (
            <p className="text-small text-lumex-stone">{subtitle}</p>
          )}
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
        )}
      </div>
    </div>
  );
}
