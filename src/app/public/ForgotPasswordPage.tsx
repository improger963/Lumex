import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Mail } from 'lucide-react';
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
import { Input } from '../../components/ui/input';
import { useRequestPasswordReset } from '../../hooks/useAuth';
import { useFocusHeading } from '../../hooks/useFocusHeading';
import {
  LUMEX_EASE,
  MOTION_DURATION,
  useLumexReducedMotion,
} from '../../lib/motion';
import { usePageSeo } from '../../lib/seo';
import {
  forgotPasswordSchema,
  type ForgotPasswordFormValues,
} from '../../lib/validation';

export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const resetMutation = useRequestPasswordReset();
  const [submitted, setSubmitted] = useState(false);
  const submittingRef = useRef(false);
  const headingRef = useFocusHeading();
  const prefersReduced = useLumexReducedMotion();

  usePageSeo({
    title: t('auth.forgot.title'),
    description: t('auth.forgot.subtitle'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = async (values: ForgotPasswordFormValues) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      await resetMutation.mutateAsync(values.email);
      setSubmitted(true);
    } catch {
      setError('root', { message: 'common.errorDescription' });
    } finally {
      submittingRef.current = false;
    }
  };

  return (
    <div className="lumex-customer-surface flex flex-col items-center py-4 sm:justify-center sm:py-10 lg:min-h-[calc(100dvh-16rem)]">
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

        <Card className="rounded-hero shadow-2">
          <CardHeader className="space-y-2 p-5 pb-2 text-center sm:p-8 sm:pb-2">
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="font-heading text-section font-bold text-balance text-ink outline-none"
            >
              {t('auth.forgot.title')}
            </h1>
            <CardDescription className="text-small leading-relaxed">
              {t('auth.forgot.subtitle')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 p-5 pt-4 sm:p-8 sm:pt-4">
            <AnimatePresence mode="wait" initial={false}>
              {submitted ? (
                <motion.div
                  key="forgot-submitted"
                  role="status"
                  initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{
                    duration: prefersReduced ? 0 : MOTION_DURATION.component,
                    ease: LUMEX_EASE,
                  }}
                  className="space-y-4 rounded-card border border-emerald-200 bg-emerald-50 p-5 text-center"
                >
                  <Mail className="mx-auto size-10 text-emerald-800" aria-hidden="true" strokeWidth={1.75} />
                  <p className="text-small leading-relaxed text-emerald-900">{t('auth.forgot.success')}</p>
                </motion.div>
              ) : (
                <motion.form
                  key="forgot-form"
                  initial={prefersReduced ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{
                    duration: prefersReduced ? 0 : MOTION_DURATION.micro,
                    ease: LUMEX_EASE,
                  }}
                  onSubmit={handleSubmit(onSubmit)}
                  className="space-y-4"
                  noValidate
                >
                  <PresenceFade show={Boolean(errors.root?.message)} itemKey="forgot-root-error">
                    <Alert variant="destructive">
                      <AlertDescription>
                        {errors.root?.message ? t(errors.root.message) : ''}
                      </AlertDescription>
                    </Alert>
                  </PresenceFade>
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
                      inputMode="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      spellCheck={false}
                      aria-invalid={Boolean(errors.email)}
                      aria-describedby={errors.email ? 'forgot-email-error' : undefined}
                      {...register('email')}
                    />
                  </FieldWrapper>

                  <Button
                    type="submit"
                    size="lg"
                    className="min-h-12 w-full"
                    loading={isSubmitting || resetMutation.isPending}
                  >
                    <span>{t('auth.forgot.submit')}</span>
                  </Button>
                </motion.form>
              )}
            </AnimatePresence>

            <div className="pt-2 text-center">
              <Link
                to="/login"
                className="inline-flex min-h-11 items-center gap-2 text-small font-medium text-emerald-800 underline-offset-4 transition-colors duration-(--motion-button) hover:underline"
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
