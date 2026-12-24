import { useEffect, useRef, useState } from 'react';
import { useBlocker, useSearchParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPage } from '../../components/admin/AdminPage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { ErrorState } from '../../components/common/ErrorState';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { StickySaveBar } from '../../components/admin/StickySaveBar';
import { Tabs, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { useAdminUpdateSettings, useStoreSettings } from '../../features/admin';
import { DEFAULT_BRAND_NAME } from '../../lib/brand';
import { PAYMENT_METHODS } from '../../lib/constants';
import { getDefaultDeliverySettings } from '../../lib/delivery';
import { can } from '../../lib/permissions';
import { settingsFormSchema, type SettingsFormValues } from '../../lib/validation';
import {
  ApiError,
  type DeliverySettings,
  type StoreSettings,
  type StoreSettingsPatch,
} from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { CommercialPanel } from './settings/CommercialPanel';
import { CommunicationPanel } from './settings/CommunicationPanel';
import { DeliveryPanel } from './settings/DeliveryPanel';
import { HistoryPanel } from './settings/HistoryPanel';
import { PaymentsPanel } from './settings/PaymentsPanel';
import {
  SETTINGS_TAB_CAPABILITIES,
  SETTINGS_TAB_FIELDS,
  SETTINGS_TAB_LABEL_KEYS,
  SETTINGS_TABS,
  type SettingsTab,
} from './settings/SettingsShared';
import { StaffPanel } from './settings/StaffPanel';
import { StorePanel } from './settings/StorePanel';
import { TelegramPanel } from './TelegramSettingsPage';

/**
 * Phase 05 §8 — the settings workspace.
 *
 * The single long settings form is replaced by eight tabs. Every tab owns a
 * disjoint set of document keys, so a save writes ONLY that tab's fields: the
 * server merges the partial payload into the stored document
 * (`StoreSettingsService::updateStore`), which is what keeps one tab from
 * overwriting another's data. The loaded `version` still rides along as the
 * optimistic-concurrency guard (409 → a distinct message, form values kept).
 *
 * The form instance lives here rather than in the panels on purpose: switching
 * tabs unmounts the editor but never the state, so unsaved values survive the
 * round trip. Leaving the workspace with anything unsaved is blocked.
 */

/** Values before the document has loaded. Mirrors the server defaults, nothing more. */
function emptyFormValues(): SettingsFormValues {
  const delivery = getDefaultDeliverySettings();

  return {
    storeName: { hy: DEFAULT_BRAND_NAME, ru: DEFAULT_BRAND_NAME },
    tagline: { hy: '', ru: '' },
    contactPhone: '',
    contactEmail: '',
    address: { hy: '', ru: '' },
    regions: [],
    pickupEnabled: false,
    enabledPaymentMethods: PAYMENT_METHODS.map((method) => method.id),
    defaultLowStockThreshold: 5,
    vatRate: 20,
    taxMode: 'vat',
    socialLinks: { instagram: '', facebook: '', telegram: '' },
    wholesaleDiscountPercent: 0,
    vipDiscountPercent: 0,
    wholesaleMinOrderValue: 0,
    volumeTiers: [],
    delivery: {
      cutoffTime: delivery.cutoffTime,
      workingDays: delivery.workingDays,
      holidays: delivery.holidays,
      handlingDaysMin: delivery.handlingDaysInStock.min,
      handlingDaysMax: delivery.handlingDaysInStock.max,
      defaultLeadMin: delivery.defaultSupplierLeadTime.min,
      defaultLeadMax: delivery.defaultSupplierLeadTime.max,
      pickupReadyMin: delivery.pickupReadyDays.min,
      pickupReadyMax: delivery.pickupReadyDays.max,
      allowOnOrderPurchases: delivery.allowOnOrderPurchases,
      splitShipments: delivery.splitShipments,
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
  };
}

/** The stored document projected onto the form. No defaults are invented here. */
function toFormValues(settings: StoreSettings): SettingsFormValues {
  const deliveryDefaults = settings.delivery ?? getDefaultDeliverySettings();

  return {
    storeName: settings.storeName,
    tagline: settings.tagline,
    contactPhone: settings.contactPhone,
    contactEmail: settings.contactEmail,
    address: settings.address,
    regions: settings.regions.map((zone) => ({
      ...zone,
      enabled: zone.enabled ?? false,
      freeAbove: zone.freeAbove ?? 0,
      transitDays: zone.transitDays ?? { min: 1, max: 3 },
    })),
    pickupEnabled:
      settings.shippingMethods?.find((method) => method.id === 'pickup')?.enabled ?? false,
    enabledPaymentMethods:
      settings.enabledPaymentMethods ?? PAYMENT_METHODS.map((method) => method.id),
    defaultLowStockThreshold: settings.defaultLowStockThreshold ?? 5,
    // Phase 05 §10: the finance block is the tax authority; the top-level
    // `vatRate` is its mirror. The form reads the pair it can write back.
    vatRate: settings.finance?.vatRate ?? settings.vatRate ?? 20,
    taxMode: settings.finance?.taxMode ?? 'vat',
    socialLinks: {
      instagram: settings.socialLinks.instagram ?? '',
      facebook: settings.socialLinks.facebook ?? '',
      telegram: settings.socialLinks.telegram ?? '',
    },
    wholesaleDiscountPercent: settings.wholesaleDiscountPercent ?? 0,
    vipDiscountPercent: settings.vipDiscountPercent ?? 0,
    wholesaleMinOrderValue: settings.wholesaleMinOrderValue ?? 0,
    volumeTiers: settings.volumeTiers ?? [],
    delivery: {
      cutoffTime: deliveryDefaults.cutoffTime,
      workingDays: deliveryDefaults.workingDays,
      holidays: deliveryDefaults.holidays,
      handlingDaysMin: deliveryDefaults.handlingDaysInStock.min,
      handlingDaysMax: deliveryDefaults.handlingDaysInStock.max,
      defaultLeadMin: deliveryDefaults.defaultSupplierLeadTime.min,
      defaultLeadMax: deliveryDefaults.defaultSupplierLeadTime.max,
      // BUG-013: the pickup-ready window lives only in the delivery block —
      // the per-method mirror was removed as a redundant field.
      pickupReadyMin: deliveryDefaults.pickupReadyDays.min,
      pickupReadyMax: deliveryDefaults.pickupReadyDays.max,
      allowOnOrderPurchases: deliveryDefaults.allowOnOrderPurchases,
      splitShipments: deliveryDefaults.splitShipments,
    },
    communication: {
      telegram: {
        enabled: settings.communication?.telegram?.enabled ?? true,
        username: settings.communication?.telegram?.username ?? '',
      },
      viber: {
        enabled: settings.communication?.viber?.enabled ?? true,
        number: settings.communication?.viber?.number ?? '',
      },
      whatsapp: {
        enabled: settings.communication?.whatsapp?.enabled ?? true,
        number: settings.communication?.whatsapp?.number ?? '',
      },
      defaultGreeting: {
        hy: settings.communication?.defaultGreeting?.hy ?? '',
        ru: settings.communication?.defaultGreeting?.ru ?? '',
      },
      businessHours: {
        start: settings.communication?.businessHours?.start ?? '09:00',
        end: settings.communication?.businessHours?.end ?? '19:00',
        workDays: settings.communication?.businessHours?.workDays ?? [1, 2, 3, 4, 5, 6],
        timezone: settings.communication?.businessHours?.timezone ?? 'Asia/Yerevan',
      },
    },
  };
}

function toDeliverySettings(
  formDelivery: SettingsFormValues['delivery'],
): DeliverySettings | undefined {
  if (!formDelivery) return undefined;

  return {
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
  };
}

/**
 * The keys a tab is allowed to write, as a save payload.
 *
 * `finance` is written as a whole block: the server rebuilds any partial block
 * from defaults, which would silently zero the confidential cost inputs this
 * screen never shows. Everything else is sent exactly as edited, and an empty
 * string stays empty — no default is resurrected by omission.
 */
function buildTabPayload(
  tab: SettingsTab,
  values: SettingsFormValues,
  doc: StoreSettings | undefined,
): StoreSettingsPatch {
  switch (tab) {
    case 'store':
      return {
        contactPhone: values.contactPhone,
        contactEmail: values.contactEmail,
        address: values.address,
        socialLinks: {
          instagram: values.socialLinks.instagram || undefined,
          facebook: values.socialLinks.facebook || undefined,
          telegram: values.socialLinks.telegram || undefined,
        },
      };
    case 'delivery':
      return {
        // The whole region list travels, so a deleted region stays deleted.
        regions: values.regions,
        pickupEnabled: values.pickupEnabled,
        delivery: toDeliverySettings(values.delivery),
      };
    case 'payments':
      return { enabledPaymentMethods: values.enabledPaymentMethods };
    case 'commercial':
      return {
        wholesaleDiscountPercent: values.wholesaleDiscountPercent,
        vipDiscountPercent: values.vipDiscountPercent,
        wholesaleMinOrderValue: values.wholesaleMinOrderValue,
        volumeTiers: values.volumeTiers,
        defaultLowStockThreshold: values.defaultLowStockThreshold,
        ...(doc?.finance
          ? {
              finance: {
                ...doc.finance,
                taxMode: values.taxMode ?? doc.finance.taxMode,
                vatRate: values.vatRate ?? doc.finance.vatRate,
              },
            }
          : { vatRate: values.vatRate }),
      };
    case 'communication':
      return { communication: values.communication };
    default:
      return {};
  }
}

const FORM_TABS: readonly SettingsTab[] = [
  'store',
  'delivery',
  'payments',
  'commercial',
  'communication',
];

export function SettingsPage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const role = useAuthStore((s) => s.role);
  const settingsQuery = useStoreSettings();
  const updateMutation = useAdminUpdateSettings();
  const [savedBypass, setSavedBypass] = useState(false);
  /** The tab whose save produced the last document update, consumed once. */
  const savedTabRef = useRef<SettingsTab | null>(null);

  const form = useForm<SettingsFormValues>({
    resolver: zodResolver(settingsFormSchema),
    defaultValues: emptyFormValues(),
  });

  const {
    handleSubmit,
    reset,
    getValues,
    setValue,
    trigger,
    formState: { isDirty, isSubmitting, dirtyFields },
  } = form;

  const doc = settingsQuery.data;

  const visibleTabs = SETTINGS_TABS.filter((value) => can(role, SETTINGS_TAB_CAPABILITIES[value]));
  const tabParam = searchParams.get('tab') ?? '';
  const tab: SettingsTab = visibleTabs.includes(tabParam as SettingsTab)
    ? (tabParam as SettingsTab)
    : (visibleTabs[0] ?? 'store');

  const applyTab = (next: SettingsTab) => {
    setSearchParams((previous) => {
      const params = new URLSearchParams(previous);
      params.set('tab', next);
      // Tab-local views belong to the tab that created them.
      params.delete('q');
      params.delete('role');
      params.delete('status');
      params.delete('page');
      params.delete('pageSize');
      return params;
    }, { replace: true });
  };

  /**
   * Hydration. The first document load seeds the whole form. After a partial
   * save only the saved tab follows the server: the other tabs keep their
   * unsaved edits, and the saved tab takes the normalized document values (so
   * what the operator sees is what MySQL now holds).
   */
  useEffect(() => {
    if (!doc) return;
    const values = toFormValues(doc);
    const savedTab = savedTabRef.current;
    savedTabRef.current = null;

    if (!savedTab) {
      reset(values);
      return;
    }

    const merged = { ...getValues() } as SettingsFormValues;
    for (const key of SETTINGS_TAB_FIELDS[savedTab]) {
      (merged as Record<string, unknown>)[key] = values[key];
    }
    reset(merged, { keepValues: true, keepErrors: true, keepTouched: true });
    for (const key of SETTINGS_TAB_FIELDS[savedTab]) {
      setValue(key, values[key], { shouldDirty: true });
    }
  }, [doc, reset, getValues, setValue]);

  /**
   * Tab switches only rewrite the `?tab=` search param, and unsaved values are
   * deliberately preserved across them, so the blocker has to ignore same-path
   * navigations and confirm real exits from the workspace.
   */
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isDirty && !savedBypass && currentLocation.pathname !== nextLocation.pathname,
  );
  const saving = isSubmitting || updateMutation.isPending;
  const tabFields = SETTINGS_TAB_FIELDS[tab];

  const isTabDirty = tabFields.some(
    (key) => (dirtyFields as Record<string, unknown>)[key] !== undefined,
  );

  const saveTab = async () => {
    if (tabFields.length === 0) return;

    const valid = await trigger(tabFields, { shouldFocus: true });
    if (!valid) return;

    const values = getValues();
    savedTabRef.current = tab;
    setSavedBypass(true);

    try {
      await updateMutation.mutateAsync({
        ...buildTabPayload(tab, values, doc),
        // Drives the server's optimistic-concurrency check (expectedVersion).
        version: doc?.version,
      });
      toast.success(t('admin.settings.savedToast'));
    } catch (error) {
      // The in-flight save did not land: keep the tab flagged and the values intact.
      savedTabRef.current = null;
      toast.error(
        error instanceof ApiError && error.code === 'VERSION_CONFLICT'
          ? t('admin.settings.conflict')
          : t('common.error'),
      );
    } finally {
      setSavedBypass(false);
    }
  };

  /** Restores one tab's fields from the loaded document, leaving other tabs alone. */
  const revertTab = () => {
    const values = doc ? toFormValues(doc) : emptyFormValues();
    for (const key of tabFields) {
      setValue(key, values[key], { shouldDirty: true, shouldValidate: false });
    }
  };

  if (settingsQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  if (settingsQuery.isError) {
    return <ErrorState onRetry={() => void settingsQuery.refetch()} />;
  }

  const panelProps = { form, document: doc, saving };

  return (
    <AdminPage
      title={t('admin.settings.title')}
      subtitle={t('admin.settings.subtitle')}
      actions={
        tabFields.length > 0 ? (
          <Button
            type="button"
            onClick={() => void saveTab()}
            loading={saving}
            disabled={!isTabDirty}
          >
            <span>{t('admin.settings.save')}</span>
          </Button>
        ) : undefined
      }
    >
      <div className="flex items-start gap-3 rounded-card border border-status-warning/30 bg-status-warning-soft px-4 py-3">
        <AlertCircle className="mt-0.5 size-4 shrink-0 text-status-warning" aria-hidden="true" />
        <p className="text-small text-lumex-warning-text">{t('admin.settings.warning')}</p>
      </div>

      <Tabs value={tab} onValueChange={(value) => applyTab(value as SettingsTab)}>
        <TabsList className="w-full max-w-full overflow-x-auto sm:w-fit">
          {visibleTabs.map((value) => (
            <TabsTrigger key={value} value={value}>
              {t(SETTINGS_TAB_LABEL_KEYS[value])}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {/* Enter saves the tab the operator is editing, never another one. */}
      <form
        noValidate
        className="min-w-0 space-y-4"
        onSubmit={FORM_TABS.includes(tab)
          ? handleSubmit(() => void saveTab())
          : undefined}
      >
        {tab === 'store' && <StorePanel {...panelProps} />}
        {tab === 'delivery' && <DeliveryPanel {...panelProps} />}
        {tab === 'payments' && <PaymentsPanel {...panelProps} />}
        {tab === 'commercial' && <CommercialPanel {...panelProps} />}
        {tab === 'communication' && <CommunicationPanel {...panelProps} />}
        {tab === 'integrations' && <TelegramPanel />}
        {tab === 'staff' && <StaffPanel />}
        {tab === 'history' && <HistoryPanel />}

        {tabFields.length > 0 && (
          <StickySaveBar
            dirty={isTabDirty}
            saving={saving}
            saveLabel={t('admin.settings.save')}
            onSave={() => void saveTab()}
            onCancel={revertTab}
          />
        )}
      </form>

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
    </AdminPage>
  );
}
