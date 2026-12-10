import { useEffect, useRef } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { AlertCircle, ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { PasswordStrengthHint } from '../../components/auth/PasswordStrengthHint';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { PresenceFade } from '../../components/common/MotionPrimitives';
import { Logo } from '../../components/layout/Logo';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from '../../components/ui/card';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { useRegister } from '../../hooks/useAuth';
import { useFocusHeading } from '../../hooks/useFocusHeading';
import { getSafeRedirectPath } from '../../lib/authRedirect';
import { usePageSeo } from '../../lib/seo';
import {
  registerFormSchema,
  type RegisterFormValues,
} from '../../lib/validation';
import { ApiError } from '../../services/types';
import { useAuthStore } from '../../store/authStore';

export function RegisterPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const registerMutation = useRegister();
  const justRegisteredRef = useRef(false);
  const headingRef = useFocusHeading();

  const nextPath = getSafeRedirectPath(searchParams.get('next'), '/account');

  usePageSeo({
    title: t('auth.register.title'),
    description: t('auth.register.subtitle'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  useEffect(() => {
    if (user && !justRegisteredRef.current) {
      toast.info(t('auth.alreadyLoggedIn'));
      navigate('/account', { replace: true });
    }
  }, [user, navigate, t]);

  const {
    register,
    control,
    handleSubmit,
    watch,
    setError,
    formState: { errors },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: {
      name: '',
      email: '',
      phone: '',
      password: '',
      confirmPassword: '',
      acceptTerms: false,
    },
  });

  const passwordValue = watch('password') || '';

  const onSubmit = async (values: RegisterFormValues) => {
    if (justRegisteredRef.current) return;
    try {
      justRegisteredRef.current = true;
      await registerMutation.mutateAsync({
        name: values.name,
        email: values.email,
        phone: values.phone,
        password: values.password,
      });
      toast.success(t('auth.loginSuccess'));
      navigate(nextPath, { replace: true });
    } catch (err) {
      justRegisteredRef.current = false;
      if (err instanceof ApiError) {
        if (err.code === 'EMAIL_TAKEN') {
          setError('email', { message: 'auth.register.errors.emailTaken' });
          return;
        }
        if (err.code === 'PHONE_TAKEN') {
          setError('phone', { message: 'auth.register.errors.phoneTaken' });
          return;
        }
      }
      setError('root', { message: t('common.errorDescription') });
    }
  };

  return (
    <div className="lumex-customer-surface flex flex-col items-center py-4 sm:py-10">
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

        <Card className="rounded-dialog border-t-2 border-t-brand-800 shadow-1">
          <CardHeader className="space-y-3 p-5 pb-2 text-left sm:p-8 sm:pb-2">
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="font-heading text-section font-bold text-balance text-ink outline-none"
            >
              {t('auth.register.title')}
            </h1>
            <CardDescription className="text-small leading-relaxed">
              {t('auth.register.subtitle')}
            </CardDescription>
          </CardHeader>
          <CardContent className="p-5 pt-4 sm:p-8 sm:pt-4">
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              <PresenceFade show={Boolean(errors.root?.message)} itemKey="register-root-error">
                <Alert
                  variant="destructive"
                  className="border-status-danger/30 bg-status-danger/10 text-status-danger"
                >
                  <AlertCircle className="size-4" aria-hidden="true" />
                  <AlertDescription className="text-small text-status-danger">
                    {errors.root?.message}
                  </AlertDescription>
                </Alert>
              </PresenceFade>

              <FieldWrapper
                htmlFor="reg-name"
                label={t('auth.register.name')}
                error={errors.name?.message ? t(errors.name.message) : undefined}
              >
                <Input
                  id="reg-name"
                  autoComplete="name"
                  aria-invalid={Boolean(errors.name)}
                  aria-describedby={errors.name ? 'reg-name-error' : undefined}
                  {...register('name')}
                />
              </FieldWrapper>

              <FieldWrapper
                htmlFor="reg-email"
                label={t('auth.register.email')}
                error={errors.email?.message ? t(errors.email.message) : undefined}
              >
                <Input
                  id="reg-email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={errors.email ? 'reg-email-error' : undefined}
                  {...register('email')}
                />
              </FieldWrapper>

              <FieldWrapper
                htmlFor="reg-phone"
                label={t('auth.register.phone')}
                error={errors.phone?.message ? t(errors.phone.message) : undefined}
              >
                <Input
                  id="reg-phone"
                  inputMode="tel"
                  autoComplete="tel"
                  type="tel"
                  placeholder={t('purchase.phonePlaceholder')}
                  aria-invalid={Boolean(errors.phone)}
                  aria-describedby={errors.phone ? 'reg-phone-error' : undefined}
                  {...register('phone')}
                />
              </FieldWrapper>

              <FieldWrapper
                htmlFor="reg-password"
                label={t('auth.register.password')}
                error={
                  errors.password?.message ? t(errors.password.message) : undefined
                }
              >
                <PasswordInput
                  id="reg-password"
                  autoComplete="new-password"
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={errors.password ? 'reg-password-hint reg-password-error' : 'reg-password-hint'}
                  {...register('password')}
                />
                <PasswordStrengthHint
                  id="reg-password-hint"
                  password={passwordValue}
                />
              </FieldWrapper>

              <FieldWrapper
                htmlFor="reg-confirm"
                label={t('auth.register.confirm')}
                error={
                  errors.confirmPassword?.message
                    ? t(errors.confirmPassword.message)
                    : undefined
                }
              >
                <PasswordInput
                  id="reg-confirm"
                  autoComplete="new-password"
                  aria-invalid={Boolean(errors.confirmPassword)}
                  aria-describedby={errors.confirmPassword ? 'reg-confirm-error' : undefined}
                  {...register('confirmPassword')}
                />
              </FieldWrapper>

              <div className="space-y-2">
                <div className="flex min-h-11 items-center gap-3">
                  <Controller
                    control={control}
                    name="acceptTerms"
                    render={({ field }) => (
                      <Checkbox
                        id="reg-terms"
                        checked={field.value}
                        onCheckedChange={(checked) =>
                          field.onChange(Boolean(checked))
                        }
                        aria-invalid={Boolean(errors.acceptTerms)}
                        aria-describedby={
                          errors.acceptTerms ? 'reg-terms-error' : undefined
                        }
                      />
                    )}
                  />
                  <Label
                    htmlFor="reg-terms"
                    className="min-h-11 flex-wrap text-small leading-relaxed font-normal text-ink-muted"
                  >
                    <span>{t('auth.register.terms')} — </span>
                    <Link
                      to="/legal/terms"
                      className="font-medium text-emerald-800 underline-offset-4 hover:underline"
                    >
                      {t('auth.register.termsLink')}
                    </Link>
                  </Label>
                </div>
                {errors.acceptTerms?.message && (
                  <p
                    id="reg-terms-error"
                    role="alert"
                    className="text-small text-status-danger"
                  >
                    {t(errors.acceptTerms.message)}
                  </p>
                )}
              </div>

              <Button
                type="submit"
                size="lg"
                className="min-h-12 w-full py-3 [&_svg]:size-6"
                loading={registerMutation.isPending}
              >
                <span>{t('auth.register.submit')}</span>
                <ArrowRight className="size-6" aria-hidden="true" />
              </Button>

              <p className="pt-1 text-center text-small text-ink-muted">
                {t('auth.register.haveAccount')}{' '}
                <Link
                  to={
                    searchParams.get('next')
                      ? `/login?next=${encodeURIComponent(nextPath)}`
                      : '/login'
                  }
                  className="inline-flex min-h-11 items-center font-semibold text-emerald-800 underline-offset-4 hover:underline"
                >
                  {t('nav.login')}
                </Link>
              </p>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
