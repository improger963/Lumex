import { useEffect, useState } from 'react';
import { useBlocker } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { useFieldArray, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { BilingualInput } from '../../components/admin/BilingualInput';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { ErrorState } from '../../components/common/ErrorState';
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
      });
    }
  }, [settingsQuery.data, reset]);

  const blocker = useBlocker(isDirty && !savedBypass);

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
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6 pb-24">
      <AdminPageHeader
        title={t('admin.settings.title')}
        subtitle={t('admin.settings.subtitle')}
      />

      <div className="flex items-center gap-3 rounded-lg border border-lumex-warning/35 bg-lumex-amber-soft/60 px-4 py-3 text-small text-lumex-graphite">
        <AlertCircle className="size-4 shrink-0 text-lumex-amber-hover" />
        <span>{t('admin.settings.warning')}</span>
      </div>

      <Card className="border-lumex-mist bg-white shadow-soft">
        <CardHeader>
          <CardTitle className="font-heading text-base font-semibold">
            {t('admin.settings.sections.storeInfo')}
          </CardTitle>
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
            <div className="space-y-1.5">
              <Label htmlFor="store-phone">
                {t('admin.settings.fields.phone')}
                <span className="ml-0.5 text-lumex-error">*</span>
              </Label>
              <Input
                id="store-phone"
                {...register('contactPhone')}
                className="font-mono"
              />
              {errors.contactPhone?.message && (
                <p className="text-caption text-lumex-error">
                  {t(errors.contactPhone.message)}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="store-email">
                {t('admin.settings.fields.email')}
                <span className="ml-0.5 text-lumex-error">*</span>
              </Label>
              <Input id="store-email" type="email" {...register('contactEmail')} />
              {errors.contactEmail?.message && (
                <p className="text-caption text-lumex-error">
                  {t(errors.contactEmail.message)}
                </p>
              )}
            </div>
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

      <Card className="border-lumex-mist bg-white shadow-soft">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="font-heading text-base font-semibold">
            {t('admin.settings.sections.shipping')}
          </CardTitle>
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
              className="grid grid-cols-1 gap-2.5 rounded-lg border border-lumex-mist bg-lumex-sand/35 p-3 sm:grid-cols-12 sm:items-end"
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
                  className="text-lumex-error hover:bg-lumex-error/10"
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="border-lumex-mist bg-white shadow-soft">
        <CardHeader>
          <CardTitle className="font-heading text-base font-semibold">
            {t('admin.settings.sections.social')}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="social-ig">Instagram</Label>
            <Input
              id="social-ig"
              type="url"
              placeholder="https://instagram.com/..."
              {...register('socialLinks.instagram')}
            />
            {errors.socialLinks?.instagram?.message && (
              <p className="text-caption text-lumex-error">
                {t(errors.socialLinks.instagram.message)}
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="social-fb">Facebook</Label>
            <Input
              id="social-fb"
              type="url"
              placeholder="https://facebook.com/..."
              {...register('socialLinks.facebook')}
            />
            {errors.socialLinks?.facebook?.message && (
              <p className="text-caption text-lumex-error">
                {t(errors.socialLinks.facebook.message)}
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="social-tg">Telegram</Label>
            <Input
              id="social-tg"
              type="url"
              placeholder="https://t.me/..."
              {...register('socialLinks.telegram')}
            />
            {errors.socialLinks?.telegram?.message && (
              <p className="text-caption text-lumex-error">
                {t(errors.socialLinks.telegram.message)}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="fixed right-0 bottom-0 left-0 z-20 flex items-center justify-end gap-3 border-t border-lumex-mist bg-white/95 px-6 py-3 backdrop-blur-xs lg:left-60">
        <Button
          type="submit"
          disabled={isSubmitting || updateMutation.isPending}
        >
          {(isSubmitting || updateMutation.isPending) && (
            <Loader2 className="mr-1.5 size-4 animate-spin" />
          )}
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
