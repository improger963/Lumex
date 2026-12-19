import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { LanguageSwitch } from '../../components/common/LanguageSwitch';
import { PresenceFade } from '../../components/common/MotionPrimitives';
import { Logo } from '../../components/layout/Logo';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { useLogin } from '../../hooks/useAuth';
import { getSafeRedirectPath } from '../../lib/authRedirect';
import { usePageSeo } from '../../lib/seo';
import { loginFormSchema, type LoginFormValues } from '../../lib/validation';
import { api } from '../../services/apiClient';
import { getApiTransport } from '../../services/http/client';
import { ApiError } from '../../services/types';
import { useAuthStore } from '../../store/authStore';

export function AdminLoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const role = useAuthStore((s) => s.role);
  const loginMutation = useLogin();

  const rawNext = searchParams.get('next');
  const nextPath =
    rawNext && rawNext.startsWith('/admin')
      ? getSafeRedirectPath(rawNext, '/admin')
      : '/admin';

  usePageSeo({
    title: t('auth.adminLoginTitle'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  useEffect(() => {
    if (role === 'admin' || role === 'manager') {
      navigate(nextPath, { replace: true });
    }
  }, [role, navigate, nextPath]);

  const [lockSeconds, setLockSeconds] = useState(0);

  useEffect(() => {
    if (lockSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setLockSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockSeconds]);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (values: LoginFormValues) => {
    try {
      const { user } = await loginMutation.mutateAsync(values);
      if (user.role !== 'admin' && user.role !== 'manager') {
        await api.logout();
        setError('root', { message: t('auth.invalidCredentials') });
        return;
      }
      toast.success(t('auth.loginSuccess'));
      navigate(nextPath, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'RATE_LIMITED') {
        const sec = Number(err.details?.retryAfterSeconds ?? 60);
        setLockSeconds(sec);
        setError('root', { message: t('authExtra.rateLimited', { seconds: sec }) });
        return;
      }
      const msg =
        err instanceof ApiError && err.code === 'USER_BLOCKED'
          ? t('admin.common.blocked')
          : err instanceof ApiError && err.status === 401
            ? t('auth.invalidCredentials')
            : t('common.errorDescription');
      setError('root', { message: msg });
    }
  };

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center bg-bg-page bg-lumex-hero-soft px-4 py-8 sm:py-12">
      <div className="relative z-10 w-full max-w-[440px]">
        <div className="mb-6 flex items-center justify-between gap-2">
          <Link
            to="/"
            aria-label={t('common.brandName')}
            className="rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
          >
            <Logo size="lg" variant="dark" />
          </Link>
          <LanguageSwitch tone="light" />
        </div>

        <Card className="rounded-hero border border-border-subtle bg-surface shadow-3 hover:shadow-3">
          <CardHeader className="space-y-2 p-5 pb-2 sm:p-8 sm:pb-2">
            <h1 className="font-heading text-h2 font-extrabold tracking-[-0.025em] text-ink">
              {t('auth.adminLoginTitle')}
            </h1>
            <CardDescription className="text-small text-ink-muted sm:text-lead">
              {t('auth.adminLoginSubtitle')}
            </CardDescription>
          </CardHeader>
          <CardContent className="p-5 pt-4 sm:p-8 sm:pt-4">
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              <FieldWrapper
                htmlFor="admin-email"
                label={t('auth.emailLabel')}
                error={errors.email?.message ? t(errors.email.message) : undefined}
              >
                <Input
                  id="admin-email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  {...register('email')}
                />
              </FieldWrapper>

              <FieldWrapper
                htmlFor="admin-password"
                label={t('auth.passwordLabel')}
                error={
                  errors.password?.message ? t(errors.password.message) : undefined
                }
              >
                <PasswordInput
                  id="admin-password"
                  autoComplete="current-password"
                  {...register('password')}
                />
              </FieldWrapper>

              <PresenceFade
                show={Boolean(lockSeconds > 0 || errors.root?.message)}
                itemKey="admin-login-alert"
              >
                <p
                  className="rounded-control border border-status-danger/25 bg-status-danger/10 px-3 py-2 text-caption font-medium text-lumex-error-text"
                  role="alert"
                >
                  {lockSeconds > 0
                    ? t('authExtra.rateLimited', { seconds: lockSeconds })
                    : errors.root?.message}
                </p>
              </PresenceFade>

              <Button
                type="submit"
                size="lg"
                variant="default"
                className="w-full"
                loading={loginMutation.isPending}
              >
                {t('auth.submitLogin')}
              </Button>

              {/* Demo credentials only exist for the IndexedDB demo store —
                  never advertise them against the real backend login. */}
              {getApiTransport() !== 'http' && (
                <div className="space-y-1 rounded-control border border-lime-200 bg-lime-50 p-3 font-mono text-caption text-lime-700">
                  <p>{t('auth.demoHint')}</p>
                  <p>{t('admin.login.managerHint')}</p>
                </div>
              )}
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
