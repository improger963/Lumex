import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { Logo } from '../../components/layout/Logo';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { useLogin } from '../../hooks/useAuth';
import { getSafeRedirectPath } from '../../lib/authRedirect';
import { usePageSeo } from '../../lib/seo';
import { loginFormSchema, type LoginFormValues } from '../../lib/validation';
import { ApiError } from '../../services/types';
import { useAuthStore } from '../../store/authStore';

export function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const loginMutation = useLogin();
  const justLoggedInRef = useRef(false);

  const nextPath = getSafeRedirectPath(searchParams.get('next'), '/account');

  usePageSeo({
    title: `${t('auth.login.title')} — LUMEX`,
    description: t('auth.loginSubtitle'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  useEffect(() => {
    if (user && !justLoggedInRef.current) {
      toast.info(t('auth.alreadyLoggedIn'));
      navigate(nextPath, { replace: true });
    }
  }, [user, navigate, nextPath, t]);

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
      justLoggedInRef.current = true;
      await loginMutation.mutateAsync(values);
      toast.success(t('auth.loginSuccess'));
      navigate(nextPath, { replace: true });
    } catch (err) {
      justLoggedInRef.current = false;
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
            ? t('auth.login.error')
            : t('common.errorDescription');
      setError('root', { message: msg });
    }
  };

  return (
    <div className="relative flex min-h-[calc(100dvh-14rem)] flex-col items-center justify-center rounded-hero border border-border-subtle bg-surface-muted/50 bg-lumex-hero-soft px-3 py-8 sm:px-6 sm:py-12">
      <div className="relative z-10 w-full max-w-[440px] space-y-6">
        <div className="flex justify-center">
          <Link
            to="/"
            aria-label={t('common.brandName')}
            className="rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <Logo size="lg" />
          </Link>
        </div>

        <Card className="rounded-hero border-border-subtle bg-surface shadow-3">
          <CardHeader className="space-y-2 p-5 pb-2 text-center sm:p-8 sm:pb-2">
            <h1 className="font-heading text-h2 font-extrabold tracking-[-0.025em] text-balance text-ink">
              {t('auth.login.title')}
            </h1>
            <CardDescription className="text-lead text-ink-muted">
              {t('auth.loginSubtitle')}
            </CardDescription>
          </CardHeader>
          <CardContent className="p-5 pt-4 sm:p-8 sm:pt-4">
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              {(lockSeconds > 0 || errors.root?.message) && (
                <Alert
                  variant="destructive"
                  className="border-status-danger/30 bg-status-danger/10 text-status-danger"
                >
                  <AlertCircle className="size-4" aria-hidden="true" />
                  <AlertDescription className="text-small text-status-danger">
                    {lockSeconds > 0
                      ? t('authExtra.rateLimited', { seconds: lockSeconds })
                      : errors.root?.message}
                  </AlertDescription>
                </Alert>
              )}

              <FieldWrapper
                htmlFor="login-email"
                label={t('auth.emailLabel')}
                error={errors.email?.message ? t(errors.email.message) : undefined}
              >
                <Input
                  id="login-email"
                  type="email"
                  inputMode="email"
                  autoFocus
                  autoComplete="email"
                  aria-invalid={Boolean(errors.email)}
                  {...register('email')}
                />
              </FieldWrapper>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label
                    htmlFor="login-password"
                    className="text-small font-medium text-ink"
                  >
                    {t('auth.passwordLabel')}
                  </Label>
                  <Link
                    to="/forgot-password"
                    className="text-caption font-medium text-emerald-800 underline-offset-4 transition-colors hover:underline"
                  >
                    {t('auth.login.forgot')}
                  </Link>
                </div>
                <PasswordInput
                  id="login-password"
                  autoComplete="current-password"
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={
                    errors.password ? 'login-password-error' : undefined
                  }
                  {...register('password')}
                />
                {errors.password?.message && (
                  <p
                    id="login-password-error"
                    role="alert"
                    className="text-small text-status-danger"
                  >
                    {t(errors.password.message)}
                  </p>
                )}
              </div>

              <Button
                type="submit"
                size="lg"
                className="w-full"
                loading={loginMutation.isPending}
              >
                <span>{t('auth.login.submit')}</span>
              </Button>

              <p className="pt-1 text-center text-small text-ink-muted">
                {t('auth.login.noAccount')}{' '}
                <Link
                  to={
                    searchParams.get('next')
                      ? `/register?next=${encodeURIComponent(nextPath)}`
                      : '/register'
                  }
                  className="font-semibold text-emerald-800 underline-offset-4 hover:underline"
                >
                  {t('nav.register')}
                </Link>
              </p>
            </form>
          </CardContent>
        </Card>

        {import.meta.env.DEV && (
          <div className="rounded-card border border-emerald-200 bg-emerald-50 px-4 py-3 text-center">
            <p className="font-mono text-caption text-emerald-800">
              {t('auth.login.demoHint')}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
