import { useEffect, useRef } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { PasswordStrengthHint } from '../../components/auth/PasswordStrengthHint';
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
    title: `${t('auth.register.title')} — LUMEX`,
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
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="font-serif text-3xl font-semibold text-lumex-graphite outline-none sm:text-4xl"
              >
                {t('auth.register.title')}
              </h1>
            </CardTitle>
            <CardDescription className="text-lead text-lumex-stone">
              {t('auth.register.subtitle')}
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
                htmlFor="reg-name"
                label={t('auth.register.name')}
                error={errors.name?.message ? t(errors.name.message) : undefined}
              >
                <Input
                  id="reg-name"
                  autoComplete="name"
                  aria-invalid={Boolean(errors.name)}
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
                  autoComplete="email"
                  aria-invalid={Boolean(errors.email)}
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
                  placeholder="+37493123456"
                  aria-invalid={Boolean(errors.phone)}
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
                  aria-describedby="reg-password-hint"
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
                  {...register('confirmPassword')}
                />
              </FieldWrapper>

              <div className="space-y-1.5">
                <div className="flex items-start gap-2.5">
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
                        className="mt-0.5"
                      />
                    )}
                  />
                  <Label
                    htmlFor="reg-terms"
                    className="text-small leading-snug font-normal text-lumex-stone"
                  >
                    <span>{t('auth.register.terms')} — </span>
                    <Link
                      to="/legal/terms"
                      className="font-medium text-lumex-mint-deep underline-offset-4 hover:underline"
                    >
                      {t('auth.register.termsLink')}
                    </Link>
                  </Label>
                </div>
                {errors.acceptTerms?.message && (
                  <p
                    id="reg-terms-error"
                    role="alert"
                    className="text-small text-lumex-error"
                  >
                    {t(errors.acceptTerms.message)}
                  </p>
                )}
              </div>

              <Button
                type="submit"
                size="lg"
                variant="obsidian"
                className="w-full"
                loading={registerMutation.isPending}
              >
                <span>{t('auth.register.submit')}</span>
              </Button>

              <p className="pt-1 text-center text-small text-lumex-stone">
                {t('auth.register.haveAccount')}{' '}
                <Link
                  to={
                    searchParams.get('next')
                      ? `/login?next=${encodeURIComponent(nextPath)}`
                      : '/login'
                  }
                  className="font-semibold text-lumex-mint-deep underline-offset-4 hover:underline"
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
