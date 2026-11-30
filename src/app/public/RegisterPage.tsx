import { useEffect, useRef } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { PasswordStrengthHint } from '../../components/auth/PasswordStrengthHint';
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
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="font-heading text-2xl font-bold text-lumex-graphite outline-none"
              >
                {t('auth.register.title')}
              </h1>
            </CardTitle>
            <CardDescription className="text-small text-lumex-stone">
              {t('auth.register.subtitle')}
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
                <Label htmlFor="reg-name">{t('auth.register.name')}</Label>
                <Input
                  id="reg-name"
                  autoComplete="name"
                  aria-invalid={Boolean(errors.name)}
                  aria-describedby={errors.name ? 'reg-name-error' : undefined}
                  {...register('name')}
                />
                {errors.name?.message && (
                  <p id="reg-name-error" className="text-caption text-lumex-error">
                    {t(errors.name.message)}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reg-email">{t('auth.register.email')}</Label>
                <Input
                  id="reg-email"
                  type="email"
                  autoComplete="email"
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={errors.email ? 'reg-email-error' : undefined}
                  {...register('email')}
                />
                {errors.email?.message && (
                  <p id="reg-email-error" className="text-caption text-lumex-error">
                    {t(errors.email.message)}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reg-phone">{t('auth.register.phone')}</Label>
                <Input
                  id="reg-phone"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="+37493123456"
                  aria-invalid={Boolean(errors.phone)}
                  aria-describedby={errors.phone ? 'reg-phone-error' : undefined}
                  {...register('phone')}
                />
                {errors.phone?.message && (
                  <p id="reg-phone-error" className="text-caption text-lumex-error">
                    {t(errors.phone.message)}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reg-password">{t('auth.register.password')}</Label>
                <PasswordInput
                  id="reg-password"
                  autoComplete="new-password"
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={
                    errors.password
                      ? 'reg-password-error reg-password-hint'
                      : 'reg-password-hint'
                  }
                  {...register('password')}
                />
                <PasswordStrengthHint
                  id="reg-password-hint"
                  password={passwordValue}
                />
                {errors.password?.message && (
                  <p id="reg-password-error" className="text-caption text-lumex-error">
                    {t(errors.password.message)}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reg-confirm">{t('auth.register.confirm')}</Label>
                <PasswordInput
                  id="reg-confirm"
                  autoComplete="new-password"
                  aria-invalid={Boolean(errors.confirmPassword)}
                  aria-describedby={
                    errors.confirmPassword ? 'reg-confirm-error' : undefined
                  }
                  {...register('confirmPassword')}
                />
                {errors.confirmPassword?.message && (
                  <p id="reg-confirm-error" className="text-caption text-lumex-error">
                    {t(errors.confirmPassword.message)}
                  </p>
                )}
              </div>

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
                    className="text-small font-normal leading-snug text-lumex-stone"
                  >
                    <span>{t('auth.register.terms')} — </span>
                    <Link
                      to="/legal/terms"
                      className="font-medium text-lumex-graphite underline decoration-lumex-amber underline-offset-4 hover:text-lumex-stone"
                    >
                      {t('auth.register.termsLink')}
                    </Link>
                  </Label>
                </div>
                {errors.acceptTerms?.message && (
                  <p id="reg-terms-error" className="text-caption text-lumex-error">
                    {t(errors.acceptTerms.message)}
                  </p>
                )}
              </div>

              <Button
                type="submit"
                className="w-full"
                disabled={registerMutation.isPending}
              >
                {registerMutation.isPending && (
                  <Loader2 className="mr-1.5 size-4 animate-spin" />
                )}
                <span>{t('auth.register.submit')}</span>
              </Button>

              <p className="text-center text-small text-lumex-stone">
                {t('auth.register.haveAccount')}{' '}
                <Link
                  to={
                    searchParams.get('next')
                      ? `/login?next=${encodeURIComponent(nextPath)}`
                      : '/login'
                  }
                  className="font-semibold text-lumex-graphite underline decoration-lumex-amber underline-offset-4 hover:text-lumex-stone"
                >
                  {t('nav.login')}
                </Link>
              </p>
            </form>
          </CardContent>
        </Card>
      </div>
    </PageTransition>
  );
}
