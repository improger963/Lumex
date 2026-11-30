import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { useRegister } from '../../hooks/useAuth';
import { registerFormSchema, type RegisterFormValues } from '../../lib/validation';

export function RegisterPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const registerMutation = useRegister();

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: { name: '', email: '', phone: '', password: '' },
  });

  const onSubmit = async (values: RegisterFormValues) => {
    try {
      await registerMutation.mutateAsync(values);
      toast.success(t('auth.loginSuccess'));
      navigate('/account');
    } catch {
      setError('root', { message: t('common.errorDescription') });
    }
  };

  return (
    <div className="mx-auto max-w-md py-6">
      <Card className="border-border shadow-none">
        <CardHeader>
          <CardTitle className="font-heading text-xl">
            {t('auth.registerTitle')}
          </CardTitle>
          <CardDescription>{t('auth.registerSubtitle')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="reg-name">{t('auth.nameLabel')}</Label>
              <Input id="reg-name" {...register('name')} />
              {errors.name?.message && (
                <p className="text-xs text-destructive">{t(errors.name.message)}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reg-phone">{t('auth.phoneLabel')}</Label>
              <Input
                id="reg-phone"
                placeholder="+37493123456"
                {...register('phone')}
              />
              {errors.phone?.message && (
                <p className="text-xs text-destructive">{t(errors.phone.message)}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reg-email">{t('auth.emailLabel')}</Label>
              <Input id="reg-email" type="email" {...register('email')} />
              {errors.email?.message && (
                <p className="text-xs text-destructive">{t(errors.email.message)}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reg-password">{t('auth.passwordLabel')}</Label>
              <Input
                id="reg-password"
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
              disabled={registerMutation.isPending}
            >
              {t('auth.submitRegister')}
            </Button>

            <p className="text-center text-xs text-muted-foreground">
              {t('auth.hasAccount')}{' '}
              <Link to="/login" className="font-medium text-foreground underline">
                {t('nav.login')}
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
