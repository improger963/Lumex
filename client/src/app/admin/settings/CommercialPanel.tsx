import { useTranslation } from 'react-i18next';
import { useFieldArray } from 'react-hook-form';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '../../../components/ui/button';
import { Label } from '../../../components/ui/label';
import { Input } from '../../../components/ui/input';
import { FieldWrapper } from '../../../components/common/FieldWrapper';
import { SettingsGroup, SettingsSection, numberOrUndefined, type SettingsPanelProps } from './SettingsShared';

/**
 * Phase 05 §8/§10 — commercial and tax settings.
 *
 * Only knobs the running engines actually read are listed: the wholesale / VIP /
 * volume-tier ladders (PricingEngine), the wholesale minimum order, the default
 * low-stock alert threshold and the tax authority. The tax pair is written into
 * the `finance` block on save, because that block — not the mirrored top-level
 * `vatRate` — is what `StoreSettingsService` syncs into `TaxConfiguration`.
 * Confidential cost inputs stay out of this screen.
 */
export function CommercialPanel({ form, document: doc, saving }: SettingsPanelProps) {
  const { t } = useTranslation();
  const { register, watch, formState: { errors } } = form;
  const {
    fields: volumeTierFields,
    append: appendVolumeTier,
    remove: removeVolumeTier,
  } = useFieldArray({ control: form.control, name: 'volumeTiers' });

  const taxMode = watch('taxMode') ?? doc?.finance?.taxMode ?? 'vat';

  return (
    <SettingsSection
      disabled={saving}
      id="settings-commercial"
      title={t('admin.settings.pricing.title')}
      description={t('admin.settings.tabs.commercialHint')}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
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
              {...register('wholesaleDiscountPercent', { setValueAs: numberOrUndefined })}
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
              {...register('vipDiscountPercent', { setValueAs: numberOrUndefined })}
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
            {...register('wholesaleMinOrderValue', { setValueAs: numberOrUndefined })}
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
                    {...register(`volumeTiers.${index}.minQty`, { setValueAs: numberOrUndefined })}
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
                      {...register(`volumeTiers.${index}.percent`, { setValueAs: numberOrUndefined })}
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

      <SettingsGroup title={t('admin.settings.groups.tax')}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FieldWrapper
            htmlFor="settings-tax-mode"
            label={t('admin.settings.tax.mode')}
            hint={t('admin.settings.tax.modeHint')}
          >
            <select
              id="settings-tax-mode"
              {...register('taxMode')}
              className="h-11 w-full rounded-control border border-border-strong bg-surface px-2 text-small text-ink sm:h-10"
            >
              <option value="vat">{t('admin.settings.tax.modes.vat')}</option>
              <option value="turnover">{t('admin.settings.tax.modes.turnover')}</option>
              <option value="none">{t('admin.settings.tax.modes.none')}</option>
            </select>
          </FieldWrapper>

          <FieldWrapper
            htmlFor="settings-vat-rate"
            label={t('adminExtra.vatRateLabel')}
            hint={
              taxMode === 'vat'
                ? t('admin.settings.tax.vatHint')
                : t('admin.settings.tax.vatInactiveHint')
            }
          >
            <div className="relative">
              <Input
                id="settings-vat-rate"
                type="number"
                min={0}
                max={50}
                step="0.5"
                {...register('vatRate', { setValueAs: numberOrUndefined })}
                className="pr-8 font-sans tabular-nums"
              />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-sans tabular-nums text-small text-ink-muted">
                %
              </span>
            </div>
          </FieldWrapper>
        </div>
      </SettingsGroup>

      <SettingsGroup title={t('admin.settings.groups.stockAlert')}>
        <FieldWrapper
          htmlFor="settings-low-stock"
          label={t('adminExtra.defaultLowStockThresholdLabel')}
          hint={t('admin.settings.tax.lowStockHint')}
          className="max-w-sm"
        >
          <Input
            id="settings-low-stock"
            type="number"
            min={0}
            max={100}
            {...register('defaultLowStockThreshold', { setValueAs: numberOrUndefined })}
            className="font-sans tabular-nums"
          />
        </FieldWrapper>
      </SettingsGroup>
    </SettingsSection>
  );
}
