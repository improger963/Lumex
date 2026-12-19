import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, KeyRound, Mail, ShieldAlert } from 'lucide-react';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { PasswordStrengthHint } from '../../components/auth/PasswordStrengthHint';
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
import { useResetPassword } from '../../hooks/useAuth';
import { useFocusHeading } from '../../hooks/useFocusHeading';
import { readEmailToken } from '../../lib/authEmailToken';
import {
  LUMEX_EASE,
  MOTION_DURATION,
  useLumexReducedMotion,
} from '../../lib/motion';
import { usePageSeo } from '../../lib/seo';
import {
  resetPasswordSchema,
  type ResetPasswordFormValues,
} from '../../lib/validation';
import { ApiError } from '../../services/types';

/** The server contract is a 48-char token (ResetPasswordRequest `size:48`). */
const TOKEN_LENGTH = 48;
const REDIRECT_DELAY_SECONDS = 5;

type Phase = 'form' | 'invalid-link' | 'done';

export function ResetPasswordPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const resetMutation = useResetPassword();
  const headingRef = useFocusHeading();
  const prefersReduced = useLumexReducedMotion();

  // The token lives in the URL fragment, so it never reaches (or gets logged
  // by) the server and a browser refresh re-reads the very same link. There is
  // deliberately no token pre-validation endpoint — that would hand out an
  // oracle for single-use secrets — so a spent token still renders the form and
  // the server answers TOKEN_INVALID on submit, which switches to `invalid-link`.
  const token = readEmailToken(location.search, location.hash);
  const tokenValid = token.length === TOKEN_LENGTH;

  const [phase, setPhase] = useState<Phase>(tokenValid ? 'form' : 'invalid-link');
  const [serverMessage, setServerMessage] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const submittedRef = useRef(false);

  usePageSeo({
    title: t('auth.reset.title'),
    description: t('auth.reset.subtitle'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  const {
    register,
    handleSubmit,
    watch,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { token, password: '', confirmPassword: '' },
  });

  const password = watch('password');

  const onSubmit = async (values: ResetPasswordFormValues) => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setServerMessage(null);
    try {
      await resetMutation.mutateAsync({
        token: values.token,
        password: values.password,
      });
      setPhase('done');
      setCountdown(REDIRECT_DELAY_SECONDS);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'TOKEN_INVALID') {
        // Expired, malformed or already-used token.
        setPhase('invalid-link');
      } else if (
        err instanceof ApiError &&
        (err.status === 422 || err.status === 429)
      ) {
        // Password policy / rate limit — the server message is localized.
        setServerMessage(err.message);
      } else {
        setError('root', { message: 'common.errorDescription' });
      }
    } finally {
      submittedRef.current = false;
    }
  };

  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      navigate('/login?reset=1', { replace: true });
      return;
    }
    const timer = window.setTimeout(() => setCountdown((c) => (c ?? 0) - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown, navigate]);

  return (
    <div className="lumex-customer-surface flex flex-col items-center py-4 sm:justify-center sm:py-10 lg:min-h-[calc(100dvh-16rem)]">
      <div className="relative z-10 w-full max-w-[440px] space-y-6">
        <div className="flex justify-center">
          <Link
            to="/"
            aria-label={t('common.brandName')}
            className="rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-600"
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
              {t('auth.reset.title')}
            </h1>
            <CardDescription className="text-small leading-relaxed">
              {t('auth.reset.subtitle')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 p-5 pt-4 sm:p-8 sm:pt-4">
            <AnimatePresence mode="wait" initial={false}>
              {phase === 'done' ? (
                <motion.div
                  key="reset-done"
                  role="status"
                  initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{
                    duration: prefersReduced ? 0 : MOTION_DURATION.component,
                    ease: LUMEX_EASE,
                  }}
                  className="space-y-4 rounded-card border border-lime-200 bg-lime-50 p-5 text-center"
                >
                  <KeyRound className="mx-auto size-10 text-lime-700" aria-hidden="true" strokeWidth={1.75} />
                  <p className="text-small leading-relaxed text-lime-800">
                    {t('auth.reset.success')}
                  </p>
                  <Button
                    size="lg"
                    className="min-h-12 w-full"
                    onClick={() => navigate('/login?reset=1', { replace: true })}
                  >
                    <span>
                      {t('auth.reset.redirecting', {
                        seconds: Math.max(countdown ?? 0, 0),
                      })}
                    </span>
                  </Button>
                </motion.div>
              ) : phase === 'invalid-link' ? (
                <motion.div
                  key="reset-invalid"
                  initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{
                    duration: prefersReduced ? 0 : MOTION_DURATION.component,
                    ease: LUMEX_EASE,
                  }}
                  className="space-y-4 text-center"
                >
                  <ShieldAlert className="mx-auto size-10 text-status-warning" aria-hidden="true" strokeWidth={1.75} />
                  <p className="text-small leading-relaxed text-ink-muted">
                    {t('auth.reset.linkInvalid')}
                  </p>
                  <Button size="lg" className="min-h-12 w-full" asChild>
                    <Link to="/forgot-password">
                      <Mail className="size-4" aria-hidden="true" />
                      <span>{t('auth.reset.requestNew')}</span>
                    </Link>
                  </Button>
                </motion.div>
              ) : (
                <motion.form
                  key="reset-form"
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
                  {/* Token travels in the URL only; keep it out of the DOM text. */}
                  <input type="hidden" {...register('token')} />
                  <PresenceFade
                    show={Boolean(errors.root?.message || serverMessage)}
                    itemKey="reset-root-error"
                  >
                    <Alert variant="destructive">
                      <AlertDescription>
                        {serverMessage ??
                          (errors.root?.message ? t(errors.root.message) : '')}
                      </AlertDescription>
                    </Alert>
                  </PresenceFade>
                  <FieldWrapper
                    htmlFor="reset-password"
                    label={t('auth.reset.passwordLabel')}
                    error={
                      errors.password?.message
                        ? t(errors.password.message)
                        : undefined
                    }
                  >
                    <PasswordInput
                      id="reset-password"
                      autoComplete="new-password"
                      aria-invalid={Boolean(errors.password)}
                      aria-describedby={
                        errors.password ? 'reset-password-error' : 'reset-password-hint'
                      }
                      {...register('password')}
                    />
                  </FieldWrapper>
                  <PasswordStrengthHint
                    password={password ?? ''}
                    id="reset-password-hint"
                  />
                  <FieldWrapper
                    htmlFor="reset-confirm"
                    label={t('auth.reset.confirmLabel')}
                    error={
                      errors.confirmPassword?.message
                        ? t(errors.confirmPassword.message)
                        : undefined
                    }
                  >
                    <PasswordInput
                      id="reset-confirm"
                      autoComplete="new-password"
                      aria-invalid={Boolean(errors.confirmPassword)}
                      aria-describedby={
                        errors.confirmPassword ? 'reset-confirm-error' : undefined
                      }
                      {...register('confirmPassword')}
                    />
                  </FieldWrapper>

                  <Button
                    type="submit"
                    size="lg"
                    className="min-h-12 w-full"
                    loading={isSubmitting || resetMutation.isPending}
                  >
                    <span>{t('auth.reset.submit')}</span>
                  </Button>
                </motion.form>
              )}
            </AnimatePresence>

            {phase === 'form' ? (
              <div className="pt-2 text-center">
                <Link
                  to="/login"
                  className="inline-flex min-h-11 items-center gap-2 text-small font-medium text-lime-700 underline-offset-4 transition-colors duration-(--motion-button) hover:underline"
                >
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  <span>{t('auth.forgot.backToLogin')}</span>
                </Link>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
