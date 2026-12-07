import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { StickySaveBar } from '../../../components/admin/StickySaveBar';
import { useAdminUpdateFinanceSettings } from '../../../features/admin';
import { PAYMENT_METHODS, SHIPPING_METHODS } from '../../../lib/constants';
import { formatAmd, getLocalized } from '../../../lib/utils';
import type {
  FinanceFixedCost,
  FinanceSettings,
  FinanceTaxMode,
  Locale,
} from '../../../services/types';
import { NumberField, SectionCard, Segmented } from './shared';

function stripVolatile(finance: FinanceSettings): string {
  return JSON.stringify({ ...finance, updatedAt: undefined });
}

function newFixedCost(): FinanceFixedCost {
  return {
    id: `cost-${Date.now()}-${Math.round(Math.random() * 1000)}`,
    name: { hy: '', ru: '' },
    amount: 0,
  };
}

export function FinanceSettingsPanel({
  settings,
  lang,
}: {
  settings: FinanceSettings;
  lang: Locale;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<FinanceSettings | null>(null);
  const mutation = useAdminUpdateFinanceSettings();
  const current = draft ?? settings;
  const dirty = stripVolatile(current) !== stripVolatile(settings);

  const patch = (next: Partial<FinanceSettings>) =>
    setDraft((previous) => ({ ...(previous ?? settings), ...next }));

  const updateFixedCost = (id: string, next: Partial<FinanceFixedCost>) =>
    patch({
      fixedMonthlyCosts: current.fixedMonthlyCosts.map((row) =>
        row.id === id ? { ...row, ...next } : row,
      ),
    });

  const save = () => {
    mutation.mutate(current, {
      onSuccess: () => setDraft(null),
    });
  };

  const taxOptions: Array<{ value: FinanceTaxMode; label: string }> = [
    { value: 'vat', label: t('finance.settings.taxModeVat') },
    { value: 'turnover', label: t('finance.settings.taxModeTurnover') },
    { value: 'none', label: t('finance.settings.taxModeNone') },
  ];

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (dirty && !mutation.isPending) save();
      }}
    >
      <p className="rounded-control border border-emerald-200 bg-emerald-50 px-4 py-3 text-small text-emerald-900">{t('adminWorkspace.financialAccess')}</p>
      <fieldset disabled={mutation.isPending} className="min-w-0 space-y-5">
      <SectionCard title={t('finance.settings.title')} hint={t('finance.settings.hint')}>
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="space-y-1.5 md:col-span-2">
              <p className="text-caption text-ink-muted">{t('finance.settings.taxMode')}</p>
              <Segmented
                ariaLabel={t('finance.settings.taxMode')}
                value={current.taxMode}
                onChange={(next) => patch({ taxMode: next })}
                options={taxOptions}
              />
            </div>
            <NumberField
              id="finance-vat-rate"
              label={t('finance.settings.vatRate')}
              value={current.vatRate}
              min={0}
              max={100}
              step={1}
              suffix="%"
              disabled={current.taxMode !== 'vat'}
              onChange={(next) => patch({ vatRate: next })}
            />
            <NumberField
              id="finance-turnover-rate"
              label={t('finance.settings.turnoverRate')}
              value={current.turnoverTaxRate}
              min={0}
              max={100}
              step={0.5}
              suffix="%"
              disabled={current.taxMode !== 'turnover'}
              onChange={(next) => patch({ turnoverTaxRate: next })}
            />
          </div>
          <p className="text-caption text-ink-muted">{t('finance.settings.vatMirror')}</p>
        </div>
      </SectionCard>

      <SectionCard title={t('finance.settings.shippingCosts')} hint={t('finance.settings.shippingHint')}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {SHIPPING_METHODS.map((method) => (
            <NumberField
              key={method.id}
              id={`finance-shipping-${method.id}`}
              label={getLocalized(method.label, lang)}
              value={current.shippingCostToUs[method.id] ?? 0}
              min={0}
              step={50}
              suffix="֏"
              onChange={(next) =>
                patch({
                  shippingCostToUs: { ...current.shippingCostToUs, [method.id]: next },
                })
              }
            />
          ))}
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <NumberField
            id="finance-packaging"
            label={t('finance.settings.packaging')}
            hint={t('finance.settings.packagingHint')}
            value={current.packagingCostPerOrder}
            min={0}
            step={10}
            suffix="֏"
            onChange={(next) => patch({ packagingCostPerOrder: next })}
          />
        </div>
      </SectionCard>

      <SectionCard title={t('finance.settings.paymentFees')} hint={t('finance.settings.paymentHint')}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PAYMENT_METHODS.map((method) => (
            <NumberField
              key={method.id}
              id={`finance-fee-${method.id}`}
              label={getLocalized(method.label, lang)}
              value={current.paymentFeePercent[method.id] ?? 0}
              min={0}
              max={100}
              step={0.1}
              suffix="%"
              onChange={(next) =>
                patch({
                  paymentFeePercent: { ...current.paymentFeePercent, [method.id]: next },
                })
              }
            />
          ))}
        </div>
      </SectionCard>

      <SectionCard title={t('finance.settings.acquisition')}>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <p className="text-caption text-ink-muted">{t('finance.settings.acquisitionMode')}</p>
            <Segmented
              ariaLabel={t('finance.settings.acquisitionMode')}
              value={current.acquisitionCostMode}
              onChange={(next) => patch({ acquisitionCostMode: next })}
              options={[
                { value: 'per_order', label: t('finance.settings.modePerOrder') },
                { value: 'monthly', label: t('finance.settings.modeMonthly') },
              ]}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <NumberField
              id="finance-ad-per-order"
              label={t('finance.settings.perOrderCost')}
              value={current.acquisitionCostPerOrder}
              min={0}
              step={50}
              suffix="֏"
              disabled={current.acquisitionCostMode !== 'per_order'}
              onChange={(next) => patch({ acquisitionCostPerOrder: next })}
            />
            <NumberField
              id="finance-ad-monthly"
              label={t('finance.settings.monthlySpend')}
              value={current.monthlyAdSpend}
              min={0}
              step={1000}
              suffix="֏"
              disabled={current.acquisitionCostMode !== 'monthly'}
              onChange={(next) => patch({ monthlyAdSpend: next })}
            />
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title={t('finance.settings.fixedCosts')}
        hint={t('finance.settings.fixedHint')}
        actions={
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() =>
              patch({ fixedMonthlyCosts: [...current.fixedMonthlyCosts, newFixedCost()] })
            }
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>{t('finance.settings.add')}</span>
          </Button>
        }
      >
        {current.fixedMonthlyCosts.length === 0 ? (
          <p className="py-4 text-center text-small text-ink-muted">{t('finance.common.none')}</p>
        ) : (
          <ul className="space-y-3">
            {current.fixedMonthlyCosts.map((row) => (
              <li key={row.id} className="grid min-w-0 grid-cols-1 gap-3 rounded-control border border-border-subtle bg-surface-muted p-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_9rem_auto] sm:items-end">
                <div className="space-y-1.5">
                  <Label htmlFor={`cost-${row.id}-hy`} className="text-caption text-ink-muted">
                    {t('finance.settings.costNameHy')}
                  </Label>
                  <Input
                    id={`cost-${row.id}-hy`}
                    lang="hy"
                    value={row.name.hy}
                    onChange={(event) =>
                      updateFixedCost(row.id, {
                        name: { ...row.name, hy: event.target.value },
                      })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`cost-${row.id}-ru`} className="text-caption text-ink-muted">
                    {t('finance.settings.costNameRu')}
                  </Label>
                  <Input
                    id={`cost-${row.id}-ru`}
                    lang="ru"
                    value={row.name.ru}
                    onChange={(event) =>
                      updateFixedCost(row.id, {
                        name: { ...row.name, ru: event.target.value },
                      })
                    }
                  />
                </div>
                <NumberField
                  id={`cost-${row.id}-amount`}
                  label={t('finance.settings.amount')}
                  value={row.amount}
                  min={0}
                  step={1000}
                  suffix="֏"
                  onChange={(next) => updateFixedCost(row.id, { amount: next })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('finance.settings.remove')}
                  onClick={() =>
                    patch({
                      fixedMonthlyCosts: current.fixedMonthlyCosts.filter(
                        (cost) => cost.id !== row.id,
                      ),
                    })
                  }
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-small font-semibold tabular-nums text-ink">
          {t('finance.settings.totalFixed')}:{' '}
          {formatAmd(current.fixedMonthlyCosts.reduce((total, row) => total + row.amount, 0))}
        </p>
      </SectionCard>

      <SectionCard title={t('finance.settings.targetMargin')}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <NumberField
            id="finance-target-margin"
            label={t('finance.settings.targetMargin')}
            value={current.targetMarginPercent}
            min={0}
            max={100}
            step={1}
            suffix="%"
            onChange={(next) => patch({ targetMarginPercent: next })}
          />
          <NumberField
            id="finance-min-margin"
            label={t('finance.settings.minMargin')}
            value={current.minProductMarginPercent}
            min={0}
            max={100}
            step={1}
            suffix="%"
            onChange={(next) => patch({ minProductMarginPercent: next })}
          />
          <NumberField
            id="finance-returns-allowance"
            label={t('finance.settings.returnsAllowance')}
            value={current.returnsAllowancePercent}
            min={0}
            max={100}
            step={0.5}
            suffix="%"
            onChange={(next) => patch({ returnsAllowancePercent: next })}
          />
        </div>
      </SectionCard>

      </fieldset>
      <div role="status" aria-live="polite" className="space-y-1">
        {mutation.isSuccess && !dirty && (
          <p className="text-small font-medium text-emerald-800">{t('finance.settings.saved')}</p>
        )}
        {mutation.isError && (
          <p className="text-small font-medium text-lumex-error-text">
            {t('finance.settings.saveError')}
          </p>
        )}
        <p className="text-caption text-ink-muted">{t('finance.settings.auditHint')}</p>
      </div>

      <StickySaveBar
        dirty={dirty}
        saving={mutation.isPending}
        hint={t('finance.settings.dirty')}
        saveLabel={t('finance.settings.save')}
        onSave={save}
        extraActions={
          <Button
            type="button"
            variant="ghost"
            onClick={() => setDraft(null)}
            disabled={mutation.isPending || !dirty}
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            <span>{t('finance.settings.reset')}</span>
          </Button>
        }
      />
    </form>
  );
}
