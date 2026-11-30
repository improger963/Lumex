import type { ReactNode } from 'react';
import { PackageOpen } from 'lucide-react';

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
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-lumex-mist bg-white px-6 py-12 text-center">
      <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-lumex-amber-soft text-lumex-graphite">
        <PackageOpen className="size-6" />
      </div>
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
