import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { PasswordInput } from '../../../components/auth/PasswordInput';
import { PasswordStrengthHint } from '../../../components/auth/PasswordStrengthHint';
import { FieldWrapper } from '../../../components/common/FieldWrapper';
import { LineAccent } from '../../../components/common/LineAccent';
import { Button } from '../../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../components/ui/card';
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
    <div className="max-w-[560px]">
      <Card className="rounded-lg border-lumex-mist bg-white shadow-card">
        <CardHeader className="space-y-2.5 p-6 pb-2 md:p-8 md:pb-2">
          <CardTitle>
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="font-heading text-h3 font-bold text-lumex-graphite outline-none"
            >
              {t('account.password.title')}
            </h1>
          </CardTitle>
          <LineAccent animate={false} />
          <CardDescription className="text-small text-lumex-stone">
            {t('account.password.subtitle')}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-6 pt-4 md:p-8 md:pt-4">
          <form
            onSubmit={handleSubmit(onSubmit)}
            className="space-y-4"
            noValidate
          >
            <FieldWrapper
              htmlFor="pw-current"
              label={t('account.password.current')}
              error={
                errors.currentPassword?.message
                  ? t(errors.currentPassword.message)
                  : undefined
              }
            >
              <PasswordInput
                id="pw-current"
                autoComplete="current-password"
                aria-invalid={Boolean(errors.currentPassword)}
                {...register('currentPassword')}
              />
            </FieldWrapper>

            <FieldWrapper
              htmlFor="pw-new"
              label={t('account.password.new')}
              error={
                errors.newPassword?.message
                  ? t(errors.newPassword.message)
                  : undefined
              }
            >
              <PasswordInput
                id="pw-new"
                autoComplete="new-password"
                aria-invalid={Boolean(errors.newPassword)}
                aria-describedby="pw-new-hint"
                {...register('newPassword')}
              />
              <PasswordStrengthHint id="pw-new-hint" password={newPasswordValue} />
            </FieldWrapper>

            <FieldWrapper
              htmlFor="pw-confirm"
              label={t('account.password.confirm')}
              error={
                errors.confirmPassword?.message
                  ? t(errors.confirmPassword.message)
                  : undefined
              }
            >
              <PasswordInput
                id="pw-confirm"
                autoComplete="new-password"
                aria-invalid={Boolean(errors.confirmPassword)}
                {...register('confirmPassword')}
              />
            </FieldWrapper>

            <div className="space-y-3 pt-2">
              <Button
                type="submit"
                size="lg"
                className="w-full"
                loading={changePasswordMutation.isPending}
              >
                <span>{t('account.password.submit')}</span>
              </Button>
              <p className="text-caption text-lumex-stone">
                {t('account.password.sessionsNote')}
              </p>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
