import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { LanguageSwitch } from '../../components/common/LanguageSwitch';
import { Logo } from '../../components/layout/Logo';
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
import { usePageSeo } from '../../lib/seo';
import { loginFormSchema, type LoginFormValues } from '../../lib/validation';
import { ApiError } from '../../services/types';
import { useAuthStore } from '../../store/authStore';

export function AdminLoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const role = useAuthStore((s) => s.role);
  const logout = useAuthStore((s) => s.logout);
  const loginMutation = useLogin();

  usePageSeo({
    title: `${t('auth.adminLoginTitle')} — LUMEX`,
    canonical: null,
    robots: 'noindex,nofollow',
  });

  useEffect(() => {
    if (role === 'admin' || role === 'manager') {
      navigate('/admin', { replace: true });
    }
  }, [role, navigate]);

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
        logout();
        setError('root', { message: t('auth.invalidCredentials') });
        return;
      }
      toast.success(t('auth.loginSuccess'));
      navigate('/admin', { replace: true });
    } catch (err) {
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
    <div className="flex min-h-screen flex-col items-center justify-center bg-lumex-sand px-4 py-10">
      <div className="mb-6 flex w-full max-w-sm items-center justify-between">
        <Link to="/" aria-label={t('common.brandName')}>
          <Logo size="lg" />
        </Link>
        <LanguageSwitch />
      </div>

      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="font-heading text-h3 text-lumex-graphite">
            {t('auth.adminLoginTitle')}
          </CardTitle>
          <CardDescription>{t('auth.adminLoginSubtitle')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="admin-email">{t('auth.emailLabel')}</Label>
              <Input
                id="admin-email"
                type="email"
                autoComplete="email"
                {...register('email')}
              />
              {errors.email?.message && (
                <p className="text-caption text-lumex-error">
                  {t(errors.email.message)}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="admin-password">{t('auth.passwordLabel')}</Label>
              <Input
                id="admin-password"
                type="password"
                autoComplete="current-password"
                {...register('password')}
              />
              {errors.password?.message && (
                <p className="text-caption text-lumex-error">
                  {t(errors.password.message)}
                </p>
              )}
            </div>

            {errors.root?.message && (
              <p
                className="rounded-sm bg-lumex-error/10 px-3 py-2 text-caption font-medium text-lumex-error"
                role="alert"
              >
                {errors.root.message}
              </p>
            )}

            <Button
              type="submit"
              className="w-full"
              disabled={loginMutation.isPending}
            >
              {t('auth.submitLogin')}
            </Button>

            <div className="space-y-1 font-mono text-caption text-lumex-stone">
              <p>{t('auth.demoHint')}</p>
              <p>{t('admin.login.managerHint')}</p>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
