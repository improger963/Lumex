import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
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
import { Input } from '../../components/ui/input';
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
                {t('auth.forgot.title')}
              </h1>
            </CardTitle>
            <CardDescription className="text-lead text-lumex-stone">
              {t('auth.forgot.subtitle')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 p-6 pt-4 sm:p-8 sm:pt-4">
            {submitted ? (
              <Alert className="border-lumex-success/30 bg-lumex-success/10 text-lumex-graphite">
                <CheckCircle2
                  className="size-4 text-lumex-success"
                  aria-hidden="true"
                />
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
                <FieldWrapper
                  htmlFor="forgot-email"
                  label={t('auth.emailLabel')}
                  error={
                    errors.email?.message ? t(errors.email.message) : undefined
                  }
                >
                  <Input
                    id="forgot-email"
                    type="email"
                    autoFocus
                    autoComplete="email"
                    aria-invalid={Boolean(errors.email)}
                    {...register('email')}
                  />
                </FieldWrapper>

                <Button
                  type="submit"
                  size="lg"
                  variant="obsidian"
                  className="w-full"
                  loading={resetMutation.isPending}
                >
                  <span>{t('auth.forgot.submit')}</span>
                </Button>
              </form>
            )}

            <div className="pt-2 text-center">
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 text-small font-medium text-lumex-mint-deep underline-offset-4 transition-colors hover:underline"
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
                <span>{t('auth.forgot.backToLogin')}</span>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
