import { useEffect, useState, type ReactNode } from 'react';
import { useBlocker, Link } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { useFieldArray, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  CalendarClock,
  CreditCard,
  MapPin,
  MessagesSquare,
  Plus,
  Send,
  Store,
  Tags,
  Trash2,
  Truck,
  X,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { BilingualInput } from '../../components/admin/BilingualInput';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { StickySaveBar } from '../../components/admin/StickySaveBar';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Skeleton } from '../../components/ui/skeleton';
import { Switch } from '../../components/ui/switch';
import { useAdminUpdateSettings, useDeliveryConfigConflicts, useStoreSettings } from '../../features/admin';
import { useDeliveryNow, useDeliveryRangeLabel } from '../../hooks/useDelivery';
import { DEFAULT_BRAND_NAME } from '../../lib/brand';
import {
  DEFAULT_SHIPPING_METHODS,
  PAYMENT_METHODS,
  SHIPPING_METHODS,
} from '../../lib/constants';
import { estimateDelivery, getDefaultDeliverySettings } from '../../lib/delivery';
import { formatMinor } from '../../lib/minor';
import { cn, formatTime, getLocalized } from '../../lib/utils';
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

/** In-page index. Labels reuse the section titles, so no extra copy is needed. */
const SETTINGS_SECTIONS: Array<{
  id: string;
  icon: LucideIcon;
  labelKey: string;
}> = [
  { id: 'store-identity', icon: Store, labelKey: 'admin.settings.sections.storeInfo' },
  { id: 'delivery-regions', icon: MapPin, labelKey: 'admin.settings.sections.shipping' },
  { id: 'shipping-methods', icon: Truck, labelKey: 'adminExtra.shippingMethodsTitle' },
  { id: 'delivery-schedule', icon: CalendarClock, labelKey: 'delivery.admin.settingsTitle' },
  { id: 'payment-methods', icon: CreditCard, labelKey: 'adminExtra.paymentMethodsTitle' },
  { id: 'pricing', icon: Tags, labelKey: 'admin.settings.pricing.title' },
  { id: 'communication', icon: MessagesSquare, labelKey: 'comm.settings.title' },
];

type SettingsSectionProps = {
  id: string;
  title: string;
  description?: string;
  icon: LucideIcon;
  actions?: ReactNode;
  disabled?: boolean;
  children: ReactNode;
};

/**
 * Top-level settings block: an H2 landmark section with an icon tile, an
 * optional one-line description and a slot for section-level actions.
 */
function SettingsSection({
  id,
  title,
  description,
  icon: Icon,
  actions,
  disabled = false,
  children,
}: SettingsSectionProps) {
  const titleId = `${id}-title`;
  return (
    <section id={id} aria-labelledby={titleId} className="min-w-0 scroll-mt-[calc(var(--lumex-header-offset,96px)+0.5rem)]">
      <Card>
        <fieldset disabled={disabled} className="min-w-0">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle px-4 py-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-control bg-lime-50 text-lime-700">
              <Icon className="size-[18px]" aria-hidden="true" />
            </span>
            <div className="min-w-0 space-y-1">
              <h2
                id={titleId}
                className="font-heading text-h4 font-bold tracking-[-0.01em] text-ink"
              >
                {title}
              </h2>
              {description && (
                <p className="text-pretty text-caption text-ink-muted">
                  {description}
                </p>
              )}
            </div>
          </div>
          {actions && (
            <div className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end">
              {actions}
            </div>
          )}
        </header>
        <div className="min-w-0 space-y-5 p-4 sm:p-6">{children}</div>
        </fieldset>
      </Card>
    </section>
  );
}

/** Secondary heading inside a section, with a hairline rule that runs to the edge. */
function SettingsGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex items-center gap-3">
        <h3 className="text-small font-semibold text-ink-muted">{title}</h3>
        <span aria-hidden="true" className="h-px flex-1 bg-border-subtle" />
      </div>
      <div className="space-y-4">{children}</div>
    </div>
  );
}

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
    <div className="space-y-2 rounded-control border border-border-subtle bg-surface-muted/50 p-3">
      <p className="text-small font-semibold text-ink">{label}</p>
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <Label htmlFor={`${idPrefix}-min`} className="text-caption font-normal text-ink-muted">
            {t('delivery.admin.minLabel')}
          </Label>
          {minField}
        </div>
        <span aria-hidden="true" className="mb-3 h-px w-2 shrink-0 bg-border-strong" />
        <div className="min-w-0 flex-1 space-y-1">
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

/**
 * BUG-013 — read-only report of where the authoritative settings document and
 * the legacy delivery sources (env catalogue, delivery-engine tables) still
 * disagree. Informational by design: it lists conflicts, never overwrites a
 * commercial rate. Staff without the delivery permission get nothing at all —
 * the query stays disabled and the panel renders no shell.
 */
function DeliveryConfigConflictsPanel() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const conflictsQuery = useDeliveryConfigConflicts();
  const data = conflictsQuery.data;

  if (!data) {
    return conflictsQuery.isFetching ? (
      <div className="rounded-card border border-border-subtle bg-surface-muted/60 p-4">
        <Skeleton className="h-4 w-64" />
      </div>
    ) : null;
  }

  const formatValue = (value: boolean | number | undefined) => {
    if (typeof value === 'boolean') {
      return value
        ? t('delivery.admin.configConflictsYes')
        : t('delivery.admin.configConflictsNo');
    }
    return formatMinor(value);
  };

  return (
    <div className="rounded-card border border-border-subtle bg-surface-muted/60 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-overline uppercase text-ink-muted">
          <AlertCircle className="size-3.5" aria-hidden="true" />
          {t('delivery.admin.configConflictsTitle')}
        </p>
        <p className="text-caption text-ink-muted tabular-nums">
          {t('delivery.admin.configConflictsCheckedAt', {
            time: formatTime(data.checkedAt, lang),
          })}
        </p>
      </div>
      {data.conflicts.length === 0 ? (
        <p className="text-small text-ink">{t('delivery.admin.configConflictsClean')}</p>
      ) : (
        <>
          <p className="mb-3 text-caption text-ink-muted">
            {t('delivery.admin.configConflictsHint')}
          </p>
          <ul className="space-y-2">
            {data.conflicts.map((conflict, index) => (
              <li
                key={`${conflict.scope}-${conflict.method}-${conflict.field}-${index}`}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-control border border-border-subtle bg-surface p-3"
              >
                <div className="min-w-0">
                  <p className="text-small font-semibold text-ink">
                    {conflict.method} ·{' '}
                    {t(`delivery.admin.configConflictsFields.${conflict.field}`)}
                  </p>
                  <p className="text-caption text-ink-muted">
                    {t(`delivery.admin.configConflictsScopes.${conflict.scope}`)}
                  </p>
                </div>
                <p className="text-small tabular-nums">
                  <span className="text-ink-muted">
                    {t('delivery.admin.configConflictsSettings')}:{' '}
                    {formatValue(conflict.settings)}
                  </span>
                  <span aria-hidden="true" className="mx-2 text-ink-muted">
                    →
                  </span>
                  <span className="text-ink-muted">
                    {conflict.deliveryEngine !== undefined
                      ? t('delivery.admin.configConflictsEngine')
                      : t('delivery.admin.configConflictsConfig')}
                    : {formatValue(conflict.deliveryEngine ?? conflict.config)}
                  </span>
                </p>
              </li>
            ))}
          </ul>
        </>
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
      storeName: { hy: DEFAULT_BRAND_NAME, ru: DEFAULT_BRAND_NAME },
      tagline: { hy: '', ru: '' },
      contactPhone: '',
      contactEmail: '',
      address: { hy: '', ru: '' },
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
      wholesaleDiscountPercent: 0,
      vipDiscountPercent: 0,
      wholesaleMinOrderValue: 0,
      volumeTiers: [],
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
        telegram: { enabled: true, username: '' },
        viber: { enabled: true, number: '' },
        whatsapp: { enabled: true, number: '' },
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

  const {
    fields: volumeTierFields,
    append: appendVolumeTier,
    remove: removeVolumeTier,
  } = useFieldArray({
    control,
    name: 'volumeTiers',
  });

  const [holidayInput, setHolidayInput] = useState('');
  const watchedDelivery = watch('delivery');
  const regionsWatched = watch('regions');

  // Removing a region must also drop its per-region transit override row, or
  // the save would carry regionTransitDays for an id that no longer exists
  // (BUG-008 — the delivery dependency is pruned, never orphaned). Deleting
  // the LAST region is allowed too: the server accepts an empty regions list.
  const removeRegion = (idx: number) => {
    const regionId = regionsWatched?.[idx]?.id;
    remove(idx);
    if (!regionId) return;
    const rows = form.getValues('delivery.regionTransit') ?? [];
    const kept = rows.filter((row) => row.regionId !== regionId);
    if (kept.length !== rows.length) {
      setValue('delivery.regionTransit', kept, { shouldDirty: true });
    }
  };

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
        wholesaleDiscountPercent: s.wholesaleDiscountPercent ?? 0,
        vipDiscountPercent: s.vipDiscountPercent ?? 0,
        wholesaleMinOrderValue: s.wholesaleMinOrderValue ?? 0,
        volumeTiers: s.volumeTiers ?? [],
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
          // BUG-013: the pickup-ready window lives only in the delivery block —
          // the per-method mirror was removed as a redundant field.
          const pickupWindow = deliveryDefaults.pickupReadyDays;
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
        // BUG-013: no per-method pickup-ready mirror — the delivery block owns it.
        return method;
      }
      return method;
    });
    try {
      setSavedBypass(true);
      await updateMutation.mutateAsync({
        ...values,
        // BUG-011: the form no longer owns the hours text — the server
        // regenerates it from the schedule on every save. Echo the loaded
        // projection back so the document shape stays complete.
        workingHours: settingsQuery.data?.workingHours ?? { hy: '', ru: '' },
        // The loaded document's version drives the server's optimistic-concurrency
        // check (expectedVersion → 409 on miss). `updatedAt` is never sent: the
        // server owns and stamps it, and the save endpoint refuses unknown keys.
        version: settingsQuery.data?.version,
        shippingMethods,
        delivery,
        socialLinks: {
          instagram: values.socialLinks.instagram || undefined,
          facebook: values.socialLinks.facebook || undefined,
          telegram: values.socialLinks.telegram || undefined,
        },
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
    <form
      noValidate
      onSubmit={handleSubmit(onSubmit)}
      className="min-w-0 space-y-5 pb-6"
    >
      <AdminPageHeader
        title={t('admin.settings.title')}
        subtitle={t('admin.settings.subtitle')}
        actions={
          <Button type="submit" loading={saving} disabled={!isDirty}>
            <span>{t('admin.settings.save')}</span>
          </Button>
        }
      />

      <div className="flex items-start gap-3 rounded-card border border-status-warning/30 bg-status-warning-soft px-4 py-3">
        <AlertCircle className="mt-0.5 size-4 shrink-0 text-status-warning" aria-hidden="true" />
        <p className="text-small text-lumex-warning-text">
          {t('admin.settings.warning')}
        </p>
      </div>

      {/* Integrations live on their own screen (Telegram Business
          Notification Center §5); the link keeps Settings as the one index. */}
      <Link
        to="/admin/settings/telegram"
        className="flex items-center justify-between gap-3 rounded-card border border-border-subtle bg-surface px-4 py-3 shadow-1 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:border-lime-700 hover:bg-lime-50 active:scale-[0.99] motion-reduce:transition-none motion-reduce:transform-none"
      >
        <span className="flex min-w-0 items-center gap-2 text-small font-semibold">
          <Send className="size-4 shrink-0 text-lime-700" aria-hidden="true" />
          <span className="truncate">{t('admin.settings.telegramLink')}</span>
        </span>
        <span className="hidden text-caption text-ink-muted sm:block">
          {t('admin.settings.telegramLinkHint')}
        </span>
      </Link>

      <nav
        aria-label={t('admin.settings.title')}
        className="rounded-card border border-border-subtle bg-surface px-3 py-3 shadow-1 sm:px-4"
      >
        <ol className="flex flex-wrap gap-2">
          {SETTINGS_SECTIONS.map(({ id, icon: Icon, labelKey }, index) => (
            <li key={id} className="min-w-0 max-w-full">
              <a
                href={`#${id}`}
                className="group flex min-h-11 items-center gap-2 rounded-control border border-border-subtle bg-surface-muted/60 px-3 py-2 text-caption font-semibold text-ink transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:border-lime-700 hover:bg-lime-50 hover:text-lime-700 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 motion-reduce:transition-none motion-reduce:transform-none"
              >
                <span className="text-micro font-semibold tabular-nums text-ink-muted group-hover:text-lime-700">
                  {index + 1}
                </span>
                <Icon
                  className="size-4 shrink-0 text-ink-muted group-hover:text-lime-700"
                  aria-hidden="true"
                />
                <span className="min-w-0 break-words">{t(labelKey)}</span>
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <SettingsSection
        disabled={saving}
        id="store-identity"
        icon={Store}
        title={t('admin.settings.sections.storeInfo')}
      >
        <SettingsGroup title={t('admin.settings.groups.brand')}>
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
        </SettingsGroup>

        <SettingsGroup title={t('admin.settings.groups.contact')}>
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
                type="tel"
                {...register('contactPhone')}
                className="font-sans tabular-nums"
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

          {/* BUG-011: the hand-typed hy/ru hours block is gone. The schedule in
              the Communication section (opening/closing time, working days,
              timezone) is the single knob; the server generates the localized
              storefront text from it on every read and save. */}
        </SettingsGroup>

        <SettingsGroup title={t('admin.settings.sections.social')}>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <FieldWrapper
              htmlFor="social-ig"
              label={t('adminWorkspace.socialLabels.instagram')}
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
              label={t('adminWorkspace.socialLabels.facebook')}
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
              label={t('adminWorkspace.socialLabels.telegram')}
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
          </div>
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection
        disabled={saving}
        id="delivery-regions"
        icon={MapPin}
        title={t('admin.settings.sections.shipping')}
        actions={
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
            <Plus className="size-4" aria-hidden="true" />
            <span>{t('admin.settings.fields.addRegion')}</span>
          </Button>
        }
      >
        <div className="space-y-3">
          {fields.map((field, idx) => (
            <div
              key={field.id}
              className="rounded-control border border-border-subtle bg-surface-muted/50 p-3 sm:p-4"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-border-strong bg-surface text-micro font-semibold tabular-nums text-ink-muted">
                  {idx + 1}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => removeRegion(idx)}
                  aria-label={t('admin.common.delete')}
                  className="text-ink-muted hover:bg-status-danger/10 hover:text-status-danger [@media(pointer:coarse)]:size-11"
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor={`region-${idx}-name-hy`} className="text-caption text-ink-muted">
                    {t('admin.settings.fields.regionNameHy')}
                  </Label>
                  <Input id={`region-${idx}-name-hy`} lang="hy" {...register(`regions.${idx}.name.hy`)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`region-${idx}-name-ru`} className="text-caption text-ink-muted">
                    {t('admin.settings.fields.regionNameRu')}
                  </Label>
                  <Input id={`region-${idx}-name-ru`} lang="ru" {...register(`regions.${idx}.name.ru`)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`region-${idx}-cost`} className="text-caption text-ink-muted">
                    {t('admin.settings.fields.shippingCost')}
                  </Label>
                  <Input
                    id={`region-${idx}-cost`}
                    type="number"
                    min={0}
                    {...register(`regions.${idx}.shippingCost`, {
                      valueAsNumber: true,
                    })}
                    className="font-sans tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`region-${idx}-free-above`} className="text-caption text-ink-muted">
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
                    className="font-sans tabular-nums"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 border-t border-border-subtle pt-5 sm:grid-cols-2 xl:grid-cols-3">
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
                className="pr-8 font-sans tabular-nums"
              />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-sans tabular-nums text-small text-ink-muted">
                ֏
              </span>
            </div>
          </FieldWrapper>
        </div>
      </SettingsSection>

      <SettingsSection
        disabled={saving}
        id="shipping-methods"
        icon={Truck}
        title={t('adminExtra.shippingMethodsTitle')}
      >
        <div className="space-y-3">
          {shippingMethodFields.map((smField, idx) => {
            const methodId = watch(`shippingMethods.${idx}.id`);
            const meta = SHIPPING_METHODS.find((m) => m.id === methodId);
            const enabled = Boolean(watch(`shippingMethods.${idx}.enabled`));
            return (
              <div
                key={smField.id}
                className={cn(
                  'rounded-control border p-3 sm:p-4',
                  enabled
                    ? 'border-border-subtle bg-surface-muted/50'
                    : 'border-border-subtle bg-surface',
                )}
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-small font-semibold text-ink">
                    {meta ? getLocalized(meta.label, lang) : methodId}
                  </span>
                  <div className="flex items-center gap-2">
                    <Label
                      htmlFor={`sm-enabled-${smField.id}`}
                      className="cursor-pointer text-caption text-ink-muted"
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
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <div className="space-y-1.5">
                    <Label htmlFor={`sm-${smField.id}-cost`} className="text-caption text-ink-muted">
                      {t('admin.settings.fields.shippingCost')}
                    </Label>
                    <Input
                      id={`sm-${smField.id}-cost`}
                      type="number"
                      min={0}
                      {...register(`shippingMethods.${idx}.cost`, {
                        valueAsNumber: true,
                      })}
                      className="font-sans tabular-nums"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`sm-${smField.id}-free-above`} className="text-caption text-ink-muted">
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
                      className="font-sans tabular-nums"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`sm-${smField.id}-eta-hy`} className="text-caption text-ink-muted">
                      {t('adminExtra.shippingEtaHy')}
                    </Label>
                    <Input id={`sm-${smField.id}-eta-hy`} lang="hy" {...register(`shippingMethods.${idx}.eta.hy`)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`sm-${smField.id}-eta-ru`} className="text-caption text-ink-muted">
                      {t('adminExtra.shippingEtaRu')}
                    </Label>
                    <Input id={`sm-${smField.id}-eta-ru`} lang="ru" {...register(`shippingMethods.${idx}.eta.ru`)} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </SettingsSection>

      <SettingsSection
        disabled={saving}
        id="delivery-schedule"
        icon={CalendarClock}
        title={t('delivery.admin.settingsTitle')}
        description={t('delivery.admin.settingsSubtitle')}
      >
        <SettingsGroup title={t('admin.settings.groups.schedule')}>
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
                className="w-full font-sans tabular-nums sm:w-40"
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
                        'min-h-11 min-w-11 rounded-control border px-3 text-small font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-lime-700 focus-visible:outline-none',
                        active
                          ? 'border-lime-700 bg-lime-50 text-lime-700'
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
        </SettingsGroup>

        <SettingsGroup title={t('delivery.admin.holidays')}>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id="delivery-holiday-input"
                type="date"
                value={holidayInput}
                onChange={(e) => setHolidayInput(e.target.value)}
                aria-label={t('delivery.admin.holidays')}
                className="w-full font-sans tabular-nums sm:w-44"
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
                    className="inline-flex min-h-9 items-center gap-2 rounded-control border border-border-subtle bg-surface-muted pr-1 pl-3 text-caption font-semibold text-ink tabular-nums [@media(pointer:coarse)]:min-h-11"
                  >
                    {day}
                    <button
                      type="button"
                      onClick={() => removeHoliday(day)}
                      aria-label={`${t('delivery.admin.holidayRemove')} ${day}`}
                      className="inline-flex size-8 items-center justify-center rounded-control text-ink-muted transition-colors hover:text-lumex-error-text focus-visible:ring-2 focus-visible:ring-lime-700 focus-visible:outline-none [@media(pointer:coarse)]:size-11"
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
        </SettingsGroup>

        <SettingsGroup title={t('admin.settings.groups.ranges')}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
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
                  className="font-sans tabular-nums"
                />
              }
              maxField={
                <Input
                  id="delivery-handling-max"
                  type="number"
                  min={0}
                  max={365}
                  {...register('delivery.handlingDaysMax', { valueAsNumber: true })}
                  className="font-sans tabular-nums"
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
                  className="font-sans tabular-nums"
                />
              }
              maxField={
                <Input
                  id="delivery-lead-max"
                  type="number"
                  min={0}
                  max={365}
                  {...register('delivery.defaultLeadMax', { valueAsNumber: true })}
                  className="font-sans tabular-nums"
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
                  className="font-sans tabular-nums"
                />
              }
              maxField={
                <Input
                  id="delivery-pickup-max"
                  type="number"
                  min={0}
                  max={365}
                  {...register('delivery.pickupReadyMax', { valueAsNumber: true })}
                  className="font-sans tabular-nums"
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
                  className="font-sans tabular-nums"
                />
              }
              maxField={
                <Input
                  id="delivery-yerevan-max"
                  type="number"
                  min={0}
                  max={365}
                  {...register('delivery.yerevanTransitMax', { valueAsNumber: true })}
                  className="font-sans tabular-nums"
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
                  className="font-sans tabular-nums"
                />
              }
              maxField={
                <Input
                  id="delivery-regions-max"
                  type="number"
                  min={0}
                  max={365}
                  {...register('delivery.regionsTransitMax', { valueAsNumber: true })}
                  className="font-sans tabular-nums"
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
        </SettingsGroup>

        {regionTransitFields.length > 0 && (
          <SettingsGroup title={t('delivery.admin.regionTransitTitle')}>
            <div className="space-y-2">
              {regionTransitFields.map((row, index) => {
                const regionName = regionsWatched.find(
                  (r) => r.id === row.regionId,
                )?.name;
                return (
                  <div
                    key={row.id}
                    className="grid grid-cols-2 items-center gap-2 rounded-control border border-border-subtle bg-surface-muted/50 p-3 sm:grid-cols-[1fr_auto_auto]"
                  >
                    <div className="col-span-2 flex items-center gap-2 sm:col-span-1">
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
                        {regionName ? getLocalized(regionName, lang) : row.regionId}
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
                      className="font-sans tabular-nums sm:w-24"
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
                      className="font-sans tabular-nums sm:w-24"
                    />
                  </div>
                );
              })}
            </div>
          </SettingsGroup>
        )}

        <SettingsGroup title={t('admin.settings.groups.options')}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-3 rounded-control border border-border-subtle bg-surface-muted/50 p-3">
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
            <div className="flex items-center justify-between gap-3 rounded-control border border-border-subtle bg-surface-muted/50 p-3">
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
        </SettingsGroup>

        <div className="rounded-card border border-border-subtle bg-surface-muted/60 p-4">
          <p className="mb-3 flex items-center gap-2 text-overline uppercase text-ink-muted">
            <CalendarClock className="size-3.5" aria-hidden="true" />
            {t('delivery.admin.previewTitle')}
          </p>
          <dl className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded-control border border-border-subtle bg-surface p-3">
              <dt className="text-caption text-ink-muted">
                {t('delivery.admin.previewInStock')}
              </dt>
              <dd className="mt-1 text-small font-semibold text-ink tabular-nums">
                {previewInStockLabel || '—'}
              </dd>
            </div>
            <div className="rounded-control border border-border-subtle bg-surface p-3">
              <dt className="text-caption text-ink-muted">
                {t('delivery.admin.previewOnOrder')}
              </dt>
              <dd className="mt-1 text-small font-semibold text-ink tabular-nums">
                {previewOnOrderLabel || '—'}
              </dd>
            </div>
            <div className="rounded-control border border-border-subtle bg-surface p-3">
              <dt className="text-caption text-ink-muted">
                {t('delivery.method.pickup')}
              </dt>
              <dd className="mt-1 text-small font-semibold text-ink tabular-nums">
                {previewPickupLabel || '—'}
              </dd>
            </div>
          </dl>
        </div>

        <DeliveryConfigConflictsPanel />
      </SettingsSection>

      <SettingsSection
        disabled={saving}
        id="payment-methods"
        icon={CreditCard}
        title={t('adminExtra.paymentMethodsTitle')}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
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
                className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-control border p-3 transition-colors',
                  checked
                    ? 'border-lime-700 bg-lime-50'
                    : 'border-border-subtle bg-surface-muted/50 hover:border-lime-700/50',
                )}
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
        </div>
      </SettingsSection>

      <SettingsSection
        disabled={saving}
        id="pricing"
        icon={Tags}
        title={t('admin.settings.pricing.title')}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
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
                className="pr-8 font-sans tabular-nums"
              />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-sans tabular-nums text-small text-ink-muted">
                %
              </span>
            </div>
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
                className="pr-8 font-sans tabular-nums"
              />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-sans tabular-nums text-small text-ink-muted">
                %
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
              className="font-sans tabular-nums"
            />
          </FieldWrapper>

          <FieldWrapper
            htmlFor="settings-wholesale-discount"
            label={t('admin.settings.pricing.wholesaleDiscount')}
            hint={t('admin.settings.pricing.wholesaleDiscountHint')}
            error={
              errors.wholesaleDiscountPercent?.message
                ? t(errors.wholesaleDiscountPercent.message)
                : undefined
            }
          >
            <div className="relative">
              <Input
                id="settings-wholesale-discount"
                type="number"
                min={0}
                max={100}
                step="1"
                {...register('wholesaleDiscountPercent', {
                  setValueAs: (v) =>
                    v === '' || v === null || Number.isNaN(Number(v))
                      ? undefined
                      : Number(v),
                })}
                className="pr-8 font-sans tabular-nums"
              />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-sans tabular-nums text-small text-ink-muted">
                %
              </span>
            </div>
          </FieldWrapper>

          <FieldWrapper
            htmlFor="settings-vip-discount"
            label={t('admin.settings.pricing.vipDiscount')}
            hint={t('admin.settings.pricing.vipDiscountHint')}
            error={
              errors.vipDiscountPercent?.message
                ? t(errors.vipDiscountPercent.message)
                : undefined
            }
          >
            <div className="relative">
              <Input
                id="settings-vip-discount"
                type="number"
                min={0}
                max={100}
                step="1"
                {...register('vipDiscountPercent', {
                  setValueAs: (v) =>
                    v === '' || v === null || Number.isNaN(Number(v))
                      ? undefined
                      : Number(v),
                })}
                className="pr-8 font-sans tabular-nums"
              />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-sans tabular-nums text-small text-ink-muted">
                %
              </span>
            </div>
          </FieldWrapper>

          <FieldWrapper
            htmlFor="settings-wholesale-min-order"
            label={t('admin.settings.pricing.wholesaleMinOrder')}
            hint={t('admin.settings.pricing.wholesaleMinOrderHint')}
            error={
              errors.wholesaleMinOrderValue?.message
                ? t(errors.wholesaleMinOrderValue.message)
                : undefined
            }
          >
            <Input
              id="settings-wholesale-min-order"
              type="number"
              min={0}
              step="1"
              {...register('wholesaleMinOrderValue', {
                setValueAs: (v) =>
                  v === '' || v === null || Number.isNaN(Number(v))
                    ? undefined
                    : Number(v),
              })}
              className="font-sans tabular-nums"
            />
          </FieldWrapper>
        </div>

        <div
          data-testid="settings-volume-tiers"
          className="space-y-3 rounded-control border border-border-subtle bg-surface-muted/50 p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <Label className="font-semibold text-ink">
                {t('admin.settings.pricing.volumeTiers')}
              </Label>
              <p className="text-caption text-ink-muted">
                {t('admin.settings.pricing.volumeTiersHint')}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={saving || volumeTierFields.length >= 5}
              onClick={() => appendVolumeTier({ minQty: 10, percent: 5 })}
            >
              <Plus className="size-4" aria-hidden="true" />
              {t('admin.settings.pricing.addVolumeTier')}
            </Button>
          </div>
          {volumeTierFields.length === 0 ? (
            <p className="text-caption text-ink-muted">
              {t('admin.settings.pricing.volumeTiersEmpty')}
            </p>
          ) : (
            <div className="space-y-2">
              {volumeTierFields.map((field, index) => (
                <div key={field.id} className="flex flex-wrap items-end gap-2">
                  <FieldWrapper
                    htmlFor={`volume-minqty-${index}`}
                    label={t('admin.settings.pricing.volumeTierMinQty')}
                    className="min-w-0 flex-1"
                    error={
                      errors.volumeTiers?.[index]?.minQty?.message
                        ? t(errors.volumeTiers[index]?.minQty?.message as string)
                        : undefined
                    }
                  >
                    <Input
                      id={`volume-minqty-${index}`}
                      type="number"
                      min={2}
                      step="1"
                      {...register(`volumeTiers.${index}.minQty`, {
                        setValueAs: (v) =>
                          v === '' || v === null || Number.isNaN(Number(v))
                            ? undefined
                            : Number(v),
                      })}
                      className="font-sans tabular-nums"
                    />
                  </FieldWrapper>
                  <FieldWrapper
                    htmlFor={`volume-percent-${index}`}
                    label={t('admin.settings.pricing.volumeTierPercent')}
                    className="min-w-0 flex-1"
                    error={
                      errors.volumeTiers?.[index]?.percent?.message
                        ? t(errors.volumeTiers[index]?.percent?.message as string)
                        : undefined
                    }
                  >
                    <div className="relative">
                      <Input
                        id={`volume-percent-${index}`}
                        type="number"
                        min={1}
                        max={100}
                        step="1"
                        {...register(`volumeTiers.${index}.percent`, {
                          setValueAs: (v) =>
                            v === '' || v === null || Number.isNaN(Number(v))
                              ? undefined
                              : Number(v),
                        })}
                        className="pr-8 font-sans tabular-nums"
                      />
                      <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-sans tabular-nums text-small text-ink-muted">
                        %
                      </span>
                    </div>
                  </FieldWrapper>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    onClick={() => removeVolumeTier(index)}
                    aria-label={t('admin.settings.pricing.removeVolumeTier')}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        <p className="text-caption text-ink-muted">
          {t('admin.settings.pricing.financeHint')}{' '}
          <Link
            to="/admin/finance?tab=settings"
            className="font-semibold text-lime-700 underline-offset-2 hover:underline"
          >
            {t('admin.settings.pricing.financeLink')}
          </Link>
        </p>
      </SettingsSection>

      <SettingsSection
        disabled={saving}
        id="communication"
        icon={MessagesSquare}
        title={t('comm.settings.title')}
      >
        <SettingsGroup title={t('admin.settings.groups.channels')}>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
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
                  className="font-sans tabular-nums"
                  {...register('communication.viber.number')}
                />
              </FieldWrapper>
            </div>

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
                  className="font-sans tabular-nums"
                  {...register('communication.whatsapp.number')}
                />
              </FieldWrapper>
            </div>
          </div>
        </SettingsGroup>

        <SettingsGroup title={t('admin.settings.groups.options')}>
          <BilingualInput
            idPrefix="comm-greeting"
            labelHy={t('comm.settings.greetingHy')}
            labelRu={t('comm.settings.greetingRu')}
            registerHy={register('communication.defaultGreeting.hy')}
            registerRu={register('communication.defaultGreeting.ru')}
          />
        </SettingsGroup>

        <SettingsGroup title={t('admin.settings.groups.schedule')}>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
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
                className="font-sans tabular-nums"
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
                className="font-sans tabular-nums"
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
                className="font-sans tabular-nums"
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
        </SettingsGroup>
      </SettingsSection>

      <StickySaveBar
        dirty={isDirty}
        saving={saving}
        saveLabel={t('admin.settings.save')}
        onCancel={() => reset()}
      />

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
