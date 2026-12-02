import { useEffect, useState } from 'react';
import { useBlocker } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { useFieldArray, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { BilingualInput } from '../../components/admin/BilingualInput';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { LineAccent } from '../../components/common/LineAccent';
import { SparkSpinner } from '../../components/common/SparkSpinner';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Skeleton } from '../../components/ui/skeleton';
import { useAdminUpdateSettings, useStoreSettings } from '../../features/admin';
import {
  settingsFormSchema,
  type SettingsFormValues,
} from '../../lib/validation';

export function SettingsPage() {
  const { t } = useTranslation();
  const settingsQuery = useStoreSettings();
  const updateMutation = useAdminUpdateSettings();
  const [savedBypass, setSavedBypass] = useState(false);

  const form = useForm<SettingsFormValues>({
    resolver: zodResolver(settingsFormSchema),
    defaultValues: {
      storeName: { hy: 'LUMEX', ru: 'LUMEX' },
      tagline: { hy: '', ru: '' },
      contactPhone: '+37410554433',
      contactEmail: 'info@lumex.am',
      address: { hy: '', ru: '' },
      workingHours: { hy: '', ru: '' },
      regions: [],
      socialLinks: {
        instagram: '',
        facebook: '',
        telegram: '',
      },
      defaultMarkupPercent: 50,
    },
  });

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors, isDirty, isSubmitting },
  } = form;

  const { fields, append, remove } = useFieldArray({
    control,
    name: 'regions',
  });

  useEffect(() => {
    if (settingsQuery.data) {
      const s = settingsQuery.data;
      reset({
        storeName: s.storeName,
        tagline: s.tagline,
        contactPhone: s.contactPhone,
        contactEmail: s.contactEmail,
        address: s.address,
        workingHours: s.workingHours,
        regions: s.regions,
        socialLinks: {
          instagram: s.socialLinks.instagram ?? '',
          facebook: s.socialLinks.facebook ?? '',
          telegram: s.socialLinks.telegram ?? '',
        },
        defaultMarkupPercent: s.defaultMarkupPercent ?? 50,
      });
    }
  }, [settingsQuery.data, reset]);

  const blocker = useBlocker(isDirty && !savedBypass);
  const saving = isSubmitting || updateMutation.isPending;

  const onSubmit = async (values: SettingsFormValues) => {
    try {
      setSavedBypass(true);
      await updateMutation.mutateAsync({
        ...values,
        socialLinks: {
          instagram: values.socialLinks.instagram || undefined,
          facebook: values.socialLinks.facebook || undefined,
          telegram: values.socialLinks.telegram || undefined,
        },
        updatedAt: new Date().toISOString(),
      });
      reset(values);
      toast.success(t('admin.settings.savedToast'));
    } catch {
      toast.error(t('common.error'));
    } finally {
      setSavedBypass(false);
    }
  };

  if (settingsQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-72 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  if (settingsQuery.isError) {
    return <ErrorState onRetry={() => void settingsQuery.refetch()} />;
  }

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-6 pb-24 lg:pb-8">
      <AdminPageHeader
        title={t('admin.settings.title')}
        subtitle={t('admin.settings.subtitle')}
        actions={
          <Button type="submit" size="sm" disabled={saving} className="hidden lg:inline-flex">
            {saving && <SparkSpinner size={15} />}
            <span>{t('admin.settings.save')}</span>
          </Button>
        }
      />

      <div className="flex items-center gap-3 rounded-lg border border-lumex-warning/30 bg-lumex-warning/10 px-4 py-3 text-small text-lumex-graphite">
        <AlertCircle className="size-4 shrink-0 text-lumex-warning" aria-hidden="true" />
        <span>{t('admin.settings.warning')}</span>
      </div>

      <Card className="rounded-lg border-lumex-mist bg-white shadow-card">
        <CardHeader className="space-y-2 pb-4">
          <CardTitle className="font-heading text-h3 font-semibold text-lumex-graphite">
            {t('admin.settings.sections.storeInfo')}
          </CardTitle>
          <LineAccent animate={false} />
        </CardHeader>
        <CardContent className="space-y-4">
          <BilingualInput
            idPrefix="store-name"
            labelHy={t('admin.settings.fields.storeNameHy')}
            labelRu={t('admin.settings.fields.storeNameRu')}
            registerHy={register('storeName.hy')}
            registerRu={register('storeName.ru')}
            errorHy={
              errors.storeName?.hy?.message
                ? t(errors.storeName.hy.message)
                : undefined
            }
            errorRu={
              errors.storeName?.ru?.message
                ? t(errors.storeName.ru.message)
                : undefined
            }
            required
          />

          <BilingualInput
            idPrefix="store-tagline"
            labelHy={t('admin.settings.fields.taglineHy')}
            labelRu={t('admin.settings.fields.taglineRu')}
            registerHy={register('tagline.hy')}
            registerRu={register('tagline.ru')}
            errorHy={
              errors.tagline?.hy?.message
                ? t(errors.tagline.hy.message)
                : undefined
            }
            errorRu={
              errors.tagline?.ru?.message
                ? t(errors.tagline.ru.message)
                : undefined
            }
            required
          />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FieldWrapper
              htmlFor="store-phone"
              label={t('admin.settings.fields.phone')}
              error={
                errors.contactPhone?.message
                  ? t(errors.contactPhone.message)
                  : undefined
              }
              required
            >
              <Input
                id="store-phone"
                {...register('contactPhone')}
                className="font-mono"
              />
            </FieldWrapper>

            <FieldWrapper
              htmlFor="store-email"
              label={t('admin.settings.fields.email')}
              error={
                errors.contactEmail?.message
                  ? t(errors.contactEmail.message)
                  : undefined
              }
              required
            >
              <Input id="store-email" type="email" {...register('contactEmail')} />
            </FieldWrapper>
          </div>

          <BilingualInput
            idPrefix="store-address"
            labelHy={t('admin.settings.fields.addressHy')}
            labelRu={t('admin.settings.fields.addressRu')}
            registerHy={register('address.hy')}
            registerRu={register('address.ru')}
            errorHy={
              errors.address?.hy?.message
                ? t(errors.address.hy.message)
                : undefined
            }
            errorRu={
              errors.address?.ru?.message
                ? t(errors.address.ru.message)
                : undefined
            }
            required
          />

          <BilingualInput
            idPrefix="store-hours"
            labelHy={t('admin.settings.fields.hoursHy')}
            labelRu={t('admin.settings.fields.hoursRu')}
            registerHy={register('workingHours.hy')}
            registerRu={register('workingHours.ru')}
            errorHy={
              errors.workingHours?.hy?.message
                ? t(errors.workingHours.hy.message)
                : undefined
            }
            errorRu={
              errors.workingHours?.ru?.message
                ? t(errors.workingHours.ru.message)
                : undefined
            }
            required
          />
        </CardContent>
      </Card>

      <Card className="rounded-lg border-lumex-mist bg-white shadow-card">
        <CardHeader className="flex flex-row items-center justify-between">
          <div className="space-y-2">
            <CardTitle className="font-heading text-h3 font-semibold text-lumex-graphite">
              {t('admin.settings.sections.shipping')}
            </CardTitle>
            <LineAccent animate={false} />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              append({
                id: `region-${Date.now()}`,
                name: { hy: '', ru: '' },
                shippingCost: 2000,
                freeAbove: undefined,
              })
            }
          >
            <Plus className="size-4" />
            <span>{t('admin.settings.fields.addRegion')}</span>
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {fields.map((field, idx) => (
            <div
              key={field.id}
              className="grid grid-cols-1 gap-2.5 rounded-lg border border-lumex-mist bg-lumex-sand/40 p-3 sm:grid-cols-12 sm:items-end"
            >
              <div className="space-y-1 sm:col-span-3">
                <Label className="text-caption">
                  {t('admin.settings.fields.regionNameHy')}
                </Label>
                <Input {...register(`regions.${idx}.name.hy`)} />
              </div>
              <div className="space-y-1 sm:col-span-3">
                <Label className="text-caption">
                  {t('admin.settings.fields.regionNameRu')}
                </Label>
                <Input {...register(`regions.${idx}.name.ru`)} />
              </div>
              <div className="space-y-1 sm:col-span-3">
                <Label className="text-caption">
                  {t('admin.settings.fields.shippingCost')}
                </Label>
                <Input
                  type="number"
                  min={0}
                  {...register(`regions.${idx}.shippingCost`, {
                    valueAsNumber: true,
                  })}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-caption">
                  {t('admin.settings.fields.freeAbove')}
                </Label>
                <Input
                  type="number"
                  min={1}
                  {...register(`regions.${idx}.freeAbove`, {
                    setValueAs: (v) =>
                      v === '' || v === null || Number.isNaN(Number(v))
                        ? undefined
                        : Number(v),
                  })}
                  className="font-mono"
                />
              </div>
              <div className="flex justify-end sm:col-span-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={fields.length <= 1}
                  onClick={() => remove(idx)}
                  aria-label={t('admin.common.delete')}
                  className="text-lumex-stone hover:bg-lumex-error/10 hover:text-lumex-error"
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="rounded-lg border-lumex-mist bg-white shadow-card">
        <CardHeader className="space-y-2 pb-4">
          <CardTitle className="font-heading text-h3 font-semibold text-lumex-graphite">
            {t('admin.settings.sections.social')}
          </CardTitle>
          <LineAccent animate={false} />
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <FieldWrapper
            htmlFor="social-ig"
            label="Instagram"
            error={
              errors.socialLinks?.instagram?.message
                ? t(errors.socialLinks.instagram.message)
                : undefined
            }
          >
            <Input
              id="social-ig"
              type="url"
              placeholder="https://instagram.com/..."
              {...register('socialLinks.instagram')}
            />
          </FieldWrapper>
          <FieldWrapper
            htmlFor="social-fb"
            label="Facebook"
            error={
              errors.socialLinks?.facebook?.message
                ? t(errors.socialLinks.facebook.message)
                : undefined
            }
          >
            <Input
              id="social-fb"
              type="url"
              placeholder="https://facebook.com/..."
              {...register('socialLinks.facebook')}
            />
          </FieldWrapper>
          <FieldWrapper
            htmlFor="social-tg"
            label="Telegram"
            error={
              errors.socialLinks?.telegram?.message
                ? t(errors.socialLinks.telegram.message)
                : undefined
            }
          >
            <Input
              id="social-tg"
              type="url"
              placeholder="https://t.me/..."
              {...register('socialLinks.telegram')}
            />
          </FieldWrapper>
        </CardContent>
      </Card>

      <Card className="rounded-lg border-lumex-mist bg-white shadow-card">
        <CardHeader className="space-y-2 pb-4">
          <CardTitle className="font-heading text-h3 font-semibold text-lumex-graphite">
            {t('admin.settings.pricing.title')}
          </CardTitle>
          <LineAccent animate={false} />
        </CardHeader>
        <CardContent className="max-w-sm">
          <FieldWrapper
            htmlFor="settings-default-markup"
            label={t('admin.settings.pricing.defaultMarkup')}
            hint={t('admin.settings.pricing.defaultMarkupHint')}
            error={
              errors.defaultMarkupPercent?.message
                ? t(errors.defaultMarkupPercent.message)
                : undefined
            }
            required
          >
            <div className="relative">
              <Input
                id="settings-default-markup"
                type="number"
                min={0}
                max={500}
                step="0.1"
                {...register('defaultMarkupPercent', { valueAsNumber: true })}
                className="pr-8 font-mono"
              />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-small text-lumex-stone">
                %
              </span>
            </div>
          </FieldWrapper>
        </CardContent>
      </Card>

      <div className="fixed right-0 bottom-0 left-0 z-20 flex items-center justify-end gap-3 border-t border-lumex-mist bg-lumex-white/95 px-6 py-3 backdrop-blur-md lg:hidden">
        <Button type="submit" disabled={saving}>
          {saving && <SparkSpinner size={15} />}
          <span>{t('admin.settings.save')}</span>
        </Button>
      </div>

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        onOpenChange={(open) => {
          if (!open && blocker.state === 'blocked') blocker.reset();
        }}
        title={t('admin.products.form.unsavedTitle')}
        description={t('admin.products.form.unsavedDesc')}
        cancelLabel={t('admin.products.form.stay')}
        confirmLabel={t('admin.products.form.leave')}
        variant="destructive"
        onConfirm={() => {
          if (blocker.state === 'blocked') blocker.proceed();
        }}
      />
    </form>
  );
}
