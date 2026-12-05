import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { AdminErrorBoundary } from './AdminErrorBoundary';
import { AdminPageHeader } from './AdminPageHeader';

type AdminPageProps = {
  title: string;
  subtitle?: string;
  breadcrumb?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
};

export function AdminPage({
  title,
  subtitle,
  breadcrumb,
  actions,
  children,
  className,
}: AdminPageProps) {
  return (
    <AdminErrorBoundary>
      <div className={cn('min-w-0 w-full space-y-6 lg:space-y-8', className)}>
        <AdminPageHeader
          title={title}
          subtitle={subtitle}
          breadcrumb={breadcrumb}
          actions={actions}
        />
        {children}
      </div>
    </AdminErrorBoundary>
  );
}
