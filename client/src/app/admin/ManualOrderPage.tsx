import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Plus, Trash2, ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { AnimatePresence, motion } from 'motion/react';
import { AdminPage } from '../../components/admin/AdminPage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { OperationRecovery, RetailFormGuard, retailSelectClass } from '../../components/admin/RetailFormGuard';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { PresenceFade } from '../../components/common/MotionPrimitives';
import { enterExitFade, useLumexVariants } from '../../lib/motion';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useAdminCustomers, useAdminProducts, useStoreSettings } from '../../features/admin';
import { useAdminCreateManualOrder, useAdminQuoteOrder } from '../../hooks/admin/useAdminOrders';
import { useRetailOperation } from '../../hooks/admin/useRetailOperation';
import { formatAmd, getLocalized } from '../../lib/utils';
import { REGIONS, SHIPPING_METHODS } from '../../lib/constants';
import { visiblePaymentMethodsFor } from '../../lib/paymentVisibility';
import { api } from '../../services/apiClient';
import { ApiError, type Locale, type OrderSource, type PaymentMethod, type ShippingMethod } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

type Line = {
  productId: string;
  variantId?: string;
  qty: number;
  label: string;
};

const cityDefault = REGIONS[0]?.name.hy ?? '';

const SOURCES: OrderSource[] = [
  'website', 'telephone', 'whatsapp', 'viber', 'telegram', 'instagram', 'facebook', 'in_store', 'other',
];

/**
 * Staff manual-order workspace. Uses the same quote pipeline as checkout so a
 * quote and the eventual commit always agree, and never inherits the operator's
 * own userId/visitorId as customer identity. Contacts here are CRM records;
 * linking an existing registered account is a separate customer-workspace
 * action, not implied by typing a phone.
 */
export function ManualOrderPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const navigate = useNavigate();

  const [source, setSource] = useState<OrderSource>('telephone');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [region, setRegion] = useState('yerevan');
  const [city, setCity] = useState(cityDefault);
  const [address, setAddress] = useState('');
  const [method, setMethod] = useState<ShippingMethod>('yerevan_courier');
  const [payment, setPayment] = useState<PaymentMethod>('cash_on_delivery');
  const [couponCode, setCouponCode] = useState('');
  const [internalNote, setInternalNote] = useState('');

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [productId, setProductId] = useState('');
  const [variantId, setVariantId] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quote, setQuote] = useState<{ session: string; fingerprint: string; total: number; discount: number; shippingCost: number; subtotal: number; promisedMinDate?: string; promisedMaxDate?: string } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // §2 — pick an existing account instead of typing an id. The directory also
  // holds guest contacts without a users row; those cannot back `customerId`
  // (the server casts it to an int), so only linked rows are selectable.
  const [customerSearch, setCustomerSearch] = useState('');
  const [debouncedCustomerSearch, setDebouncedCustomerSearch] = useState('');

  const products = useAdminProducts({ q: search || undefined, page, pageSize: 25 });
  const customers = useAdminCustomers({
    q: debouncedCustomerSearch || undefined,
    pageSize: 25,
  });
  const settingsQuery = useStoreSettings();
  // §3 — only channels the store really supports; unimplemented providers stay
  // out of the list, exactly as in customer checkout.
  const paymentOptions = useMemo(
    () => visiblePaymentMethodsFor(settingsQuery.data?.enabledPaymentMethods),
    [settingsQuery.data?.enabledPaymentMethods],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedCustomerSearch(customerSearch.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [customerSearch]);

  useEffect(() => {
    if (paymentOptions.length > 0 && !paymentOptions.some((m) => m.id === payment)) {
      setPayment(paymentOptions[0].id);
    }
  }, [paymentOptions, payment]);

  const pickCustomer = (value: string) => {
    setCustomerId(value);
    setDirty(true);
    if (!value) return;
    const row = (customers.data?.items ?? []).find((entry) => entry.userId === value);
    if (row) {
      // Prefill the contact block from the real directory row; the server still
      // re-resolves the identity, nothing is trusted from here.
      setCustomerName(row.name);
      setCustomerPhone(row.phone);
      setCustomerEmail(row.email ?? '');
      setQuote(null);
    }
  };

  const quoteMutation = useAdminQuoteOrder();
  const createMutation = useAdminCreateManualOrder();
  const operation = useRetailOperation('manual-order', ['orderChanged', 'stockChanged']);
  const lineVariants = useLumexVariants(enterExitFade);

  const product = products.data?.items.find((entry) => entry.id === productId);
  const variants = product?.variants?.filter((v) => typeof v.stock === 'number') ?? [];

  const quoteInput = useMemo(() => ({
    items: lines.map((l) => ({ productId: l.productId, variantId: l.variantId, qty: l.qty })),
    customer: { name: customerName, phone: customerPhone, email: customerEmail || undefined },
    customerId: customerId || undefined,
    source,
    shipping: { region, city, address, method },
    payment,
    couponCode: couponCode || undefined,
    internalNote: internalNote || undefined,
  }), [lines, customerName, customerPhone, customerEmail, customerId, source, region, city, address, method, payment, couponCode, internalNote]);

  const refreshQuote = async () => {
    if (!lines.length || customerName.trim().length < 2 || customerPhone.trim().length < 6) {
      setError(t('retail.manualOrderIncomplete'));
      return null;
    }
    setError(null);
    try {
      const result = await quoteMutation.mutateAsync(quoteInput);
      setQuote({
        session: result.session,
        fingerprint: result.fingerprint, total: result.total, discount: result.discount,
        shippingCost: result.shippingCost, subtotal: result.subtotal,
        promisedMinDate: result.promisedMinDate, promisedMaxDate: result.promisedMaxDate,
      });
      return result;
    } catch (err) {
      setQuote(null);
      setError(err instanceof ApiError && err.code === 'COUPON_INVALID'
        ? t('retail.manualOrderCouponInvalid')
        : err instanceof ApiError && err.code === 'OUT_OF_STOCK'
          ? t('retail.manualOrderOutOfStock')
          : t('common.error'));
      return null;
    }
  };

  const addLine = () => {
    if (!product) { setError(t('retail.manualOrderMissingProduct')); return; }
    if (variants.length > 0 && !variantId) { setError(t('retail.manualOrderMissingVariant')); return; }
    if (lines.some((l) => l.productId === product.id && (l.variantId ?? '') === variantId)) {
      setError(t('retail.manualOrderDuplicateLine')); return;
    }
    const variant = variants.find((v) => v.id === variantId);
    setLines([...lines, {
      productId: product.id, variantId: variant?.id, qty: 1,
      label: `${product.sku} · ${getLocalized(product.name, lang)}${variant ? ` · ${getLocalized(variant.label, lang)}` : ''}`,
    }]);
    setDirty(true); setError(null); setQuote(null);
    setProductId(''); setVariantId('');
  };

  const review = async () => {
    const fresh = await refreshQuote();
    if (fresh) setConfirmOpen(true);
  };

  const commit = async () => {
    if (!quote) return;
    const saved = await operation.execute('manual_order', { ...quoteInput, expectedQuoteFingerprint: quote.fingerprint }, (operationId) =>
      api.adminCreateOrder({ ...quoteInput, session: quote.session, operationId, expectedQuoteFingerprint: quote.fingerprint }),
    );
    if (saved) {
      setDirty(false);
      toast.success(t('retail.manualOrderCreated', { id: saved.id }));
      navigate(`/admin/orders/${saved.id}`);
    } else setConfirmOpen(false);
  };

  return (
    <AdminPage
      title={t('retail.manualOrderTitle')}
      subtitle={t('retail.manualOrderHint')}
      actions={<Link to="/admin/orders" className="inline-flex min-h-11 items-center gap-2 text-small text-lime-700"><ArrowLeft className="size-4" />{t('retail.backToOrders')}</Link>}
    >
      <RetailFormGuard dirty={dirty} busy={operation.busy || createMutation.isPending} />
      <OperationRecovery pending={Boolean(operation.pending)} busy={operation.busy} onRecover={() => void operation.recover().then((entityId) => { if (entityId) navigate(`/admin/orders/${entityId}`); })} />
      {products.isError && <ErrorState onRetry={() => void products.refetch()} />}
      <form className="space-y-6" onSubmit={(event) => { event.preventDefault(); void review(); }}>
        <fieldset disabled={operation.busy} className="space-y-4 rounded-card border border-border-subtle bg-surface p-4">
          <legend className="px-1 text-small font-semibold text-ink">{t('retail.customerSection')}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <FieldWrapper htmlFor="manual-source" label={t('retail.source')} required>
              <select id="manual-source" className={retailSelectClass} value={source} onChange={(e) => { setSource(e.target.value as OrderSource); setDirty(true); }}>
                {SOURCES.map((value) => <option key={value} value={value}>{t(`retail.orderSource.${value}`)}</option>)}
              </select>
            </FieldWrapper>
            <FieldWrapper htmlFor="manual-customer-id" label={t('retail.existingCustomer')} hint={t('retail.existingCustomerHint')}>
              <select
                id="manual-customer-id"
                className={retailSelectClass}
                value={customerId}
                onChange={(e) => pickCustomer(e.target.value)}
              >
                <option value="">{t('retail.guestCustomer')}</option>
                {(customers.data?.items ?? [])
                  .filter((entry) => entry.userId)
                  .map((entry) => (
                    <option key={entry.id} value={entry.userId}>
                      {entry.name} · {entry.phone}
                    </option>
                  ))}
              </select>
            </FieldWrapper>
            <FieldWrapper htmlFor="manual-customer-search" label={t('retail.search')}>
              <Input
                id="manual-customer-search"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder={t('retail.existingCustomer')}
              />
            </FieldWrapper>
            <FieldWrapper htmlFor="manual-name" label={t('retail.customerName')} required>
              <Input id="manual-name" required value={customerName} onChange={(e) => { setCustomerName(e.target.value); setDirty(true); setQuote(null); }} />
            </FieldWrapper>
            <FieldWrapper htmlFor="manual-phone" label={t('retail.customerPhone')} required>
              <Input id="manual-phone" required inputMode="tel" value={customerPhone} onChange={(e) => { setCustomerPhone(e.target.value); setDirty(true); setQuote(null); }} />
            </FieldWrapper>
            <FieldWrapper htmlFor="manual-email" label={t('retail.customerEmail')} hint={t('retail.emailNeverFabricated')}>
              <Input id="manual-email" type="email" value={customerEmail} onChange={(e) => { setCustomerEmail(e.target.value); setDirty(true); }} />
            </FieldWrapper>
          </div>
        </fieldset>

        <fieldset disabled={operation.busy} className="space-y-4 rounded-card border border-border-subtle bg-surface p-4">
          <legend className="px-1 text-small font-semibold text-ink">{t('retail.deliverySection')}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <FieldWrapper htmlFor="manual-region" label={t('retail.region')}>
              <select id="manual-region" className={retailSelectClass} value={region} onChange={(e) => { setRegion(e.target.value); setDirty(true); setQuote(null); }}>
                {REGIONS.map((r) => <option key={r.id} value={r.id}>{getLocalized(r.name, lang)}</option>)}
              </select>
            </FieldWrapper>
            <FieldWrapper htmlFor="manual-city" label={t('retail.city')}>
              <Input id="manual-city" value={city} onChange={(e) => { setCity(e.target.value); setDirty(true); }} />
            </FieldWrapper>
            <FieldWrapper htmlFor="manual-method" label={t('retail.shippingMethod')}>
              <select id="manual-method" className={retailSelectClass} value={method} onChange={(e) => { setMethod(e.target.value as ShippingMethod); setDirty(true); setQuote(null); }}>
                {SHIPPING_METHODS.map((m) => <option key={m.id} value={m.id}>{getLocalized(m.label, lang)}</option>)}
              </select>
            </FieldWrapper>
            <FieldWrapper htmlFor="manual-address" label={t('retail.address')} required>
              <Input id="manual-address" required value={address} onChange={(e) => { setAddress(e.target.value); setDirty(true); }} />
            </FieldWrapper>
            <FieldWrapper htmlFor="manual-payment" label={t('retail.paymentMethod')}>
              <select id="manual-payment" className={retailSelectClass} value={payment} onChange={(e) => { setPayment(e.target.value as PaymentMethod); setDirty(true); }}>
                {paymentOptions.map((p) => <option key={p.id} value={p.id}>{getLocalized(p.label, lang)}</option>)}
              </select>
            </FieldWrapper>
            <FieldWrapper htmlFor="manual-coupon" label={t('retail.couponCode')} hint={t('retail.couponRejectHint')}>
              <Input id="manual-coupon" value={couponCode} onChange={(e) => { setCouponCode(e.target.value.toUpperCase()); setDirty(true); setQuote(null); }} />
            </FieldWrapper>
          </div>
        </fieldset>

        <fieldset disabled={operation.busy} className="space-y-4 rounded-card border border-border-subtle bg-surface p-4">
          <legend className="px-1 text-small font-semibold text-ink">{t('retail.linesSection')}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <FieldWrapper htmlFor="manual-search" label={t('retail.search')}>
              <Input id="manual-search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); setProductId(''); setVariantId(''); }} />
            </FieldWrapper>
            <FieldWrapper htmlFor="manual-product" label={t('retail.product')}>
              <select id="manual-product" className={retailSelectClass} value={productId} onChange={(e) => { setProductId(e.target.value); setVariantId(''); }}>
                <option value="">{t('retail.select')}</option>
                {(products.data?.items ?? []).filter((entry) => !entry.archivedAt).map((entry) => <option key={entry.id} value={entry.id}>{entry.sku} · {getLocalized(entry.name, lang)}</option>)}
              </select>
            </FieldWrapper>
            {variants.length > 0 && (
              <FieldWrapper htmlFor="manual-variant" label={t('retail.variant')}>
                <select id="manual-variant" className={retailSelectClass} value={variantId} onChange={(e) => setVariantId(e.target.value)}>
                  <option value="">{t('retail.select')}</option>
                  {variants.map((v) => <option key={v.id} value={v.id}>{getLocalized(v.label, lang)}</option>)}
                </select>
              </FieldWrapper>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('retail.previous')}</Button>
            <Button type="button" variant="secondary" disabled={page >= (products.data?.totalPages ?? 1)} onClick={() => setPage(page + 1)}>{t('retail.next')}</Button>
            <Button type="button" variant="secondary" disabled={!product || lines.length >= 200} onClick={addLine}><Plus className="size-4" />{t('retail.addLine')}</Button>
          </div>
          <AnimatePresence initial={false}>
            {lines.map((line, index) => (
              <motion.div
                key={`${line.productId}:${line.variantId ?? ''}`}
                layout="position"
                variants={lineVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="grid items-end gap-3 rounded-control border border-border-subtle p-3 sm:grid-cols-[1fr_6rem_auto]"
              >
                <p className="break-words text-small">{line.label}</p>
                <FieldWrapper htmlFor={`qty-${index}`} label={t('retail.quantity')} required>
                  <Input id={`qty-${index}`} type="number" min={1} max={1000000} step={1} required
                    value={line.qty} onChange={(e) => {
                      const value = e.target.valueAsNumber;
                      setLines(lines.map((entry, i) => i === index ? { ...entry, qty: value } : entry));
                      setDirty(true); setQuote(null);
                    }} />
                </FieldWrapper>
                <Button type="button" variant="ghost" aria-label={t('retail.removeLine')} onClick={() => { setLines(lines.filter((_, i) => i !== index)); setDirty(true); setQuote(null); }}><Trash2 className="size-4" /></Button>
              </motion.div>
            ))}
          </AnimatePresence>
          <FieldWrapper htmlFor="manual-internal-note" label={t('retail.internalNote')} hint={t('retail.internalNotePublicHidden')}>
            <Input id="manual-internal-note" maxLength={1000} value={internalNote} onChange={(e) => { setInternalNote(e.target.value); setDirty(true); }} />
          </FieldWrapper>
        </fieldset>

        <div className="space-y-2 rounded-card border border-border-subtle bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-small font-semibold">{t('retail.quoteTitle')}</h3>
            <Button type="button" variant="secondary" loading={quoteMutation.isPending} disabled={!lines.length || quoteMutation.isPending || operation.busy} onClick={() => void refreshQuote()}>
              {quoteMutation.isPending ? t('retail.quoteLoading') : t('retail.quoteRefresh')}
            </Button>
          </div>
          {quote ? (
            <PresenceFade show itemKey={quote.fingerprint}>
              <dl className="grid gap-1 text-small tabular-nums">
                <div className="flex justify-between"><dt>{t('retail.subtotal')}</dt><dd>{formatAmd(quote.subtotal)}</dd></div>
                {quote.discount > 0 && <div className="flex justify-between"><dt>{t('retail.discount')}</dt><dd>-{formatAmd(quote.discount)}</dd></div>}
                <div className="flex justify-between"><dt>{t('retail.shipping')}</dt><dd>{formatAmd(quote.shippingCost)}</dd></div>
                {quote.promisedMinDate && quote.promisedMaxDate && (
                  <div className="flex justify-between"><dt>{t('retail.promise')}</dt><dd>{quote.promisedMinDate} → {quote.promisedMaxDate}</dd></div>
                )}
                <div className="flex justify-between text-base font-semibold"><dt>{t('retail.total')}</dt><dd>{formatAmd(quote.total)}</dd></div>
              </dl>
            </PresenceFade>
          ) : (
            <p className="text-small text-ink-muted">{t('retail.quoteEmpty')}</p>
          )}
          <PresenceFade show={Boolean(error)}>
            <p role="alert" className="text-small text-status-danger">{error}</p>
          </PresenceFade>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => dirty ? setConfirmOpen(false) : navigate('/admin/orders')}>{t('admin.common.cancel')}</Button>
            <Button type="submit" loading={operation.busy} disabled={!lines.length || operation.busy || quoteMutation.isPending}>{t('retail.reviewAndCommit')}</Button>
          </div>
        </div>
      </form>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('retail.commitOrder')}
        loading={operation.busy}
        description={
          quote ? (
            <div className="space-y-1 text-small">
              <p>{lines.length} · {t('retail.total')}: <strong>{formatAmd(quote.total)}</strong></p>
              <p>{t('retail.source')}: {t(`retail.orderSource.${source}`)}</p>
              <p>{t('retail.customerName')}: {customerName} · {customerPhone}</p>
              <p>{t('retail.commitHint')}</p>
            </div>
          ) : null
        }
        onConfirm={() => void commit()}
      />
    </AdminPage>
  );
}
