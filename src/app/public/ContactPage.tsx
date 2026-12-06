import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Clock, Mail, MapPin, Phone } from 'lucide-react';
import { toast } from 'sonner';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { PageTransition } from '../../components/common/PageTransition';
import { RichText } from '../../components/common/RichText';
import { MessengerLinks } from '../../components/communication/MessengerLinks';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardHeader } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import {
  useCmsPageOverride,
  useContentTranslator,
  useMediaMap,
  useSiteBrand,
  useSiteInfo,
} from '../../hooks/useContent';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { buildBreadcrumbJsonLd, usePageSeo } from '../../lib/seo';
import { formatPhone, getLocalized } from '../../lib/utils';
import { callbackFormSchema, type CallbackFormValues } from '../../lib/validation';
import { api } from '../../services/apiClient';
import type { Locale } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';

export function ContactPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const user = useAuthStore((s) => s.user);
  const { data: settings } = useStoreSettings();
  const { siteInfo } = useSiteInfo();
  const { brandName, formatTitle } = useSiteBrand();
  const tr = useContentTranslator();
  const mediaMap = useMediaMap();
  const cms = useCmsPageOverride('contact');
  const [submitted, setSubmitted] = useState(false);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://lumex.am';
  const canonical = `${origin}/contact`;
  const pageTitle = cms?.title || t('pages.contactTitle');
  const pageDescription = tr(siteInfo?.description, t('brand.about'));

  usePageSeo({
    title: cms
      ? tr(cms.page.seo?.title, '') || formatTitle(pageTitle)
      : formatTitle(pageTitle),
    description: tr(cms?.page.seo?.description, t('pages.homeSeoDesc')),
    canonical,
    siteName: brandName,
    jsonLd: buildBreadcrumbJsonLd([
      { name: t('common.breadcrumbHome'), url: `${origin}/` },
      { name: pageTitle, url: canonical },
    ]),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CallbackFormValues>({
    resolver: zodResolver(callbackFormSchema),
    defaultValues: {
      name: user?.name ?? '',
      phone: user?.phone ?? '',
      topic: '',
      message: '',
    },
  });

  const onSubmit = async (values: CallbackFormValues) => {
    try {
      await api.createCallbackRequest(values);
      setSubmitted(true);
      reset({ name: user?.name ?? '', phone: user?.phone ?? '', topic: '', message: '' });
      toast.success(t('trust.callbackSuccess'));
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  const phone = formatPhone(settings?.contactPhone || t('footer.phone'));
  const email = settings?.contactEmail || t('footer.email');
  const address = settings ? getLocalized(settings.address, lang) : t('footer.address');
  const hours = settings ? getLocalized(settings.workingHours, lang) : t('footer.hours');

  return (
    <PageTransition className="space-y-8">
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: pageTitle },
        ]}
      />

      <div className="space-y-3 border-b border-border-subtle pb-6">
        <p className="text-overline uppercase text-emerald-800">
          {brandName}
        </p>
        <h1 className="font-heading text-h2 font-extrabold tracking-tight text-ink sm:text-h1">
          {pageTitle}
        </h1>
        <p className="max-w-2xl text-lead text-ink-muted">{pageDescription}</p>
      </div>

      {cms && cms.nodes.length > 0 && (
        <div className="max-w-3xl">
          <RichText
            nodes={cms.nodes}
            lang={cms.lang}
            resolveMedia={(id) => mediaMap[id] ?? null}
            className="space-y-3"
          />
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-4">
        <Card>
          <CardContent className="flex items-start gap-3 p-4 sm:p-6">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-800">
              <Phone className="size-5" aria-hidden="true" strokeWidth={1.75} />
            </div>
            <div className="min-w-0 space-y-1">
              <p className="text-overline uppercase text-ink-muted">
                {t('auth.phoneLabel')}
              </p>
              <p className="break-words text-small font-semibold text-ink tabular-nums">
                {phone}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-start gap-4 p-4 sm:p-6">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-800">
              <Mail className="size-5" aria-hidden="true" strokeWidth={1.75} />
            </div>
            <div className="min-w-0 space-y-1">
              <p className="text-overline uppercase text-ink-muted">
                {t('auth.emailLabel')}
              </p>
              <p className="break-all text-small font-semibold text-ink">{email}</p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-start gap-4 p-4 sm:p-6">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-800">
              <MapPin className="size-5" aria-hidden="true" strokeWidth={1.75} />
            </div>
            <div className="min-w-0 space-y-1">
              <p className="text-overline uppercase text-ink-muted">
                {t('checkout.fields.address')}
              </p>
              <p className="break-words text-small font-semibold text-ink">{address}</p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-start gap-4 p-4 sm:p-6">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-800">
              <Clock className="size-5" aria-hidden="true" strokeWidth={1.75} />
            </div>
            <div className="min-w-0 space-y-1">
              <p className="text-overline uppercase text-ink-muted">
                {t('pages.workingHours')}
              </p>
              <p className="break-words text-small font-semibold text-ink">{hours}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="max-w-2xl">
        <CardContent className="p-4 sm:p-6">
          <MessengerLinks
            context={{ type: 'generic' }}
            title={t('comm.messengers.quickConnectTitle')}
            showCallUs={true}
            variant="pills"
          />
        </CardContent>
      </Card>

      {/* Callback Request Form */}
      <Card className="max-w-2xl">
        <CardHeader className="space-y-2 p-4 pb-2 sm:p-6 sm:pb-2">
          <h2 className="font-heading text-h3 font-bold text-ink">
            {t('trust.callbackTitle')}
          </h2>
          <p className="text-small text-ink-muted">{t('trust.callbackDesc')}</p>
        </CardHeader>
        <CardContent className="p-4 pt-4 sm:p-6 sm:pt-4">
          {submitted ? (
            <div className="flex items-center gap-3 rounded-control border border-emerald-200 bg-emerald-50 p-4 text-small font-medium text-emerald-800">
              <CheckCircle2 className="size-5 shrink-0" />
              <span>{t('trust.callbackSuccess')}</span>
            </div>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FieldWrapper
                  htmlFor="callback-name"
                  label={t('checkout.fields.name')}
                  error={errors.name?.message ? t(errors.name.message) : undefined}
                >
                  <Input
                    id="callback-name"
                    aria-invalid={Boolean(errors.name)}
                    {...register('name')}
                  />
                </FieldWrapper>

                <FieldWrapper
                  htmlFor="callback-phone"
                  label={t('checkout.fields.phone')}
                  error={errors.phone?.message ? t(errors.phone.message) : undefined}
                >
                  <Input
                    id="callback-phone"
                    inputMode="tel"
                    placeholder="+374..."
                    aria-invalid={Boolean(errors.phone)}
                    {...register('phone')}
                  />
                </FieldWrapper>
              </div>

              <FieldWrapper
                htmlFor="callback-topic"
                label={t('trust.callbackTopic')}
                error={errors.topic?.message ? t(errors.topic.message) : undefined}
              >
                <Input id="callback-topic" {...register('topic')} />
              </FieldWrapper>

              <FieldWrapper
                htmlFor="callback-message"
                label={t('checkout.fields.note')}
                error={errors.message?.message ? t(errors.message.message) : undefined}
              >
                <Textarea id="callback-message" rows={3} {...register('message')} />
              </FieldWrapper>

              <div className="flex justify-end">
                <Button type="submit" loading={isSubmitting}>
                  {t('trust.callbackSubmit')}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </PageTransition>
  );
}
