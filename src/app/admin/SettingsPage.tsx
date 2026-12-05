import { useEffect, useState, type ReactNode } from 'react';
import { useBlocker } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { useFieldArray, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Plus, Trash2, Truck, X } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { BilingualInput } from '../../components/admin/BilingualInput';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { StickySaveBar } from '../../components/admin/StickySaveBar';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { SparkSpinner } from '../../components/common/SparkSpinner';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Skeleton } from '../../components/ui/skeleton';
import { Switch } from '../../components/ui/switch';
import { useAdminUpdateSettings, useStoreSettings } from '../../features/admin';
import { useDeliveryNow, useDeliveryRangeLabel } from '../../hooks/useDelivery';
import {
  DEFAULT_SHIPPING_METHODS,
  PAYMENT_METHODS,
  SHIPPING_METHODS,
} from '../../lib/constants';
import { estimateDelivery, getDefaultDeliverySettings } from '../../lib/delivery';
import { cn, getLocalized } from '../../lib/utils';
import {
  settingsFormSchema,
  type SettingsFormValues,
} from '../../lib/validation';
import type {
  DeliverySettings,
  Locale,
  PaymentMethod,
} from '../../services/types';
import { useUiStore } from '../../store/uiStore';

const WEEKDAY_ORDER: Array<{ day: number; key: string }> = [
  { day: 1, key: 'mon' },
  { day: 2, key: 'tue' },
  { day: 3, key: 'wed' },
  { day: 4, key: 'thu' },
  { day: 5, key: 'fri' },
  { day: 6, key: 'sat' },
  { day: 0, key: 'sun' },
];

function RangeField({
  idPrefix,
  label,
  error,
  minField,
  maxField,
}: {
  idPrefix: string;
  label: string;
  error?: string;
  minField: ReactNode;
  maxField: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <p className="text-small font-semibold text-ink">{label}</p>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-min`} className="text-caption font-normal text-ink-muted">
            {t('delivery.admin.minLabel')}
          </Label>
          {minField}
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-max`} className="text-caption font-normal text-ink-muted">
            {t('delivery.admin.maxLabel')}
          </Label>
          {maxField}
        </div>
      </div>
      {error && (
        <p className="text-small text-status-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function SettingsPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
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
      shippingMethods: DEFAULT_SHIPPING_METHODS,
      enabledPaymentMethods: PAYMENT_METHODS.map((m) => m.id),
      freeShippingThreshold: 50000,
      defaultLowStockThreshold: 5,
      vatRate: 20,
      socialLinks: {
        instagram: '',
        facebook: '',
        telegram: '',
      },
      defaultMarkupPercent: 50,
      delivery: {
        cutoffTime: '17:00',
        workingDays: [1, 2, 3, 4, 5, 6],
        holidays: [],
        handlingDaysMin: 0,
        handlingDaysMax: 0,
        defaultLeadMin: 5,
        defaultLeadMax: 7,
        pickupReadyMin: 0,
        pickupReadyMax: 1,
        yerevanTransitMin: 0,
        yerevanTransitMax: 1,
        regionsTransitMin: 1,
        regionsTransitMax: 3,
        allowOnOrderPurchases: true,
        splitShipments: false,
        regionTransit: [],
      },
      communication: {
        telegram: { enabled: true, username: 'lumex_am' },
        viber: { enabled: true, number: '+37410554433' },
        whatsapp: { enabled: true, number: '+37410554433' },
        defaultGreeting: { hy: '', ru: '' },
        businessHours: {
          start: '09:00',
          end: '19:00',
          workDays: [1, 2, 3, 4, 5, 6],
          timezone: 'Asia/Yerevan',
        },
      },
    },
  });

  const {
    register,
    control,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isDirty, isSubmitting },
  } = form;

  const { fields, append, remove } = useFieldArray({
    control,
    name: 'regions',
  });

  const { fields: shippingMethodFields } = useFieldArray({
    control,
    name: 'shippingMethods',
  });

  const { fields: regionTransitFields } = useFieldArray({
    control,
    name: 'delivery.regionTransit',
  });

  const [holidayInput, setHolidayInput] = useState('');
  const watchedDelivery = watch('delivery');
  const regionsWatched = watch('regions');
  const holidayList = watchedDelivery?.holidays ?? [];
  const workingDayList = watchedDelivery?.workingDays ?? [];
  const previewNow = useDeliveryNow();
  const previewDelivery: DeliverySettings | null = watchedDelivery
    ? {
        timezone: 'Asia/Yerevan',
        cutoffTime: watchedDelivery.cutoffTime,
        workingDays: watchedDelivery.workingDays,
        holidays: watchedDelivery.holidays,
        handlingDaysInStock: {
          min: watchedDelivery.handlingDaysMin,
          max: watchedDelivery.handlingDaysMax,
        },
        defaultSupplierLeadTime: {
          min: watchedDelivery.defaultLeadMin,
          max: watchedDelivery.defaultLeadMax,
        },
        pickupReadyDays: {
          min: watchedDelivery.pickupReadyMin,
          max: watchedDelivery.pickupReadyMax,
        },
        allowOnOrderPurchases: watchedDelivery.allowOnOrderPurchases,
        splitShipments: watchedDelivery.splitShipments,
      }
    : null;
  const previewSettings =
    settingsQuery.data && previewDelivery
      ? { ...settingsQuery.data, delivery: previewDelivery }
      : null;
  const previewInStockEstimate =
    previewSettings && previewDelivery
      ? estimateDelivery(
          { stock: 5, availabilityType: 'in_stock', pickupReady: true },
          1,
          'yerevan_courier',
          '',
          previewNow,
          previewSettings,
        )
      : null;
  const previewOnOrderEstimate =
    previewSettings && previewDelivery
      ? estimateDelivery(
          {
            stock: 0,
            availabilityType: 'on_order',
            leadTimeDays: previewDelivery.defaultSupplierLeadTime,
          },
          1,
          'yerevan_courier',
          '',
          previewNow,
          previewSettings,
        )
      : null;
  const previewPickupEstimate =
    previewSettings && previewDelivery
      ? estimateDelivery(
          { stock: 5, availabilityType: 'in_stock', pickupReady: true },
          1,
          'pickup',
          '',
          previewNow,
          previewSettings,
        )
      : null;
  const previewInStockLabel = useDeliveryRangeLabel(previewInStockEstimate);
  const previewOnOrderLabel = useDeliveryRangeLabel(previewOnOrderEstimate);
  const previewPickupLabel = useDeliveryRangeLabel(previewPickupEstimate);
  const deliveryErrors = errors.delivery;

  const toggleWorkingDay = (day: number) => {
    const next = workingDayList.includes(day)
      ? workingDayList.filter((d) => d !== day)
      : [...workingDayList, day].sort((a, b) => a - b);
    setValue('delivery.workingDays', next, {
      shouldDirty: true,
      shouldValidate: true,
    });
  };

  const addHoliday = () => {
    const value = holidayInput.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      toast.error(t('delivery.admin.holidayInvalid'));
      return;
    }
    if (holidayList.includes(value)) {
      setHolidayInput('');
      return;
    }
    setValue('delivery.holidays', [...holidayList, value].sort(), {
      shouldDirty: true,
      shouldValidate: true,
    });
    setHolidayInput('');
  };

  const removeHoliday = (day: string) => {
    setValue(
      'delivery.holidays',
      holidayList.filter((d) => d !== day),
      { shouldDirty: true, shouldValidate: true },
    );
  };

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
        shippingMethods:
          s.shippingMethods && s.shippingMethods.length > 0
            ? s.shippingMethods
            : DEFAULT_SHIPPING_METHODS,
        enabledPaymentMethods:
          s.enabledPaymentMethods && s.enabledPaymentMethods.length > 0
            ? s.enabledPaymentMethods
            : PAYMENT_METHODS.map((m) => m.id),
        freeShippingThreshold: s.freeShippingThreshold ?? 50000,
        defaultLowStockThreshold: s.defaultLowStockThreshold ?? 5,
        vatRate: s.vatRate ?? 20,
        socialLinks: {
          instagram: s.socialLinks.instagram ?? '',
          facebook: s.socialLinks.facebook ?? '',
          telegram: s.socialLinks.telegram ?? '',
        },
        defaultMarkupPercent: s.defaultMarkupPercent ?? 50,
        delivery: (() => {
          const deliveryDefaults = s.delivery ?? getDefaultDeliverySettings();
          const methods = s.shippingMethods ?? DEFAULT_SHIPPING_METHODS;
          const yerevanWindow =
            methods.find((m) => m.id === 'yerevan_courier')?.transitDays ?? {
              min: 0,
              max: 1,
            };
          const regionsWindow =
            methods.find((m) => m.id === 'regions_courier')?.transitDays ?? {
              min: 1,
              max: 3,
            };
          const regionsMethod = methods.find((m) => m.id === 'regions_courier');
          const pickupWindow =
            methods.find((m) => m.id === 'pickup')?.pickupReadyDays ??
            deliveryDefaults.pickupReadyDays;
          return {
            cutoffTime: deliveryDefaults.cutoffTime,
            workingDays: deliveryDefaults.workingDays,
            holidays: deliveryDefaults.holidays,
            handlingDaysMin: deliveryDefaults.handlingDaysInStock.min,
            handlingDaysMax: deliveryDefaults.handlingDaysInStock.max,
            defaultLeadMin: deliveryDefaults.defaultSupplierLeadTime.min,
            defaultLeadMax: deliveryDefaults.defaultSupplierLeadTime.max,
            pickupReadyMin: pickupWindow.min,
            pickupReadyMax: pickupWindow.max,
            yerevanTransitMin: yerevanWindow.min,
            yerevanTransitMax: yerevanWindow.max,
            regionsTransitMin: regionsWindow.min,
            regionsTransitMax: regionsWindow.max,
            allowOnOrderPurchases: deliveryDefaults.allowOnOrderPurchases,
            splitShipments: deliveryDefaults.splitShipments,
            regionTransit: s.regions.map((region) => {
              const override = regionsMethod?.regionTransitDays?.[region.id];
              return {
                regionId: region.id,
                enabled: Boolean(override),
                min: override?.min ?? regionsWindow.min,
                max: override?.max ?? regionsWindow.max,
              };
            }),
          };
        })(),
        communication: {
          telegram: {
            enabled: s.communication?.telegram?.enabled ?? true,
            username: s.communication?.telegram?.username ?? '',
          },
          viber: {
            enabled: s.communication?.viber?.enabled ?? true,
            number: s.communication?.viber?.number ?? '',
          },
          whatsapp: {
            enabled: s.communication?.whatsapp?.enabled ?? true,
            number: s.communication?.whatsapp?.number ?? '',
          },
          defaultGreeting: {
            hy: s.communication?.defaultGreeting?.hy ?? '',
            ru: s.communication?.defaultGreeting?.ru ?? '',
          },
          businessHours: {
            start: s.communication?.businessHours?.start ?? '09:00',
            end: s.communication?.businessHours?.end ?? '19:00',
            workDays:
              s.communication?.businessHours?.workDays &&
              s.communication.businessHours.workDays.length > 0
                ? s.communication.businessHours.workDays
                : [1, 2, 3, 4, 5, 6],
            timezone:
              s.communication?.businessHours?.timezone ?? 'Asia/Yerevan',
          },
        },
      });
    }
  }, [settingsQuery.data, reset]);

  const blocker = useBlocker(isDirty && !savedBypass);
  const saving = isSubmitting || updateMutation.isPending;

  const onSubmit = async (values: SettingsFormValues) => {
    const formDelivery = values.delivery;
    const delivery: DeliverySettings | undefined = formDelivery
      ? {
          timezone: 'Asia/Yerevan',
          cutoffTime: formDelivery.cutoffTime,
          workingDays: formDelivery.workingDays,
          holidays: formDelivery.holidays,
          handlingDaysInStock: {
            min: formDelivery.handlingDaysMin,
            max: formDelivery.handlingDaysMax,
          },
          defaultSupplierLeadTime: {
            min: formDelivery.defaultLeadMin,
            max: formDelivery.defaultLeadMax,
          },
          pickupReadyDays: {
            min: formDelivery.pickupReadyMin,
            max: formDelivery.pickupReadyMax,
          },
          allowOnOrderPurchases: formDelivery.allowOnOrderPurchases,
          splitShipments: formDelivery.splitShipments,
        }
      : undefined;
    const shippingMethods = (values.shippingMethods ?? []).map((method) => {
      if (!formDelivery) return method;
      if (method.id === 'yerevan_courier') {
        return {
          ...method,
          transitDays: {
            min: formDelivery.yerevanTransitMin,
            max: formDelivery.yerevanTransitMax,
          },
          cutoffTime: formDelivery.cutoffTime,
        };
      }
      if (method.id === 'regions_courier') {
        return {
          ...method,
          transitDays: {
            min: formDelivery.regionsTransitMin,
            max: formDelivery.regionsTransitMax,
          },
          regionTransitDays: Object.fromEntries(
            (formDelivery.regionTransit ?? [])
              .filter((row) => row.enabled)
              .map((row) => [row.regionId, { min: row.min, max: row.max }]),
          ),
        };
      }
      if (method.id === 'pickup') {
        return {
          ...method,
          pickupReadyDays: {
            min: formDelivery.pickupReadyMin,
            max: formDelivery.pickupReadyMax,
          },
        };
      }
      return method;
    });
    try {
      setSavedBypass(true);
      await updateMutation.mutateAsync({
        ...values,
        shippingMethods,
        delivery,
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

      <div className="flex items-center gap-3 rounded-card border border-status-warning/30 bg-status-warning-soft px-4 py-3 text-small text-ink">
        <AlertCircle className="size-4 shrink-0 text-status-warning" aria-hidden="true" />
        <span>{t('admin.settings.warning')}</span>
      </div>

      <Card className="rounded-card border-border-subtle bg-surface shadow-1">
        <CardHeader className="border-b border-border-subtle pb-4">
          <CardTitle>
            {t('admin.settings.sections.storeInfo')}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 pt-5">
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

      <Card className="rounded-card border-border-subtle bg-surface shadow-1">
        <CardHeader className="flex flex-row items-center justify-between border-b border-border-subtle pb-4">
          <CardTitle>
            {t('admin.settings.sections.shipping')}
          </CardTitle>
          <Button
            type="button"
            variant="secondary"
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
        <CardContent className="space-y-3 pt-5">
          {fields.map((field, idx) => (
            <div
              key={field.id}
              className="grid grid-cols-1 gap-3 rounded-control border border-border-subtle bg-surface-muted/60 p-3 sm:grid-cols-12 sm:items-end"
            >
              <div className="space-y-1 sm:col-span-3">
                <Label htmlFor={`region-${idx}-name-hy`} className="text-caption">
                  {t('admin.settings.fields.regionNameHy')}
                </Label>
                <Input id={`region-${idx}-name-hy`} {...register(`regions.${idx}.name.hy`)} />
              </div>
              <div className="space-y-1 sm:col-span-3">
                <Label htmlFor={`region-${idx}-name-ru`} className="text-caption">
                  {t('admin.settings.fields.regionNameRu')}
                </Label>
                <Input id={`region-${idx}-name-ru`} {...register(`regions.${idx}.name.ru`)} />
              </div>
              <div className="space-y-1 sm:col-span-3">
                <Label htmlFor={`region-${idx}-cost`} className="text-caption">
                  {t('admin.settings.fields.shippingCost')}
                </Label>
                <Input
                  id={`region-${idx}-cost`}
                  type="number"
                  min={0}
                  {...register(`regions.${idx}.shippingCost`, {
                    valueAsNumber: true,
                  })}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor={`region-${idx}-free-above`} className="text-caption">
                  {t('admin.settings.fields.freeAbove')}
                </Label>
                <Input
                  id={`region-${idx}-free-above`}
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
                  className="text-ink-muted hover:bg-status-danger/10 hover:text-status-danger [@media(pointer:coarse)]:size-11"
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="rounded-card border-border-subtle bg-surface shadow-1">
        <CardHeader className="border-b border-border-subtle pb-4">
          <CardTitle className="flex items-center gap-2">
            <Truck className="size-4 text-emerald-700" aria-hidden="true" />
            {t('delivery.admin.settingsTitle')}
          </CardTitle>
          <p className="mt-1 text-small text-ink-muted">
            {t('delivery.admin.settingsSubtitle')}
          </p>
        </CardHeader>
        <CardContent className="space-y-5 pt-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <FieldWrapper
              htmlFor="delivery-cutoff"
              label={t('delivery.admin.cutoffTime', { timezone: 'Asia/Yerevan' })}
              error={
                deliveryErrors?.cutoffTime?.message
                  ? t(String(deliveryErrors.cutoffTime.message))
                  : undefined
              }
            >
              <Input
                id="delivery-cutoff"
                type="time"
                {...register('delivery.cutoffTime')}
                className="w-full font-mono sm:w-40"
              />
            </FieldWrapper>
            <div className="space-y-2">
              <Label>{t('delivery.admin.workingDays')}</Label>
              <div className="flex flex-wrap gap-2">
                {WEEKDAY_ORDER.map(({ day, key }) => {
                  const active = workingDayList.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleWorkingDay(day)}
                      className={cn(
                        'min-h-11 min-w-11 rounded-control border px-3 text-small font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 sm:min-h-10',
                        active
                          ? 'border-emerald-700 bg-emerald-50 text-emerald-800'
                          : 'border-border-subtle bg-surface text-ink-muted hover:text-ink',
                      )}
                    >
                      {t(`delivery.admin.weekdays.${key}`)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="delivery-holiday-input">
              {t('delivery.admin.holidays')}
            </Label>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id="delivery-holiday-input"
                type="date"
                value={holidayInput}
                onChange={(e) => setHolidayInput(e.target.value)}
                className="w-full font-mono sm:w-44"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={addHoliday}
                disabled={!holidayInput}
              >
                <Plus className="size-4" aria-hidden="true" />
                <span>{t('delivery.admin.holidayAdd')}</span>
              </Button>
            </div>
            {holidayList.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {holidayList.map((day) => (
                  <span
                    key={day}
                    className="inline-flex min-h-9 items-center gap-2 rounded-control border border-border-subtle bg-surface-muted pl-3 pr-1 text-caption font-semibold text-ink tabular-nums [@media(pointer:coarse)]:min-h-11"
                  >
                    {day}
                    <button
                      type="button"
                      onClick={() => removeHoliday(day)}
                      aria-label={`${t('delivery.admin.holidayRemove')} ${day}`}
                      className="inline-flex size-8 items-center justify-center rounded-control text-ink-muted transition-colors hover:text-lumex-error-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 [@media(pointer:coarse)]:size-11"
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-caption text-ink-muted">
                {t('delivery.admin.holidaysHint')}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <RangeField
              idPrefix="delivery-handling"
              label={t('delivery.admin.handlingInStock')}
              minField={
                <Input
                  id="delivery-handling-min"
                  type="number"
                  min={0}
                  max={365}
                  {...register('delivery.handlingDaysMin', { valueAsNumber: true })}
                  className="font-mono"
                />
              }
              maxField={
                <Input
                  id="delivery-handling-max"
                  type="number"
                  min={0}
                  max={365}
                  {...register('delivery.handlingDaysMax', { valueAsNumber: true })}
                  className="font-mono"
                />
              }
            />
            <RangeField
              idPrefix="delivery-lead"
              label={t('delivery.admin.defaultLead')}
              minField={
                <Input
                  id="delivery-lead-min"
                  type="number"
                  min={0}
                  max={365}
                  {...register('delivery.defaultLeadMin', { valueAsNumber: true })}
                  className="font-mono"
                />
              }
              maxField={
                <Input
                  id="delivery-lead-max"
                  type="number"
                  min={0}
                  max={365}
                  {...register('delivery.defaultLeadMax', { valueAsNumber: true })}
                  className="font-mono"
                />
              }
            />
            <RangeField
              idPrefix="delivery-pickup"
              label={t('delivery.admin.pickupReadyDays')}
              minField={
                <Input
                  id="delivery-pickup-min"
                  type="number"
                  min={0}
                  max={365}
                  {...register('delivery.pickupReadyMin', { valueAsNumber: true })}
                  className="font-mono"
                />
              }
              maxField={
                <Input
                  id="delivery-pickup-max"
                  type="number"
                  min={0}
                  max={365}
                  {...register('delivery.pickupReadyMax', { valueAsNumber: true })}
                  className="font-mono"
                />
              }
            />
            <RangeField
              idPrefix="delivery-yerevan"
              label={t('delivery.admin.transitYerevan')}
              minField={
                <Input
                  id="delivery-yerevan-min"
                  type="number"
                  min={0}
                  max={365}
                  {...register('delivery.yerevanTransitMin', { valueAsNumber: true })}
                  className="font-mono"
                />
              }
              maxField={
                <Input
                  id="delivery-yerevan-max"
                  type="number"
                  min={0}
                  max={365}
                  {...register('delivery.yerevanTransitMax', { valueAsNumber: true })}
                  className="font-mono"
                />
              }
            />
            <RangeField
              idPrefix="delivery-regions"
              label={t('delivery.admin.transitRegions')}
              minField={
                <Input
                  id="delivery-regions-min"
                  type="number"
                  min={0}
                  max={365}
                  {...register('delivery.regionsTransitMin', { valueAsNumber: true })}
                  className="font-mono"
                />
              }
              maxField={
                <Input
                  id="delivery-regions-max"
                  type="number"
                  min={0}
                  max={365}
                  {...register('delivery.regionsTransitMax', { valueAsNumber: true })}
                  className="font-mono"
                />
              }
            />
          </div>
          {Boolean(
            deliveryErrors?.handlingDaysMin ||
              deliveryErrors?.handlingDaysMax ||
              deliveryErrors?.defaultLeadMin ||
              deliveryErrors?.defaultLeadMax ||
              deliveryErrors?.pickupReadyMin ||
              deliveryErrors?.pickupReadyMax ||
              deliveryErrors?.yerevanTransitMin ||
              deliveryErrors?.yerevanTransitMax ||
              deliveryErrors?.regionsTransitMin ||
              deliveryErrors?.regionsTransitMax,
          ) && (
            <p className="text-small text-status-danger" role="alert">
              {t('delivery.admin.rangeInvalid')}
            </p>
          )}

          {regionTransitFields.length > 0 && (
            <div className="space-y-2">
              <Label>{t('delivery.admin.regionTransitTitle')}</Label>
              <div className="space-y-2">
                {regionTransitFields.map((row, index) => {
                  const regionName = regionsWatched.find(
                    (r) => r.id === row.regionId,
                  )?.name;
                  return (
                    <div
                      key={row.id}
                      className="grid grid-cols-1 items-center gap-2 rounded-control border border-border-subtle bg-surface-muted/40 p-3 sm:grid-cols-[1fr_auto_auto]"
                    >
                      <div className="flex items-center gap-2">
                        <Checkbox
                          id={`region-transit-${row.id}`}
                          checked={Boolean(
                            watch(`delivery.regionTransit.${index}.enabled`),
                          )}
                          onCheckedChange={(val) =>
                            setValue(
                              `delivery.regionTransit.${index}.enabled`,
                              Boolean(val),
                              { shouldDirty: true },
                            )
                          }
                        />
                        <Label
                          htmlFor={`region-transit-${row.id}`}
                          className="cursor-pointer text-small"
                        >
                          {regionName
                            ? getLocalized(regionName, lang)
                            : row.regionId}
                        </Label>
                      </div>
                      <Input
                        type="number"
                        min={0}
                        max={365}
                        aria-label={`${t('delivery.admin.minLabel')} ${
                          regionName ? getLocalized(regionName, lang) : row.regionId
                        }`}
                        {...register(`delivery.regionTransit.${index}.min`, {
                          valueAsNumber: true,
                        })}
                        className="font-mono sm:w-24"
                      />
                      <Input
                        type="number"
                        min={0}
                        max={365}
                        aria-label={`${t('delivery.admin.maxLabel')} ${
                          regionName ? getLocalized(regionName, lang) : row.regionId
                        }`}
                        {...register(`delivery.regionTransit.${index}.max`, {
                          valueAsNumber: true,
                        })}
                        className="font-mono sm:w-24"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between rounded-control border border-border-subtle bg-surface-muted/60 p-3">
              <Label htmlFor="delivery-allow-on-order" className="cursor-pointer">
                {t('delivery.admin.allowOnOrder')}
              </Label>
              <Switch
                id="delivery-allow-on-order"
                checked={Boolean(watchedDelivery?.allowOnOrderPurchases)}
                onCheckedChange={(val) =>
                  setValue('delivery.allowOnOrderPurchases', Boolean(val), {
                    shouldDirty: true,
                  })
                }
              />
            </div>
            <div className="flex items-center justify-between rounded-control border border-border-subtle bg-surface-muted/60 p-3">
              <Label htmlFor="delivery-split-shipments" className="cursor-pointer">
                {t('delivery.admin.splitShipments')}
              </Label>
              <Switch
                id="delivery-split-shipments"
                checked={Boolean(watchedDelivery?.splitShipments)}
                onCheckedChange={(val) =>
                  setValue('delivery.splitShipments', Boolean(val), {
                    shouldDirty: true,
                  })
                }
              />
            </div>
          </div>

          <div className="space-y-2 rounded-control border border-border-subtle bg-surface-muted/60 p-4">
            <p className="text-small font-semibold text-ink">
              {t('delivery.admin.previewTitle')}
            </p>
            <dl className="space-y-1 text-small">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-muted">{t('delivery.admin.previewInStock')}</dt>
                <dd className="font-semibold text-ink tabular-nums">
                  {previewInStockLabel || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-muted">{t('delivery.admin.previewOnOrder')}</dt>
                <dd className="font-semibold text-ink tabular-nums">
                  {previewOnOrderLabel || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-muted">{t('delivery.method.pickup')}</dt>
                <dd className="font-semibold text-ink tabular-nums">
                  {previewPickupLabel || '—'}
                </dd>
              </div>
            </dl>
          </div>
        </CardContent>
      </Card>

      <Card className="rounded-card border-border-subtle bg-surface shadow-1">
        <CardHeader className="border-b border-border-subtle pb-4">
          <CardTitle>
            {t('admin.settings.sections.social')}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 pt-5 md:grid-cols-3">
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

      <Card className="rounded-card border-border-subtle bg-surface shadow-1">
        <CardHeader className="border-b border-border-subtle pb-4">
          <CardTitle>
            {t('comm.settings.title')}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5 pt-5">
          {/* Messenger channels */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* Telegram */}
            <div className="space-y-3 rounded-control border border-border-subtle bg-surface-muted/50 p-4">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="comm-tg-enabled" className="font-semibold text-ink">
                  {t('comm.settings.telegramEnabled')}
                </Label>
                <Switch
                  id="comm-tg-enabled"
                  data-testid="settings-telegram-enabled"
                  checked={Boolean(watch('communication.telegram.enabled'))}
                  onCheckedChange={(val) =>
                    setValue('communication.telegram.enabled', Boolean(val), {
                      shouldDirty: true,
                    })
                  }
                />
              </div>
              <FieldWrapper
                htmlFor="comm-tg-username"
                label={t('comm.settings.telegramUsername')}
              >
                <Input
                  id="comm-tg-username"
                  data-testid="settings-telegram-username"
                  placeholder="lumex_am"
                  {...register('communication.telegram.username')}
                />
              </FieldWrapper>
            </div>

            {/* Viber */}
            <div className="space-y-3 rounded-control border border-border-subtle bg-surface-muted/50 p-4">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="comm-viber-enabled" className="font-semibold text-ink">
                  {t('comm.settings.viberEnabled')}
                </Label>
                <Switch
                  id="comm-viber-enabled"
                  data-testid="settings-viber-enabled"
                  checked={Boolean(watch('communication.viber.enabled'))}
                  onCheckedChange={(val) =>
                    setValue('communication.viber.enabled', Boolean(val), {
                      shouldDirty: true,
                    })
                  }
                />
              </div>
              <FieldWrapper
                htmlFor="comm-viber-number"
                label={t('comm.settings.viberNumber')}
              >
                <Input
                  id="comm-viber-number"
                  data-testid="settings-viber-number"
                  placeholder="+37410554433"
                  className="font-mono"
                  {...register('communication.viber.number')}
                />
              </FieldWrapper>
            </div>

            {/* WhatsApp */}
            <div className="space-y-3 rounded-control border border-border-subtle bg-surface-muted/50 p-4">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="comm-wa-enabled" className="font-semibold text-ink">
                  {t('comm.settings.whatsappEnabled')}
                </Label>
                <Switch
                  id="comm-wa-enabled"
                  data-testid="settings-whatsapp-enabled"
                  checked={Boolean(watch('communication.whatsapp.enabled'))}
                  onCheckedChange={(val) =>
                    setValue('communication.whatsapp.enabled', Boolean(val), {
                      shouldDirty: true,
                    })
                  }
                />
              </div>
              <FieldWrapper
                htmlFor="comm-wa-number"
                label={t('comm.settings.whatsappNumber')}
              >
                <Input
                  id="comm-wa-number"
                  data-testid="settings-whatsapp-number"
                  placeholder="+37410554433"
                  className="font-mono"
                  {...register('communication.whatsapp.number')}
                />
              </FieldWrapper>
            </div>
          </div>

          <BilingualInput
            idPrefix="comm-greeting"
            labelHy={t('comm.settings.greetingHy')}
            labelRu={t('comm.settings.greetingRu')}
            registerHy={register('communication.defaultGreeting.hy')}
            registerRu={register('communication.defaultGreeting.ru')}
          />

          {/* Working hours */}
          <div className="grid grid-cols-1 gap-4 border-t border-border-subtle pt-4 sm:grid-cols-3">
            <FieldWrapper
              htmlFor="comm-hours-start"
              label={t('comm.settings.hoursStart')}
              error={
                errors.communication?.businessHours?.start?.message
                  ? t(errors.communication.businessHours.start.message)
                  : undefined
              }
            >
              <Input
                id="comm-hours-start"
                placeholder="09:00"
                className="font-mono"
                {...register('communication.businessHours.start')}
              />
            </FieldWrapper>
            <FieldWrapper
              htmlFor="comm-hours-end"
              label={t('comm.settings.hoursEnd')}
              error={
                errors.communication?.businessHours?.end?.message
                  ? t(errors.communication.businessHours.end.message)
                  : undefined
              }
            >
              <Input
                id="comm-hours-end"
                placeholder="19:00"
                className="font-mono"
                {...register('communication.businessHours.end')}
              />
            </FieldWrapper>
            <FieldWrapper
              htmlFor="comm-timezone"
              label={t('comm.settings.timezone')}
            >
              <Input
                id="comm-timezone"
                placeholder="Asia/Yerevan"
                className="font-mono"
                {...register('communication.businessHours.timezone')}
              />
            </FieldWrapper>
          </div>

          <div className="space-y-2">
            <Label className="text-caption text-ink-muted">
              {t('comm.settings.workDays')}
            </Label>
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4, 5, 6, 0].map((dayNum) => {
                const days = watch('communication.businessHours.workDays') ?? [
                  1, 2, 3, 4, 5, 6,
                ];
                const checked = days.includes(dayNum);
                const toggleDay = (nextVal: boolean) => {
                  const set = new Set<number>(days);
                  if (nextVal) set.add(dayNum);
                  else if (set.size > 1) set.delete(dayNum);
                  setValue(
                    'communication.businessHours.workDays',
                    Array.from(set),
                    { shouldDirty: true },
                  );
                };
                return (
                  <label
                    key={dayNum}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control border border-border-subtle bg-surface-muted px-3 py-2 text-caption font-medium text-ink"
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(v) => toggleDay(Boolean(v))}
                    />
                    <span>{t(`comm.settings.days.d${dayNum}`)}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="rounded-card border-border-subtle bg-surface shadow-1">
        <CardHeader className="border-b border-border-subtle pb-4">
          <CardTitle>
            {t('adminExtra.shippingMethodsTitle')}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 pt-5">
          {shippingMethodFields.map((smField, idx) => {
            const meta = SHIPPING_METHODS.find((m) => m.id === smField.id);
            const enabled = Boolean(watch(`shippingMethods.${idx}.enabled`));
            return (
              <div
                key={smField.id}
                className="space-y-3 rounded-control border border-border-subtle bg-surface-muted/60 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-small font-semibold text-ink">
                    {meta ? getLocalized(meta.label, lang) : smField.id}
                  </span>
                  <div className="flex items-center gap-2">
                    <Label
                      htmlFor={`sm-enabled-${smField.id}`}
                      className="text-caption text-ink-muted"
                    >
                      {t('adminExtra.shippingMethodEnabled')}
                    </Label>
                    <Switch
                      id={`sm-enabled-${smField.id}`}
                      checked={enabled}
                      onCheckedChange={(val) =>
                        setValue(`shippingMethods.${idx}.enabled`, Boolean(val), {
                          shouldDirty: true,
                        })
                      }
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div className="space-y-1">
                    <Label htmlFor={`sm-${smField.id}-cost`} className="text-caption">
                      {t('admin.settings.fields.shippingCost')}
                    </Label>
                    <Input
                      id={`sm-${smField.id}-cost`}
                      type="number"
                      min={0}
                      {...register(`shippingMethods.${idx}.cost`, {
                        valueAsNumber: true,
                      })}
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`sm-${smField.id}-free-above`} className="text-caption">
                      {t('admin.settings.fields.freeAbove')}
                    </Label>
                    <Input
                      id={`sm-${smField.id}-free-above`}
                      type="number"
                      min={1}
                      {...register(`shippingMethods.${idx}.freeAbove`, {
                        setValueAs: (v) =>
                          v === '' || v === null || Number.isNaN(Number(v))
                            ? undefined
                            : Number(v),
                      })}
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`sm-${smField.id}-eta-hy`} className="text-caption">
                      {t('adminExtra.shippingEtaHy')}
                    </Label>
                    <Input id={`sm-${smField.id}-eta-hy`} {...register(`shippingMethods.${idx}.eta.hy`)} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`sm-${smField.id}-eta-ru`} className="text-caption">
                      {t('adminExtra.shippingEtaRu')}
                    </Label>
                    <Input id={`sm-${smField.id}-eta-ru`} {...register(`shippingMethods.${idx}.eta.ru`)} />
                  </div>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card className="rounded-card border-border-subtle bg-surface shadow-1">
        <CardHeader className="border-b border-border-subtle pb-4">
          <CardTitle>
            {t('adminExtra.paymentMethodsTitle')}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 pt-5 sm:grid-cols-2 lg:grid-cols-3">
          {PAYMENT_METHODS.map((pm) => {
            const current = watch('enabledPaymentMethods') ?? [];
            const checked = current.includes(pm.id);
            const toggle = (nextChecked: boolean) => {
              const set = new Set<PaymentMethod>(current);
              if (nextChecked) set.add(pm.id);
              else if (set.size > 1) set.delete(pm.id);
              setValue('enabledPaymentMethods', Array.from(set), {
                shouldDirty: true,
              });
            };
            return (
              <label
                key={pm.id}
                className="flex cursor-pointer items-start gap-3 rounded-control border border-border-subtle bg-surface-muted/50 p-3 transition-colors hover:border-emerald-600/50"
              >
                <Checkbox
                  checked={checked}
                  onCheckedChange={(val) => toggle(Boolean(val))}
                />
                <div className="min-w-0 space-y-1">
                  <p className="text-small font-medium text-ink">
                    {getLocalized(pm.label, lang)}
                  </p>
                  <p className="text-caption text-ink-muted">
                    {getLocalized(pm.description, lang)}
                  </p>
                </div>
              </label>
            );
          })}
        </CardContent>
      </Card>

      <Card className="rounded-card border-border-subtle bg-surface shadow-1">
        <CardHeader className="border-b border-border-subtle pb-4">
          <CardTitle>
            {t('admin.settings.pricing.title')}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 pt-5 sm:grid-cols-2 lg:grid-cols-4">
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
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-small text-ink-muted">
                %
              </span>
            </div>
          </FieldWrapper>

          <FieldWrapper
            htmlFor="settings-free-shipping"
            label={t('adminExtra.freeShippingThresholdLabel')}
          >
            <div className="relative">
              <Input
                id="settings-free-shipping"
                type="number"
                min={0}
                step="100"
                {...register('freeShippingThreshold', {
                  setValueAs: (v) =>
                    v === '' || v === null || Number.isNaN(Number(v))
                      ? undefined
                      : Number(v),
                })}
                className="pr-8 font-mono"
              />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-small text-ink-muted">
                ֏
              </span>
            </div>
          </FieldWrapper>

          <FieldWrapper
            htmlFor="settings-low-stock"
            label={t('adminExtra.defaultLowStockThresholdLabel')}
          >
            <Input
              id="settings-low-stock"
              type="number"
              min={0}
              max={100}
              {...register('defaultLowStockThreshold', {
                setValueAs: (v) =>
                  v === '' || v === null || Number.isNaN(Number(v))
                    ? undefined
                    : Number(v),
              })}
              className="font-mono"
            />
          </FieldWrapper>

          <FieldWrapper
            htmlFor="settings-vat-rate"
            label={t('adminExtra.vatRateLabel')}
          >
            <div className="relative">
              <Input
                id="settings-vat-rate"
                type="number"
                min={0}
                max={50}
                step="0.5"
                {...register('vatRate', {
                  setValueAs: (v) =>
                    v === '' || v === null || Number.isNaN(Number(v))
                      ? undefined
                      : Number(v),
                })}
                className="pr-8 font-mono"
              />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-small text-ink-muted">
                %
              </span>
            </div>
          </FieldWrapper>
        </CardContent>
      </Card>

      <StickySaveBar
        dirty={isDirty}
        saving={saving}
        saveLabel={t('admin.settings.save')}
        onCancel={() => reset()}
      />

      {!isDirty && (
        <div className="safe-bottom-bar fixed right-0 bottom-0 left-0 z-20 flex items-center justify-end gap-3 border-t border-border-subtle bg-surface/95 px-4 py-3 backdrop-blur-md lg:hidden">
          <Button type="submit" disabled={saving}>
            {saving && <SparkSpinner size={15} />}
            <span>{t('admin.settings.save')}</span>
          </Button>
        </div>
      )}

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
