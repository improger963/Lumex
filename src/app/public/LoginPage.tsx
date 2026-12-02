import { useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { GrainOverlay } from '../../components/common/GrainOverlay';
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
    <div className="relative flex min-h-[calc(100vh-14rem)] flex-col items-center justify-center bg-lumex-sand px-4 py-12 sm:px-6">
      <GrainOverlay />

      <div className="relative z-10 w-full max-w-[440px] space-y-6">
        <div className="flex justify-center">
          <Link
            to="/"
            aria-label={t('common.brandName')}
            className="rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint"
          >
            <Logo size="lg" />
          </Link>
        </div>

        <Card className="rounded-xl border-lumex-mist/90 bg-white shadow-float">
          <CardHeader className="space-y-2 p-6 pb-2 text-center sm:p-8 sm:pb-2">
            <CardTitle>
              <h1 className="font-serif text-3xl font-semibold text-lumex-graphite sm:text-4xl">
                {t('auth.login.title')}
              </h1>
            </CardTitle>
            <CardDescription className="text-lead text-lumex-stone">
              {t('auth.loginSubtitle')}
            </CardDescription>
          </CardHeader>
          <CardContent className="p-6 pt-4 sm:p-8 sm:pt-4">
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              {errors.root?.message && (
                <Alert
                  variant="destructive"
                  className="border-lumex-error/30 bg-lumex-error/10 text-lumex-error"
                >
                  <AlertCircle className="size-4" aria-hidden="true" />
                  <AlertDescription className="text-small text-lumex-error">
                    {errors.root.message}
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
                    className="text-small font-medium text-lumex-graphite"
                  >
                    {t('auth.passwordLabel')}
                  </Label>
                  <Link
                    to="/forgot-password"
                    className="text-caption font-medium text-lumex-mint-deep underline-offset-4 transition-colors hover:underline"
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
                    className="text-small text-lumex-error"
                  >
                    {t(errors.password.message)}
                  </p>
                )}
              </div>

              <Button
                type="submit"
                size="lg"
                variant="obsidian"
                className="w-full"
                loading={loginMutation.isPending}
              >
                <span>{t('auth.login.submit')}</span>
              </Button>

              <p className="pt-1 text-center text-small text-lumex-stone">
                {t('auth.login.noAccount')}{' '}
                <Link
                  to={
                    searchParams.get('next')
                      ? `/register?next=${encodeURIComponent(nextPath)}`
                      : '/register'
                  }
                  className="font-semibold text-lumex-mint-deep underline-offset-4 hover:underline"
                >
                  {t('nav.register')}
                </Link>
              </p>
            </form>
          </CardContent>
        </Card>

        {import.meta.env.DEV && (
          <div className="rounded-lg bg-lumex-mint-soft px-4 py-3 text-center">
            <p className="font-mono text-caption text-lumex-mint-deep">
              {t('auth.login.demoHint')}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
