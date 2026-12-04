import { useEffect, useRef, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { UserRole } from '../../services/types';
import { useAuthStore } from '../../store/authStore';

type RequireAdminRoleProps = {
  allowed: UserRole[];
  children: ReactNode;
};

export function RequireAdminRole({ allowed, children }: RequireAdminRoleProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const role = useAuthStore((s) => s.role);
  const notifiedRef = useRef(false);

  const isStaff = Boolean(user && (role === 'admin' || role === 'manager'));
  const isAllowed = Boolean(user && role && allowed.includes(role));

  useEffect(() => {
    if (isStaff && !isAllowed && !notifiedRef.current) {
      notifiedRef.current = true;
      toast.error(t('admin.guard.managerDenied'));
    }
  }, [isStaff, isAllowed, t]);

  if (!isStaff) {
    const nextTarget = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/admin/login?next=${nextTarget}`} replace />;
  }

  if (!isAllowed) {
    return <Navigate to="/403" replace />;
  }

  return <>{children}</>;
}
