import { useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { PageTransition } from '../../components/common/PageTransition';
import { Logo } from '../../components/layout/Logo';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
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
      navigate('/account', { replace: true });
    }
  }, [user, navigate, t]);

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
    <PageTransition className="flex min-h-[calc(100vh-14rem)] flex-col items-center justify-center bg-lumex-sand px-4 py-10 sm:px-6">
      <div className="w-full max-w-md space-y-4">
        <div className="flex justify-center">
          <Link to="/" aria-label={t('common.brandName')}>
            <Logo size="lg" />
          </Link>
        </div>

        <Card className="border-lumex-mist bg-white shadow-card">
          <CardHeader className="space-y-1 text-center">
            <CardTitle>
              <h1 className="font-heading text-2xl font-bold text-lumex-graphite">
                {t('auth.login.title')}
              </h1>
            </CardTitle>
            <CardDescription className="text-small text-lumex-stone">
              {t('auth.loginSubtitle')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              {errors.root?.message && (
                <Alert
                  variant="destructive"
                  className="border-lumex-error/30 bg-lumex-error/10 text-lumex-error"
                >
                  <AlertCircle className="size-4" />
                  <AlertDescription className="text-small text-lumex-error">
                    {errors.root.message}
                  </AlertDescription>
                </Alert>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="login-email">{t('auth.emailLabel')}</Label>
                <Input
                  id="login-email"
                  type="email"
                  autoFocus
                  autoComplete="email"
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={errors.email ? 'login-email-error' : undefined}
                  {...register('email')}
                />
                {errors.email?.message && (
                  <p id="login-email-error" className="text-caption text-lumex-error">
                    {t(errors.email.message)}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="login-password">{t('auth.passwordLabel')}</Label>
                  <Link
                    to="/forgot-password"
                    className="text-caption font-medium text-lumex-stone transition-colors hover:text-lumex-graphite underline-offset-4 hover:underline"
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
                  <p id="login-password-error" className="text-caption text-lumex-error">
                    {t(errors.password.message)}
                  </p>
                )}
              </div>

              <Button
                type="submit"
                className="w-full"
                disabled={loginMutation.isPending}
              >
                {loginMutation.isPending && (
                  <Loader2 className="mr-1.5 size-4 animate-spin" />
                )}
                <span>{t('auth.login.submit')}</span>
              </Button>

              <p className="text-center text-small text-lumex-stone">
                {t('auth.login.noAccount')}{' '}
                <Link
                  to={
                    searchParams.get('next')
                      ? `/register?next=${encodeURIComponent(nextPath)}`
                      : '/register'
                  }
                  className="font-semibold text-lumex-graphite underline decoration-lumex-amber underline-offset-4 hover:text-lumex-stone"
                >
                  {t('nav.register')}
                </Link>
              </p>
            </form>
          </CardContent>
        </Card>

        {import.meta.env.DEV && (
          <div className="rounded-lg border border-lumex-mist bg-white/80 px-4 py-3 text-center">
            <p className="font-mono text-caption text-lumex-stone">
              {t('auth.login.demoHint')}
            </p>
          </div>
        )}
      </div>
    </PageTransition>
  );
}
