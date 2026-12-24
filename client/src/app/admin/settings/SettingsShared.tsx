import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Building2,
  CreditCard,
  History,
  MessagesSquare,
  Send,
  Store,
  Tags,
  Truck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { UseFormReturn } from 'react-hook-form';
import { Card } from '../../../components/ui/card';
import { Label } from '../../../components/ui/label';
import type { Capability } from '../../../lib/permissions';
import type { SettingsFormValues } from '../../../lib/validation';
import type { StoreSettings } from '../../../services/types';

/**
 * Phase 05 §8 — the settings workspace is one tabbed screen. Every tab owns a
 * disjoint set of document keys (SETTINGS_TAB_FIELDS), so a save from one tab
 * can never overwrite another tab's data: the server merges the partial
 * payload into the document (`StoreSettingsService::updateStore`).
 */
export const SETTINGS_TABS = [
  'store',
  'delivery',
  'payments',
  'commercial',
  'communication',
  'integrations',
  'staff',
  'history',
] as const;

export type SettingsTab = (typeof SETTINGS_TABS)[number];

export const SETTINGS_TAB_CAPABILITIES: Record<SettingsTab, Capability> = {
  store: 'settings',
  delivery: 'settings',
  payments: 'settings',
  commercial: 'settings',
  communication: 'settings',
  integrations: 'settings',
  staff: 'users',
  history: 'audit',
};

/** Document keys a tab is allowed to write. Empty = the tab saves elsewhere. */
export const SETTINGS_TAB_FIELDS: Record<SettingsTab, readonly (keyof SettingsFormValues)[]> = {
  store: ['contactPhone', 'contactEmail', 'address', 'socialLinks'],
  delivery: ['regions', 'pickupEnabled', 'delivery'],
  payments: ['enabledPaymentMethods'],
  commercial: [
    'vatRate',
    'defaultLowStockThreshold',
    'wholesaleDiscountPercent',
    'vipDiscountPercent',
    'wholesaleMinOrderValue',
    'volumeTiers',
  ],
  communication: ['communication'],
  integrations: [],
  staff: [],
  history: [],
};

export const SETTINGS_TAB_ICONS: Record<SettingsTab, LucideIcon> = {
  store: Store,
  delivery: Truck,
  payments: CreditCard,
  commercial: Tags,
  communication: MessagesSquare,
  integrations: Send,
  staff: Users,
  history: History,
};

/** Tab headings reuse the existing section labels; only the icons are new. */
export const SETTINGS_TAB_LABEL_KEYS: Record<SettingsTab, string> = {
  store: 'admin.settings.sections.storeInfo',
  delivery: 'delivery.admin.settingsTitle',
  payments: 'adminExtra.paymentMethodsTitle',
  commercial: 'admin.settings.pricing.title',
  communication: 'comm.settings.title',
  integrations: 'admin.settings.telegramLink',
  staff: 'admin.sidebar.users',
  history: 'adminExtra.navAudit',
};

export type SettingsPanelProps = {
  form: UseFormReturn<SettingsFormValues>;
  /** The loaded document, for read-only projections (never a second editor). */
  document?: StoreSettings;
  saving: boolean;
};

export const WEEKDAY_ORDER: Array<{ day: number; key: string }> = [
  { day: 1, key: 'mon' },
  { day: 2, key: 'tue' },
  { day: 3, key: 'wed' },
  { day: 4, key: 'thu' },
  { day: 5, key: 'fri' },
  { day: 6, key: 'sat' },
  { day: 0, key: 'sun' },
];

type SettingsSectionProps = {
  id: string;
  title: string;
  description?: string;
  actions?: ReactNode;
  disabled?: boolean;
  children: ReactNode;
};

/**
 * Top-level settings block: an H2 landmark section with an optional one-line
 * description and a slot for section-level actions.
 */
export function SettingsSection({
  id,
  title,
  description,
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
export function SettingsGroup({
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

export function RangeField({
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

/** Numeric input helper: an empty or NaN field is "unset", never 0. */
export const numberOrUndefined = (v: unknown) =>
  v === '' || v === null || Number.isNaN(Number(v)) ? undefined : Number(v);
