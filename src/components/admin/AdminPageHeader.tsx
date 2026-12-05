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
      {/* Actions get their own row until the widest layout. Sharing one row at
          1280px squeezed long Armenian titles into two-line stacks and pushed
          descriptions to three lines, because the action cluster is ~650px on
          the dashboard. Stacked-by-default keeps every page's H1 on one line. */}
      <div className="flex flex-col gap-4 2xl:flex-row 2xl:items-end 2xl:justify-between">
        <div className="min-w-0 space-y-2">
          <h1 className="text-balance break-words font-heading text-h2 font-extrabold tracking-[-0.025em] text-ink">
            {title}
          </h1>
          {subtitle && (
            <p className="max-w-[76ch] text-pretty break-words text-body text-ink-muted">
              {subtitle}
            </p>
          )}
        </div>
        {actions && (
          <div className="flex min-w-0 flex-wrap items-center gap-2 2xl:ml-auto 2xl:shrink-0 2xl:justify-end">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}
