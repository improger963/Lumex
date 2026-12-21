import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Switch } from '../../ui/switch';
import { StatusPill } from '../StatusPill';
import { useSaveProductPromotion } from '../../../hooks/admin/useAdminPromotions';
import { useAdminCreatePromoRule, useAdminUpdatePromoRule } from '../../../features/admin';
import {
  fromYerevanInputValue,
  toYerevanInputValue,
} from '../../../lib/armeniaTime';
import {
  previewFinalPrice,
  previewPromotionRow,
  productBasePrice,
  validatePromotionTerms,
  type PromotionKind,
  type PromotionPreviewRow,
  type PromotionRecord,
} from '../../../lib/promotions';
import { formatAmd, getLocalized } from '../../../lib/utils';
import type {
  AdminProduct,
  Brand,
  Category,
  Locale,
  ProductDiscount,
  PromoRulePayload,
} from '../../../services/types';
import { useUiStore } from '../../../store/uiStore';

type ValueMode = 'percent' | 'fixed' | 'special';
type SaveMode = 'draft' | 'active';

type PromotionEditorProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Existing record to edit; `null` starts a fresh promotion. */
  record: PromotionRecord | null;
  initialProductIds: string[];
  products: AdminProduct[];
  records: PromotionRecord[];
  categories: Category[];
  brands: Brand[];
  recordLabel: (record: PromotionRecord) => string;
  onSaved: () => void;
};

function kindLabelKey(kind: PromotionKind): string {
  return `admin.promotions.kind.${kind}`;
}

export function PromotionEditor({
  open,
  onOpenChange,
  record,
  initialProductIds,
  products,
  records,
  categories,
  brands,
  recordLabel,
  onSaved,
}: PromotionEditorProps) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;

  const [kind, setKind] = useState<PromotionKind>('product');
  const [targetId, setTargetId] = useState('');
  const [nameHy, setNameHy] = useState('');
  const [nameRu, setNameRu] = useState('');
  const [valueMode, setValueMode] = useState<ValueMode>('percent');
  const [valueInput, setValueInput] = useState('10');
  const [specialPrice, setSpecialPrice] = useState('');
  const [startInput, setStartInput] = useState('');
  const [endInput, setEndInput] = useState('');
  const [active, setActive] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [saveMode, setSaveMode] = useState<SaveMode | null>(null);

  const saveProductMutation = useSaveProductPromotion();
  const createRuleMutation = useAdminCreatePromoRule();
  const updateRuleMutation = useAdminUpdatePromoRule();
  const busy =
    saveProductMutation.isPending ||
    createRuleMutation.isPending ||
    updateRuleMutation.isPending;

  // The promotions page re-renders on every query resolution and on its
  // 30-second lifecycle tick, and `record`, `products` and `initialProductIds`
  // are fresh object identities each time. Re-seeding from those would erase
  // whatever the manager has already typed, so the form is initialised only
  // when the dialog opens for a different record.
  const recordKey = record?.id ?? '';
  const initialKey = initialProductIds.join('|');
  const firstProductBase = useMemo(() => {
    if (record) return null;
    const first = initialProductIds
      .map((id) => products.find((product) => product.id === id))
      .find((product) => Boolean(product));
    return first ? productBasePrice(first) : null;
  }, [record, initialProductIds, products]);

  useEffect(() => {
    if (!open) return;
    setErrorKey(null);
    setSaveMode(null);
    setSearch('');
    if (record) {
      setKind(record.kind);
      setTargetId(record.targetId ?? '');
      setNameHy(record.name?.hy ?? '');
      setNameRu(record.name?.ru ?? '');
      setValueMode(record.discount.type === 'percent' ? 'percent' : 'fixed');
      setValueInput(String(record.discount.value));
      setSpecialPrice('');
      setStartInput(toYerevanInputValue(record.discount.startsAt));
      setEndInput(toYerevanInputValue(record.discount.endsAt));
      setActive(record.discount.active && !record.discount.draft);
      setSelectedIds(record.productIds);
      return;
    }
    setKind('product');
    setTargetId('');
    setNameHy('');
    setNameRu('');
    setValueMode('percent');
    setValueInput('10');
    setStartInput('');
    setEndInput('');
    setActive(true);
    setSelectedIds(initialProductIds);
    // `record`/`initialProductIds` are read through the keys above: only a new
    // dialog session should reset the draft.
  }, [open, recordKey, initialKey]);

  // Product data can arrive after the dialog opened; fill the untouched
  // special-price default without touching the fields being edited.
  useEffect(() => {
    if (!open || record || firstProductBase === null) return;
    setSpecialPrice((current) => (current ? current : String(firstProductBase)));
  }, [open, record, firstProductBase]);

  const memberProducts = useMemo(() => {
    if (kind === 'product') {
      const selected = new Set(selectedIds);
      return products.filter((product) => selected.has(product.id));
    }
    if (!targetId) return [];
    return products.filter((product) =>
      kind === 'category'
        ? product.categoryId === targetId
        : product.brandId === targetId,
    );
  }, [kind, products, selectedIds, targetId]);

  const terms = useMemo<Pick<ProductDiscount, 'type' | 'value'> | null>(() => {
    if (valueMode === 'special') {
      const member = memberProducts[0];
      if (!member) return null;
      const base = productBasePrice(member);
      const final = Number(specialPrice);
      if (!Number.isFinite(final) || final <= 0) return null;
      const preview = previewFinalPrice(base, 'fixed', base - final);
      if (!preview.valid) return null;
      return { type: 'fixed', value: base - preview.finalPrice };
    }
    const num = Number(valueInput);
    if (!Number.isFinite(num) || num <= 0) return null;
    return { type: valueMode === 'percent' ? 'percent' : 'fixed', value: num };
  }, [valueMode, memberProducts, specialPrice, valueInput]);

  const previewRows = useMemo<PromotionPreviewRow[]>(
    () =>
      terms
        ? memberProducts.map((product) => previewPromotionRow(product, terms))
        : [],
    [memberProducts, terms],
  );

  const belowCostRows = previewRows.filter((row) => row.belowCost);

  /** Existing promotions that would beat (or tie) the new terms on a product. */
  const competition = useMemo(() => {
    if (!terms) return [];
    const others = records.filter(
      (other) =>
        other.id !== record?.id &&
        (other.lifecycle === 'active' || other.lifecycle === 'scheduled'),
    );
    const hits: { productName: string; otherName: string; price: number }[] = [];
    for (const row of previewRows) {
      if (!row.valid) continue;
      for (const other of others) {
        const otherRow = other.products.find((p) => p.productId === row.productId);
        if (!otherRow || !otherRow.valid) continue;
        const loses =
          otherRow.finalPrice < row.finalPrice ||
          (otherRow.finalPrice === row.finalPrice && kind !== 'product' && other.kind === 'product');
        if (loses) {
          hits.push({
            productName: getLocalized(row.name, lang),
            otherName: recordLabel(other),
            price: otherRow.finalPrice,
          });
          break;
        }
      }
    }
    return hits;
  }, [terms, records, record, previewRows, kind, lang, recordLabel]);

  const filteredProducts = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = query
      ? products.filter((product) => {
          const nameHy = product.name.hy.toLowerCase();
          const nameRu = product.name.ru.toLowerCase();
          return (
            nameHy.includes(query) ||
            nameRu.includes(query) ||
            product.sku.toLowerCase().includes(query)
          );
        })
      : products;
    return list.slice(0, 80);
  }, [products, search]);

  const toggleProduct = (id: string) => {
    setSelectedIds((previous) =>
      previous.includes(id)
        ? previous.filter((value) => value !== id)
        : [...previous, id],
    );
  };

  const handleKindChange = (nextKind: PromotionKind) => {
    if (record) return; // kind/target are fixed when editing an existing record
    setKind(nextKind);
    if (nextKind !== 'product') {
      setValueMode((current) => (current === 'special' ? 'percent' : current));
      const firstCatalog =
        nextKind === 'category' ? categories[0] : brands[0];
      setTargetId(firstCatalog?.id ?? '');
    }
  };

  const validate = (): boolean => {
    if (!memberProducts.length) {
      setErrorKey(
        kind === 'product'
          ? 'admin.promotions.editor.errors.noProducts'
          : 'admin.promotions.editor.errors.noTarget',
      );
      return false;
    }
    // The engine stores a campaign label per locale and refuses an untranslated
    // campaign on create (CONTENT_REQUIRED), so the form requires the same thing
    // instead of letting the save fail with a generic error (BUG-017).
    if (!record && !nameHy.trim()) {
      setErrorKey('admin.promotions.editor.errors.nameRequired');
      return false;
    }
    const startsAt = fromYerevanInputValue(startInput);
    const endsAt = fromYerevanInputValue(endInput);
    if (!terms) {
      setErrorKey('admin.promotions.editor.errors.invalidValue');
      return false;
    }
    for (const product of memberProducts) {
      const code = validatePromotionTerms({
        type: terms.type,
        value: terms.value,
        startsAt,
        endsAt,
        basePrice: productBasePrice(product),
      });
      if (code) {
        const key =
          code === 'invalid_fixed'
            ? 'admin.promotions.editor.errors.invalidFixed'
            : code === 'end_before_start'
              ? 'admin.promotions.editor.errors.endBeforeStart'
              : code === 'invalid_start' || code === 'invalid_end'
                ? 'admin.promotions.editor.errors.invalidDates'
                : 'admin.promotions.editor.errors.invalidValue';
        setErrorKey(key);
        return false;
      }
    }
    return true;
  };

  const buildDiscount = (mode: SaveMode, value: number): ProductDiscount => {
    const name =
      nameHy.trim() || nameRu.trim()
        ? { hy: nameHy.trim(), ru: nameRu.trim() }
        : undefined;
    const startsAt = fromYerevanInputValue(startInput);
    const endsAt = fromYerevanInputValue(endInput);
    const campaignId =
      record?.kind === 'product' ? record.id : `promo-${Date.now()}`;
    return {
      type: terms?.type ?? 'percent',
      value,
      active: mode === 'active' ? active : false,
      ...(startsAt ? { startsAt } : {}),
      ...(endsAt ? { endsAt } : {}),
      ...(name ? { name } : {}),
      ...(kind === 'product' ? { campaignId } : {}),
      ...(mode === 'draft' ? { draft: true } : {}),
      ...(mode === 'draft' ? { archived: false } : {}),
      ...(record?.discount.archived ? { archived: true } : {}),
    };
  };

  const handleSave = async (mode: SaveMode) => {
    setErrorKey(null);
    if (!validate() || !terms) return;
    setSaveMode(mode);
    const startsAt = fromYerevanInputValue(startInput);

    const saveRule = async (discount: ProductDiscount) => {
      const basePayload = {
        targetType: kind === 'category' ? 'category' : 'brand',
        targetId,
        discount,
      } as const;
      if (record && (record.kind === 'category' || record.kind === 'brand')) {
        await updateRuleMutation.mutateAsync({
          id: record.id,
          payload: {
            ...basePayload,
            ...(typeof record.version === 'number'
              ? { expectedVersion: record.version }
              : {}),
          },
        });
      } else {
        await createRuleMutation.mutateAsync(basePayload as PromoRulePayload);
      }
    };

    try {
      const discount = buildDiscount(mode, terms.value);

      if (kind === 'product') {
        // A campaign stores the same terms on every member product. The fixed
        // amount is identical, so every product is validated against its base.
        const saved = await saveProductMutation.mutateAsync({
          productIds: memberProducts.map((product) => product.id),
          discount,
          ...(record?.kind === 'product'
            ? {
                campaign: {
                  id: record.id,
                  ...(typeof record.version === 'number' ? { version: record.version } : {}),
                },
              }
            : {}),
        });

        // Worded from what the engine reports back, not from what was typed: the
        // server decides whether the window already opened (§17), and the count is
        // the campaign's own target list after the write.
        toast.success(
          saved.status === 'draft'
            ? t('admin.promotions.toast.draftSaved')
            : saved.effectiveStatus === 'scheduled'
              ? t('admin.promotions.toast.scheduled')
              : t('admin.promotions.toast.savedCount', { count: saved.productIds.length }),
        );
      } else {
        await saveRule(discount);
        toast.success(
          mode === 'draft'
            ? t('admin.promotions.toast.draftSaved')
            : startsAt && new Date(startsAt).getTime() > Date.now()
              ? t('admin.promotions.toast.scheduled')
              : t('admin.promotions.toast.saved'),
        );
      }

      onOpenChange(false);
      onSaved();
    } catch (error) {
      const code = (error as { code?: string }).code;
      setErrorKey(
        code === 'INVALID_DISCOUNT_DATES'
          ? 'admin.promotions.editor.errors.endBeforeStart'
          : code === 'INVALID_DISCOUNT'
            ? 'admin.promotions.editor.errors.invalidValue'
            : 'admin.promotions.toast.error',
      );
    } finally {
      setSaveMode(null);
    }
  };

  const targetName = (() => {
    if (kind === 'category') {
      const category = categories.find((item) => item.id === targetId);
      return category ? getLocalized(category.name, lang) : '';
    }
    if (kind === 'brand') {
      return brands.find((item) => item.id === targetId)?.name ?? '';
    }
    return '';
  })();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent
        fullScreenMobile
        width="2xl"
        showCloseButton={!busy}
        className="lumex-admin-surface"
      >
        <DialogHeader>
          <DialogTitle>
            {record
              ? t('admin.promotions.editor.editTitle')
              : t('admin.promotions.editor.createTitle')}
          </DialogTitle>
          <DialogDescription>
            {record
              ? recordLabel(record)
              : t('admin.promotions.editor.description')}
          </DialogDescription>
        </DialogHeader>

        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSave('active');
          }}
        >
          <DialogBody className="gap-5 pt-0">
          {/* Name */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="promotion-name-hy">
                {t('admin.promotions.editor.nameHy')}
              </Label>
              <Input
                id="promotion-name-hy"
                lang="hy"
                value={nameHy}
                onChange={(event) => setNameHy(event.target.value)}
                placeholder={t('admin.promotions.editor.namePlaceholderHy')}
                disabled={busy}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="promotion-name-ru">
                {t('admin.promotions.editor.nameRu')}
              </Label>
              <Input
                id="promotion-name-ru"
                lang="ru"
                value={nameRu}
                onChange={(event) => setNameRu(event.target.value)}
                placeholder={t('admin.promotions.editor.namePlaceholderRu')}
                disabled={busy}
              />
            </div>
          </div>

          {/* Scope */}
          <div className="space-y-2">
            <Label>{t('admin.promotions.editor.kindLabel')}</Label>
            <div className="grid grid-cols-3 gap-2">
              {(['product', 'category', 'brand'] as const).map((option) => (
                <Button
                  key={option}
                  type="button"
                  variant={kind === option ? 'default' : 'secondary'}
                  size="sm"
                  className="min-h-11"
                  aria-pressed={kind === option}
                  disabled={Boolean(record) || busy}
                  onClick={() => handleKindChange(option)}
                >
                  {t(kindLabelKey(option))}
                </Button>
              ))}
            </div>
          </div>

          {kind !== 'product' ? (
            <div className="space-y-2">
              <Label htmlFor="promotion-target">
                {t('admin.promotions.editor.targetLabel')}
              </Label>
              <select
                id="promotion-target"
                value={targetId}
                disabled={Boolean(record) || busy}
                onChange={(event) => setTargetId(event.target.value)}
                className="h-11 w-full rounded-control border border-border-subtle bg-surface px-3 text-base text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20 sm:h-10 sm:text-small"
              >
                {kind === 'category'
                  ? categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {getLocalized(category.name, lang)}
                      </option>
                    ))
                  : brands.map((brand) => (
                      <option key={brand.id} value={brand.id}>
                        {brand.name}
                      </option>
                    ))}
              </select>
              {targetName && (
                <p className="text-caption text-ink-muted">
                  {t('admin.promotions.editor.scopeHint', {
                    name: targetName,
                    count: memberProducts.length,
                  })}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label>{t('admin.promotions.editor.productsLabel')}</Label>
                {selectedIds.length > 0 && (
                  <StatusPill tone="info">
                    {t('admin.promotions.editor.selectedCount', {
                      count: selectedIds.length,
                    })}
                  </StatusPill>
                )}
              </div>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted"
                  aria-hidden="true"
                />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={t('admin.promotions.editor.searchProducts')}
                  className="pl-9"
                  disabled={busy}
                  aria-label={t('admin.promotions.editor.searchProducts')}
                />
              </div>
              <div className="max-h-56 overflow-y-auto overscroll-contain rounded-control border border-border-subtle">
                {filteredProducts.map((product) => {
                  const checked = selectedIds.includes(product.id);
                  return (
                    <label
                      key={product.id}
                      className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-border-subtle px-3 py-2 last:border-b-0 hover:bg-surface-muted/60"
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={() => toggleProduct(product.id)}
                        disabled={busy}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-small font-medium text-ink">
                          {getLocalized(product.name, lang)}
                        </span>
                        <span className="block font-mono text-caption text-ink-muted">
                          {product.sku} · {formatAmd(productBasePrice(product))}
                        </span>
                      </span>
                    </label>
                  );
                })}
                {filteredProducts.length === 0 && (
                  <p className="p-4 text-center text-small text-ink-muted">
                    {t('admin.promotions.editor.noResults')}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Terms */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="promotion-type">
                {t('admin.promotions.editor.typeLabel')}
              </Label>
              <select
                id="promotion-type"
                value={valueMode}
                disabled={busy}
                onChange={(event) => setValueMode(event.target.value as ValueMode)}
                className="h-11 w-full rounded-control border border-border-subtle bg-surface px-3 text-base text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20 sm:h-10 sm:text-small"
              >
                <option value="percent">
                  {t('admin.promotions.editor.type.percent')}
                </option>
                <option value="fixed">
                  {t('admin.promotions.editor.type.fixed')}
                </option>
                {kind === 'product' && !record && (
                  <option value="special">
                    {t('admin.promotions.editor.type.special')}
                  </option>
                )}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="promotion-value">
                {valueMode === 'percent'
                  ? t('admin.promotions.editor.valuePercentLabel')
                  : valueMode === 'fixed'
                    ? t('admin.promotions.editor.valueFixedLabel')
                    : t('admin.promotions.editor.valueFinalLabel')}
              </Label>
              {valueMode === 'special' ? (
                <Input
                  id="promotion-value"
                  type="number"
                  min={10}
                  step={10}
                  value={specialPrice}
                  onChange={(event) => setSpecialPrice(event.target.value)}
                  disabled={busy}
                  className="font-sans tabular-nums"
                />
              ) : (
                <Input
                  id="promotion-value"
                  type="number"
                  min={1}
                  max={valueMode === 'percent' ? 100 : undefined}
                  value={valueInput}
                  onChange={(event) => setValueInput(event.target.value)}
                  disabled={busy}
                  className="font-sans tabular-nums"
                />
              )}
              {valueMode === 'special' && (
                <p className="text-caption text-ink-muted">
                  {t('admin.promotions.editor.singleProductHint')}
                </p>
              )}
            </div>
          </div>

          {/* Advanced scheduling */}
          <details className="rounded-control border border-border-subtle bg-surface-muted/40 p-3">
            <summary className="cursor-pointer text-small font-semibold text-ink">
              {t('admin.promotions.editor.advanced')}
            </summary>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="promotion-start">
                  {t('admin.promotions.editor.startLabel')}
                </Label>
                <Input
                  id="promotion-start"
                  type="datetime-local"
                  value={startInput}
                  onChange={(event) => setStartInput(event.target.value)}
                  disabled={busy}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="promotion-end">
                  {t('admin.promotions.editor.endLabel')}
                </Label>
                <Input
                  id="promotion-end"
                  type="datetime-local"
                  value={endInput}
                  onChange={(event) => setEndInput(event.target.value)}
                  disabled={busy}
                />
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between rounded-control border border-border-subtle bg-surface p-3">
              <Label htmlFor="promotion-active" className="cursor-pointer">
                {t('admin.promotions.editor.activeLabel')}
              </Label>
              <Switch
                id="promotion-active"
                checked={active}
                onCheckedChange={(checked) => setActive(Boolean(checked))}
                disabled={busy}
              />
            </div>
          </details>

          {/* Live preview */}
          <div className="space-y-2">
            <Label>{t('admin.promotions.editor.previewTitle')}</Label>
            {previewRows.length > 0 ? (
              <div className="max-h-64 overflow-auto overscroll-contain rounded-control border border-border-subtle">
                <table className="w-full min-w-[540px] border-collapse text-small">
                  <thead className="bg-surface-muted text-caption text-ink-muted">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">
                        {t('admin.promotions.editor.previewProduct')}
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        {t('admin.promotions.editor.previewRegular')}
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        {t('admin.promotions.editor.previewFinal')}
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        {t('admin.promotions.editor.previewPercent')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {previewRows.map((row) => (
                      <tr key={row.productId}>
                        <td className="px-3 py-2">
                          <span className="block truncate font-medium text-ink">
                            {getLocalized(row.name, lang)}
                          </span>
                          <span className="font-mono text-caption text-ink-muted">
                            {row.sku}
                          </span>
                          {row.belowCost && (
                            <span className="mt-1 inline-flex items-center gap-1 text-caption font-semibold text-lumex-error-text">
                              <AlertTriangle className="size-3.5" aria-hidden="true" />
                              {t('admin.promotions.editor.belowCost', {
                                cost: formatAmd(
                                  memberProducts.find((p) => p.id === row.productId)?.cost ?? 0,
                                ),
                              })}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                          {formatAmd(row.basePrice)}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums text-ink">
                          {formatAmd(row.finalPrice)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {row.valid ? `-${row.discountPercent}%` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="rounded-control border border-dashed border-border-subtle p-4 text-center text-small text-ink-muted">
                {t('admin.promotions.editor.previewEmpty')}
              </p>
            )}
            {previewRows.some((row) => row.marginPercent !== undefined) && (
              <p className="text-caption text-ink-muted">
                {t('admin.promotions.editor.marginHint')}
              </p>
            )}
            {belowCostRows.length > 0 && (
              <p className="flex items-start gap-2 rounded-control bg-status-danger-soft p-3 text-small text-lumex-error-text">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>
                  {t('admin.promotions.editor.belowCostWarning', {
                    count: belowCostRows.length,
                  })}
                </span>
              </p>
            )}
          </div>

          {/* Conflicts with existing promotions */}
          {competition.length > 0 && (
            <div className="space-y-2 rounded-control border border-status-warning/30 bg-status-warning-soft p-3">
              <p className="flex items-center gap-2 text-small font-semibold text-lumex-warning-text">
                <AlertTriangle className="size-4" aria-hidden="true" />
                {t('admin.promotions.editor.conflictTitle', {
                  count: competition.length,
                })}
              </p>
              <ul className="space-y-1 text-caption text-ink-muted">
                {competition.slice(0, 4).map((hit, index) => (
                  <li key={`${hit.productName}-${index}`}>
                    {t('admin.promotions.editor.conflictLine', {
                      product: hit.productName,
                      promotion: hit.otherName,
                      price: formatAmd(hit.price),
                    })}
                  </li>
                ))}
              </ul>
              <p className="text-caption text-ink-muted">
                {t('admin.promotions.editor.conflictNote')}
              </p>
            </div>
          )}

          {errorKey && (
            <p role="alert" className="text-small font-medium text-lumex-error-text">
              {t(errorKey)}
            </p>
          )}

          </DialogBody>

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
              disabled={busy}
            >
              {t('admin.common.cancel')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => void handleSave('draft')}
              disabled={busy}
              loading={saveMode === 'draft'}
            >
              {t('admin.promotions.editor.saveDraft')}
            </Button>
            <Button
              type="submit"
              disabled={busy}
              loading={saveMode === 'active'}
            >
              {kind === 'product'
                ? t('admin.promotions.editor.saveProduct')
                : t('admin.promotions.editor.saveRule')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
