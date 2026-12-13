import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { LogOut, MonitorSmartphone, ShieldCheck, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '../../../components/ui/card';
import { useFocusHeading } from '../../../hooks/useFocusHeading';
import { useLogoutAll, useRevokeSession, useSessions } from '../../../hooks/useAuth';
import { usePageSeo } from '../../../lib/seo';
import { cn } from '../../../lib/utils';
import { isBackendAuthMode } from '../../../services/http/client';
import type { AccountSession } from '../../../services/types';
import { useAuthStore } from '../../../store/authStore';

/** Short, conservative device label — never the full UA fingerprint. */
function describeDevice(userAgent: string | null, unknownLabel: string): string {
  if (!userAgent) return unknownLabel;
  const ua = userAgent.toLowerCase();
  const platform = ua.includes('windows')
    ? 'Windows'
    : ua.includes('mac os')
      ? 'macOS'
      : ua.includes('android')
        ? 'Android'
        : ua.includes('iphone') || ua.includes('ipad')
          ? 'iOS'
          : ua.includes('linux')
            ? 'Linux'
            : null;
  const browser = ua.includes('edg/')
    ? 'Edge'
    : ua.includes('firefox')
      ? 'Firefox'
      : ua.includes('chrome')
        ? 'Chrome'
        : ua.includes('safari')
          ? 'Safari'
          : null;
  if (browser && platform) return `${browser} · ${platform}`;
  return browser ?? platform ?? unknownLabel;
}

function formatMoment(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

/**
 * Active sessions and security information for the signed-in account.
 *
 * The demo store has no notion of server sessions, so the page states that
 * explicitly instead of pretending: session management is a backend-mode
 * capability (`GET/DELETE /api/v1/auth/sessions`).
 */
export function SessionsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const headingRef = useFocusHeading();
  const backend = isBackendAuthMode();
  const user = useAuthStore((s) => s.user);
  const sessionsQuery = useSessions();
  const revokeMutation = useRevokeSession();
  const logoutAllMutation = useLogoutAll();

  usePageSeo({
    title: t('account.sessions.title'),
    description: t('account.sessions.subtitle'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  const handleRevoke = async (session: AccountSession) => {
    try {
      await revokeMutation.mutateAsync(session.id);
      toast.success(t('account.sessions.revoked'));
      if (session.current) navigate('/', { replace: true });
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  const handleLogoutAll = async () => {
    try {
      await logoutAllMutation.mutateAsync();
      toast.success(t('account.sessions.revokeAllDone'));
      navigate('/', { replace: true });
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  const sessions = sessionsQuery.data ?? [];

  return (
    <div className="w-full max-w-3xl space-y-4">
      <Card>
        <CardHeader className="space-y-3 border-b border-border-subtle p-4 sm:p-6">
          <span className="flex size-12 items-center justify-center rounded-control bg-emerald-50 text-emerald-800">
            <MonitorSmartphone className="size-6" aria-hidden="true" strokeWidth={1.75} />
          </span>
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="font-heading text-section font-bold text-ink outline-none"
          >
            {t('account.sessions.title')}
          </h1>
          <CardDescription className="text-small text-ink-muted">
            {t('account.sessions.subtitle')}
          </CardDescription>
          {user?.emailVerified !== undefined ? (
            <p className="flex items-center gap-2 text-caption text-ink-muted">
              <ShieldCheck
                className={cn(
                  'size-4',
                  user.emailVerified ? 'text-status-success' : 'text-status-warning',
                )}
                aria-hidden="true"
              />
              {user.emailVerified
                ? t('account.sessions.emailVerified')
                : t('account.sessions.emailUnverified')}
            </p>
          ) : null}
        </CardHeader>

        <CardContent className="space-y-4 p-4 sm:p-6">
          {!backend ? (
            <p className="rounded-control bg-surface-muted px-3 py-2 text-small text-ink-muted">
              {t('account.sessions.demoNotice')}
            </p>
          ) : sessionsQuery.isError ? (
            <div className="space-y-3">
              <p className="text-small text-status-danger">{t('common.errorDescription')}</p>
              <Button variant="outline" size="sm" onClick={() => void sessionsQuery.refetch()}>
                {t('common.retry')}
              </Button>
            </div>
          ) : sessionsQuery.isLoading ? (
            <p className="text-small text-ink-muted">{t('common.loading')}</p>
          ) : sessions.length === 0 ? (
            <p className="text-small text-ink-muted">{t('account.sessions.empty')}</p>
          ) : (
            <ul className="divide-y divide-border-subtle">
              {sessions.map((session) => (
                <li
                  key={session.id}
                  className="flex flex-wrap items-start justify-between gap-3 py-3"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="flex flex-wrap items-center gap-2 text-small font-semibold text-ink">
                      <span className="break-words">
                        {describeDevice(session.userAgent, t('account.sessions.unknownDevice'))}
                      </span>
                      {session.current ? (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-micro font-bold text-emerald-800">
                          {t('account.sessions.current')}
                        </span>
                      ) : null}
                    </p>
                    <p className="text-caption text-ink-muted">
                      {t('account.sessions.created')}: {formatMoment(session.createdAt)} ·{' '}
                      {t('account.sessions.lastUsed')}: {formatMoment(session.lastUsedAt)}
                    </p>
                    <p className="text-caption text-ink-muted">
                      {t('account.sessions.expires')}: {formatMoment(session.expiresAt)}
                      {session.ipAddress ? ` · ${session.ipAddress}` : ''}
                    </p>
                    {session.current ? (
                      <p className="text-caption text-status-warning">
                        {t('account.sessions.revokeCurrentHint')}
                      </p>
                    ) : null}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-ink-muted hover:bg-status-danger/10 hover:text-status-danger"
                    disabled={revokeMutation.isPending}
                    onClick={() => void handleRevoke(session)}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                    <span>{t('account.sessions.revoke')}</span>
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {backend && sessions.length > 1 ? (
            <div className="border-t border-border-subtle pt-4">
              <Button
                variant="outline"
                className="min-h-11 border-status-danger/40 text-status-danger hover:bg-status-danger/10"
                loading={logoutAllMutation.isPending}
                onClick={() => void handleLogoutAll()}
              >
                <LogOut className="size-4" aria-hidden="true" />
                <span>{t('account.sessions.revokeAll')}</span>
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
