import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { cn } from '../../lib/utils';

export type AdminBreadcrumbItem = {
  label: string;
  to?: string;
};

type AdminBreadcrumbProps = {
  items: AdminBreadcrumbItem[];
  className?: string;
};

export function AdminBreadcrumb({ items, className }: AdminBreadcrumbProps) {
  if (items.length === 0) return null;

  return (
    <nav aria-label="Breadcrumb" className={cn('min-w-0', className)}>
      <ol className="flex flex-wrap items-center gap-1 text-caption text-lumex-stone">
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          return (
            <Fragment key={`${item.label}-${idx}`}>
              {idx > 0 && (
                <li aria-hidden="true" className="text-lumex-silver">
                  <ChevronRight className="size-3.5" />
                </li>
              )}
              <li className="min-w-0">
                {item.to && !isLast ? (
                  <Link
                    to={item.to}
                    className="rounded-sm transition-colors hover:text-lumex-mint-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint"
                  >
                    {item.label}
                  </Link>
                ) : (
                  <span
                    aria-current={isLast ? 'page' : undefined}
                    className={cn(
                      'truncate',
                      isLast && 'font-medium text-lumex-graphite',
                    )}
                  >
                    {item.label}
                  </span>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
