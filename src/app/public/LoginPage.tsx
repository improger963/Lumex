import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { useLogin } from '../../hooks/useAuth';
import { loginFormSchema, type LoginFormValues } from '../../lib/validation';
import { ApiError } from '../../services/types';

export function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const loginMutation = useLogin();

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
      await loginMutation.mutateAsync(values);
      toast.success(t('auth.loginSuccess'));
      navigate('/account');
    } catch (err) {
      const msg =
        err instanceof ApiError && err.status === 401
          ? t('auth.invalidCredentials')
          : t('common.errorDescription');
      setError('root', { message: msg });
    }
  };

  return (
    <div className="mx-auto max-w-md py-6">
      <Card className="border-border shadow-none">
        <CardHeader>
          <CardTitle className="font-heading text-xl">
            {t('auth.loginTitle')}
          </CardTitle>
          <CardDescription>{t('auth.loginSubtitle')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="login-email">{t('auth.emailLabel')}</Label>
              <Input id="login-email" type="email" {...register('email')} />
              {errors.email?.message && (
                <p className="text-xs text-destructive">
                  {t(errors.email.message)}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="login-password">{t('auth.passwordLabel')}</Label>
              <Input
                id="login-password"
                type="password"
                {...register('password')}
              />
              {errors.password?.message && (
                <p className="text-xs text-destructive">
                  {t(errors.password.message)}
                </p>
              )}
            </div>

            {errors.root?.message && (
              <p className="text-xs font-medium text-destructive">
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

            <p className="text-center text-xs text-muted-foreground">
              {t('auth.noAccount')}{' '}
              <Link to="/register" className="font-medium text-foreground underline">
                {t('nav.register')}
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
