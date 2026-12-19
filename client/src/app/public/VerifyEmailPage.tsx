import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Loader2, Mail, ShieldAlert } from 'lucide-react';
import { FieldWrapper } from '../../components/common/FieldWrapper';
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
import { useResendVerification, useVerifyEmail } from '../../hooks/useAuth';
import { useFocusHeading } from '../../hooks/useFocusHeading';
import { readEmailToken } from '../../lib/authEmailToken';
import { usePageSeo } from '../../lib/seo';
import {
  forgotPasswordSchema,
  type ForgotPasswordFormValues,
} from '../../lib/validation';
import { ApiError } from '../../services/types';
import { useAuthStore } from '../../store/authStore';

type Phase = 'verifying' | 'verified' | 'error';

export function VerifyEmailPage() {
  const { t } = useTranslation();
  const location = useLocation();
  const verifyMutation = useVerifyEmail();
  const resendMutation = useResendVerification();
  const user = useAuthStore((s) => s.user);
  const headingRef = useFocusHeading();

  // Fragment-borne token (see lib/authEmailToken): never reaches the server
  // logs, and a refresh re-reads the same link — the second attempt simply
  // reports the token as already used, which is the truth.
  const token = readEmailToken(location.search, location.hash);
  const [phase, setPhase] = useState<Phase>(token ? 'verifying' : 'error');
  const [errorKind, setErrorKind] = useState<'invalid' | 'generic'>('invalid');
  const [resent, setResent] = useState(false);
  const ranForRef = useRef<string | null>(null);

  usePageSeo({
    title: t('auth.verify.title'),
    description: t('auth.verify.subtitle'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  // Auto-consume the token once per distinct token: covers StrictMode's double
  // effect and someone pasting a fresh link while already on this route.
  useEffect(() => {
    if (ranForRef.current === token) return;
    ranForRef.current = token;
    if (!token) {
      setPhase('error');
      setErrorKind('invalid');
      return;
    }
    setPhase('verifying');
    verifyMutation
      .mutateAsync(token)
      .then(() => setPhase('verified'))
      .catch((err: unknown) => {
        setErrorKind(
          err instanceof ApiError && err.code === 'TOKEN_INVALID'
            ? 'invalid'
            : 'generic',
        );
        setPhase('error');
      });
    // verifyMutation identity is stable across renders (react-query).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: user?.email ?? '' },
  });

  const onResend = async (values: ForgotPasswordFormValues) => {
    try {
      await resendMutation.mutateAsync(values.email);
      setResent(true);
    } catch {
      setResent(false);
    }
  };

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
              {t('auth.verify.title')}
            </h1>
            <CardDescription className="text-small leading-relaxed">
              {t('auth.verify.subtitle')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 p-5 pt-4 sm:p-8 sm:pt-4">
            {phase === 'verifying' ? (
              <div role="status" className="flex flex-col items-center gap-3 py-6 text-center">
                <Loader2 className="size-10 animate-spin text-lime-700" aria-hidden="true" />
                <p className="text-small text-ink-muted">{t('auth.verify.verifying')}</p>
              </div>
            ) : phase === 'verified' ? (
              <div role="status" className="space-y-4 rounded-card border border-lime-200 bg-lime-50 p-5 text-center">
                <CheckCircle2 className="mx-auto size-10 text-lime-700" aria-hidden="true" strokeWidth={1.75} />
                <p className="text-small leading-relaxed text-lime-800">
                  {t('auth.verify.success')}
                </p>
                <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
                  <Button size="lg" className="min-h-12 w-full sm:w-auto" asChild>
                    <Link to={user ? '/account' : '/login'}>{t('auth.verify.goToAccount')}</Link>
                  </Button>
                  <Button size="lg" variant="outline" className="min-h-12 w-full sm:w-auto" asChild>
                    <Link to="/">{t('auth.verify.backToHome')}</Link>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <Alert variant="destructive">
                  <ShieldAlert className="size-4" aria-hidden="true" />
                  <AlertDescription>
                    {errorKind === 'invalid'
                      ? t('auth.verify.linkInvalid')
                      : t('common.errorDescription')}
                  </AlertDescription>
                </Alert>

                {resent ? (
                  <div role="status" className="space-y-2 rounded-card border border-lime-200 bg-lime-50 p-4 text-center">
                    <Mail className="mx-auto size-8 text-lime-700" aria-hidden="true" strokeWidth={1.75} />
                    <p className="text-small leading-relaxed text-lime-800">
                      {t('auth.verify.resend.success')}
                    </p>
                  </div>
                ) : (
                  <form onSubmit={handleSubmit(onResend)} className="space-y-4" noValidate>
                    <p className="text-small text-ink-muted">{t('auth.verify.resend.hint')}</p>
                    <FieldWrapper
                      htmlFor="verify-resend-email"
                      label={t('auth.emailLabel')}
                      error={
                        errors.email?.message
                          ? t(errors.email.message)
                          : undefined
                      }
                    >
                      <Input
                        id="verify-resend-email"
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        autoCapitalize="none"
                        spellCheck={false}
                        aria-invalid={Boolean(errors.email)}
                        {...register('email')}
                      />
                    </FieldWrapper>
                    <Button
                      type="submit"
                      size="lg"
                      variant="outline"
                      className="min-h-12 w-full"
                      loading={isSubmitting || resendMutation.isPending}
                    >
                      <span>{t('auth.verify.resend.submit')}</span>
                    </Button>
                  </form>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
