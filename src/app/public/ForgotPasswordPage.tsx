import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, CheckCircle2, Loader2 } from 'lucide-react';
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
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { useRequestPasswordReset } from '../../hooks/useAuth';
import { useFocusHeading } from '../../hooks/useFocusHeading';
import { usePageSeo } from '../../lib/seo';
import {
  forgotPasswordSchema,
  type ForgotPasswordFormValues,
} from '../../lib/validation';

export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const resetMutation = useRequestPasswordReset();
  const [submitted, setSubmitted] = useState(false);
  const headingRef = useFocusHeading();

  usePageSeo({
    title: `${t('auth.forgot.title')} — LUMEX`,
    description: t('auth.forgot.subtitle'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = async (values: ForgotPasswordFormValues) => {
    await resetMutation.mutateAsync(values.email);
    setSubmitted(true);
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
                {t('auth.forgot.title')}
              </h1>
            </CardTitle>
            <CardDescription className="text-small text-lumex-stone">
              {t('auth.forgot.subtitle')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {submitted ? (
              <Alert className="border-lumex-success/30 bg-lumex-success/10 text-lumex-graphite">
                <CheckCircle2 className="size-4 text-lumex-success" />
                <AlertDescription className="text-small text-lumex-graphite">
                  {t('auth.forgot.success')}
                </AlertDescription>
              </Alert>
            ) : (
              <form
                onSubmit={handleSubmit(onSubmit)}
                className="space-y-4"
                noValidate
              >
                <div className="space-y-1.5">
                  <Label htmlFor="forgot-email">{t('auth.emailLabel')}</Label>
                  <Input
                    id="forgot-email"
                    type="email"
                    autoFocus
                    autoComplete="email"
                    aria-invalid={Boolean(errors.email)}
                    aria-describedby={errors.email ? 'forgot-email-error' : undefined}
                    {...register('email')}
                  />
                  {errors.email?.message && (
                    <p
                      id="forgot-email-error"
                      className="text-caption text-lumex-error"
                    >
                      {t(errors.email.message)}
                    </p>
                  )}
                </div>

                <Button
                  type="submit"
                  className="w-full"
                  disabled={resetMutation.isPending}
                >
                  {resetMutation.isPending && (
                    <Loader2 className="mr-1.5 size-4 animate-spin" />
                  )}
                  <span>{t('auth.forgot.submit')}</span>
                </Button>
              </form>
            )}

            <div className="pt-2 text-center">
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 text-small font-medium text-lumex-stone transition-colors hover:text-lumex-graphite"
              >
                <ArrowLeft className="size-4" />
                <span>{t('auth.forgot.backToLogin')}</span>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </PageTransition>
  );
}
