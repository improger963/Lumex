import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { ArrowRight, CheckCircle2, Clock, HelpCircle, Mail, MapPin, MessagesSquare, Phone } from 'lucide-react';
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
import { useFocusHeading } from '../../hooks/useFocusHeading';
import { formatTelHref } from '../../lib/contact';
import { buildBreadcrumbJsonLd, resolveCanonicalUrl, usePageSeo } from '../../lib/seo';
import { buildCanonicalUrl } from '../../lib/seoConfig';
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
  const submittingRef = useRef(false);
  const headingRef = useFocusHeading();

  const canonical = resolveCanonicalUrl('/contact', lang);
  const homeUrl = buildCanonicalUrl('/', '', lang);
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
      { name: t('common.breadcrumbHome'), url: homeUrl },
      { name: pageTitle, url: canonical ?? homeUrl },
    ]),
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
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
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      await api.createCallbackRequest(values);
      setSubmitted(true);
      reset({ name: user?.name ?? '', phone: user?.phone ?? '', topic: '', message: '' });
    } catch {
      setError('root', { message: 'common.error' });
    } finally {
      submittingRef.current = false;
    }
  };

  const rawPhone = settings?.contactPhone?.trim() || '';
  const phone = rawPhone ? formatPhone(rawPhone) : t('customerSpace.dataUnavailable');
  const email = settings?.contactEmail?.trim() || '';
  const address = settings ? getLocalized(settings.address, lang) : '';
  const hours = settings ? getLocalized(settings.workingHours, lang) : '';

  return (
    <PageTransition className="lumex-customer-surface space-y-6 sm:space-y-8">
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: pageTitle },
        ]}
      />

      <div className="space-y-3 border-b border-border-subtle pb-6">
        <p className="text-caption font-semibold text-brand-800">
          {brandName}
        </p>
        <h1 ref={headingRef} tabIndex={-1} className="font-heading text-h1 font-bold text-ink outline-none">
          {pageTitle}
        </h1>
        <p className="max-w-2xl text-body leading-relaxed text-ink-muted">{pageDescription}</p>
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

      <div className="grid items-start gap-6 lg:grid-cols-2 xl:gap-8">
      <div className="min-w-0 space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Card className="rounded-none border-0 border-b border-border-default bg-transparent shadow-0">
          <CardContent className="flex items-start gap-3 p-4 sm:p-6">
            <div className="shrink-0 pt-0.5 text-brand-800">
              <Phone className="size-5" aria-hidden="true" strokeWidth={1.75} />
            </div>
            <div className="min-w-0 space-y-1">
              <p className="text-caption font-medium text-ink-muted">
                {t('auth.phoneLabel')}
              </p>
              {rawPhone ? <a href={formatTelHref(rawPhone)} className="inline-flex min-h-11 items-center break-words text-small font-semibold text-emerald-800 tabular-nums hover:underline">{phone}</a> : <p className="text-small text-ink-muted">{phone}</p>}
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-none border-0 border-b border-border-default bg-transparent shadow-0">
          <CardContent className="flex items-start gap-4 p-4 sm:p-6">
            <div className="shrink-0 pt-0.5 text-brand-800">
              <Mail className="size-5" aria-hidden="true" strokeWidth={1.75} />
            </div>
            <div className="min-w-0 space-y-1">
              <p className="text-caption font-medium text-ink-muted">
                {t('auth.emailLabel')}
              </p>
              {email ? <a href={`mailto:${email}`} className="inline-flex min-h-11 items-center break-all text-small font-semibold text-emerald-800 hover:underline">{email}</a> : <p className="text-small text-ink-muted">{t('customerSpace.dataUnavailable')}</p>}
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-none border-0 border-b border-border-default bg-transparent shadow-0">
          <CardContent className="flex items-start gap-4 p-4 sm:p-6">
            <div className="shrink-0 pt-0.5 text-brand-800">
              <MapPin className="size-5" aria-hidden="true" strokeWidth={1.75} />
            </div>
            <div className="min-w-0 space-y-1">
              <p className="text-caption font-medium text-ink-muted">
                {t('checkout.fields.address')}
              </p>
              <p className="break-words text-small font-semibold text-ink">{address || t('customerSpace.dataUnavailable')}</p>
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-none border-0 border-b border-border-default bg-transparent shadow-0">
          <CardContent className="flex items-start gap-4 p-4 sm:p-6">
            <div className="shrink-0 pt-0.5 text-brand-800">
              <Clock className="size-5" aria-hidden="true" strokeWidth={1.75} />
            </div>
            <div className="min-w-0 space-y-1">
              <p className="text-caption font-medium text-ink-muted">
                {t('pages.workingHours')}
              </p>
              <p className="break-words text-small font-semibold text-ink">{hours || t('customerSpace.dataUnavailable')}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="rounded-none border-0 border-b border-border-default bg-transparent shadow-0">
        <CardContent className="space-y-4 p-4 sm:p-6">
          <MessengerLinks
            context={{ type: 'generic' }}
            title={t('comm.messengers.quickConnectTitle')}
            showCallUs={true}
            variant="pills"
          />
          <div className="flex flex-wrap gap-3 border-t border-border-subtle pt-4">
            <Button variant="outline" onClick={() => window.dispatchEvent(new CustomEvent('lumex:open-chat'))}>
              <MessagesSquare aria-hidden="true" /><span>{t('comm.chat.openButton')}</span>
            </Button>
            <Button variant="ghost" nativeButton={false} render={<Link to="/faq" />}>
              <HelpCircle aria-hidden="true" /><span>{t('trust.faqNav')}</span>
            </Button>
          </div>
        </CardContent>
      </Card>
      </div>

      {/* Callback Request Form */}
      <Card className="min-w-0 border-t-2 border-t-brand-800 bg-surface-warm shadow-0">
        <CardHeader className="space-y-2 p-4 pb-2 sm:p-6 sm:pb-2">
          <h2 className="font-heading text-h4 font-bold text-ink">
            {t('trust.callbackTitle')}
          </h2>
          <p className="text-small text-ink-muted">{t('trust.callbackDesc')}</p>
        </CardHeader>
        <CardContent className="p-4 pt-4 sm:p-6 sm:pt-4">
          {submitted ? (
            <div role="status" className="flex items-start gap-3 rounded-control border border-emerald-200 bg-emerald-50 p-5 text-small font-medium text-emerald-800">
              <CheckCircle2 className="size-6 shrink-0" aria-hidden="true" />
              <span>{t('trust.callbackSuccess')}</span>
            </div>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
              {errors.root?.message && <p role="alert" className="rounded-control bg-status-danger-soft p-3 text-small text-status-danger">{t(errors.root.message)}</p>}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FieldWrapper
                  htmlFor="callback-name"
                  label={t('checkout.fields.name')}
                  error={errors.name?.message ? t(errors.name.message) : undefined}
                >
                  <Input
                    id="callback-name"
                    autoComplete="name"
                    aria-describedby={errors.name ? 'callback-name-error' : undefined}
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
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    aria-describedby={errors.phone ? 'callback-phone-error' : undefined}
                    placeholder={t('purchase.phonePlaceholder')}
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
                <Input id="callback-topic" aria-invalid={Boolean(errors.topic)} aria-describedby={errors.topic ? 'callback-topic-error' : undefined} {...register('topic')} />
              </FieldWrapper>

              <FieldWrapper
                htmlFor="callback-message"
                label={t('checkout.fields.note')}
                error={errors.message?.message ? t(errors.message.message) : undefined}
              >
                <Textarea id="callback-message" rows={4} aria-invalid={Boolean(errors.message)} aria-describedby={errors.message ? 'callback-message-error' : undefined} {...register('message')} />
              </FieldWrapper>

              <div className="flex justify-end">
                <Button type="submit" className="h-auto min-h-12 w-full whitespace-normal py-3 sm:w-auto [&_svg]:size-6" loading={isSubmitting}>
                  <span>{t('trust.callbackSubmit')}</span><ArrowRight className="size-6" aria-hidden="true" />
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
      </div>
    </PageTransition>
  );
}
