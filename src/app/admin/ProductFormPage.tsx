import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Link,
  useBlocker,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../../lib/queryKeys';
import { retailSelectClass } from '../../components/admin/RetailFormGuard';
import { useFieldArray, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowLeft,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Lock,
  Plus,
  Sparkles,
  Trash2,
  Truck,
  Users,
  Wand2,
} from 'lucide-react';
import { toast } from 'sonner';
import { AdminPage } from '../../components/admin/AdminPage';
import { BilingualInput } from '../../components/admin/BilingualInput';
import { ConflictDialog, isVersionConflictError } from '../../components/admin/ConflictDialog';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { ImageUploader } from '../../components/admin/ImageUploader';
import { SpecEditor } from '../../components/admin/SpecEditor';
import { StickySaveBar } from '../../components/admin/StickySaveBar';
import { QuickCategoryDialog } from '../../components/admin/QuickCategoryDialog';
import { ProductOperationDialog } from '../../components/admin/ProductOperationDialog';
import { AnimatePresence, motion } from 'motion/react';
import { CollapseRegion, PresenceFade } from '../../components/common/MotionPrimitives';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { SparkSpinner } from '../../components/common/SparkSpinner';
import { enterExitFade, useLumexVariants } from '../../lib/motion';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Skeleton } from '../../components/ui/skeleton';
import { Switch } from '../../components/ui/switch';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../../components/ui/tooltip';
import {
  useAdminCreateProduct,
  useAdminDeleteProduct,
  useAdminOrderProductIds,
  useAdminProduct,
  useAdminUpdateProduct,
  useStoreSettings,
} from '../../features/admin';
import { useAdminPresence } from '../../hooks/admin/useAdminPresence';
import { useBrands } from '../../hooks/useBrands';
import { useCategories } from '../../hooks/useCategories';
import {
  computeDiscountedPrice,
  computeMargin,
  computeMarkupFromPrice,
  computeSellingPrice,
} from '../../lib/pricing';
import { evaluatePriceWarning, resolveFinanceSettings } from '../../lib/finance';
import { canViewCostPrice } from '../../lib/permissions';
import { cn, formatAmd, formatDateTime, getLocalized, slugify } from '../../lib/utils';
import {
  productFormSchema,
  type ProductFormValues,
} from '../../lib/validation';
import { api } from '../../services/apiClient';
import {
  ApiError,
  type Locale,
  type ProductPayload,
  type ProductOperationRequest,
} from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';

function isoToLocalInput(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function optionalIntInput(value: unknown): number | undefined {
  if (value === '' || value === null || value === undefined) return undefined;
  const num = Number(value);
  return num;
}

type SaveIntent = 'save' | 'draft' | 'publish' | 'another' | 'preview';

const EMPTY_DEFAULTS: ProductFormValues = {
  slug: '',
  name: { hy: '', ru: '' },
  description: { hy: '', ru: '' },
  cost: 0,
  markupPercent: 50,
  wholesalePrice: undefined,
  vipPrice: undefined,
  originalPrice: 0,
  discountType: 'none',
  discountValue: undefined,
  discountStartsAt: '',
  discountEndsAt: '',
  discountActive: true,
  categoryId: '',
  brandId: '',
  images: [],
  specs: [{ key: { hy: '', ru: '' }, value: { hy: '', ru: '' } }],
  stock: 0,
  lowStockThreshold: undefined,
  variants: [],
  sku: '',
  barcode: '',
  supplierId: '',
  supplierProductCode: '',
  active: false,
  availabilityType: 'in_stock',
  leadTimeDays: { min: undefined, max: undefined },
  handlingDays: undefined,
  pickupReady: true,
  seo: {
    title: { hy: '', ru: '' },
    description: { hy: '', ru: '' },
  },
};

export function ProductFormPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const focusDiscount = searchParams.get('focus') === 'discount';
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const role = useAuthStore((s) => s.role);
  const canSeeCost = canViewCostPrice(role);
  const discountSectionRef = useRef<HTMLDivElement | null>(null);
  const discountScrolledRef = useRef(false);

  const productQuery = useAdminProduct(id ?? '');
  const categoriesQuery = useCategories();
  const brandsQuery = useBrands();
  const orderProductIdsQuery = useAdminOrderProductIds();
  const settingsQuery = useStoreSettings();
  const suppliersQuery = useQuery({ queryKey: queryKeys.admin.suppliers, queryFn: api.adminGetSuppliers });
  const receiptsQuery = useQuery({ queryKey: queryKeys.admin.productReceipts(id),
    queryFn: () => api.adminGetProductReceipts(id!), enabled: Boolean(id) });

  const createMutation = useAdminCreateProduct();
  const updateMutation = useAdminUpdateProduct();
  const deleteMutation = useAdminDeleteProduct();

  const [slugManual, setSlugManual] = useState(isEdit);
  const [seoOpen, setSeoOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [deliveryOpen, setDeliveryOpen] = useState(false);
  const [forceReload, setForceReload] = useState(false);
  const submitLock = useRef(false);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [operationRequest, setOperationRequest] = useState<ProductOperationRequest | null>(null);
  const pendingIntent = useRef<SaveIntent>('save');
  const editingVersion = useRef<number | undefined>(undefined);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [savedBypass, setSavedBypass] = useState(false);
  const [reverseOpen, setReverseOpen] = useState(false);
  const [reversePriceInput, setReversePriceInput] = useState('');
  const [reverseCostHint, setReverseCostHint] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [pendingValues, setPendingValues] = useState<ProductFormValues | null>(null);
  const [slugStatus, setSlugStatus] = useState<'checking' | 'available' | 'taken' | null>(null);

  const form = useForm<ProductFormValues>({
    resolver: zodResolver(productFormSchema),
    defaultValues: canSeeCost
      ? EMPTY_DEFAULTS
      : { ...EMPTY_DEFAULTS, cost: 1, markupPercent: 0 },
  });

  const {
    register,
    control,
    handleSubmit,
    watch,
    setValue,
    setError,
    reset,
    formState: { errors, dirtyFields, isDirty, isSubmitting },
  } = form;

  // Live SEO lengths drive the guidance warnings below; the runtime engine
  // truncates at the same limits, so an over-long field is a preview of the
  // cut, not an error that blocks saving.
  const seoWatch = watch('seo');
  const seoTitleMax = 60;
  const seoDescMax = 155;
  const seoTitleLength = Math.max(
    (seoWatch?.title?.hy ?? '').length,
    (seoWatch?.title?.ru ?? '').length,
  );
  const seoDescLength = Math.max(
    (seoWatch?.description?.hy ?? '').length,
    (seoWatch?.description?.ru ?? '').length,
  );

  const { viewers, editingPeers } = useAdminPresence(
    'product',
    isEdit ? id : undefined,
    isDirty,
  );

  const {
    fields: variantFields,
    append: appendVariant,
    remove: removeVariant,
  } = useFieldArray({
    control,
    name: 'variants',
  });

  useEffect(() => {
    if (!isEdit && settingsQuery.data?.defaultMarkupPercent !== undefined) {
      if (!dirtyFields.markupPercent) {
        setValue('markupPercent', settingsQuery.data.defaultMarkupPercent, {
          shouldDirty: false,
        });
      }
    }
  }, [
    isEdit,
    settingsQuery.data?.defaultMarkupPercent,
    dirtyFields.markupPercent,
    setValue,
  ]);

  useEffect(() => {
    if (isEdit && productQuery.data && (!form.formState.isDirty || forceReload)) {
      const p = productQuery.data;
      editingVersion.current = p.version;
      const baseOriginal =
        p.originalPrice && p.originalPrice > 0 ? p.originalPrice : p.price;
      reset({
        slug: p.slug,
        barcode: p.barcode ?? '',
        supplierId: p.supplierId ?? '',
        supplierProductCode: p.supplierProductCode ?? '',
        name: p.name,
        description: p.description,
        cost: canSeeCost ? p.cost : 1,
        markupPercent: canSeeCost ? p.markupPercent : 0,
        wholesalePrice: p.wholesalePrice,
        vipPrice: p.vipPrice,
        originalPrice: baseOriginal,
        discountType: p.discount ? p.discount.type : 'none',
        discountValue: p.discount?.value,
        discountStartsAt: isoToLocalInput(p.discount?.startsAt),
        discountEndsAt: isoToLocalInput(p.discount?.endsAt),
        discountActive: p.discount ? p.discount.active : true,
        categoryId: p.categoryId,
        brandId: p.brandId,
        images: p.images,
        specs:
          p.specs.length > 0
            ? p.specs
            : [{ key: { hy: '', ru: '' }, value: { hy: '', ru: '' } }],
        stock: p.stock,
        lowStockThreshold: p.lowStockThreshold,
        variants: p.variants ?? [],
        sku: p.sku,
        active: p.active,
        availabilityType:
          p.availabilityType ?? (p.stock > 0 ? 'in_stock' : 'on_order'),
        leadTimeDays: {
          min: p.leadTimeDays?.min,
          max: p.leadTimeDays?.max,
        },
        handlingDays: p.handlingDays,
        pickupReady: p.pickupReady ?? true,
        seo: {
          title: p.seo?.title ?? { hy: '', ru: '' },
          description: p.seo?.description ?? { hy: '', ru: '' },
        },
      });
      setSlugManual(true);
      setForceReload(false);
    }
  }, [isEdit, productQuery.data, reset, forceReload, canSeeCost]);

  useEffect(() => {
    if (!copiedCode) return;
    const timer = window.setTimeout(() => setCopiedCode(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copiedCode]);

  const watchedSlug = watch('slug');
  useEffect(() => {
    const trimmed = watchedSlug?.trim();
    if (!trimmed || trimmed.length < 2) {
      setSlugStatus(null);
      return;
    }
    setSlugStatus('checking');
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.adminGetProducts({ q: trimmed, pageSize: 5 });
        const match = res.items.find((p) => p.slug === trimmed);
        if (match && (!isEdit || match.id !== id)) {
          setSlugStatus('taken');
        } else {
          setSlugStatus('available');
        }
      } catch {
        setSlugStatus(null);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [watchedSlug, isEdit, id]);

  const handleCopyInternalCode = async (code: number) => {
    try {
      await navigator.clipboard?.writeText(String(code));
      setCopiedCode(true);
      toast.success(t('admin.products.codeCopied'));
    } catch {
      toast.error(t('common.error'));
    }
  };

  useEffect(() => {
    if (!focusDiscount || discountScrolledRef.current) return;
    if (isEdit && !productQuery.data) return;
    const timer = window.setTimeout(() => {
      const el = discountSectionRef.current;
      if (!el) return;
      discountScrolledRef.current = true;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const targetInput = el.querySelector<HTMLElement>('a, button');
      targetInput?.focus({ preventScroll: true });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [focusDiscount, isEdit, productQuery.data]);

  const nameHy = watch('name.hy');
  useEffect(() => {
    if (!slugManual && !isEdit) {
      const next = nameHy.trim() ? slugify(nameHy) : '';
      setValue('slug', next, { shouldValidate: false });
    }
  }, [nameHy, slugManual, isEdit, setValue]);

  useEffect(() => {
    if (!isDirty || savedBypass) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty, savedBypass]);

  const blocker = useBlocker(isDirty && !savedBypass);

  const orderedCategories = useMemo(() => {
    const all = categoriesQuery.data ?? [];
    const roots = all.filter((c) => !c.parentId);
    const list: { id: string; label: string }[] = [];
    for (const root of roots) {
      list.push({ id: root.id, label: getLocalized(root.name, lang) });
      for (const child of all.filter((c) => c.parentId === root.id)) {
        list.push({
          id: child.id,
          label: `— ${getLocalized(child.name, lang)}`,
        });
      }
    }
    return list;
  }, [categoriesQuery.data, lang]);

  const images = watch('images');
  const specs = watch('specs');
  const active = watch('active');
  const watchedCost = watch('cost');
  const watchedMarkup = watch('markupPercent');
  const watchedOriginalPrice = watch('originalPrice');
  const saving = isSubmitting || createMutation.isPending || updateMutation.isPending;

  const hasValidCost = Number.isFinite(watchedCost) && watchedCost > 0;
  const hasValidMarkup =
    Number.isFinite(watchedMarkup) && watchedMarkup >= 0 && watchedMarkup <= 500;
  const hasValidOriginalPrice =
    Number.isFinite(watchedOriginalPrice) && watchedOriginalPrice > 0;

  // Storefront prices come from the pricing engine and are already resolved on
  // the product payload; the form only previews them and never re-applies
  // promotions of its own.
  const pricingSummary = productQuery.data?.pricing;
  const summaryActive = pricingSummary?.status === 'active';
  const summaryDiscountPercent =
    summaryActive && pricingSummary ? Math.round(pricingSummary.discountPercent) : 0;
  const summaryPromotionLabel =
    summaryActive &&
    pricingSummary &&
    pricingSummary.source !== 'product' &&
    pricingSummary.source !== 'none'
      ? t(`admin.promotions.kind.${pricingSummary.source}`)
      : null;
  const summaryBaseChanged = Boolean(
    pricingSummary &&
      hasValidOriginalPrice &&
      pricingSummary.basePrice !== watchedOriginalPrice,
  );
  const summaryFinalPrice = !hasValidOriginalPrice
    ? 0
    : summaryActive && pricingSummary
      ? summaryBaseChanged
        ? computeDiscountedPrice(watchedOriginalPrice, {
            type: 'percent',
            value: summaryDiscountPercent,
            active: true,
          }).price
        : pricingSummary.effectivePrice
      : watchedOriginalPrice;

  const liveFinalPrice = summaryFinalPrice;

  const liveMargin =
    liveFinalPrice > 0 && hasValidCost
      ? computeMargin(liveFinalPrice, watchedCost)
      : { margin: 0, marginPercent: 0 };

  // Flags prices that lose money once typical delivery, payment fee and
  // packaging are paid — the owner enters those costs in Finance settings.
  const priceWarning =
    canSeeCost && liveFinalPrice > 0 && hasValidCost
      ? evaluatePriceWarning({
          price: liveFinalPrice,
          cost: watchedCost,
          finance: resolveFinanceSettings(settingsQuery.data),
        })
      : null;

  useEffect(() => {
    if (hasValidCost && reverseCostHint) {
      setReverseCostHint(false);
    }
  }, [hasValidCost, reverseCostHint]);

  const applyReversePrice = () => {
    if (!hasValidCost) {
      setReverseCostHint(true);
      return;
    }
    setReverseCostHint(false);
    const numeric = Number(reversePriceInput);
    if (!Number.isFinite(numeric) || numeric <= 0) return;
    const nextMarkup = computeMarkupFromPrice(numeric, watchedCost);
    setValue('markupPercent', nextMarkup, {
      shouldDirty: true,
      shouldValidate: true,
    });
    const nextSelling = computeSellingPrice(watchedCost, Math.max(0, nextMarkup));
    if (nextSelling > 0) {
      setValue('originalPrice', nextSelling, {
        shouldDirty: true,
        shouldValidate: true,
      });
    }
  };

  const specsError =
    typeof errors.specs?.message === 'string'
      ? t(errors.specs.message)
      : Array.isArray(errors.specs)
        ? t('validation.required')
        : undefined;

  const suggestSku = async () => {
    try { setValue('sku', await api.adminSuggestProductSku(), { shouldDirty: true, shouldValidate: true }); }
    catch { toast.error(t('common.error')); }
  };

  useEffect(() => {
    if (isEdit) return;
    let cancelled = false;
    void api.adminSuggestProductSku().then((sku) => {
      if (!cancelled && !form.getValues('sku')) setValue('sku', sku, { shouldDirty: false });
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [isEdit, form, setValue]);

  const handleAutoSlug = () => {
    const source = nameHy.trim() || watch('name.ru').trim();
    if (!source) return;
    setSlugManual(false);
    setValue('slug', slugify(source), { shouldDirty: true, shouldValidate: true });
  };

  const executeSubmit = async (values: ProductFormValues, bypassVersion = false, intent: SaveIntent = 'save') => {
    if (submitLock.current) return;
    submitLock.current = true;
    pendingIntent.current = intent;
    const cleanSeo =
      values.seo?.title?.hy ||
      values.seo?.title?.ru ||
      values.seo?.description?.hy ||
      values.seo?.description?.ru
        ? {
            title: {
              hy: values.seo?.title?.hy ?? '',
              ru: values.seo?.title?.ru ?? '',
            },
            description: {
              hy: values.seo?.description?.hy ?? '',
              ru: values.seo?.description?.ru ?? '',
            },
          }
        : undefined;

    const leadMin = values.leadTimeDays?.min;
    const leadMax = values.leadTimeDays?.max;
    const leadTimePayload =
      typeof leadMin === 'number' && typeof leadMax === 'number'
        ? { min: leadMin, max: leadMax }
        : undefined;
    const handlingDaysPayload =
      typeof values.handlingDays === 'number' && Number.isFinite(values.handlingDays)
        ? values.handlingDays
        : undefined;

    const payload: ProductPayload & { expectedVersion?: number } = {
      slug: values.slug,
      name: values.name,
      description: values.description,
      ...(canSeeCost ? { cost: values.cost, markupPercent: values.markupPercent } : {}),
      wholesalePrice:
        typeof values.wholesalePrice === 'number' && Number.isFinite(values.wholesalePrice)
          ? Math.round(values.wholesalePrice)
          : undefined,
      vipPrice:
        typeof values.vipPrice === 'number' && Number.isFinite(values.vipPrice)
          ? Math.round(values.vipPrice)
          : undefined,
      // Promotions live in /admin/promotions; omitting `discount` keeps the
      // stored campaign (name, campaignId, draft, archived) untouched.
      originalPrice: values.originalPrice,
      categoryId: values.categoryId,
      brandId: values.brandId,
      images: values.images,
      specs: values.specs,
      stock: values.stock,
      lowStockThreshold:
        typeof values.lowStockThreshold === 'number' &&
        Number.isFinite(values.lowStockThreshold)
          ? values.lowStockThreshold
          : undefined,
      variants:
        values.variants && values.variants.length > 0
          ? values.variants.map((v) => ({
              id: v.id,
              label: v.label,
              priceDelta:
                typeof v.priceDelta === 'number' && Number.isFinite(v.priceDelta)
                  ? v.priceDelta
                  : undefined,
              stock:
                typeof v.stock === 'number' && Number.isFinite(v.stock)
                  ? v.stock
                  : undefined,
              skuSuffix: v.skuSuffix?.trim() || undefined,
            }))
          : undefined,
      sku: values.sku,
      barcode: values.barcode?.trim() || undefined,
      supplierId: values.supplierId || undefined,
      supplierProductCode: values.supplierProductCode?.trim() || '',
      active: intent === 'draft' || intent === 'preview' ? false : intent === 'publish' ? true : values.active,
      availabilityType:
        values.availabilityType ?? (values.stock > 0 ? 'in_stock' : 'on_order'),
      leadTimeDays: leadTimePayload,
      handlingDays: handlingDaysPayload,
      pickupReady: values.pickupReady ?? true,
      seo: cleanSeo,
      expectedVersion:
        isEdit && !bypassVersion && editingVersion.current !== undefined
          ? editingVersion.current
          : undefined,
    };

    try {
      setSavedBypass(true);
      let saved;
      if (isEdit && id) {
        saved = await updateMutation.mutateAsync({ id, payload });
        toast.success(t('admin.products.form.updatedToast'));
      } else {
        saved = await createMutation.mutateAsync(payload);
        toast.success(t('admin.products.form.createdToast'));
      }
      if (intent === 'another') {
        reset(canSeeCost ? EMPTY_DEFAULTS : { ...EMPTY_DEFAULTS, cost: 1, markupPercent: 0 });
        setSlugManual(false);
        setAdvancedOpen(false);
        setSavedBypass(false);
        navigate('/admin/products/new');
        void suggestSku();
      } else if (intent === 'preview') {
        navigate(`/product/${saved.slug}?preview=1`);
      } else navigate('/admin/products');
    } catch (err) {
      setSavedBypass(false);
      if (isVersionConflictError(err)) {
        setPendingValues(values);
        setConflictOpen(true);
        return;
      }
      if (err instanceof ApiError) {
        if (err.code === 'PRODUCT_INCOMPLETE') { toast.error(t('adminV7.errors.PRODUCT_INCOMPLETE')); return; }
        if (err.code === 'SLUG_TAKEN') {
          setAdvancedOpen(true);
          setError('slug', { message: 'admin.products.errors.slugTaken' });
          return;
        }
        if (err.code === 'SKU_TAKEN') {
          setAdvancedOpen(true);
          setError('sku', { message: 'admin.products.errors.skuTaken' });
          return;
        }
        if (err.code === 'INVALID_COST') {
          setError('cost', { message: 'admin.products.pricing.costRequired' });
          return;
        }
        if (err.code === 'INVALID_MARKUP') {
          setError('markupPercent', {
            message: 'admin.products.pricing.invalidMarkup',
          });
          return;
        }
        if (err.code === 'INVALID_ORIGINAL_PRICE') {
          setError('originalPrice', { message: 'validation.pricePositive' });
          return;
        }
      }
      toast.error(t('common.error'));
    } finally {
      submitLock.current = false;
    }
  };

  const onSubmit = async (values: ProductFormValues) => {
    await executeSubmit(values, false);
  };
  const revealErrors = () => { setAdvancedOpen(true); setSeoOpen(true); setDeliveryOpen(true); toast.error(t('adminV7.requiredHint')); };
  const saveWithIntent = (intent: SaveIntent) => {
    if (!saving) void handleSubmit((values) => executeSubmit(values, false, intent), revealErrors)();
  };

  const usedInOrders = Boolean(
    id && (orderProductIdsQuery.data ?? []).includes(id),
  );

  const handleDelete = async () => {
    if (!id) return;
    if (usedInOrders) {
      setDeleteOpen(false);
      setOperationRequest({ operationId: crypto.randomUUID(), ids: [id], operation: { kind: 'update', patch: { archived: true } } });
      return;
    }
    try {
      setSavedBypass(true);
      await deleteMutation.mutateAsync(id);
      toast.success(t('admin.products.delete.deletedToast'));
      navigate('/admin/products');
    } catch {
      setSavedBypass(false);
      toast.error(t('common.error'));
    }
  };

  const handleDeactivateInstead = () => {
    if (!id || !productQuery.data) return;
    setDeleteOpen(false);
    setOperationRequest({
      operationId: crypto.randomUUID(),
      ids: [id],
      operation: { kind: 'update', patch: { active: false } },
    });
  };

  const variantCardVariants = useLumexVariants(enterExitFade);

  if (isEdit && productQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px]">
          <Skeleton className="h-96" />
          <Skeleton className="h-80" />
        </div>
      </div>
    );
  }

  if (isEdit && productQuery.isError) {
    return <ErrorState onRetry={() => void productQuery.refetch()} />;
  }

  return (
    <AdminPage
      title={
        isEdit
          ? t('admin.products.form.editTitle')
          : t('admin.products.form.newTitle')
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            nativeButton={false}
            render={<Link to="/admin/products" />}
          >
            <ArrowLeft className="size-4" />
            <span>{t('admin.common.cancel')}</span>
          </Button>
          {!isEdit && <Button type="button" variant="secondary" disabled={saving} onClick={() => saveWithIntent('preview')}>{t('adminV7.savePreview')}</Button>}
          {isEdit && productQuery.data && (
            <>
              <Button type="button" variant="secondary" disabled={saving || isDirty} onClick={() => setOperationRequest({ operationId: crypto.randomUUID(), ids: [productQuery.data!.id], operation: { kind: 'duplicate' } })}>{t('adminExtra.bulkDuplicate')}</Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                nativeButton={false}
                render={
                  <Link
                    to={`/product/${productQuery.data.slug}?preview=1`}
                    target="_blank"
                    rel="noreferrer"
                  />
                }
              >
                <ExternalLink className="size-4" />
                <span>{t('admin.perfection.previewAsCustomer')}</span>
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={saving || isDirty}
                onClick={() => setDeleteOpen(true)}
              >
                <Trash2 className="size-4" />
                <span>{t('admin.common.delete')}</span>
              </Button>
            </>
          )}
        </div>
      }
    >
      <form noValidate id="product-form" onSubmit={handleSubmit(onSubmit, revealErrors)} className="space-y-5 pb-6">
        <p className="text-small text-ink-muted">{t('adminV7.requiredHint')}</p>
        <PresenceFade show={isEdit && viewers.length > 0} itemKey="product-presence-viewers">
          <div className="space-y-2">
            <div
              data-testid="presence-viewers"
              className="flex flex-wrap items-center gap-2 text-caption text-ink-muted"
            >
              <Users className="size-3.5 text-emerald-700" aria-hidden="true" />
              <span>{t('admin.realtime.activeViewers')}:</span>
              {viewers.map((peer) => (
                <Badge
                  key={`${peer.userId}-${peer.tabId ?? 'tab'}`}
                  variant={peer.editing ? 'warning' : 'secondary'}
                  className="text-micro"
                >
                  {peer.userName}
                </Badge>
              ))}
            </div>
            <PresenceFade show={editingPeers.length > 0} itemKey="product-presence-editing">
              <div
                role="status"
                aria-live="polite"
                data-testid="presence-editing-warning"
                className="flex items-center gap-2 rounded-control border border-status-warning/40 bg-status-warning/10 px-4 py-2 text-small font-medium text-ink"
              >
                <AlertTriangle className="size-4 shrink-0 text-status-warning" aria-hidden="true" />
                <span>
                  {t('admin.realtime.editingLockWarning', {
                    name: editingPeers.map((p) => p.userName).join(', '),
                  })}
                </span>
              </div>
            </PresenceFade>
          </div>
        </PresenceFade>
        <nav aria-label={t('adminWorkspace.editorSections')} className="flex flex-wrap items-center gap-2 rounded-card border border-border-subtle bg-surface p-2">
          <a href="#sec-main" className="inline-flex min-h-11 shrink-0 items-center rounded-control bg-surface-muted px-3 py-2 text-caption font-semibold text-ink transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-emerald-50 hover:text-emerald-800 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none">
            {t('admin.products.form.mainInfo')}
          </a>
          <a href="#sec-images" className="inline-flex min-h-11 shrink-0 items-center rounded-control bg-surface-muted px-3 py-2 text-caption font-semibold text-ink transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-emerald-50 hover:text-emerald-800 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none">
            {t('admin.products.form.imagesTitle')}
          </a>
          <a href="#sec-identity" className="inline-flex min-h-11 shrink-0 items-center rounded-control bg-surface-muted px-3 py-2 text-caption font-semibold text-ink transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-emerald-50 hover:text-emerald-800 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none">
            {t('admin.products.form.identityTitle')}
          </a>
          <a href="#sec-specs" className="inline-flex min-h-11 shrink-0 items-center rounded-control bg-surface-muted px-3 py-2 text-caption font-semibold text-ink transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-emerald-50 hover:text-emerald-800 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none">
            {t('admin.products.form.specsTitle')}
          </a>
          <a href="#sec-variants" className="inline-flex min-h-11 shrink-0 items-center rounded-control bg-surface-muted px-3 py-2 text-caption font-semibold text-ink transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-emerald-50 hover:text-emerald-800 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none">
            {t('adminExtra.variantsTitle')}
          </a>
          <a href="#sec-pricing" className="inline-flex min-h-11 shrink-0 items-center rounded-control bg-surface-muted px-3 py-2 text-caption font-semibold text-ink transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-emerald-50 hover:text-emerald-800 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none">
            {t('admin.products.form.pricingTitle')}
          </a>
          <a href="#sec-stock" className="inline-flex min-h-11 shrink-0 items-center rounded-control bg-surface-muted px-3 py-2 text-caption font-semibold text-ink transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-emerald-50 hover:text-emerald-800 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none">
            {t('admin.products.form.stockTitle')}
          </a>
        </nav>

        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-5">
            <Card id="sec-main" className="min-w-0 scroll-mt-[calc(var(--lumex-header-offset,96px)+0.5rem)]">
              <CardHeader className="border-b border-border-subtle pb-4">
                <CardTitle>
                  {t('admin.products.form.mainInfo')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-5">
                <BilingualInput
                  idPrefix="product-name"
                  labelHy={t('admin.products.form.nameHy')}
                  labelRu={t('admin.products.form.nameRu')}
                  registerHy={register('name.hy')}
                  registerRu={register('name.ru')}
                  errorHy={
                    errors.name?.hy?.message ? t(errors.name.hy.message) : undefined
                  }
                  errorRu={
                    errors.name?.ru?.message ? t(errors.name.ru.message) : undefined
                  }
                  required
                />

                <details open={advancedOpen} onToggle={(event) => setAdvancedOpen(event.currentTarget.open)} className="space-y-3">
                  <summary className="min-h-11 cursor-pointer font-semibold">{t('admin.products.form.slug')}</summary>
                <FieldWrapper
                  htmlFor="product-slug"
                  label={t('admin.products.form.slug')}
                  hint={t('admin.products.form.slugHint')}
                  error={errors.slug?.message ? t(errors.slug.message) : undefined}
                  required
                >
                  <div className="flex gap-2">
                    <div className="relative min-w-0 flex-1">
                      <Input
                        id="product-slug"
                        {...register('slug', {
                          onChange: () => setSlugManual(true),
                        })}
                        className="font-mono pr-20"
                        aria-invalid={Boolean(errors.slug)}
                      />
                      {slugStatus === 'checking' && (
                        <span className="absolute top-1/2 right-3 -translate-y-1/2">
                          <SparkSpinner size={14} />
                        </span>
                      )}
                      {slugStatus === 'available' && (
                        <span className="absolute top-1/2 right-3 -translate-y-1/2 text-caption font-semibold text-lumex-success-text">
                          {t('admin.perfection.slugAvailable')}
                        </span>
                      )}
                      {slugStatus === 'taken' && (
                        <span className="absolute top-1/2 right-3 -translate-y-1/2 text-caption font-semibold text-status-danger">
                          {t('admin.perfection.slugTaken')}
                        </span>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={handleAutoSlug}
                      className="h-11 shrink-0"
                      aria-label={t('admin.products.form.slugAuto')}
                      title={t('admin.products.form.slugAuto')}
                    >
                      <Wand2 className="size-3.5 text-emerald-700" aria-hidden="true" />
                      <span className="hidden sm:inline">{t('admin.products.form.slugAuto')}</span>
                    </Button>
                  </div>
                </FieldWrapper>
                </details>

                <BilingualInput
                  idPrefix="product-desc"
                  labelHy={t('admin.products.form.descHy')}
                  labelRu={t('admin.products.form.descRu')}
                  registerHy={register('description.hy')}
                  registerRu={register('description.ru')}
                  errorHy={
                    errors.description?.hy?.message
                      ? t(errors.description.hy.message)
                      : undefined
                  }
                  errorRu={
                    errors.description?.ru?.message
                      ? t(errors.description.ru.message)
                      : undefined
                  }
                  multiline
                  rows={4}
                  required
                />
                <p className="text-caption text-ink-muted">
                  {t('admin.products.form.markdownHint')}
                </p>
              </CardContent>
            </Card>

            <Card id="sec-images" className="min-w-0 scroll-mt-[calc(var(--lumex-header-offset,96px)+0.5rem)]">
              <CardHeader className="border-b border-border-subtle pb-4">
                <CardTitle>
                  {t('admin.products.form.imagesTitle')}
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-5">
                <ImageUploader
                  images={images}
                  onChange={(next) =>
                    setValue('images', next, { shouldDirty: true, shouldValidate: true })
                  }
                  error={
                    errors.images?.message ? t(errors.images.message) : undefined
                  }
                />
              </CardContent>
            </Card>

            <Card id="sec-identity" className="min-w-0 scroll-mt-[calc(var(--lumex-header-offset,96px)+0.5rem)]">
              <CardHeader className="border-b border-border-subtle pb-4">
                <CardTitle>{t('admin.products.form.identityTitle')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-5">
                <FieldWrapper htmlFor="product-brand" label={t('admin.products.form.brand')} error={errors.brandId?.message ? t(errors.brandId.message) : undefined} required>
                  <select id="product-brand" {...register('brandId')} className="h-11 w-full rounded-control border border-border-subtle bg-surface px-3 text-base text-ink">
                    <option value="">{t('admin.products.filters.brand')}</option>
                    {(brandsQuery.data ?? []).map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
                  </select>
                </FieldWrapper>
                <FieldWrapper htmlFor="product-sku" label={t('admin.products.form.sku')} error={errors.sku?.message ? t(errors.sku.message) : undefined} required>
                  <div className="flex gap-2">
                    <Input id="product-sku" {...register('sku')} className="min-w-0 flex-1 font-mono" />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="h-11 shrink-0"
                      onClick={() => void suggestSku()}
                      aria-label={t('adminV7.suggestSku')}
                      title={t('adminV7.suggestSku')}
                    >
                      <Wand2 className="size-3.5 text-emerald-700" aria-hidden="true" />
                      <span className="hidden sm:inline">{t('adminV7.suggestSku')}</span>
                    </Button>
                  </div>
                </FieldWrapper>
                <FieldWrapper
                  htmlFor="product-barcode"
                  label={t('adminV7.barcode')}
                  hint={t('adminV7.barcodeHint')}
                  error={errors.barcode?.message ? t('adminV7.invalidValue') : undefined}
                >
                  <Input id="product-barcode" maxLength={64} {...register('barcode')} className="font-mono" />
                </FieldWrapper>
              </CardContent>
            </Card>

            <Card id="sec-specs" className="min-w-0 scroll-mt-[calc(var(--lumex-header-offset,96px)+0.5rem)]">
              <CardHeader className="border-b border-border-subtle pb-4">
                <CardTitle>
                  {t('admin.products.form.specsTitle')}
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-5">
                <SpecEditor
                  specs={specs}
                  onChange={(next) =>
                    setValue('specs', next, { shouldDirty: true, shouldValidate: true })
                  }
                  error={specsError}
                />
              </CardContent>
            </Card>

            <Card id="sec-variants" className="min-w-0 scroll-mt-[calc(var(--lumex-header-offset,96px)+0.5rem)]">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-4">
                <CardTitle>
                  {t('adminExtra.variantsTitle')}
                </CardTitle>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    appendVariant({
                      id: `var-${Date.now()}-${variantFields.length}`,
                      label: { hy: '', ru: '' },
                      priceDelta: 0,
                      stock: undefined,
                      skuSuffix: '',
                    })
                  }
                >
                  <Plus className="size-4" />
                  <span>{t('adminExtra.addVariant')}</span>
                </Button>
              </CardHeader>
              <CardContent className="space-y-3 pt-5">
                <AnimatePresence initial={false}>
                  {variantFields.map((vField, idx) => (
                    <motion.div
                      key={vField.id}
                      layout="position"
                      variants={variantCardVariants}
                      initial="hidden"
                      animate="visible"
                      exit="exit"
                      className="grid min-w-0 grid-cols-1 gap-3 rounded-control border border-border-subtle bg-surface-muted/60 p-4 sm:grid-cols-2 sm:items-end"
                    >
                      <div className="min-w-0 space-y-1">
                        <Label htmlFor={`var-${idx}-hy`} className="text-caption">{t('adminExtra.variantLabelHy')}</Label>
                        <Input id={`var-${idx}-hy`} {...register(`variants.${idx}.label.hy`)} aria-invalid={Boolean(errors.variants?.[idx]?.label?.hy)} />
                        {errors.variants?.[idx]?.label?.hy && <p role="alert" className="text-caption text-status-danger">{t('validation.required')}</p>}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <Label htmlFor={`var-${idx}-ru`} className="text-caption">{t('adminExtra.variantLabelRu')}</Label>
                        <Input id={`var-${idx}-ru`} {...register(`variants.${idx}.label.ru`)} aria-invalid={Boolean(errors.variants?.[idx]?.label?.ru)} />
                        {errors.variants?.[idx]?.label?.ru && <p role="alert" className="text-caption text-status-danger">{t('validation.required')}</p>}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <Label htmlFor={`var-${idx}-delta`} className="text-caption">{t('adminExtra.variantPriceDelta')}</Label>
                        <Input
                          id={`var-${idx}-delta`}
                          type="number"
                          step="10"
                          {...register(`variants.${idx}.priceDelta`, {
                            setValueAs: (v) =>
                              v === '' || v === null || Number.isNaN(Number(v))
                                ? undefined
                                : Number(v),
                          })}
                          className="font-mono"
                          aria-invalid={Boolean(errors.variants?.[idx]?.priceDelta)}
                        />
                        {errors.variants?.[idx]?.priceDelta && <p role="alert" className="text-caption text-lumex-error-text">{t('adminV7.invalidValue')}</p>}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <Label htmlFor={`var-${idx}-stock`} className="text-caption">{t('adminExtra.variantStock')}</Label>
                        <Input
                          id={`var-${idx}-stock`}
                          type="number"
                          min={0}
                          {...register(`variants.${idx}.stock`, {
                            setValueAs: (v) =>
                              v === '' || v === null || Number.isNaN(Number(v))
                                ? undefined
                                : Number(v),
                          })}
                          className="font-mono"
                          aria-invalid={Boolean(errors.variants?.[idx]?.stock)}
                        />
                        {errors.variants?.[idx]?.stock && <p role="alert" className="text-caption text-lumex-error-text">{t('adminV7.errors.INVALID_STOCK')}</p>}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <Label htmlFor={`var-${idx}-suffix`} className="text-caption">{t('adminExtra.variantSkuSuffix')}</Label>
                        <Input id={`var-${idx}-suffix`} {...register(`variants.${idx}.skuSuffix`)} className="font-mono" />
                      </div>
                      <div className="flex justify-end sm:col-span-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => removeVariant(idx)}
                          aria-label={t('admin.common.delete')}
                          className="[@media(pointer:coarse)]:size-11 text-ink-muted hover:bg-status-danger/10 hover:text-status-danger"
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </CardContent>
            </Card>

            <Card className="min-w-0 scroll-mt-[calc(var(--lumex-header-offset,96px)+0.5rem)]">
              <CardHeader>
                <button
                  type="button"
                  onClick={() => setSeoOpen((v) => !v)}
                  aria-expanded={seoOpen}
                  aria-controls="product-seo-fields"
                  className="flex min-h-11 w-full items-center justify-between gap-3 text-left"
                >
                  <CardTitle>
                    {t('admin.products.form.seoTitle')}
                  </CardTitle>
                  {seoOpen ? (
                    <ChevronUp className="size-4 text-ink-muted" />
                  ) : (
                    <ChevronDown className="size-4 text-ink-muted" />
                  )}
                </button>
              </CardHeader>
              <CollapseRegion id="product-seo-fields" open={seoOpen} keepMounted>
                <CardContent className="space-y-4 border-t border-border-subtle pt-5">
                  <BilingualInput
                    idPrefix="seo-title"
                    labelHy={t('admin.products.form.metaTitleHy')}
                    labelRu={t('admin.products.form.metaTitleRu')}
                    registerHy={register('seo.title.hy')}
                    registerRu={register('seo.title.ru')}
                    hint={t('admin.products.form.seoTitleHint')}
                  />
                  {seoTitleLength > seoTitleMax && (
                    <p
                      role="status"
                      className="flex items-start gap-2 rounded-control bg-status-warning-soft p-2.5 text-caption text-lumex-warning-text"
                    >
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {t('admin.products.form.seoTitleTooLong', {
                          length: seoTitleLength,
                          max: seoTitleMax,
                        })}
                      </span>
                    </p>
                  )}
                  <BilingualInput
                    idPrefix="seo-desc"
                    labelHy={t('admin.products.form.metaDescHy')}
                    labelRu={t('admin.products.form.metaDescRu')}
                    registerHy={register('seo.description.hy')}
                    registerRu={register('seo.description.ru')}
                    multiline
                    rows={3}
                    hint={t('admin.products.form.seoDescHint')}
                  />
                  {seoDescLength > seoDescMax && (
                    <p
                      role="status"
                      className="flex items-start gap-2 rounded-control bg-status-warning-soft p-2.5 text-caption text-lumex-warning-text"
                    >
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {t('admin.products.form.seoDescTooLong', {
                          length: seoDescLength,
                          max: seoDescMax,
                        })}
                      </span>
                    </p>
                  )}
                </CardContent>
              </CollapseRegion>
            </Card>
          </div>

          <div className="min-w-0 space-y-5">
            <Card id="sec-pricing" className="min-w-0 scroll-mt-[calc(var(--lumex-header-offset,96px)+0.5rem)]">
              <CardHeader className="border-b border-border-subtle pb-4">
                <CardTitle>
                  {t('admin.products.form.pricingTitle')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-5">
                <div className="flex items-center justify-between gap-3 rounded-control border border-border-subtle bg-surface-muted/70 px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-caption font-medium text-ink-muted">
                      {t('admin.products.fields.internalCode')}
                    </p>
                    {isEdit && productQuery.data ? (
                      <p
                        data-testid="product-internal-code"
                        className="font-mono text-price font-semibold text-ink tabular-nums"
                      >
                        #{productQuery.data.internalCode}
                      </p>
                    ) : (
                      <p className="text-caption text-ink-muted">
                        {t('admin.products.fields.internalCodeHint')}
                      </p>
                    )}
                  </div>
                  {isEdit && productQuery.data && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon-sm"
                      className="[@media(pointer:coarse)]:size-11"
                      onClick={() =>
                        void handleCopyInternalCode(
                          productQuery.data!.internalCode,
                        )
                      }
                      aria-label={t('admin.products.fields.internalCode')}
                      title={t('admin.products.fields.internalCode')}
                    >
                      {copiedCode ? (
                        <Check className="size-4 text-status-success" />
                      ) : (
                        <Copy className="size-4 text-ink-muted" />
                      )}
                    </Button>
                  )}
                </div>

                <FieldWrapper
                  htmlFor="product-category"
                  label={t('admin.products.form.category')}
                  error={
                    errors.categoryId?.message ? t(errors.categoryId.message) : undefined
                  }
                  required
                >
                  <select
                    id="product-category"
                    {...register('categoryId')}
                    className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20"
                  >
                    <option value="">{t('admin.products.filters.category')}</option>
                    {orderedCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </FieldWrapper>

                <Button type="button" variant="secondary" size="sm" onClick={() => setCategoryOpen(true)}>{t('adminV7.addCategory')}</Button>

                <div className="space-y-4 rounded-control border border-border-subtle bg-surface-muted/60 p-4">
                  <p className="text-small font-semibold text-ink">
                    {t('admin.products.pricing.title')}
                  </p>

                  {canSeeCost && (
                    <>
                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          <Label
                            htmlFor="product-cost"
                            className="text-small font-medium text-ink"
                          >
                            {t('admin.products.pricing.cost')}
                            <span className="ml-1 text-status-danger">*</span>
                          </Label>
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <span
                                  tabIndex={0}
                                  className="inline-flex cursor-help items-center rounded-full text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                                  aria-label={t('admin.products.pricing.costHint')}
                                />
                              }
                            >
                              <Lock className="size-3.5" aria-hidden="true" />
                            </TooltipTrigger>
                            <TooltipContent>
                              {t('admin.products.pricing.costHint')}
                            </TooltipContent>
                          </Tooltip>
                        </div>
                        <div className="relative">
                          <Input
                            id="product-cost"
                            type="number"
                            min={1}
                            step="1"
                            {...register('cost', {
                              valueAsNumber: true,
                              onChange: (e) => {
                                const nextCost = Number(e.target.value);
                                if (
                                  Number.isFinite(nextCost) &&
                                  nextCost > 0 &&
                                  hasValidMarkup
                                ) {
                                  const nextOrig = computeSellingPrice(
                                    nextCost,
                                    watchedMarkup,
                                  );
                                  if (nextOrig > 0) {
                                    setValue('originalPrice', nextOrig, {
                                      shouldDirty: true,
                                      shouldValidate: true,
                                    });
                                  }
                                }
                              },
                            })}
                            className="pr-8 font-mono"
                            aria-invalid={Boolean(errors.cost)}
                          />
                          <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-small text-ink-muted">
                            ֏
                          </span>
                        </div>
                        {errors.cost?.message && (
                          <p className="text-small text-status-danger" role="alert">
                            {t(errors.cost.message)}
                          </p>
                        )}
                      </div>

                      <FieldWrapper
                        htmlFor="product-markup"
                        label={t('admin.products.pricing.markup')}
                        hint={t('admin.products.pricing.markupHint')}
                        error={
                          errors.markupPercent?.message
                            ? t(errors.markupPercent.message)
                            : undefined
                        }
                        required
                      >
                        <div className="relative">
                          <Input
                            id="product-markup"
                            type="number"
                            min={0}
                            max={500}
                            step="0.1"
                            {...register('markupPercent', {
                              valueAsNumber: true,
                              onChange: (e) => {
                                const nextMarkup = Number(e.target.value);
                                if (
                                  hasValidCost &&
                                  Number.isFinite(nextMarkup) &&
                                  nextMarkup >= 0 &&
                                  nextMarkup <= 500
                                ) {
                                  const nextOrig = computeSellingPrice(
                                    watchedCost,
                                    nextMarkup,
                                  );
                                  if (nextOrig > 0) {
                                    setValue('originalPrice', nextOrig, {
                                      shouldDirty: true,
                                      shouldValidate: true,
                                    });
                                  }
                                }
                              },
                            })}
                            className="pr-8 font-mono"
                            aria-invalid={Boolean(errors.markupPercent)}
                          />
                          <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-small text-ink-muted">
                            %
                          </span>
                        </div>
                      </FieldWrapper>

                      <FieldWrapper
                        htmlFor="product-wholesale-price"
                        label={t('admin.products.pricing.wholesalePrice')}
                        hint={t('admin.products.pricing.wholesalePriceHint')}
                        error={
                          errors.wholesalePrice?.message
                            ? t(errors.wholesalePrice.message)
                            : undefined
                        }
                      >
                        <Input
                          id="product-wholesale-price"
                          type="number"
                          min={0}
                          step="1"
                          placeholder="—"
                          {...register('wholesalePrice', {
                            setValueAs: (v) =>
                              v === '' || v === null || v === undefined
                                ? undefined
                                : Number(v),
                          })}
                          className="font-mono"
                          aria-invalid={Boolean(errors.wholesalePrice)}
                        />
                      </FieldWrapper>

                      <FieldWrapper
                        htmlFor="product-vip-price"
                        label={t('admin.products.pricing.vipPrice')}
                        hint={t('admin.products.pricing.vipPriceHint')}
                        error={
                          errors.vipPrice?.message
                            ? t(errors.vipPrice.message)
                            : undefined
                        }
                      >
                        <Input
                          id="product-vip-price"
                          type="number"
                          min={0}
                          step="1"
                          placeholder="—"
                          {...register('vipPrice', {
                            setValueAs: (v) =>
                              v === '' || v === null || v === undefined
                                ? undefined
                                : Number(v),
                          })}
                          className="font-mono"
                          aria-invalid={Boolean(errors.vipPrice)}
                        />
                      </FieldWrapper>
                    </>
                  )}

                  <FieldWrapper
                    htmlFor="product-original-price"
                    label={t('admin.products.fields.originalPrice')}
                    error={
                      errors.originalPrice?.message
                        ? t(errors.originalPrice.message)
                        : undefined
                    }
                    required
                  >
                    <div className="relative">
                      <Input
                        id="product-original-price"
                        type="number"
                        min={1}
                        step="10"
                        {...register('originalPrice', {
                          valueAsNumber: true,
                          onChange: (e) => {
                            if (!canSeeCost) return;
                            const nextOrig = Number(e.target.value);
                            if (!Number.isFinite(nextOrig) || nextOrig <= 0) return;
                            if (hasValidCost) {
                              const computedMarkup = Math.min(
                                500,
                                Math.max(
                                  0,
                                  computeMarkupFromPrice(nextOrig, watchedCost),
                                ),
                              );
                              setValue('markupPercent', computedMarkup, {
                                shouldDirty: true,
                                shouldValidate: true,
                              });
                            }
                          },
                        })}
                        className="pr-8 font-mono"
                        aria-invalid={Boolean(errors.originalPrice)}
                      />
                      <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-small text-ink-muted">
                        ֏
                      </span>
                    </div>
                  </FieldWrapper>

                  {canSeeCost && (
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => {
                          const next = !reverseOpen;
                          setReverseOpen(next);
                          if (next && !hasValidCost) {
                            setReverseCostHint(true);
                          }
                        }}
                        className="inline-flex min-h-9 [@media(pointer:coarse)]:min-h-11 items-center gap-2 text-caption font-semibold text-emerald-800 transition-colors hover:underline"
                      >
                        <Calculator className="size-4" aria-hidden="true" />
                        <span>{t('admin.products.pricing.reverseMode')}</span>
                      </button>

                      <CollapseRegion open={reverseOpen}>
                        <div className="space-y-2 rounded-control border border-border-subtle bg-surface p-3">
                          <Label
                            htmlFor="product-reverse-price"
                            className="text-caption font-medium text-ink"
                          >
                            {t('admin.products.pricing.reversePrice')}
                          </Label>
                          <div className="relative">
                            <Input
                              id="product-reverse-price"
                              type="number"
                              min={1}
                              step="10"
                              value={reversePriceInput}
                              onChange={(e) => setReversePriceInput(e.target.value)}
                              onBlur={applyReversePrice}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  applyReversePrice();
                                }
                              }}
                              className="pr-8 font-sans tabular-nums"
                            />
                            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-sans text-small text-ink-muted">
                              ֏
                            </span>
                          </div>
                          {(reverseCostHint || !hasValidCost) && (
                            <p className="text-caption text-status-warning" role="status">
                              {t('admin.products.pricing.costFirst')}
                            </p>
                          )}
                        </div>
                      </CollapseRegion>
                    </div>
                  )}

                  <div
                    ref={discountSectionRef}
                    id="discount-section"
                    className="space-y-3 border-t border-border-subtle pt-4"
                  >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <p className="text-small font-semibold text-ink">
                            {t('admin.promotions.productSection.title')}
                          </p>
                          <p className="text-caption text-ink-muted">
                            {t('admin.promotions.productSection.description')}
                          </p>
                        </div>
                        {summaryDiscountPercent > 0 && (
                          <Badge variant="default" className="gap-1 font-sans tabular-nums">
                            <Sparkles className="size-3" aria-hidden="true" />
                            <span>-{summaryDiscountPercent}%</span>
                          </Badge>
                        )}
                      </div>

                      <dl className="overflow-hidden rounded-control border border-border-subtle bg-surface">
                        <div className="flex items-baseline justify-between gap-3 border-b border-border-subtle px-3 py-2">
                          <dt className="min-w-0 text-caption text-ink-muted">
                            {t('admin.promotions.productSection.regularPrice')}
                          </dt>
                          <dd className="shrink-0 font-sans text-small font-semibold text-ink tabular-nums">
                            {hasValidOriginalPrice ? formatAmd(watchedOriginalPrice) : '—'}
                          </dd>
                        </div>
                        <div className="flex items-baseline justify-between gap-3 border-b border-border-subtle px-3 py-2">
                          <dt className="min-w-0 text-caption text-ink-muted">
                            {t('admin.promotions.productSection.activePromotion')}
                          </dt>
                          <dd className="shrink-0 text-right font-sans text-small font-semibold text-ink tabular-nums">
                            {summaryDiscountPercent > 0
                              ? `${summaryPromotionLabel ? `${summaryPromotionLabel} · ` : ''}-${summaryDiscountPercent}%`
                              : t('admin.promotions.productSection.none')}
                          </dd>
                        </div>
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-border-subtle bg-emerald-50 px-3 py-2">
                          <dt className="flex min-w-0 items-center gap-2 text-caption font-semibold text-emerald-800">
                            <span>{t('admin.promotions.productSection.finalPrice')}</span>
                            {summaryDiscountPercent > 0 && (
                              <Badge
                                variant="default"
                                data-testid="computed-discount-badge"
                                className="gap-1 font-sans tabular-nums"
                              >
                                <Sparkles className="size-3" aria-hidden="true" />
                                <span>-{summaryDiscountPercent}%</span>
                              </Badge>
                            )}
                          </dt>
                          <dd className="flex shrink-0 flex-wrap items-baseline justify-end gap-2">
                            <span
                              data-testid="computed-selling-price"
                              className="font-sans text-price font-bold text-emerald-800 tabular-nums"
                            >
                              {summaryFinalPrice > 0 ? formatAmd(summaryFinalPrice) : '—'}
                            </span>
                            {summaryDiscountPercent > 0 && hasValidOriginalPrice && (
                              <span className="font-sans text-caption text-ink-muted line-through tabular-nums">
                                {formatAmd(watchedOriginalPrice)}
                              </span>
                            )}
                          </dd>
                        </div>
                        {canSeeCost && (
                          <div className="flex items-baseline justify-between gap-3 px-3 py-2">
                            <dt className="min-w-0 text-caption text-ink-muted">
                              {t('admin.products.pricing.profit')}
                            </dt>
                            <dd className="shrink-0">
                              {liveFinalPrice > 0 && hasValidCost ? (
                                <span
                                  data-testid="computed-profit"
                                  className={cn(
                                    'font-sans text-small font-semibold tabular-nums',
                                    liveMargin.margin >= 0
                                      ? 'text-lumex-success-text'
                                      : 'text-status-danger',
                                  )}
                                >
                                  {liveMargin.margin >= 0 ? '+' : ''}
                                  {formatAmd(liveMargin.margin)} ({liveMargin.marginPercent}%)
                                </span>
                              ) : (
                                <span className="font-sans text-small text-ink-muted">—</span>
                              )}
                            </dd>
                          </div>
                        )}
                      </dl>

                      {canSeeCost && priceWarning && priceWarning.level !== 'ok' && (
                        <p
                          role="status"
                          className={cn(
                            'rounded-control border px-3 py-2 text-caption',
                            priceWarning.level === 'loss'
                              ? 'border-status-danger/25 bg-status-danger/10 text-lumex-error-text'
                              : 'border-status-warning/25 bg-status-warning/10 text-lumex-warning-text',
                          )}
                        >
                          {t(
                            priceWarning.level === 'loss'
                              ? 'finance.productWarning.loss'
                              : 'finance.productWarning.low',
                            {
                              shipping: formatAmd(priceWarning.typicalShipping),
                              fee: formatAmd(priceWarning.typicalFee),
                              packaging: formatAmd(priceWarning.packaging),
                              contribution: formatAmd(priceWarning.netContribution),
                            },
                          )}
                        </p>
                      )}

                      {summaryPromotionLabel && (
                        <p
                          role="status"
                          className="rounded-control border border-status-info/25 bg-status-info-soft px-3 py-2 text-caption text-lumex-info-text"
                        >
                          {t('admin.promotions.productSection.ruleNote', {
                            source: summaryPromotionLabel,
                            percent: summaryDiscountPercent,
                          })}
                        </p>
                      )}

                      {isEdit && id ? (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="border-emerald-600/40 text-emerald-800 hover:bg-emerald-50"
                            nativeButton={false}
                            render={
                              <Link to={`/admin/promotions?product=${encodeURIComponent(id)}`} />
                            }
                          >
                            <ExternalLink className="size-4" aria-hidden="true" />
                            {t('admin.promotions.productSection.openCenter')}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            nativeButton={false}
                            render={
                              <Link
                                to={`/admin/promotions?product=${encodeURIComponent(id)}&new=1`}
                              />
                            }
                          >
                            <Plus className="size-4" aria-hidden="true" />
                            {t('admin.promotions.productSection.create')}
                          </Button>
                        </div>
                      ) : (
                        <p className="text-caption text-ink-muted">
                          {t('admin.promotions.productSection.createHint')}
                        </p>
                      )}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card id="sec-stock" className="min-w-0 scroll-mt-[calc(var(--lumex-header-offset,96px)+0.5rem)]">
              <CardHeader className="border-b border-border-subtle pb-4">
                <CardTitle>
                  {t('admin.products.form.stockTitle')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FieldWrapper
                    htmlFor="product-stock"
                    label={t('admin.products.form.stock')}
                    error={errors.stock?.message ? t(errors.stock.message) : undefined}
                    required
                  >
                    <Input
                      id="product-stock"
                      type="number"
                      min={0}
                      {...register('stock', { valueAsNumber: true })}
                      className="font-mono"
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    htmlFor="product-low-stock-threshold"
                    label={t('adminExtra.lowStockThresholdLabel')}
                    error={
                      errors.lowStockThreshold?.message
                        ? t(errors.lowStockThreshold.message)
                        : undefined
                    }
                  >
                    <Input
                      id="product-low-stock-threshold"
                      type="number"
                      min={0}
                      {...register('lowStockThreshold', {
                        setValueAs: (v) =>
                          v === '' || v === null || Number.isNaN(Number(v))
                            ? undefined
                            : Number(v),
                      })}
                      className="font-mono"
                    />
                  </FieldWrapper>

                </div>

                <div className="flex items-center justify-between gap-3 rounded-control border border-border-subtle bg-surface-muted/60 p-3">
                  <div className="min-w-0">
                    <Label htmlFor="product-active" className="cursor-pointer">
                      {t('admin.products.form.statusLabel')}
                    </Label>
                    <p className="text-caption text-ink-muted">
                      {t('admin.products.form.statusHint')}
                    </p>
                  </div>
                  <Switch
                    id="product-active"
                    disabled={Boolean(productQuery.data?.archivedAt)}
                    checked={active}
                    onCheckedChange={(val) =>
                      setValue('active', Boolean(val), { shouldDirty: true })
                    }
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Truck className="h-4 w-4 text-emerald-700" aria-hidden />
                  {t('delivery.admin.sectionTitle')}
                </CardTitle>
                <p className="text-small text-ink-muted">
                  {t('delivery.admin.sectionSubtitle')}
                </p>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FieldWrapper
                    htmlFor="product-availability"
                    label={t('delivery.admin.availabilityType')}
                  >
                    <select
                      id="product-availability"
                      {...register('availabilityType')}
                      className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20"
                    >
                      <option value="in_stock">
                        {t('delivery.admin.availabilityInStock')}
                      </option>
                      <option value="on_order">
                        {t('delivery.admin.availabilityOnOrder')}
                      </option>
                      <option value="out_of_stock">
                        {t('delivery.admin.availabilityOutOfStock')}
                      </option>
                      <option value="discontinued">
                        {t('delivery.admin.availabilityDiscontinued')}
                      </option>
                    </select>
                  </FieldWrapper>

                  <FieldWrapper
                    htmlFor="product-pickup-ready"
                    label={t('delivery.admin.pickupReady')}
                    hint={t('delivery.admin.pickupReadyHint')}
                  >
                    <Switch
                      id="product-pickup-ready"
                      checked={Boolean(watch('pickupReady'))}
                      onCheckedChange={(val) =>
                        setValue('pickupReady', Boolean(val), { shouldDirty: true })
                      }
                    />
                  </FieldWrapper>
                </div>

                <FieldWrapper htmlFor="product-supplier" label={t('retail.supplier')} error={errors.supplierId?.message ? t(errors.supplierId.message) : undefined}>
                  <select id="product-supplier" className={retailSelectClass} {...register('supplierId')} disabled={suppliersQuery.isLoading || suppliersQuery.isError}>
                    <option value="">{t('retail.noSupplier')}</option>
                    {(suppliersQuery.data ?? []).filter((supplier) => supplier.active || supplier.id === watch('supplierId')).map((supplier) => <option key={supplier.id} value={supplier.id} disabled={!supplier.active}>{supplier.name}</option>)}
                  </select>
                  {suppliersQuery.isError && <Button type="button" variant="secondary" onClick={() => void suppliersQuery.refetch()}>{t('common.retry')}</Button>}
                </FieldWrapper>
                <FieldWrapper htmlFor="supplier-product-code" label={t('retail.supplierProductCode')} error={errors.supplierProductCode?.message ? t(errors.supplierProductCode.message) : undefined}>
                  <Input id="supplier-product-code" maxLength={100} {...register('supplierProductCode')} />
                </FieldWrapper>
                {isEdit && <details className="space-y-2">
                  <summary className="min-h-11 cursor-pointer font-semibold">{t('retail.receiptHistory')}</summary>
                  {receiptsQuery.isError && <Button type="button" variant="secondary" onClick={() => void receiptsQuery.refetch()}>{t('common.retry')}</Button>}
                  {receiptsQuery.data?.[0] && <p className="text-small">{t('retail.lastReceipt')}: {formatDateTime(receiptsQuery.data[0].createdAt, lang)}</p>}
                  {receiptsQuery.data?.map((receipt) => <div key={receipt.id} className="text-small">
                    <Link to={`/admin/purchases/${receipt.purchaseId}`} className="inline-flex min-h-11 items-center text-emerald-700">{formatDateTime(receipt.createdAt, lang)}</Link>
                    {receipt.lines.map((line) => <p key={line.lineId}>{line.variantId} · {line.quantity}{canSeeCost && line.unitCost !== undefined ? ` × ${formatAmd(line.unitCost)}` : ''}</p>)}
                  </div>)}
                </details>}
                <details open={deliveryOpen} onToggle={(event) => setDeliveryOpen(event.currentTarget.open)} className="space-y-3">
                  <summary className="min-h-11 cursor-pointer font-semibold">{t('adminV7.advanced')}</summary>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <FieldWrapper
                    htmlFor="product-lead-min"
                    label={t('delivery.admin.leadMin')}
                    error={
                      errors.leadTimeDays?.min?.message
                        ? t(errors.leadTimeDays.min.message)
                        : undefined
                    }
                  >
                    <Input
                      id="product-lead-min"
                      type="number"
                      min={0}
                      max={365}
                      {...register('leadTimeDays.min', { setValueAs: optionalIntInput })}
                      className="font-mono"
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    htmlFor="product-lead-max"
                    label={t('delivery.admin.leadMax')}
                    error={
                      errors.leadTimeDays?.max?.message
                        ? t(errors.leadTimeDays.max.message)
                        : undefined
                    }
                  >
                    <Input
                      id="product-lead-max"
                      type="number"
                      min={0}
                      max={365}
                      {...register('leadTimeDays.max', { setValueAs: optionalIntInput })}
                      className="font-mono"
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    htmlFor="product-handling-days"
                    label={t('delivery.admin.handlingOverride')}
                    hint={t('delivery.admin.handlingOverrideHint')}
                    error={
                      errors.handlingDays?.message
                        ? t(errors.handlingDays.message)
                        : undefined
                    }
                  >
                    <Input
                      id="product-handling-days"
                      type="number"
                      min={0}
                      max={60}
                      {...register('handlingDays', { setValueAs: optionalIntInput })}
                      className="font-mono"
                    />
                  </FieldWrapper>
                </div>
                </details>
              </CardContent>
            </Card>
          </div>
        </div>

        <StickySaveBar
          dirty={isDirty || !isEdit}
          saving={saving}
          formId="product-form"
          extraActions={<>
            <Button type="button" variant="secondary" disabled={saving} onClick={() => saveWithIntent('draft')}>{t('adminV7.saveDraft')}</Button>
            <Button type="button" disabled={saving || Boolean(productQuery.data?.archivedAt)} onClick={() => saveWithIntent('publish')}>{t('adminV7.savePublish')}</Button>
            <Button type="button" variant="secondary" disabled={saving} onClick={() => saveWithIntent('another')}>{t('adminV7.saveAnother')}</Button>
          </>}
          onCancel={() => navigate('/admin/products')}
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

        <ConfirmDialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          title={t('admin.products.delete.title')}
          description={
            productQuery.data ? (
              <div className="space-y-2">
                <p>
                  {t('admin.products.delete.desc', {
                    name: getLocalized(productQuery.data.name, lang),
                  })}
                </p>
                {usedInOrders && (
                  <p className="rounded-control border border-status-warning/30 bg-status-warning-soft p-3 text-caption font-medium text-ink">
                    {t('admin.products.delete.usedInOrdersWarning')}
                  </p>
                )}
              </div>
            ) : null
          }
          variant="destructive"
          confirmLabel={t(usedInOrders ? 'adminV7.archive' : 'admin.common.delete')}
          loading={deleteMutation.isPending}
          onConfirm={() => void handleDelete()}
          secondaryAction={
            usedInOrders && productQuery.data?.active
              ? {
                  label: t('admin.products.delete.deactivateInstead'),
                  onClick: handleDeactivateInstead,
                }
              : undefined
          }
        />

        <ConflictDialog
          open={conflictOpen}
          onOpenChange={setConflictOpen}
          onReloadLatest={() => {
            void productQuery.refetch().then((result) => {
              if (result.isError) toast.error(t('common.error'));
              else { setForceReload(true); setPendingValues(null); }
            });
          }}
          onOverwrite={() => {
            if (pendingValues) {
              void executeSubmit(pendingValues, true, pendingIntent.current);
            }
          }}
        />
      </form>
      {categoryOpen && <QuickCategoryDialog onClose={() => setCategoryOpen(false)} onCreated={(categoryId) => setValue('categoryId', categoryId, { shouldDirty: true, shouldValidate: true })} />}
      {operationRequest && <ProductOperationDialog key={operationRequest.operationId} request={operationRequest} onClose={() => setOperationRequest(null)} />}
    </AdminPage>
  );
}
