import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ExternalLink, Eye, Plus } from 'lucide-react';
import {
  AddRowButton,
  DateTimeField,
  ItemShell,
  LocalizedField,
  NumberField,
  Section,
  SelectField,
  ToggleField,
} from './contentFields';
import { MediaPickerField } from './MediaPickerField';
import { ProductPickerField } from './ProductPickerField';
import { DailyOfferCard } from '../../home/DailyOfferCard';
import { StatusPill } from '../StatusPill';
import { Button } from '../../ui/button';
import { useDailyOfferProduct } from '../../../hooks/useProducts';
import { validateWindow } from '../../../lib/armeniaTime';
import { cn, getLocalized } from '../../../lib/utils';
import type {
  DailyOfferContent,
  DailyOfferEntry,
  DailyOfferMode,
  Locale,
  LocalizedString,
} from '../../../services/types';
import { useUiStore } from '../../../store/uiStore';

/**
 * Daily offer editor (Workstream 08A).
 *
 * The administrator chooses the product explicitly (`manual`), keeps the
 * automatic best-discount behaviour (`auto`) or removes the section entirely
 * (`hidden`). Additional future offers live in `scheduled`; while their window
 * is open they replace the base offer, and overlapping entries resolve
 * deterministically (priority → later start → list order).
 *
 * No price is stored here: the preview and the storefront both read the product
 * through the regular pricing engine, so a visual price can never drift from the
 * cart.
 */

const L = (): LocalizedString => ({ hy: '', ru: '' });

function uid(prefix: string): string {
  const rnd =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rnd}`;
}

function newEntry(priority: number): DailyOfferEntry {
  return {
    id: uid('offer'),
    enabled: true,
    showCountdown: true,
    priority,
  };
}

export function DailyOfferEditor({
  value,
  onChange,
}: {
  value: DailyOfferContent;
  onChange: (next: DailyOfferContent) => void;
}) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const [previewId, setPreviewId] = useState('base');
  const [previewMobile, setPreviewMobile] = useState(false);

  const set = (patch: Partial<DailyOfferContent>) => onChange({ ...value, ...patch });
  const scheduled = value.scheduled ?? [];
  const setScheduled = (next: DailyOfferEntry[]) => set({ scheduled: next });
  const updateEntry = (index: number, patch: Partial<DailyOfferEntry>) =>
    setScheduled(
      scheduled.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)),
    );

  const modeOptions: { value: DailyOfferMode; label: string }[] = [
    { value: 'manual', label: t('admin.cms.offer.modeManual') },
    { value: 'auto', label: t('admin.cms.offer.modeAuto') },
    { value: 'hidden', label: t('admin.cms.offer.modeHidden') },
  ];

  const previewEntry = scheduled.find((entry) => entry.id === previewId);
  const previewOffer: DailyOfferContent = previewEntry
    ? {
        ...value,
        mode: value.mode === 'hidden' ? 'hidden' : previewEntry.productId ? 'manual' : value.mode,
        productId: previewEntry.productId ?? value.productId,
        imageMediaId: previewEntry.imageMediaId ?? value.imageMediaId,
        imageUrl: previewEntry.imageUrl ?? value.imageUrl,
        label: previewEntry.label ?? value.label,
        heading: previewEntry.heading ?? value.heading,
        note: previewEntry.note ?? value.note,
        ctaLabel: previewEntry.ctaLabel ?? value.ctaLabel,
        showCountdown: previewEntry.showCountdown,
        startsAt: previewEntry.startsAt,
        endsAt: previewEntry.endsAt,
      }
    : value;

  const { product: previewProduct, loading: previewLoading, displayOffer } = useDailyOfferProduct(previewOffer);
  const baseWindowError = validateWindow(value.startsAt, value.endsAt);

  // The card price is resolved by the pricing engine; the editor only links to
  // the central promotion screens instead of setting a price of its own.
  const promotionPricing = previewProduct?.pricing;
  const promotionActive = promotionPricing?.status === 'active';
  const promotionPercent = promotionActive && promotionPricing
    ? Math.round(promotionPricing.discountPercent)
    : 0;
  const countdownHasDeadline = Boolean(
    (promotionActive && promotionPricing?.endsAt) || previewOffer.endsAt,
  );
  const countdownWarning = previewOffer.showCountdown && !countdownHasDeadline;

  return (
    <div className="space-y-5">
      <Section
        title={t('admin.cms.offer.visibility')}
        description={t('admin.cms.offer.visibilityHint')}
      >
        <ToggleField
          id="offer-enabled"
          label={t('admin.cms.field.enabled')}
          checked={value.enabled}
          onChange={(enabled) => set({ enabled })}
        />
        <SelectField
          id="offer-mode"
          label={t('admin.cms.offer.mode')}
          value={value.mode}
          options={modeOptions}
          onChange={(next) => set({ mode: next as DailyOfferMode })}
          hint={t('admin.cms.offer.modeHint')}
        />
        {value.mode === 'manual' && (
          <ProductPickerField
            id="offer-product"
            label={t('admin.cms.offer.product')}
            value={value.productId}
            onChange={(productId) => set({ productId })}
            hint={t('admin.cms.offer.productHint')}
          />
        )}
        {value.mode !== 'hidden' && <ProductPickerField
          id="offer-fallback-product"
          label={t('admin.cms.offer.fallbackProduct')}
          value={value.fallbackProductId}
          onChange={(fallbackProductId) => set({ fallbackProductId })}
          hint={t('admin.cms.offer.fallbackHint')}
        />}
      </Section>

      <Section
        title={t('admin.cms.offer.promotionTitle')}
        description={t('admin.cms.offer.promotionHint')}
      >
        {previewProduct ? (
          <div className="space-y-3 rounded-control border border-border-subtle bg-surface p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 truncate text-small font-medium text-ink">
                {getLocalized(previewProduct.name, lang)}
              </p>
              <StatusPill tone={promotionActive ? 'lime' : 'neutral'}>
                {promotionActive
                  ? t('admin.cms.offer.promotionActive', { percent: promotionPercent })
                  : t('admin.cms.offer.promotionNone')}
              </StatusPill>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                nativeButton={false}
                render={
                  <Link to={`/admin/marketing?view=promotions&product=${encodeURIComponent(previewProduct.id)}`} />
                }
              >
                <ExternalLink aria-hidden="true" />
                {t('admin.cms.offer.promotionOpen')}
              </Button>
              <Button
                type="button"
                size="sm"
                nativeButton={false}
                render={
                  <Link
                    to={`/admin/marketing?view=promotions&product=${encodeURIComponent(previewProduct.id)}&new=1`}
                  />
                }
              >
                <Plus aria-hidden="true" />
                {t('admin.cms.offer.promotionCreate')}
              </Button>
            </div>
            {countdownWarning && (
              <p className="flex items-start gap-2 text-caption text-lumex-warning-text">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span>{t('admin.cms.offer.countdownNoDate')}</span>
              </p>
            )}
          </div>
        ) : (
          <p className="text-caption text-ink-muted">
            {t('admin.cms.offer.promotionPick')}
          </p>
        )}
      </Section>

      <Section title={t('admin.cms.offer.copy')} description={t('admin.cms.offer.copyHint')}>
        <MediaPickerField
          id="offer-image"
          label={t('admin.cms.offer.artwork')}
          value={value.imageMediaId}
          fallbackUrl={value.imageUrl}
          hint={t('admin.cms.offer.artworkHint')}
          onChange={(imageMediaId) => set({ imageMediaId })}
        />
        <LocalizedField
          idPrefix="offer-label"
          label={t('admin.cms.field.label')}
          value={value.label ?? L()}
          onChange={(label) => set({ label })}
        />
        <LocalizedField
          idPrefix="offer-heading"
          label={t('admin.cms.field.headline')}
          value={value.heading ?? L()}
          onChange={(heading) => set({ heading })}
        />
        <LocalizedField
          idPrefix="offer-note"
          label={t('admin.cms.field.note')}
          value={value.note ?? L()}
          onChange={(note) => set({ note })}
          multiline
          rows={2}
        />
        <LocalizedField
          idPrefix="offer-cta"
          label={t('admin.cms.field.buttonLabel')}
          value={value.ctaLabel ?? L()}
          onChange={(ctaLabel) => set({ ctaLabel })}
        />
        <ToggleField
          id="offer-countdown"
          label={t('admin.cms.offer.countdown')}
          checked={value.showCountdown}
          onChange={(showCountdown) => set({ showCountdown })}
          hint={t('admin.cms.offer.countdownHint')}
        />
      </Section>

      <Section title={t('admin.cms.offer.schedule')} description={t('admin.cms.offer.scheduleHint')}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <DateTimeField
            id="offer-start"
            label={t('admin.cms.field.startsAt')}
            value={value.startsAt}
            onChange={(startsAt) => set({ startsAt })}
          />
          <DateTimeField
            id="offer-end"
            label={t('admin.cms.field.endsAt')}
            value={value.endsAt}
            onChange={(endsAt) => set({ endsAt })}
            error={baseWindowError ? t('admin.cms.offer.errorWindow') : undefined}
          />
        </div>
        {(value.startsAt || value.endsAt) && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-11"
            onClick={() => set({ startsAt: undefined, endsAt: undefined })}
          >
            {t('admin.cms.offer.clearSchedule')}
          </Button>
        )}
      </Section>

      <Section
        title={t('admin.cms.offer.scheduled')}
        description={t('admin.cms.offer.scheduledHint')}
        actions={
          <AddRowButton
            label={t('admin.cms.offer.addScheduled')}
            onClick={() => setScheduled([...scheduled, newEntry(scheduled.length)])}
          />
        }
      >
        {scheduled.length === 0 ? (
          <p className="text-caption text-ink-muted">{t('admin.cms.offer.empty')}</p>
        ) : (
          scheduled.map((entry, index) => {
            const windowError = validateWindow(entry.startsAt, entry.endsAt);
            const problems: string[] = [];
            if (!entry.productId) problems.push(t('admin.cms.offer.errorProduct'));
            if (windowError) problems.push(t('admin.cms.offer.errorWindow'));
            return (
              <ItemShell
                key={entry.id}
                index={index}
                count={scheduled.length}
                title={`${t('admin.cms.offer.entry')} ${index + 1}`}
                onMove={(from, to) => {
                  const next = [...scheduled];
                  const [moved] = next.splice(from, 1);
                  next.splice(to, 0, moved);
                  setScheduled(next);
                }}
                onRemove={(i) => setScheduled(scheduled.filter((_, idx) => idx !== i))}
                onDuplicate={() => {
                  const next = [...scheduled];
                  next.splice(index + 1, 0, {
                    ...entry,
                    id: uid('offer'),
                    label: entry.label ? { ...entry.label } : undefined,
                    heading: entry.heading ? { ...entry.heading } : undefined,
                    note: entry.note ? { ...entry.note } : undefined,
                    ctaLabel: entry.ctaLabel ? { ...entry.ctaLabel } : undefined,
                  });
                  setScheduled(next);
                }}
                confirmRemove
              >
                {problems.length > 0 && (
                  <ul className="space-y-1 rounded-control bg-status-danger-soft/60 p-2.5">
                    {problems.map((problem) => (
                      <li
                        key={problem}
                        className="flex items-start gap-2 text-caption text-lumex-error-text"
                      >
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        <span>{problem}</span>
                      </li>
                    ))}
                  </ul>
                )}

                <ToggleField
                  id={`offer-entry-en-${entry.id}`}
                  label={t('admin.cms.field.enabled')}
                  checked={entry.enabled}
                  onChange={(enabled) => updateEntry(index, { enabled })}
                />
                <ProductPickerField
                  id={`offer-entry-product-${entry.id}`}
                  label={t('admin.cms.offer.product')}
                  value={entry.productId}
                  onChange={(productId) => updateEntry(index, { productId })}
                  hint={t('admin.cms.offer.productHint')}
                />
                <MediaPickerField
                  id={`offer-entry-image-${entry.id}`}
                  label={t('admin.cms.offer.artwork')}
                  value={entry.imageMediaId}
                  fallbackUrl={entry.imageUrl}
                  hint={t('admin.cms.offer.artworkHint')}
                  onChange={(imageMediaId) => updateEntry(index, { imageMediaId })}
                />
                <LocalizedField
                  idPrefix={`offer-entry-label-${entry.id}`}
                  label={t('admin.cms.field.label')}
                  value={entry.label ?? L()}
                  onChange={(label) => updateEntry(index, { label })}
                />
                <LocalizedField
                  idPrefix={`offer-entry-heading-${entry.id}`}
                  label={t('admin.cms.field.headline')}
                  value={entry.heading ?? L()}
                  onChange={(heading) => updateEntry(index, { heading })}
                />
                <LocalizedField
                  idPrefix={`offer-entry-note-${entry.id}`}
                  label={t('admin.cms.field.note')}
                  value={entry.note ?? L()}
                  onChange={(note) => updateEntry(index, { note })}
                  multiline
                  rows={2}
                />
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <NumberField
                    id={`offer-entry-priority-${entry.id}`}
                    label={t('admin.cms.offer.priority')}
                    value={entry.priority}
                    min={0}
                    max={99}
                    onChange={(priority) => updateEntry(index, { priority })}
                    hint={t('admin.cms.offer.priorityHint')}
                  />
                  <ToggleField
                    id={`offer-entry-countdown-${entry.id}`}
                    label={t('admin.cms.offer.countdown')}
                    checked={entry.showCountdown}
                    onChange={(showCountdown) => updateEntry(index, { showCountdown })}
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <DateTimeField
                    id={`offer-entry-start-${entry.id}`}
                    label={t('admin.cms.field.startsAt')}
                    value={entry.startsAt}
                    onChange={(startsAt) => updateEntry(index, { startsAt })}
                  />
                  <DateTimeField
                    id={`offer-entry-end-${entry.id}`}
                    label={t('admin.cms.field.endsAt')}
                    value={entry.endsAt}
                    onChange={(endsAt) => updateEntry(index, { endsAt })}
                    error={windowError ? t('admin.cms.offer.errorWindow') : undefined}
                  />
                </div>
              </ItemShell>
            );
          })
        )}
      </Section>

      <Section title={t('admin.cms.offer.preview')} description={t('admin.cms.offer.previewHint')}>
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant={previewMobile ? 'outline' : 'default'} aria-pressed={!previewMobile} onClick={() => setPreviewMobile(false)}>{t('admin.cms.hero.previewDesktop')}</Button>
            <Button type="button" variant={previewMobile ? 'default' : 'outline'} aria-pressed={previewMobile} onClick={() => setPreviewMobile(true)}>{t('admin.cms.hero.previewMobile')}</Button>
          </div>
          <SelectField
            id="offer-preview-target"
            label={t('admin.cms.offer.previewTarget')}
            value={previewId}
            options={[
              { value: 'base', label: t('admin.cms.offer.previewBase') },
              ...scheduled.map((entry, index) => ({
                value: entry.id,
                label: `${t('admin.cms.offer.entry')} ${index + 1}`,
              })),
            ]}
            onChange={setPreviewId}
          />
          {!previewOffer.enabled || previewOffer.mode === 'hidden' ? (
            <p className="flex items-center gap-2 rounded-control border border-dashed border-border-strong p-4 text-small text-ink-muted">
              <Eye className="size-4 shrink-0" aria-hidden="true" />
              {t('admin.cms.offer.previewHidden')}
            </p>
          ) : (
            <div className={cn('w-full rounded-hero bg-surface-muted p-3', previewMobile ? 'max-w-[390px]' : 'max-w-[344px]')}>
              <DailyOfferCard
                offer={displayOffer ?? previewOffer}
                product={previewProduct}
                loading={previewLoading}
              />
            </div>
          )}
        </div>
      </Section>
    </div>
  );
}
