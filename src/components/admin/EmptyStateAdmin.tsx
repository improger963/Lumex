import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';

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
    <div className="flex flex-col items-center justify-center rounded-card border border-border-subtle bg-surface px-5 py-10 text-center">
      <div className="mb-3 flex size-12 items-center justify-center rounded-control bg-emerald-50 text-emerald-700">
        <Inbox className="size-6" strokeWidth={1.75} aria-hidden="true" />
      </div>
      <h2 className="font-heading text-h4 font-bold text-ink">
        {title}
      </h2>
      {description && (
        <p className="mt-2 max-w-sm text-small text-ink-muted">
          {description}
        </p>
      )}
      {action && <div className="mt-4 flex max-w-full flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
