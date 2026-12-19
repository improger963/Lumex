import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { PageLoader } from '../common/PageLoader';
import { useAuthStore } from '../../store/authStore';

export function RequireAuth({ children }: { children: ReactNode }) {
  const user = useAuthStore((s) => s.user);
  const location = useLocation();
  const sessionStatus = useAuthStore((s) => s.sessionStatus);

  if (sessionStatus === 'pending') return <PageLoader />;
  if (!user || sessionStatus !== 'authenticated') {
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/login?next=${next}`} replace />;
  }

  return <>{children}</>;
}
