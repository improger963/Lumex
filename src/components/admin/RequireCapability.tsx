import { useEffect, useRef, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  ROUTE_CAPABILITY_MAP,
  can,
  type Capability,
} from '../../lib/permissions';
import { useAuthStore } from '../../store/authStore';

/**
 * Route-level capability guard for the admin area. Resolves the current pathname
 * against `ROUTE_CAPABILITY_MAP` (the same data the sidebar reads) and sends a
 * staff member without the capability to /403. `null` means "any staff member";
 * `undefined` (unmapped route) is allowed because AdminLayout already gates for
 * staff authentication.
 */
export function capabilityForPath(
  pathname: string,
): Capability | null | undefined {
  const segments = pathname.split('/').filter(Boolean);
  const rest = segments[0] === 'admin' ? segments.slice(1) : segments;
  if (rest.length === 0) return ROUTE_CAPABILITY_MAP[''] ?? null;
  if (rest.length > 1) {
    const pair = rest.slice(0, 2).join('/');
    if (pair in ROUTE_CAPABILITY_MAP) return ROUTE_CAPABILITY_MAP[pair];
  }
  return ROUTE_CAPABILITY_MAP[rest[0]];
}

export function RequireCapability({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const location = useLocation();
  const role = useAuthStore((s) => s.role);
  const notifiedRef = useRef<string | null>(null);

  const required = capabilityForPath(location.pathname);
  const denied = required ? !can(role, required) : false;

  useEffect(() => {
    if (denied && notifiedRef.current !== location.pathname) {
      notifiedRef.current = location.pathname;
      toast.error(t('admin.guard.managerDenied'));
    }
  }, [denied, location.pathname, t]);

  if (denied) {
    return <Navigate to="/403" replace />;
  }

  return <>{children}</>;
}
