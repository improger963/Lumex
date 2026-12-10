import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Check, KeyRound } from 'lucide-react';
import { PasswordInput } from '../../../components/auth/PasswordInput';
import { PasswordStrengthHint } from '../../../components/auth/PasswordStrengthHint';
import { FieldWrapper } from '../../../components/common/FieldWrapper';
import { StateFeedbackSwap } from '../../../components/common/MotionPrimitives';
import { Button } from '../../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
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
  const [savedJustNow, setSavedJustNow] = useState(false);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    },
    [],
  );

  usePageSeo({
    title: t('account.password.title'),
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
      setSavedJustNow(true);
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      savedTimerRef.current = setTimeout(() => setSavedJustNow(false), 2200);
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
    <div className="w-full max-w-2xl">
      <Card>
        <CardHeader className="space-y-3 border-b border-border-subtle p-4 sm:p-6">
          <span className="flex size-12 items-center justify-center rounded-control bg-emerald-50 text-emerald-800">
            <KeyRound className="size-6" aria-hidden="true" strokeWidth={1.75} />
          </span>
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="font-heading text-section font-bold text-ink outline-none"
          >
            {t('account.password.title')}
          </h1>
          <CardDescription className="text-small text-ink-muted">
            {t('account.password.subtitle')}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 sm:p-6">
          <form
            onSubmit={handleSubmit(onSubmit)}
            className="space-y-5"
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
                aria-describedby={errors.currentPassword ? 'pw-current-error' : undefined}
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
                aria-describedby={errors.newPassword ? 'pw-new-hint pw-new-error' : 'pw-new-hint'}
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
                aria-describedby={errors.confirmPassword ? 'pw-confirm-error' : undefined}
                {...register('confirmPassword')}
              />
            </FieldWrapper>

            <div className="space-y-3 border-t border-border-subtle pt-5">
              <Button
                type="submit"
                size="lg"
                className="min-h-12 w-full"
                loading={changePasswordMutation.isPending}
              >
                <StateFeedbackSwap
                  state={
                    changePasswordMutation.isPending
                      ? 'pending'
                      : savedJustNow
                        ? 'success'
                        : 'idle'
                  }
                >
                  {savedJustNow && <Check className="size-4" aria-hidden="true" />}
                  <span>
                    {savedJustNow ? t('account.password.success') : t('account.password.submit')}
                  </span>
                </StateFeedbackSwap>
              </Button>
              <p className="text-caption text-ink-muted">
                {t('account.password.sessionsNote')}
              </p>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
