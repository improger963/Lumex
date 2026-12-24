import { useTranslation } from 'react-i18next';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { Checkbox } from '../../../components/ui/checkbox';
import { Label } from '../../../components/ui/label';
import { PAYMENT_METHODS } from '../../../lib/constants';
import { cn, getLocalized } from '../../../lib/utils';
import type { Locale, PaymentMethod } from '../../../services/types';
import { useUiStore } from '../../../store/uiStore';
import { SettingsGroup, SettingsSection, type SettingsPanelProps } from './SettingsShared';

/**
 * Phase 05 §8/§10 — payment methods. The settings list is the single authority
 * for what the storefront offers (`PaymentMethodResolver::enabledCodes`), so
 * this tab only ever writes `enabledPaymentMethods`. Availability is shown from
 * the server's own answer (`paymentAvailability`), never guessed here: an
 * online method whose provider is not configured on the server stays marked as
 * not operational instead of looking live.
 */
export function PaymentsPanel({ form, document: doc, saving }: SettingsPanelProps) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const { watch, setValue } = form;
  const current = watch('enabledPaymentMethods') ?? [];
  const availability = doc?.paymentAvailability ?? {};

  const toggle = (id: PaymentMethod, nextChecked: boolean) => {
    const set = new Set<PaymentMethod>(current);
    if (nextChecked) set.add(id);
    else if (set.size > 1) set.delete(id);
    setValue('enabledPaymentMethods', Array.from(set), { shouldDirty: true });
  };

  return (
    <SettingsSection
      disabled={saving}
      id="settings-payments"
      title={t('adminExtra.paymentMethodsTitle')}
      description={t('admin.settings.tabs.paymentsHint')}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {PAYMENT_METHODS.map((pm) => {
          const checked = current.includes(pm.id);
          const status = availability[pm.id];
          const online = status?.online ?? Boolean(pm.isOnline);
          const operational = !online || (status?.configured ?? true);
          return (
            <div
              key={pm.id}
              className={cn(
                'flex items-start gap-3 rounded-control border p-3 transition-colors',
                checked
                  ? 'border-lime-700 bg-lime-50'
                  : 'border-border-subtle bg-surface-muted/50',
              )}
            >
              <Checkbox
                id={`payment-${pm.id}`}
                checked={checked}
                onCheckedChange={(val) => toggle(pm.id, Boolean(val))}
              />
              <div className="min-w-0 flex-1 space-y-1">
                <Label htmlFor={`payment-${pm.id}`} className="cursor-pointer text-small font-medium text-ink">
                  {getLocalized(pm.label, lang)}
                </Label>
                <p className="text-caption text-ink-muted">{getLocalized(pm.description, lang)}</p>
                <p
                  className={cn(
                    'flex items-center gap-1.5 text-caption font-semibold',
                    operational ? 'text-lime-700' : 'text-status-warning',
                  )}
                >
                  {operational ? (
                    <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                  )}
                  {operational
                    ? t('admin.settings.payments.operational')
                    : t('admin.settings.payments.providerNotConfigured')}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      <SettingsGroup title={t('admin.settings.groups.options')}>
        <p className="text-caption text-ink-muted">{t('admin.settings.payments.onlineHint')}</p>
      </SettingsGroup>
    </SettingsSection>
  );
}
