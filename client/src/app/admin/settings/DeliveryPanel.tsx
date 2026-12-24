import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFieldArray } from 'react-hook-form';
import {
  AlertCircle,
  CalendarClock,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../../components/ui/button';
import { Label } from '../../../components/ui/label';
import { Input } from '../../../components/ui/input';
import { Skeleton } from '../../../components/ui/skeleton';
import { FieldWrapper } from '../../../components/common/FieldWrapper';
import { Switch } from '../../../components/ui/switch';
import { useDeliveryConfigConflicts } from '../../../features/admin';
import { estimateDelivery } from '../../../lib/delivery';
import { useDeliveryNow, useDeliveryRangeLabel } from '../../../hooks/useDelivery';
import { formatMinor } from '../../../lib/minor';
import { cn, formatTime } from '../../../lib/utils';
import { useUiStore } from '../../../store/uiStore';
import type { DeliverySettings, Locale } from '../../../services/types';
import {
  RangeField,
  SettingsGroup,
  SettingsSection,
  WEEKDAY_ORDER,
  type SettingsPanelProps,
} from './SettingsShared';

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

/**
 * Phase 05 §8/§9 — the one delivery configuration surface: zones with their own
 * fee, free-shipping threshold, method and transit window, pickup availability,
 * the working schedule, holidays and the resulting storefront promise preview.
 *
 * Deleted zones stay deleted: the region array is sent whole (`regions`), the
 * server prunes dependent overrides by id and never re-adds a removed zone.
 * `shippingMethods` / `freeShippingThreshold` are deliberately not edited here —
 * the request refuses them next to the zone model (legacy tariffs).
 */
export function DeliveryPanel({ form, document: doc, saving }: SettingsPanelProps) {
  const { t } = useTranslation();
  const { register, watch, setValue, formState: { errors } } = form;
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'regions' });

  const [holidayInput, setHolidayInput] = useState('');
  const watchedDelivery = watch('delivery');
  const regionsWatched = watch('regions');
  const holidayList = watchedDelivery?.holidays ?? [];
  const workingDayList = watchedDelivery?.workingDays ?? [];
  const deliveryErrors = errors.delivery;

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
    doc && previewDelivery
      ? { ...doc, regions: regionsWatched, delivery: previewDelivery }
      : null;
  const previewInStockEstimate =
    previewSettings && previewDelivery
      ? estimateDelivery(
          { stock: 5, availabilityType: 'in_stock', pickupReady: true },
          1,
          'yerevan_courier',
          regionsWatched[0]?.id ?? '',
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
          regionsWatched[0]?.id ?? '',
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
          regionsWatched[0]?.id ?? '',
          previewNow,
          previewSettings,
        )
      : null;
  const previewInStockLabel = useDeliveryRangeLabel(previewInStockEstimate);
  const previewOnOrderLabel = useDeliveryRangeLabel(previewOnOrderEstimate);
  const previewPickupLabel = useDeliveryRangeLabel(previewPickupEstimate);

  const toggleWorkingDay = (day: number) => {
    const next = workingDayList.includes(day)
      ? workingDayList.filter((d) => d !== day)
      : [...workingDayList, day].sort((a, b) => a - b);
    setValue('delivery.workingDays', next, { shouldDirty: true, shouldValidate: true });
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

  return (
    <SettingsSection
      disabled={saving}
      id="settings-delivery"
      title={t('delivery.admin.settingsTitle')}
      description={t('delivery.admin.zonesHint')}
      actions={
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() =>
            append({
              id: `region-${Date.now()}`,
              name: { hy: '', ru: '' },
              shippingCost: Number.NaN,
              freeAbove: Number.NaN,
              enabled: false,
              methodId: 'regions_courier',
              transitDays: { min: 1, max: 3 },
            })
          }
        >
          <Plus className="size-4" aria-hidden="true" />
          <span>{t('admin.settings.fields.addRegion')}</span>
        </Button>
      }
    >
      {fields.length === 0 ? (
        <p className="text-small text-ink-muted">{t('admin.settings.tabs.regionsEmpty')}</p>
      ) : (
        <div className="min-w-0 space-y-3" role="group" aria-label={t('delivery.admin.zonesHint')}>
          {fields.map((field, idx) => (
            <div
              key={field.id}
              className="grid grid-cols-2 items-end gap-3 rounded-control border border-border-subtle bg-surface-muted/50 p-3 sm:grid-cols-3 xl:grid-cols-9"
            >
              <div className="col-span-2 flex items-center justify-between gap-2 sm:col-span-3 xl:col-span-2">
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-border-strong bg-surface text-micro font-semibold tabular-nums text-ink-muted">
                  {idx + 1}
                </span>
                <div className="flex items-center gap-2">
                  <Label htmlFor={`zone-enabled-${idx}`} className="text-caption">
                    {t('adminExtra.shippingMethodEnabled')}
                  </Label>
                  <Switch
                    id={`zone-enabled-${idx}`}
                    checked={Boolean(watch(`regions.${idx}.enabled`))}
                    onCheckedChange={(enabled) =>
                      setValue(`regions.${idx}.enabled`, enabled, { shouldDirty: true })
                    }
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => remove(idx)}
                  aria-label={`${t('admin.common.delete')} ${regionsWatched[idx]?.name?.hy || idx + 1}`}
                  className="text-ink-muted hover:bg-status-danger/10 hover:text-status-danger [@media(pointer:coarse)]:size-11"
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </Button>
              </div>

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
                  {...register(`regions.${idx}.shippingCost`, { valueAsNumber: true })}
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
                  min={0}
                  {...register(`regions.${idx}.freeAbove`, { valueAsNumber: true })}
                  className="font-sans tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`region-${idx}-method`} className="text-caption text-ink-muted">
                  {t('admin.settings.fields.regionMethod')}
                </Label>
                <select
                  id={`region-${idx}-method`}
                  {...register(`regions.${idx}.methodId`)}
                  className="h-11 w-full rounded-control border border-border-strong bg-surface px-2 text-small text-ink sm:h-10"
                >
                  <option value="yerevan_courier">{t('delivery.method.yerevan_courier')}</option>
                  <option value="regions_courier">{t('delivery.method.regions_courier')}</option>
                </select>
              </div>
              <div className="col-span-2 sm:col-span-3 xl:col-span-3">
                <RangeField
                  idPrefix={`zone-transit-${idx}`}
                  label={t('delivery.admin.zoneTimeframe')}
                  minField={
                    <Input
                      id={`zone-transit-${idx}-min`}
                      type="number"
                      min={0}
                      max={365}
                      {...register(`regions.${idx}.transitDays.min`, { valueAsNumber: true })}
                    />
                  }
                  maxField={
                    <Input
                      id={`zone-transit-${idx}-max`}
                      type="number"
                      min={0}
                      max={365}
                      {...register(`regions.${idx}.transitDays.max`, { valueAsNumber: true })}
                    />
                  }
                />
              </div>

              <div className="col-span-2 space-y-1 sm:col-span-3 xl:col-span-9">
                <p className="text-caption text-ink-muted">{t('delivery.admin.zeroThresholdHint')}</p>
                {errors.regions?.[idx] && (
                  <p role="alert" className="text-small text-status-danger">
                    {t('delivery.admin.zoneInvalid')}
                  </p>
                )}
                {Object.entries(
                  doc?.regions.find((zone) => zone.id === regionsWatched[idx]?.id)?.legacyTariffs ?? {},
                ).map(([method, tariff]) => (
                  <p key={method} className="text-caption text-status-warning">
                    {t('delivery.admin.legacyTariffHint', {
                      method: t(`delivery.method.${method}`),
                      fee: tariff.shippingCost,
                      threshold: tariff.freeAbove,
                    })}
                  </p>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <SettingsGroup title={t('delivery.method.pickup')}>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="pickup-enabled">{t('adminExtra.shippingMethodEnabled')}</Label>
          <Switch
            id="pickup-enabled"
            checked={watch('pickupEnabled')}
            onCheckedChange={(enabled) => setValue('pickupEnabled', enabled, { shouldDirty: true })}
          />
        </div>
      </SettingsGroup>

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
            <Button type="button" variant="secondary" size="sm" onClick={addHoliday} disabled={!holidayInput}>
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
            <p className="text-caption text-ink-muted">{t('delivery.admin.holidaysHint')}</p>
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
        </div>
        {Boolean(
          deliveryErrors?.handlingDaysMin ||
            deliveryErrors?.handlingDaysMax ||
            deliveryErrors?.defaultLeadMin ||
            deliveryErrors?.defaultLeadMax ||
            deliveryErrors?.pickupReadyMin ||
            deliveryErrors?.pickupReadyMax,
        ) && (
          <p className="text-small text-status-danger" role="alert">
            {t('delivery.admin.rangeInvalid')}
          </p>
        )}
      </SettingsGroup>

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
                setValue('delivery.allowOnOrderPurchases', Boolean(val), { shouldDirty: true })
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
                setValue('delivery.splitShipments', Boolean(val), { shouldDirty: true })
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
          {[
            { key: 'inStock', label: t('delivery.admin.previewInStock'), value: previewInStockLabel },
            { key: 'onOrder', label: t('delivery.admin.previewOnOrder'), value: previewOnOrderLabel },
            { key: 'pickup', label: t('delivery.method.pickup'), value: previewPickupLabel },
          ].map((cell) => (
            <div key={cell.key} className="rounded-control border border-border-subtle bg-surface p-3">
              <dt className="text-caption text-ink-muted">{cell.label}</dt>
              <dd className="mt-1 text-small font-semibold text-ink tabular-nums">{cell.value || '—'}</dd>
            </div>
          ))}
        </dl>
      </div>

      <DeliveryConfigConflictsPanel />
    </SettingsSection>
  );
}
