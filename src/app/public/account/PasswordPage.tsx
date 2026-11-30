import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { PasswordInput } from '../../../components/auth/PasswordInput';
import { PasswordStrengthHint } from '../../../components/auth/PasswordStrengthHint';
import { PageTransition } from '../../../components/common/PageTransition';
import { Button } from '../../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../components/ui/card';
import { Label } from '../../../components/ui/label';
import { useChangePassword } from '../../../hooks/useAuth';
import { useFocusHeading } from '../../../hooks/useFocusHeading';
import { usePageSeo } from '../../../lib/seo';
import {
  changePasswordSchema,
  type ChangePasswordFormValues,
} from '../../../lib/validation';
import { ApiError } from '../../../services/types';

export function PasswordPage() {
  const { t } = useTranslation();
  const changePasswordMutation = useChangePassword();
  const headingRef = useFocusHeading();

  usePageSeo({
    title: `${t('account.password.title')} — LUMEX`,
    description: t('account.password.subtitle'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  const {
    register,
    handleSubmit,
    watch,
    reset,
    setError,
    formState: { errors },
  } = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: {
      currentPassword: '',
      newPassword: '',
      confirmPassword: '',
    },
  });

  const newPasswordValue = watch('newPassword') || '';

  const onSubmit = async (values: ChangePasswordFormValues) => {
    try {
      await changePasswordMutation.mutateAsync({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      toast.success(t('account.password.success'));
      reset();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'WRONG_PASSWORD') {
        setError('currentPassword', {
          message: 'account.password.wrongCurrent',
        });
        return;
      }
      toast.error(t('common.errorDescription'));
    }
  };

  return (
    <PageTransition>
      <Card className="border-lumex-mist bg-white shadow-soft">
        <CardHeader>
          <CardTitle>
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="font-heading text-xl font-bold text-lumex-graphite outline-none"
            >
              {t('account.password.title')}
            </h1>
          </CardTitle>
          <CardDescription className="text-small text-lumex-stone">
            {t('account.password.subtitle')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={handleSubmit(onSubmit)}
            className="max-w-md space-y-4"
            noValidate
          >
            <div className="space-y-1.5">
              <Label htmlFor="pw-current">{t('account.password.current')}</Label>
              <PasswordInput
                id="pw-current"
                autoComplete="current-password"
                aria-invalid={Boolean(errors.currentPassword)}
                aria-describedby={
                  errors.currentPassword ? 'pw-current-error' : undefined
                }
                {...register('currentPassword')}
              />
              {errors.currentPassword?.message && (
                <p id="pw-current-error" className="text-caption text-lumex-error">
                  {t(errors.currentPassword.message)}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pw-new">{t('account.password.new')}</Label>
              <PasswordInput
                id="pw-new"
                autoComplete="new-password"
                aria-invalid={Boolean(errors.newPassword)}
                aria-describedby={
                  errors.newPassword
                    ? 'pw-new-error pw-new-hint'
                    : 'pw-new-hint'
                }
                {...register('newPassword')}
              />
              <PasswordStrengthHint id="pw-new-hint" password={newPasswordValue} />
              {errors.newPassword?.message && (
                <p id="pw-new-error" className="text-caption text-lumex-error">
                  {t(errors.newPassword.message)}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pw-confirm">{t('account.password.confirm')}</Label>
              <PasswordInput
                id="pw-confirm"
                autoComplete="new-password"
                aria-invalid={Boolean(errors.confirmPassword)}
                aria-describedby={
                  errors.confirmPassword ? 'pw-confirm-error' : undefined
                }
                {...register('confirmPassword')}
              />
              {errors.confirmPassword?.message && (
                <p id="pw-confirm-error" className="text-caption text-lumex-error">
                  {t(errors.confirmPassword.message)}
                </p>
              )}
            </div>

            <div className="pt-2">
              <Button
                type="submit"
                disabled={changePasswordMutation.isPending}
              >
                {changePasswordMutation.isPending && (
                  <Loader2 className="mr-1.5 size-4 animate-spin" />
                )}
                <span>{t('account.password.submit')}</span>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </PageTransition>
  );
}
