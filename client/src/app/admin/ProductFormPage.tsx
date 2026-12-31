import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Link,
  useBlocker,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys, invalidateDomain } from '../../lib/queryKeys';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowLeft,
  Calculator,
  Check,
  Copy,
  ExternalLink,
  Layers,
  Lock,
  Pencil,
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
import { CategoryAttributeEditor, swatchInput, validateProductAttributes } from '../../components/admin/SpecEditor';
import { StickySaveBar } from '../../components/admin/StickySaveBar';
import { QuickCategoryDialog } from '../../components/admin/QuickCategoryDialog';
import { ProductOperationDialog } from '../../components/admin/ProductOperationDialog';
import {
  ParentProductPickerDialog,
  ParentProductSummary,
  ProductModeSelector,
  type CreateMode,
} from '../../components/admin/ProductParentPicker';
import { CollapseRegion, PresenceFade } from '../../components/common/MotionPrimitives';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { SparkSpinner } from '../../components/common/SparkSpinner';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Skeleton } from '../../components/ui/skeleton';
import { Switch } from '../../components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '../../components/ui/tabs';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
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
import { useRetailOperation } from '../../hooks/admin/useRetailOperation';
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
  productEditorSchema,
  productDraftSchema,
  productVariantSchema,
  stockAdjustmentSchema,
  type ProductFormValues,
  type StockAdjustmentFormValues,
  type ProductVariantFormValues,
} from '../../lib/validation';
import { api } from '../../services/apiClient';
import type { BackendInventoryPicture } from '../../services/http/inventory';
import {
  ApiError,
  type Locale,
  type ParentCandidate,
  type ProductAttributes,
  type ProductPayload,
  type ProductOperationRequest,
  type ProductVariant,
  type ProductVariantPayload,
  type StockMovementReason,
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

/** The editor's seven sections; exactly one is mounted at a time. */
type EditorTab = 'general' | 'images' | 'specs' | 'variants' | 'pricing' | 'stock' | 'seo';

const EDITOR_TABS: ReadonlyArray<{ value: EditorTab; labelKey: string }> = [
  { value: 'general', labelKey: 'admin.products.form.mainInfo' },
  { value: 'images', labelKey: 'admin.products.form.imagesTitle' },
  { value: 'specs', labelKey: 'admin.products.form.specsTitle' },
  { value: 'variants', labelKey: 'adminExtra.variantsTitle' },
  { value: 'pricing', labelKey: 'admin.products.form.pricingTitle' },
  { value: 'stock', labelKey: 'admin.products.form.stockTitle' },
  { value: 'seo', labelKey: 'admin.products.form.seoTitle' },
];

/**
 * Sections that actually apply to a variant (§3): it inherits delivery, SEO and the
 * family's pricing/delivery promises from its parent and never owns a stock ledger of
 * its own at creation time — inventory moves only through the existing inventory
 * operation once the sellable exists.
 */
const VARIANT_TABS: ReadonlyArray<EditorTab> = ['general', 'images', 'specs'];

/** Which tab owns a form field path — validation failures focus the field's tab. */
const FIELD_TABS: ReadonlyArray<[pattern: RegExp, tab: EditorTab]> = [
  [/^attributes\./, 'specs'],
  [/^seo\./, 'seo'],
  [/^images$/, 'images'],
  [/^(cost|markupPercent|originalPrice)$/, 'pricing'],
];

function tabForFieldPath(path: string): EditorTab {
  return FIELD_TABS.find(([pattern]) => pattern.test(path))?.[1] ?? 'general';
}

/**
 * Server-validation keys that map to a form field. Fields on other tabs are
 * unmounted, so this set gates error projection without DOM queries.
 */
const KNOWN_PRODUCT_FIELDS = new Set([
  'slug', 'name', 'description', 'cost', 'markupPercent', 'originalPrice',
  'categoryId', 'brandId', 'images', 'sku', 'barcode', 'availabilityType',
  'pickupReady', 'leadTimeDays', 'handlingDays', 'seo',
]);

/** An empty variant cost input clears the recorded acquisition cost (the server reads null as "clear"). */
function variantCostInput(value: unknown): number | null {
  if (value === '' || value === null || value === undefined) return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

/**
 * One inherited value (§3): rendered as text, never as a control, so an operator cannot
 * mistake a parent's category, brand or price for something this edit will change.
 */
function InheritedField({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <span className="block truncate text-caption font-semibold text-ink-muted">{label}</span>
      <span className="block truncate text-body-sm font-medium text-ink">{value || '—'}</span>
    </div>
  );
}

function adjustmentReasonKey(reason: StockAdjustmentFormValues['reason']): string {
  switch (reason) {
    case 'restock':
      return 'adminExtra.inventoryReasonRestock';
    case 'deduction':
      return 'retail.deduction';
    case 'damage':
      return 'adminExtra.inventoryReasonDamage';
    case 'correction':
    default:
      return 'adminExtra.inventoryReasonCorrection';
  }
}

/** Label key for a ledger movement reason (Stock-tab history, Phase 02). */
function movementReasonKey(reason: StockMovementReason): string {
  switch (reason) {
    case 'order':
      return 'adminExtra.stockMovementOrder';
    case 'cancel_restore':
      return 'adminExtra.stockMovementCancelRestore';
    case 'return_restore':
      return 'adminExtra.stockMovementReturnRestore';
    case 'restock':
      return 'adminExtra.inventoryReasonRestock';
    case 'deduction':
      return 'retail.deduction';
    case 'damage':
      return 'adminExtra.inventoryReasonDamage';
    case 'correction':
    default:
      return 'adminExtra.inventoryReasonCorrection';
  }
}

const EMPTY_DEFAULTS: ProductFormValues = {
  slug: '',
  name: { hy: '', ru: '' },
  description: { hy: '', ru: '' },
  cost: 0,
  // Neutral per-product default: there is no global markup anymore, so a new
  // product starts at 0% until the operator prices it (markup or selling price).
  markupPercent: 0,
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
  specs: [],
  attributes: {},
  stock: 0,
  lowStockThreshold: undefined,
  variants: [],
  sku: '',
  barcode: '',
  active: false,
  availabilityType: '',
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
  // Deep link from the directory's per-variant edit action (§6).
  const focusVariantId = searchParams.get('variant') ?? '';
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const role = useAuthStore((s) => s.role);
  const canSeeCost = canViewCostPrice(role);
  const discountSectionRef = useRef<HTMLDivElement | null>(null);
  const discountScrolledRef = useRef(false);
  // "Save & create another" clears the form on purpose; this stops the product
  // hydration effect below from immediately refilling it from the cached read.
  const suppressNextReload = useRef(false);

  const productQuery = useAdminProduct(id ?? '');
  // Authoritative per-product pricing: the admin product read model already carries
  // the PricingEngine projection (original/effective price, discount, campaign name,
  // profit/margin on the effective price) resolved server-side for any product,
  // category, brand or global campaign the engine applies — so the editor reads those
  // numbers instead of recomputing them or relying on the product-target-only
  // Discounts worklist, which never named category/brand/global campaigns (BUG).
  const categoriesQuery = useCategories();
  const brandsQuery = useBrands();
  const orderProductIdsQuery = useAdminOrderProductIds();
  const settingsQuery = useStoreSettings();
  const productData = productQuery.data;
  const productVariants = useMemo(() => productData?.variants ?? [], [productData]);
  const hasVariants = productVariants.length > 0;
  const variantIdsKey = productVariants.map((variant) => variant.id).join(',');
  const inventoryPictureQuery = useQuery({
    queryKey: queryKeys.admin.inventoryPicture.product(id),
    queryFn: () => api.inventoryApi.getPicture(`product:${id}`),
    enabled: Boolean(id) && Boolean(productData) && !hasVariants,
    staleTime: 0,
  });
  const variantPicturesQuery = useQuery({
    queryKey: queryKeys.admin.inventoryPicture.variants(id, variantIdsKey),
    queryFn: async () => {
      const entries = await Promise.all(
        productVariants.map(async (variant) => ({
          variantId: variant.id,
          picture: await api.inventoryApi.getPicture(`variant:${variant.id}`),
        })),
      );
      return entries;
    },
    enabled: Boolean(id) && hasVariants,
    staleTime: 0,
  });
  const variantPictureMap = useMemo(() => {
    const map = new Map<string, BackendInventoryPicture>();
    (variantPicturesQuery.data ?? []).forEach((entry) => map.set(entry.variantId, entry.picture));
    return map;
  }, [variantPicturesQuery.data]);
  const inventoryTotals = useMemo(() => {
    if (hasVariants) {
      if (variantPicturesQuery.isSuccess && productVariants.every((variant) => variantPictureMap.has(variant.id))) {
        const totals = { onHand: 0, reserved: 0, available: 0 };
        variantPictureMap.forEach((picture) => {
          totals.onHand += picture.totals.onHand;
          totals.reserved += picture.totals.reserved;
          totals.available += picture.totals.available;
        });
        return totals;
      }
      return {
        onHand: null as number | null,
        reserved: null as number | null,
        available: productData?.stock ?? 0,
      };
    }
    if (inventoryPictureQuery.data) return inventoryPictureQuery.data.totals;
    return {
      onHand: null as number | null,
      reserved: null as number | null,
      available: productData?.stock ?? 0,
    };
  }, [hasVariants, variantPicturesQuery.isSuccess, productVariants, variantPictureMap, inventoryPictureQuery.data, productData?.stock]);
  const inventoryLoading = hasVariants ? variantPicturesQuery.isLoading : inventoryPictureQuery.isLoading;
  const inventoryError = hasVariants ? variantPicturesQuery.isError : inventoryPictureQuery.isError;
  const refetchInventoryPictures = async () => {
    await Promise.allSettled([
      hasVariants ? variantPicturesQuery.refetch() : inventoryPictureQuery.refetch(),
    ]);
  };
  // Concise adjustment history for the Stock tab (Phase 02): the server's
  // append-only movement ledger scoped to this product. The stockMovements
  // family is invalidated by stockChanged/productChanged like every other
  // stock read model.
  const movementsQuery = useQuery({
    queryKey: queryKeys.admin.stockMovements(id),
    queryFn: () => api.adminGetStockMovements(id),
    enabled: Boolean(id),
  });

  const createMutation = useAdminCreateProduct();
  const updateMutation = useAdminUpdateProduct();
  const deleteMutation = useAdminDeleteProduct();

  const [slugManual, setSlugManual] = useState(isEdit);
  const [activeTab, setActiveTab] = useState<EditorTab>('general');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [deliveryOpen, setDeliveryOpen] = useState(false);
  const [forceReload, setForceReload] = useState(false);
  const submitLock = useRef(false);
  const validationLock = useRef(false);
  const persistedProductId = useRef<string | undefined>(id);
  const [attributeErrors, setAttributeErrors] = useState<Record<string, string>>({});
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [operationRequest, setOperationRequest] = useState<ProductOperationRequest | null>(null);
  const pendingIntent = useRef<SaveIntent>('save');
  const editingVersion = useRef<number | undefined>(undefined);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [savedBypass, setSavedBypassState] = useState(false);
  const savedBypassRef = useRef(false);
  const setSavedBypass = (value: boolean) => {
    savedBypassRef.current = value;
    setSavedBypassState(value);
  };
  const [reverseOpen, setReverseOpen] = useState(false);
  const [reversePriceInput, setReversePriceInput] = useState('');
  const [reverseCostHint, setReverseCostHint] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [pendingValues, setPendingValues] = useState<ProductFormValues | null>(null);
  const [slugStatus, setSlugStatus] = useState<'checking' | 'available' | 'taken' | null>(null);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustReview, setAdjustReview] = useState<StockAdjustmentFormValues | null>(null);
  const [discardAdjust, setDiscardAdjust] = useState(false);
  const inventoryOperation = useRetailOperation('product-inventory', ['stockChanged', 'productChanged']);
  const adjustForm = useForm<StockAdjustmentFormValues>({
    resolver: zodResolver(stockAdjustmentSchema),
    defaultValues: { delta: 1, reason: 'restock', note: '', variantId: '' },
  });

  const [variantDialogOpen, setVariantDialogOpen] = useState(false);
  const [editingVariant, setEditingVariant] = useState<ProductVariant | null>(null);
  const [variantDeleteTarget, setVariantDeleteTarget] = useState<ProductVariant | null>(null);
  const [variantSaving, setVariantSaving] = useState(false);
  const [variantDeleting, setVariantDeleting] = useState(false);
  // Validation failures of the variant's own spec overrides, kept apart from the
  // product form's attribute errors so the two editors never clear each other.
  const [variantAttrErrors, setVariantAttrErrors] = useState<Record<string, string>>({});

  // --- Unified creation (§1-§4) ---------------------------------------------
  // The mode and the chosen parent live OUTSIDE react-hook-form on purpose: switching
  // back to a standalone product must not discard what the operator already typed, and
  // a parent is not a field of the record being edited. Only the values that carry over
  // (name, SKU, barcode, price, cost, media, specs) are shared with the product form.
  const [createMode, setCreateMode] = useState<CreateMode>('product');
  const [parentCandidate, setParentCandidate] = useState<ParentCandidate | null>(null);
  const [parentPickerOpen, setParentPickerOpen] = useState(false);
  const [variantCreating, setVariantCreating] = useState(false);
  // The three first-class variant axes; they become the server-derived combo_key.
  const [variantAxes, setVariantAxes] = useState({ color: '', finish: '', size: '', colorHex: '' });
  const queryClient = useQueryClient();
  // A variant mode is only ever a creation flow: an existing product's own editor
  // edits that product, and its variants tab already manages the family.
  const variantMode = !isEdit && createMode === 'variant';
  // The full parent read model supplies everything the variant inherits (§3) — the
  // engine-resolved base price, category, brand, description, SEO and the parent's own
  // spec values — from the one authoritative endpoint rather than a second projection.
  const parentProductQuery = useAdminProduct(variantMode ? parentCandidate?.id ?? '' : '');
  const parentProduct = parentProductQuery.data;
  const parentBasePrice = parentProduct?.price ?? 0;

  const clearParentSelection = () => {
    setParentCandidate(null);
    setVariantAxes({ color: '', finish: '', size: '', colorHex: '' });
  };

  const selectParent = (candidate: ParentCandidate) => {
    setParentCandidate(candidate);
    // The chosen family is the operator's answer to "which product is this a variant
    // of", so the search state must not silently offer the previous one again.
    setVariantAxes({ color: '', finish: '', size: '', colorHex: '' });
  };

  const variantForm = useForm<ProductVariantFormValues>({
    resolver: zodResolver(productVariantSchema),
    defaultValues: { sku: '', color: '', finish: '', size: '', colorHex: '', price: 0, cost: null, isActive: true, images: [] },
  });
  const variantActive = variantForm.watch('isActive');
  const variantImages = variantForm.watch('images');
  const variantColorHex = variantForm.watch('colorHex');
  // The variant endpoint owns the full admin identity (SKU, combination,
  // active state, cost, images); stock still comes from the availability
  // engine on the product projection, so the list merges the two by id.
  const baseVariantPrice = productData?.price ?? 0;
  const variantsQuery = useQuery({
    queryKey: queryKeys.admin.variants(id ?? ''),
    queryFn: () => api.adminGetVariants(id!),
    enabled: Boolean(id) && activeTab === 'variants',
    staleTime: 15_000,
  });
  const variantStockMap = useMemo(() => {
    const map = new Map<string, number>();
    productVariants.forEach((variant) => {
      if (typeof variant.stock === 'number') map.set(variant.id, variant.stock);
    });
    return map;
  }, [productVariants]);

  const form = useForm<ProductFormValues>({
    resolver: (values, context, options) => {
      const intent = pendingIntent.current;
      const publishing = intent === 'publish' || (intent !== 'draft' && intent !== 'preview' && values.active);
      return zodResolver(publishing ? productEditorSchema : productDraftSchema)(values, context, options);
    },
    shouldFocusError: false,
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

  const categoryId = watch('categoryId');
  const attributes = watch('attributes') ?? {};

  // Inheriting means adopting the parent's category, so the attribute definitions the
  // operator edits below are exactly the family's and the variant overrides land on the
  // same typed codes the storefront merges; the base price prefills the variant's own
  // absolute price so a same-price variant needs no typing (§3).
  useEffect(() => {
    if (!variantMode || !parentProduct) return;
    setValue('categoryId', parentProduct.categoryId ?? '', { shouldDirty: true });
    setValue('brandId', parentProduct.brandId ?? '', { shouldDirty: true });
    if (!form.getValues('originalPrice')) {
      setValue('originalPrice', parentProduct.price, { shouldDirty: true });
    }
  }, [variantMode, parentProduct, setValue, form]);

  // A section that does not apply to a variant must never stay mounted (or stay
  // selected) just because the operator switched mode while browsing it.
  useEffect(() => {
    if (variantMode && !VARIANT_TABS.includes(activeTab)) setActiveTab('general');
  }, [variantMode, activeTab]);

  const categoryAttributesQuery = useQuery({
    queryKey: queryKeys.admin.categoryAttributes(categoryId),
    queryFn: () => api.adminGetCategoryAttributes(categoryId),
    enabled: Boolean(categoryId),
    staleTime: 0,
  });
  const allAttributesQuery = useQuery({
    queryKey: queryKeys.admin.categoryAttributes(),
    queryFn: () => api.adminGetAttributes(),
    staleTime: 0,
  });
  const definitions = useMemo(() => categoryAttributesQuery.data ?? [], [categoryAttributesQuery.data]);
  const allDefinitions = useMemo(() => allAttributesQuery.data ?? [], [allAttributesQuery.data]);
  const mergedDefinitions = useMemo(() => {
    const map = new Map(allDefinitions.map((definition) => [definition.code, definition]));
    definitions.forEach((definition) => map.set(definition.code, definition));
    return map;
  }, [allDefinitions, definitions]);
  const refreshAttributeDefinitions = async () => {
    await Promise.allSettled([categoryAttributesQuery.refetch(), allAttributesQuery.refetch()]);
  };
  useEffect(() => {
    setAttributeErrors({});
    form.clearErrors('categoryId');
  }, [categoryId, form]);

  // A category change retires the attribute values the new category does not
  // define while keeping every compatible one. The flag is armed only by an
  // explicit user change (the select or the quick-create dialog), never by
  // hydrating an existing product, so legacy values survive until a change.
  const specPrunePending = useRef(false);
  useEffect(() => {
    if (!specPrunePending.current) return;
    if (!categoryId || !categoryAttributesQuery.isSuccess || categoryAttributesQuery.isFetching) return;
    const validCodes = new Set(definitions.map((definition) => definition.code));
    const current = form.getValues('attributes') ?? {};
    const kept = Object.fromEntries(
      Object.entries(current).filter(([code]) => validCodes.has(code)),
    );
    const removedCount = Object.keys(current).length - Object.keys(kept).length;
    specPrunePending.current = false;
    if (removedCount > 0) {
      setValue('attributes', kept, { shouldDirty: true });
      setAttributeErrors({});
      toast.info(t('productEditor.specsPruned', { count: removedCount }));
    }
  }, [categoryId, categoryAttributesQuery.isSuccess, categoryAttributesQuery.isFetching, definitions, form, setValue, t]);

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

  useEffect(() => {
    if (suppressNextReload.current) { suppressNextReload.current = false; return; }
    if (isEdit && productQuery.data && (!form.formState.isDirty || forceReload)) {
      const p = productQuery.data;
      editingVersion.current = p.version;
      const baseOriginal =
        p.originalPrice && p.originalPrice > 0 ? p.originalPrice : p.price;
      reset({
        slug: p.slug,
        barcode: p.barcode ?? '',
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
        specs: p.specs,
        attributes: p.attributes ?? {},
        stock: p.stock,
        lowStockThreshold: p.lowStockThreshold,
        variants: p.variants ?? [],
        sku: p.sku,
        active: p.active,
        availabilityType: p.availabilityType ?? '',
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

  const handleCopyInternalCode = async (code: string) => {
    try {
      await navigator.clipboard?.writeText(code);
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
      // The promotion summary lives on the pricing tab; activate it first so
      // the section exists before the scroll targets it.
      setActiveTab('pricing');
      discountScrolledRef.current = true;
      window.setTimeout(() => {
        const el = discountSectionRef.current;
        if (!el) return;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const targetInput = el.querySelector<HTMLElement>('a, button');
        targetInput?.focus({ preventScroll: true });
      }, 0);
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

  const blocker = useBlocker(() => isDirty && !savedBypassRef.current);

  const orderedCategories = useMemo(() => {
    const all = categoriesQuery.data ?? [];
    const roots = all.filter((category) => !category.parentId || !all.some((parent) => parent.id === category.parentId));
    const list: { id: string; label: string }[] = [];
    const visited = new Set<string>();
    const visit = (category: (typeof all)[number], depth: number) => {
      if (visited.has(category.id)) return;
      visited.add(category.id);
      list.push({ id: category.id, label: `${'— '.repeat(depth)}${getLocalized(category.name, lang)}` });
      all.filter((child) => child.parentId === category.id).forEach((child) => visit(child, depth + 1));
    };
    roots.forEach((root) => visit(root, 0));
    return list;
  }, [categoriesQuery.data, lang]);

  const images = watch('images');
  const active = watch('active');
  const watchedCost = watch('cost');
  const watchedMarkup = watch('markupPercent');
  const watchedOriginalPrice = watch('originalPrice');
  const saving = isSubmitting || createMutation.isPending || updateMutation.isPending || variantCreating;

  const hasValidCost = Number.isFinite(watchedCost) && watchedCost > 0;
  const hasValidMarkup =
    Number.isFinite(watchedMarkup) && watchedMarkup >= 0 && watchedMarkup <= 500;
  const hasValidOriginalPrice =
    Number.isFinite(watchedOriginalPrice) && watchedOriginalPrice > 0;

  // Storefront prices come from the pricing engine and are already resolved
  // server-side; the form only previews them and never re-applies promotions of
  // its own. The admin product read model is the single source: it carries the
  // engine's winning campaign (product, category, brand or global) and its exact
  // discount, so the editor shows the promotion the storefront actually charges.
  const discountRow = productData ?? null;

  const pricingSummary = discountRow?.pricing;
  const summaryActive = pricingSummary?.status === 'active';
  const summaryDiscountPercent =
    summaryActive && pricingSummary ? Math.round(pricingSummary.discountPercent) : 0;
  // Prefer the campaign's real name from the engine; fall back to the generic
  // source label when a broader category/brand campaign wins without a name.
  const summaryPromotionName = discountRow?.discount?.name
    ? getLocalized(discountRow.discount.name, lang)
    : null;
  const summaryPromotionLabel =
    summaryPromotionName ??
    (summaryActive &&
    pricingSummary &&
    pricingSummary.source !== 'product' &&
    pricingSummary.source !== 'none'
      ? t(`admin.promotions.kind.${pricingSummary.source}`)
      : null);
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
  // The engine's actual per-unit reduction; while the operator edits the base
  // price the live delta is shown so the preview never contradicts the price.
  const summaryDiscountAmount =
    summaryActive && pricingSummary
      ? summaryBaseChanged
        ? Math.max(0, watchedOriginalPrice - summaryFinalPrice)
        : pricingSummary.discountAmount
      : 0;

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

  const focusInvalidFields = (paths: string[]) => {
    // Fields live on different tabs and only the active tab is mounted, so
    // reveal the first offending field's tab before querying the DOM.
    const nextTab = paths.map(tabForFieldPath).find((tab) => tab !== 'general') ?? 'general';
    setActiveTab(nextTab);
    setAdvancedOpen(true);
    setDeliveryOpen(true);
    window.setTimeout(() => {
      const fields = Array.from(document.querySelectorAll<HTMLElement>('#product-form input, #product-form select, #product-form textarea, #sec-images button'));
      const first = fields.find((field) => paths.some((path) => field.getAttribute('name') === path || field.getAttribute('name')?.startsWith(`${path}.`) || (path === 'images' && field.closest('#sec-images'))));
      first?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      first?.focus({ preventScroll: true });
    }, 0);
  };

  const handleAutoSlug = () => {
    const source = nameHy.trim() || watch('name.ru').trim();
    if (!source) return;
    setSlugManual(false);
    setValue('slug', slugify(source), { shouldDirty: true, shouldValidate: true });
  };

  /**
   * Variant mode save (§4). Creates a real `ProductVariant` under the selected parent
   * through the existing variant endpoint — it never creates a product. The absolute
   * price typed here is resolved into the stored signed delta against the parent's
   * engine-resolved price by the API layer, so the parent's own price is never written.
   */
  const executeVariantSubmit = async (values: ProductFormValues, intent: SaveIntent) => {
    if (!parentCandidate) {
      setActiveTab('general');
      toast.error(t('adminExtra.parentRequired'));
      return;
    }
    if (!values.sku.trim()) {
      setError('sku', { message: 'validation.required' });
      focusInvalidFields(['sku']);
      toast.error(t('adminV7.requiredHint'));
      return;
    }
    if (!Number.isFinite(values.originalPrice) || values.originalPrice <= 0) {
      setError('originalPrice', { message: 'validation.pricePositive' });
      setActiveTab('general');
      focusInvalidFields(['originalPrice']);
      toast.error(t('adminV7.requiredHint'));
      return;
    }
    submitLock.current = true;
    setVariantCreating(true);
    const combination: Record<string, string> = {};
    if (variantAxes.color.trim()) combination.color = variantAxes.color.trim();
    if (variantAxes.finish.trim()) combination.finish = variantAxes.finish.trim();
    if (variantAxes.size.trim()) combination.size = variantAxes.size.trim();
    const payload: ProductVariantPayload = {
      sku: values.sku.trim(),
      barcode: values.barcode?.trim() ? values.barcode.trim() : null,
      label: { hy: values.name.hy.trim(), ru: values.name.ru.trim() },
      combination,
      colorHex: variantAxes.colorHex.trim() ? variantAxes.colorHex.trim() : null,
      price: values.originalPrice,
      // Acquisition data leaves the browser only for a cost-privileged operator (§9).
      ...(canSeeCost ? { cost: variantCostInput(values.cost) } : {}),
      isActive: intent === 'draft' ? false : intent === 'publish' ? true : values.active,
      attributes: values.attributes ?? {},
    };
    try {
      const created = await api.adminCreateVariant(parentCandidate.id, payload, parentBasePrice);
      if (values.images.length > 0) {
        await api.adminSaveVariantImages(parentCandidate.id, created.id, values.images);
      }
      // One domain invalidation refreshes every affected read model: the admin
      // directory, the parent's variant list, the storefront grid and card queries,
      // the availability and pricing projections and the live cart validation.
      invalidateDomain(queryClient, 'productChanged', { entityId: parentCandidate.id });
      toast.success(t('adminExtra.variantSavedToast'));
      setSavedBypass(true);
      if (intent === 'another') {
        // "Save and continue" stays inside the family: the parent, its inherited
        // category and the base price are kept, the per-variant identity is cleared.
        reset({
          ...EMPTY_DEFAULTS,
          categoryId: parentProduct?.categoryId ?? '',
          brandId: parentProduct?.brandId ?? '',
          originalPrice: parentBasePrice,
          cost: canSeeCost ? 0 : 1,
          active: values.active,
        });
        setVariantAxes({ color: '', finish: '', size: '', colorHex: '' });
        setAttributeErrors({});
      } else {
        navigate(`/admin/products/${parentCandidate.id}`);
      }
      setSavedBypass(false);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'SKU_TAKEN') {
        setError('sku', { message: 'admin.products.errors.skuTaken' });
        focusInvalidFields(['sku']);
        toast.error(t('admin.products.errors.skuTaken'));
      } else if (err instanceof ApiError && err.code === 'BARCODE_TAKEN') {
        setError('barcode', { message: 'adminExtra.barcodeTaken' });
        focusInvalidFields(['barcode']);
        toast.error(t('adminExtra.barcodeTaken'));
      } else if (err instanceof ApiError && err.code === 'DUPLICATE_VARIANT') {
        setActiveTab('general');
        toast.error(t('adminExtra.duplicateVariant'));
      } else if (err instanceof ApiError && err.code === 'PARENT_NOT_ELIGIBLE') {
        toast.error(err.message);
        setParentCandidate(null);
      } else {
        toast.error(t('common.error'));
      }
    } finally {
      submitLock.current = false;
      setVariantCreating(false);
    }
  };

  const executeSubmit = async (values: ProductFormValues, bypassVersion = false, intent: SaveIntent = 'save') => {
    if (submitLock.current) return;
    pendingIntent.current = intent;
    // §4: a variant-mode save never creates a product. It goes to the existing variant
    // endpoint and links to the selected parent, so no duplicate standalone row appears.
    if (variantMode) {
      await executeVariantSubmit(values, intent);
      return;
    }
    const publishing = intent === 'publish' || (intent !== 'draft' && intent !== 'preview' && values.active);
    if (values.categoryId && (!categoryAttributesQuery.isSuccess || categoryAttributesQuery.isFetching)) {
      setError('categoryId', { message: 'productEditor.attributesUnavailable' });
      focusInvalidFields(['categoryId']);
      return;
    }
    const currentAttributes = values.attributes ?? {};
    const hasExtraAttributes = Object.keys(currentAttributes).some(
      (code) => !definitions.some((definition) => definition.code === code),
    );
    if (hasExtraAttributes && (!allAttributesQuery.isSuccess || allAttributesQuery.isFetching)) {
      setError('categoryId', { message: 'productEditor.attributesUnavailable' });
      focusInvalidFields(['categoryId']);
      return;
    }
    const selectedAttributes = Object.fromEntries(
      Object.entries(currentAttributes).filter(([code]) => mergedDefinitions.has(code)),
    );
    const extraValidationDefinitions = Object.keys(selectedAttributes)
      .filter((code) => !definitions.some((definition) => definition.code === code))
      .map((code) => mergedDefinitions.get(code))
      .filter((definition): definition is NonNullable<typeof definition> => Boolean(definition))
      .map((definition) => ({ ...definition, isRequired: false }));
    const invalidAttributes = validateProductAttributes(
      [...definitions, ...extraValidationDefinitions],
      selectedAttributes,
      publishing,
    );
    setAttributeErrors(invalidAttributes);
    const invalidPaths = Object.keys(invalidAttributes).map((code) => `attributes.${code}`);
    if (publishing && !values.categoryId) {
      setError('categoryId', { message: 'validation.required' });
      invalidPaths.push('categoryId');
    }
    if (invalidPaths.length) {
      focusInvalidFields(invalidPaths);
      toast.error(t('adminV7.requiredHint'));
      return;
    }
    submitLock.current = true;
    const cleanSeo = {
      title: {
        hy: values.seo?.title?.hy ?? '',
        ru: values.seo?.title?.ru ?? '',
      },
      description: {
        hy: values.seo?.description?.hy ?? '',
        ru: values.seo?.description?.ru ?? '',
      },
    };

    const leadMin = values.leadTimeDays?.min;
    const leadMax = values.leadTimeDays?.max;
    const leadTimePayload =
      typeof leadMin === 'number' && typeof leadMax === 'number'
        ? { min: leadMin, max: leadMax }
        : null;
    const handlingDaysPayload =
      typeof values.handlingDays === 'number' && Number.isFinite(values.handlingDays)
        ? values.handlingDays
        : null;

    const payload = {
      slug: values.slug,
      name: values.name,
      description: values.description,
      price: values.originalPrice,
      attributes: selectedAttributes,
      ...(canSeeCost ? { cost: values.cost } : {}),
      // Promotions live in the marketing workspace; omitting `discount` keeps
      // the stored campaign (name, campaignId, draft, archived) untouched.
      categoryId: values.categoryId,
      brandId: values.brandId,
      images: values.images,
      sku: values.sku,
      barcode: values.barcode?.trim() ?? '',
      active: intent === 'draft' || intent === 'preview' ? false : intent === 'publish' ? true : values.active,
      availabilityType: values.availabilityType || null,
      leadTimeDays: leadTimePayload,
      handlingDays: handlingDaysPayload,
      pickupReady: values.pickupReady ?? true,
      seo: cleanSeo,
      expectedVersion:
        persistedProductId.current && !bypassVersion && editingVersion.current !== undefined
          ? editingVersion.current
          : undefined,
    } as ProductPayload & { expectedVersion?: number };

    try {
      setSavedBypass(true);
      let saved;
      if (persistedProductId.current) {
        saved = await updateMutation.mutateAsync({ id: persistedProductId.current, payload });
        toast.success(t('admin.products.form.updatedToast'));
      } else {
        saved = await createMutation.mutateAsync(payload);
        toast.success(t('admin.products.form.createdToast'));
      }
      persistedProductId.current = saved.id;
      editingVersion.current = saved.version;
      if (intent === 'another') {
        persistedProductId.current = undefined;
        editingVersion.current = undefined;
        setAttributeErrors({});
        suppressNextReload.current = true;
        reset(canSeeCost ? EMPTY_DEFAULTS : { ...EMPTY_DEFAULTS, cost: 1, markupPercent: 0 });
        setSlugManual(false);
        setAdvancedOpen(false);
        // Keep the save bypass armed through the navigation so the freshly
        // reset form is not flagged as "unsaved changes" by the blocker.
        navigate('/admin/products/new');
        setSavedBypass(false);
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
        if (err.code === 'PRODUCT_SAVE_PARTIAL') {
          if (typeof err.details?.productId === 'string') persistedProductId.current = err.details.productId;
          if (typeof err.details?.version === 'number') editingVersion.current = err.details.version;
          if (Array.isArray(err.details?.images) && err.details.images.every((image) => typeof image === 'string')) setValue('images', err.details.images, { shouldDirty: true });
          setError('images', { message: 'productEditor.partialSave' });
          focusInvalidFields(['images']);
          toast.error(t('productEditor.partialSave'));
          return;
        }
        if (['MISSING_REQUIRED_ATTRIBUTE', 'INVALID_ATTRIBUTE_VALUE', 'UNKNOWN_ATTRIBUTE_OPTION', 'UNKNOWN_ATTRIBUTE'].includes(err.code)) {
          const code = typeof err.details?.attributeCode === 'string' ? err.details.attributeCode : undefined;
          const message = err.code === 'MISSING_REQUIRED_ATTRIBUTE' ? 'productEditor.requiredAttribute' : err.code === 'UNKNOWN_ATTRIBUTE_OPTION' ? 'productEditor.invalidOption' : 'productEditor.invalidValue';
          if (code) {
            setAttributeErrors((previous) => ({ ...previous, [code]: message }));
            focusInvalidFields([`attributes.${code}`]);
          }
          toast.error(t(message));
          void refreshAttributeDefinitions();
          return;
        }
        if (err.code === 'INCOMPLETE_PRODUCT') {
          if (!values.categoryId) setError('categoryId', { message: 'validation.required' });
          focusInvalidFields(!values.categoryId ? ['categoryId'] : ['name.hy', 'originalPrice']);
          toast.error(t('adminV7.errors.PRODUCT_INCOMPLETE'));
          return;
        }
        if (err.code === 'VALIDATION_ERROR' && err.details?.errors && typeof err.details.errors === 'object') {
          const paths: string[] = [];
          for (const key of Object.keys(err.details.errors)) {
            const field = key === 'price' ? 'originalPrice' : key === 'costPrice' ? 'cost' : key;
            if (field.startsWith('attributes.')) {
              setAttributeErrors((previous) => ({ ...previous, [field.slice('attributes.'.length)]: 'productEditor.invalidValue' }));
              paths.push(field);
            } else if (KNOWN_PRODUCT_FIELDS.has(field.split('.')[0])) {
              setError(field as keyof ProductFormValues, { message: 'productEditor.invalidValue' });
              paths.push(field);
            }
          }
          focusInvalidFields(paths);
          toast.error(t('productEditor.invalidValue'));
          return;
        }
        if (err.code === 'SLUG_TAKEN') {
          setAdvancedOpen(true);
          setError('slug', { message: 'admin.products.errors.slugTaken' });
          focusInvalidFields(['slug']);
          return;
        }
        if (err.code === 'SKU_TAKEN') {
          setAdvancedOpen(true);
          setError('sku', { message: 'admin.products.errors.skuTaken' });
          focusInvalidFields(['sku']);
          return;
        }
        if (err.code === 'INVALID_COST') {
          setError('cost', { message: 'admin.products.pricing.costRequired' });
          focusInvalidFields(['cost']);
          return;
        }
        if (err.code === 'INVALID_MARKUP') {
          setError('markupPercent', {
            message: 'admin.products.pricing.invalidMarkup',
          });
          focusInvalidFields(['markupPercent']);
          return;
        }
        if (err.code === 'INVALID_ORIGINAL_PRICE') {
          setError('originalPrice', { message: 'validation.pricePositive' });
          focusInvalidFields(['originalPrice']);
          return;
        }
      }
      toast.error(t('common.error'));
    } finally {
      submitLock.current = false;
    }
  };

  const revealErrors = (invalid: typeof errors) => {
    const paths: string[] = [];
    const collect = (node: unknown, prefix = '') => {
      if (!node || typeof node !== 'object') return;
      if ('message' in node) { paths.push(prefix); return; }
      Object.entries(node).forEach(([key, value]) => { if (key !== 'ref') collect(value, prefix ? `${prefix}.${key}` : key); });
    };
    collect(invalid);
    focusInvalidFields(paths);
    toast.error(t('adminV7.requiredHint'));
  };
  const saveWithIntent = async (intent: SaveIntent, event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (saving || submitLock.current || validationLock.current) return;
    validationLock.current = true;
    pendingIntent.current = intent;
    try {
      await handleSubmit((values) => executeSubmit(values, false, intent), revealErrors)(event);
    } finally {
      validationLock.current = false;
    }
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

  const adjustVariantId = adjustForm.watch('variantId');
  const adjustPicture = hasVariants ? variantPictureMap.get(adjustVariantId ?? '') : inventoryPictureQuery.data;
  const openAdjust = () => {
    if (!id) return;
    setAdjustReview(null);
    adjustForm.reset({ delta: 1, reason: 'restock', note: '', variantId: '' });
    setAdjustOpen(true);
    void refetchInventoryPictures();
  };
  /** Stock-tab shortcut: open the adjust dialog with the variant preselected. */
  const openAdjustForVariant = (variantId: string) => {
    if (!id) return;
    setAdjustReview(null);
    adjustForm.reset({ delta: 1, reason: 'restock', note: '', variantId });
    setAdjustOpen(true);
    void refetchInventoryPictures();
  };
  const closeAdjust = () => {
    if (inventoryOperation.busy) return;
    if (adjustReview) {
      setAdjustReview(null);
      return;
    }
    if (adjustForm.formState.isDirty) setDiscardAdjust(true);
    else setAdjustOpen(false);
  };
  const handleAdjustSubmit = (values: StockAdjustmentFormValues) => {
    if (hasVariants && !values.variantId) {
      adjustForm.setError('variantId', { message: 'retail.errors.VARIANT_REQUIRED' });
      return;
    }
    if (!adjustPicture) {
      toast.error(t('adminExtra.inventoryUnavailable'));
      return;
    }
    setAdjustReview(values);
  };
  const commitAdjustment = async () => {
    if (!id || !adjustReview || !adjustPicture) return;
    const payload = {
      productId: id,
      expectedVersion: productData?.version ?? editingVersion.current ?? 1,
      change: {
        kind: 'adjust' as const,
        ...adjustReview,
        variantId: adjustReview.variantId || undefined,
      },
    };
    const saved = await inventoryOperation.execute('inventory_change', payload, (operationId) =>
      api.adminCommitInventory({ ...payload, operationId }),
    );
    if (saved) {
      if (typeof saved.version === 'number') editingVersion.current = saved.version;
      setAdjustReview(null);
      setAdjustOpen(false);
      adjustForm.reset({ delta: 1, reason: 'restock', note: '', variantId: '' });
      await Promise.allSettled([productQuery.refetch(), refetchInventoryPictures(), movementsQuery.refetch()]);
    }
  };

  // --- Variant management (the existing ProductVariant architecture) --------

  const openVariantCreate = () => {
    setEditingVariant(null);
    variantForm.reset({
      sku: '',
      barcode: '',
      color: '',
      finish: '',
      size: '',
      colorHex: '',
      price: baseVariantPrice,
      cost: null,
      isActive: true,
      images: [],
      attributes: {},
    });
    setVariantDialogOpen(true);
  };

  const openVariantEdit = (variant: ProductVariant) => {
    setEditingVariant(variant);
    const combination = variant.combination ?? {};
    variantForm.reset({
      sku: variant.sku ?? '',
      barcode: variant.barcode ?? '',
      color: typeof combination.color === 'string' ? combination.color : '',
      finish: typeof combination.finish === 'string' ? combination.finish : '',
      size: typeof combination.size === 'string' ? combination.size : '',
      colorHex: variant.colorHex ?? '',
      price: baseVariantPrice + (variant.priceDelta ?? 0),
      cost: typeof variant.cost === 'number' ? variant.cost : null,
      isActive: variant.isActive !== false,
      images: variant.images ?? [],
      // Only the variant's OWN overrides are prefilled: resending the parent's merged
      // values would freeze them into variant rows (§3).
      attributes: variant.ownAttributes ?? {},
    });
    setVariantDialogOpen(true);
  };

  // The directory opens one exact sellable: land on the Variants tab and edit that
  // row, so a variant is manageable without hunting through the parent's list.
  const variantFocusApplied = useRef(false);
  useEffect(() => {
    if (!isEdit || !focusVariantId || variantFocusApplied.current) return;
    const target = productVariants.find((variant) => variant.id === focusVariantId);
    if (!target) return;
    variantFocusApplied.current = true;
    setActiveTab('variants');
    openVariantEdit(target);
  }, [isEdit, focusVariantId, productVariants, openVariantEdit]);

  const saveVariantDialog = async (values: ProductVariantFormValues) => {
    if (!id) return;
    setVariantSaving(true);
    try {
      const combination: Record<string, string> = {};
      if (values.color) combination.color = values.color;
      if (values.finish) combination.finish = values.finish;
      if (values.size) combination.size = values.size;
      const payload: ProductVariantPayload = {
        sku: values.sku.trim(),
        barcode: values.barcode?.trim() ? values.barcode.trim() : null,
        combination,
        colorHex: values.colorHex?.trim() ? values.colorHex.trim() : null,
        price: values.price,
        cost: values.cost,
        isActive: values.isActive,
        attributes: values.attributes ?? {},
      };
      const variantId = editingVariant
        ? editingVariant.id
        : (await api.adminCreateVariant(id, payload, baseVariantPrice)).id;
      if (editingVariant) await api.adminUpdateVariant(id, editingVariant.id, payload, baseVariantPrice);
      // Variant media sync only ever touches rows tagged with this variant.
      await api.adminSaveVariantImages(id, variantId, values.images);
      toast.success(t('adminExtra.variantSavedToast'));
      setVariantDialogOpen(false);
      setEditingVariant(null);
      await Promise.allSettled([variantsQuery.refetch(), productQuery.refetch()]);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'SKU_TAKEN') {
        variantForm.setError('sku', { message: 'admin.products.errors.skuTaken' });
      } else if (err instanceof ApiError && err.code === 'BARCODE_TAKEN') {
        variantForm.setError('barcode', { message: 'adminExtra.barcodeTaken' });
      } else if (err instanceof ApiError && err.code === 'DUPLICATE_VARIANT') {
        toast.error(t('adminExtra.duplicateVariant'));
      } else {
        toast.error(t('common.error'));
      }
    } finally {
      setVariantSaving(false);
    }
  };

  const handleVariantDelete = async () => {
    if (!id || !variantDeleteTarget) return;
    setVariantDeleting(true);
    try {
      await api.adminDeleteVariant(id, variantDeleteTarget.id);
      toast.success(t('adminExtra.variantDeletedToast'));
      setVariantDeleteTarget(null);
      await Promise.allSettled([variantsQuery.refetch(), productQuery.refetch()]);
    } catch {
      toast.error(t('common.error'));
    } finally {
      setVariantDeleting(false);
    }
  };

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
    return <ErrorState error={productQuery.error} onRetry={() => void productQuery.refetch()} />;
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
          {!isEdit && !variantMode && <Button type="button" variant="secondary" disabled={saving} onClick={() => saveWithIntent('preview')}>{t('adminV7.savePreview')}</Button>}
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
      <form noValidate id="product-form" onSubmit={(event) => { void saveWithIntent('save', event); }} className="space-y-5 pb-6">
        <p className="text-small text-ink-muted">{t('adminV7.requiredHint')}</p>
        <PresenceFade show={isEdit && viewers.length > 0} itemKey="product-presence-viewers">
          <div className="space-y-2">
            <div
              data-testid="presence-viewers"
              className="flex flex-wrap items-center gap-2 text-caption text-ink-muted"
            >
              <Users className="size-3.5 text-lime-700" aria-hidden="true" />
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
        <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as EditorTab)}>
          <TabsList aria-label={t('adminWorkspace.editorSections')} className="w-full max-w-full overflow-x-auto sm:w-fit">
            {EDITOR_TABS.filter((tab) => !variantMode || VARIANT_TABS.includes(tab.value)).map((tab) => (
              <TabsTrigger key={tab.value} value={tab.value} className="min-h-11">
                {t(tab.labelKey)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <div className="space-y-5 pt-5">
          {activeTab === 'general' && (
            <Card id="sec-main" className="min-w-0 scroll-mt-[calc(var(--lumex-header-offset,96px)+0.5rem)]">
              <CardHeader className="border-b border-border-subtle pb-4">
                <CardTitle>
                  {t('admin.products.form.mainInfo')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-5">
                {/* §1 — what is being created. Local to the editor, so switching back
                    never throws away the fields the operator already filled in. */}
                {!isEdit && (
                  <ProductModeSelector
                    value={createMode}
                    onChange={(mode) => {
                      setCreateMode(mode);
                      if (mode === 'product') clearParentSelection();
                    }}
                  />
                )}

                {variantMode && (
                  <div className="space-y-3">
                    {parentCandidate ? (
                      <ParentProductSummary
                        candidate={parentCandidate}
                        onOpen={() => setParentPickerOpen(true)}
                        onClear={clearParentSelection}
                      />
                    ) : (
                      <Button type="button" variant="secondary" onClick={() => setParentPickerOpen(true)}>
                        <Layers className="size-4" aria-hidden="true" />
                        {t('adminExtra.parentPick')}
                      </Button>
                    )}
                    {parentProductQuery.isLoading && parentCandidate && <Skeleton className="h-16" />}

                    {/* §3 — what the variant takes from the family, visibly not editable here. */}
                    {parentProduct && (
                      <div className="space-y-3 rounded-control border border-border-subtle bg-surface-muted/60 p-3">
                        <p className="text-caption font-semibold tracking-wide text-ink-muted uppercase">
                          {t('adminExtra.inheritedTitle')}
                        </p>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <InheritedField
                            label={t('admin.products.form.category')}
                            value={orderedCategories.find((option) => option.id === parentProduct.categoryId)?.label ?? ''}
                          />
                          <InheritedField
                            label={t('admin.products.form.brand')}
                            value={(brandsQuery.data ?? []).find((option) => option.id === parentProduct.brandId)?.name ?? ''}
                          />
                          <InheritedField
                            label={t('adminExtra.parentPrice')}
                            value={formatAmd(parentProduct.price)}
                          />
                          <InheritedField
                            label={t('admin.products.form.specsTitle')}
                            value={String(parentProduct.specs?.length ?? 0)}
                          />
                        </div>
                        <p className="text-caption text-ink-muted">{t('adminExtra.inheritedHint')}</p>
                      </div>
                    )}

                    {/* §3 — the variant's own distinguishing axes. */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <FieldWrapper htmlFor="variant-axis-color" label={t('adminExtra.variantColor')}>
                        <div className="flex items-center gap-2">
                          <Input
                            id="variant-axis-color"
                            maxLength={80}
                            value={variantAxes.color}
                            onChange={(event) => setVariantAxes((current) => ({ ...current, color: event.target.value }))}
                          />
                          <input
                            type="color"
                            aria-label={t('adminExtra.variantColor')}
                            value={swatchInput(variantAxes.colorHex)}
                            onChange={(event) => setVariantAxes((current) => ({ ...current, colorHex: event.target.value }))}
                            className="h-9 w-11 shrink-0 cursor-pointer rounded-control border border-border-strong bg-surface p-0.5"
                          />
                        </div>
                      </FieldWrapper>
                      <FieldWrapper htmlFor="variant-axis-finish" label={t('adminExtra.variantFinish')}>
                        <Input
                          id="variant-axis-finish"
                          maxLength={80}
                          value={variantAxes.finish}
                          onChange={(event) => setVariantAxes((current) => ({ ...current, finish: event.target.value }))}
                        />
                      </FieldWrapper>
                      <FieldWrapper htmlFor="variant-axis-size" label={t('adminExtra.variantSize')}>
                        <Input
                          id="variant-axis-size"
                          maxLength={80}
                          value={variantAxes.size}
                          onChange={(event) => setVariantAxes((current) => ({ ...current, size: event.target.value }))}
                        />
                      </FieldWrapper>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <FieldWrapper
                        htmlFor="variant-own-price"
                        label={t('adminExtra.variantPrice')}
                        required
                        hint={`${t('adminExtra.variantBasePrice')}: ${formatAmd(parentBasePrice)}`}
                        error={
                          errors.originalPrice?.message ? t(errors.originalPrice.message) : undefined
                        }
                      >
                        <Input
                          id="variant-own-price"
                          type="number"
                          min={0}
                          step={10}
                          inputMode="numeric"
                          {...register('originalPrice', { valueAsNumber: true })}
                        />
                      </FieldWrapper>
                      {canSeeCost && (
                        <FieldWrapper
                          htmlFor="variant-own-cost"
                          label={t('admin.products.pricing.cost')}
                          hint={t('adminExtra.variantCostHint')}
                          error={errors.cost?.message ? t(errors.cost.message) : undefined}
                        >
                          <Input
                            id="variant-own-cost"
                            type="number"
                            min={0}
                            step={1}
                            inputMode="numeric"
                            {...register('cost', { setValueAs: variantCostInput })}
                          />
                        </FieldWrapper>
                      )}
                    </div>

                    {/* §3 — a variant is individually sellable or not, independently of
                        its parent; the switch drives the recorded is_active flag. */}
                    <div className="flex items-center justify-between gap-3 rounded-control border border-border-subtle bg-surface-muted/60 p-3">
                      <div className="min-w-0">
                        <Label htmlFor="variant-active-state" className="cursor-pointer">
                          {t('admin.products.form.statusLabel')}
                        </Label>
                        <p className="text-caption text-ink-muted">{t('admin.products.form.statusHint')}</p>
                      </div>
                      <Switch
                        id="variant-active-state"
                        checked={Boolean(active)}
                        onCheckedChange={(val) => setValue('active', Boolean(val), { shouldDirty: true })}
                      />
                    </div>
                  </div>
                )}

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
                  requiredRu={false}
                />

                {!variantMode && (
                <details open={advancedOpen} onToggle={(event) => setAdvancedOpen(event.currentTarget.open)} className="space-y-3">
                  <summary className="min-h-11 cursor-pointer font-semibold">{t('admin.products.form.slug')}</summary>
                <FieldWrapper
                  htmlFor="product-slug"
                  label={t('admin.products.form.slug')}
                  hint={t('admin.products.form.slugHint')}
                  error={errors.slug?.message ? t(errors.slug.message) : undefined}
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
                      <Wand2 className="size-3.5 text-lime-700" aria-hidden="true" />
                      <span className="hidden sm:inline">{t('admin.products.form.slugAuto')}</span>
                    </Button>
                  </div>
                </FieldWrapper>
                </details>
                )}

                {variantMode ? (
                  /* §3 — the description is the family's; a variant is not a second text. */
                  <div className="rounded-control border border-border-subtle bg-surface-muted/60 p-3">
                    <p className="text-caption font-semibold text-ink-muted">{t('adminExtra.inheritedDescription')}</p>
                    <p className="mt-1 line-clamp-3 text-body-sm text-ink">
                      {getLocalized(parentProduct?.description ?? { hy: '', ru: '' }, lang)}
                    </p>
                  </div>
                ) : (
                <>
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
                />
                <p className="text-caption text-ink-muted">
                  {t('admin.products.form.markdownHint')}
                </p>
                </>
                )}
              </CardContent>
            </Card>
          )}

          {variantMode && (
            <ParentProductPickerDialog
              open={parentPickerOpen}
              onOpenChange={setParentPickerOpen}
              onSelect={selectParent}
            />
          )}

          {activeTab === 'images' && (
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
          )}

          {activeTab === 'general' && (
            <Card id="sec-identity" className="min-w-0 scroll-mt-[calc(var(--lumex-header-offset,96px)+0.5rem)]">
              <CardHeader className="border-b border-border-subtle pb-4">
                <CardTitle>{t('admin.products.form.identityTitle')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-5">
                {!variantMode && (
                <>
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
                    {...register('categoryId', {
                      // An explicit category change retires attribute values the
                      // new category does not define (see the prune effect).
                      onChange: () => {
                        specPrunePending.current = true;
                      },
                    })}
                    className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20"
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

                <FieldWrapper htmlFor="product-brand" label={t('admin.products.form.brand')} error={errors.brandId?.message ? t(errors.brandId.message) : undefined}>
                  <select id="product-brand" {...register('brandId')} className="h-11 w-full rounded-control border border-border-subtle bg-surface px-3 text-base text-ink">
                    <option value="">{t('admin.products.filters.brand')}</option>
                    {(brandsQuery.data ?? []).map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
                  </select>
                </FieldWrapper>
                </>
                )}
                <FieldWrapper
                  htmlFor="product-sku"
                  label={t('admin.products.form.sku')}
                  error={errors.sku?.message ? t(errors.sku.message) : undefined}
                  required
                >
                  <Input id="product-sku" {...register('sku')} className="font-mono" />
                </FieldWrapper>
                <FieldWrapper
                  htmlFor="product-barcode"
                  label={t('adminV7.barcode')}
                  hint={t('adminV7.barcodeHint')}
                  error={errors.barcode?.message ? t(errors.barcode.message) : undefined}
                >
                  <Input id="product-barcode" maxLength={64} {...register('barcode')} className="font-mono" />
                </FieldWrapper>
              </CardContent>
            </Card>
          )}

          {activeTab === 'specs' && (
            <Card id="sec-specs" className="min-w-0 scroll-mt-[calc(var(--lumex-header-offset,96px)+0.5rem)]">
              <CardHeader className="border-b border-border-subtle pb-4">
                <CardTitle>
                  {t('admin.products.form.specsTitle')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 pt-5">
                {variantMode && (
                  /* §3 — the same editor, but every value written here is scoped to this
                     variant and overrides the family's value instead of replacing it. */
                  <p className="rounded-control border border-border-subtle bg-surface-muted/60 px-3 py-2 text-caption text-ink-muted">
                    {t('adminExtra.variantSpecsHint')}
                  </p>
                )}
                {!categoryId && Object.keys(attributes).length === 0 ? (
                  <p className="text-small text-ink-muted">{t('productEditor.selectCategory')}</p>
                ) : !categoryId ? (
                  <>
                    <p className="text-small text-ink-muted">{t('productEditor.selectCategory')}</p>
                    <CategoryAttributeEditor
                      definitions={[]}
                      allDefinitions={allDefinitions}
                      values={attributes}
                      errors={attributeErrors}
                      disabled={saving}
                      onRefresh={refreshAttributeDefinitions}
                      onChange={(code, value) => {
                        setValue('attributes', { ...form.getValues('attributes'), [code]: value }, { shouldDirty: true });
                        setAttributeErrors((previous) => { const next = { ...previous }; delete next[code]; return next; });
                      }}
                    />
                  </>
                ) : categoryAttributesQuery.isPending ? (
                  <Skeleton className="h-24 w-full" />
                ) : categoryAttributesQuery.isError ? (
                  <div role="alert" className="space-y-3">
                    <p>{t('productEditor.attributesUnavailable')}</p>
                    <Button type="button" variant="secondary" onClick={() => void refreshAttributeDefinitions()}>
                      {t('common.retry')}
                    </Button>
                  </div>
                ) : (
                  <CategoryAttributeEditor
                    definitions={definitions}
                    allDefinitions={allDefinitions}
                    values={attributes}
                    errors={attributeErrors}
                    disabled={saving}
                    onRefresh={refreshAttributeDefinitions}
                    onChange={(code, value) => {
                      setValue('attributes', { ...form.getValues('attributes'), [code]: value }, { shouldDirty: true });
                      setAttributeErrors((previous) => { const next = { ...previous }; delete next[code]; return next; });
                    }}
                  />
                )}
              </CardContent>
            </Card>
          )}

          {activeTab === 'variants' && (
            <Card id="sec-variants" className="min-w-0 scroll-mt-[calc(var(--lumex-header-offset,96px)+0.5rem)]">
              <CardHeader className="border-b border-border-subtle pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle>{t('adminExtra.variantsTitle')}</CardTitle>
                  {isEdit && (
                    <Button type="button" variant="secondary" size="sm" onClick={openVariantCreate}>
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>{t('adminExtra.addVariant')}</span>
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-3 pt-5">
                {!isEdit ? (
                  <p className="text-caption text-ink-muted">{t('adminExtra.variantsSaveFirstHint')}</p>
                ) : variantsQuery.isLoading ? (
                  <Skeleton className="h-24 w-full" />
                ) : variantsQuery.isError ? (
                  <div role="alert" className="space-y-3">
                    <p className="text-small text-ink-muted">{t('common.error')}</p>
                    <Button type="button" variant="secondary" onClick={() => void variantsQuery.refetch()}>
                      {t('common.retry')}
                    </Button>
                  </div>
                ) : (variantsQuery.data ?? []).length === 0 ? (
                  <p className="text-small text-ink-muted">{t('adminExtra.noVariants')}</p>
                ) : (
                  <ul className="space-y-2">
                    {(variantsQuery.data ?? []).map((variant) => {
                      const variantPrice = baseVariantPrice + (variant.priceDelta ?? 0);
                      const variantAvailable = variantStockMap.get(variant.id);
                      return (
                        <li
                          key={variant.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-border-subtle bg-surface-muted/50 px-3 py-2 text-small"
                        >
                          <div className="min-w-0">
                            <p className="flex flex-wrap items-center gap-2 break-words font-medium text-ink">
                              <span>{getLocalized(variant.label, lang) || variant.sku || variant.id}</span>
                              {variant.isActive === false && (
                                <Badge variant="secondary" className="text-micro">{t('adminExtra.variantInactiveBadge')}</Badge>
                              )}
                            </p>
                            <p className="font-mono text-caption text-ink-muted">{variant.sku ?? '—'}</p>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-ink-muted">
                            <span className="font-sans tabular-nums">{formatAmd(variantPrice)}</span>
                            {canSeeCost && (
                              <span className="tabular-nums">
                                {t('admin.products.pricing.cost')}: {typeof variant.cost === 'number' ? formatAmd(variant.cost) : '—'}
                              </span>
                            )}
                            <span>
                              {t('adminExtra.inventoryAvailable')}: {typeof variantAvailable === 'number' ? variantAvailable : '—'}
                            </span>
                            <span>
                              {t('adminExtra.variantImages')}: {variant.images?.length ?? 0}
                            </span>
                          </div>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={t('admin.common.edit')}
                              title={t('admin.common.edit')}
                              onClick={() => openVariantEdit(variant)}
                            >
                              <Pencil className="size-4" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={t('admin.common.delete')}
                              title={t('admin.common.delete')}
                              className="text-lumex-error-text hover:bg-status-danger/10"
                              onClick={() => setVariantDeleteTarget(variant)}
                            >
                              <Trash2 className="size-4" aria-hidden="true" />
                            </Button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>
          )}

          {activeTab === 'seo' && (
            <Card id="sec-seo" className="min-w-0 scroll-mt-[calc(var(--lumex-header-offset,96px)+0.5rem)]">
              <CardHeader className="border-b border-border-subtle pb-4">
                <CardTitle>
                  {t('admin.products.form.seoTitle')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-5">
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
            </Card>
          )}

          {activeTab === 'pricing' && (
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
                        {productQuery.data.internalCode}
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
                                  className="inline-flex cursor-help items-center rounded-full text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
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
                        className="inline-flex min-h-9 [@media(pointer:coarse)]:min-h-11 items-center gap-2 text-caption font-semibold text-lime-700 transition-colors hover:underline"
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
                            {summaryDiscountPercent > 0 ? (
                              <span className="block max-w-[320px] break-words">
                                {summaryPromotionLabel ? `${summaryPromotionLabel} · ` : ''}
                                -{summaryDiscountPercent}%
                              </span>
                            ) : (
                              t('admin.promotions.productSection.none')
                            )}
                          </dd>
                        </div>
                        {summaryDiscountPercent > 0 && (
                          <div className="flex items-baseline justify-between gap-3 border-b border-border-subtle px-3 py-2">
                            <dt className="min-w-0 text-caption text-ink-muted">
                              {t('admin.promotions.productSection.discount')}
                            </dt>
                            <dd
                              data-testid="computed-discount-amount"
                              className="shrink-0 font-sans text-small font-semibold text-lime-700 tabular-nums"
                            >
                              -{formatAmd(summaryDiscountAmount)} (-{summaryDiscountPercent}%)
                            </dd>
                          </div>
                        )}
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-border-subtle bg-lime-50 px-3 py-2">
                          <dt className="flex min-w-0 items-center gap-2 text-caption font-semibold text-lime-700">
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
                              className="font-sans text-price font-bold text-lime-700 tabular-nums"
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
                              ? 'admin.priceWarning.loss'
                              : 'admin.priceWarning.low',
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
                            className="border-lime-700/40 text-lime-700 hover:bg-lime-50"
                            nativeButton={false}
                            render={
                              <Link to={`/admin/marketing?view=promotions&product=${encodeURIComponent(id)}`} />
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
                                to={`/admin/marketing?view=promotions&product=${encodeURIComponent(id)}&new=1`}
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
          )}

          {activeTab === 'stock' && (
            <Card id="sec-stock" className="min-w-0 scroll-mt-[calc(var(--lumex-header-offset,96px)+0.5rem)]">
              <CardHeader className="border-b border-border-subtle pb-4">
                <CardTitle>
                  {t('admin.products.form.stockTitle')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-5">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div className="rounded-control border border-border-subtle bg-surface-muted/60 p-3">
                    <p className="text-caption text-ink-muted">{t('adminExtra.inventoryOnHand')}</p>
                    <p data-testid="product-inventory-on-hand" className="font-sans text-price font-semibold text-ink tabular-nums">
                      {inventoryLoading ? '…' : (inventoryTotals.onHand ?? '—')}
                    </p>
                  </div>
                  <div className="rounded-control border border-border-subtle bg-surface-muted/60 p-3">
                    <p className="text-caption text-ink-muted">{t('adminExtra.inventoryReserved')}</p>
                    <p data-testid="product-inventory-reserved" className="font-sans text-price font-semibold text-ink tabular-nums">
                      {inventoryLoading ? '…' : (inventoryTotals.reserved ?? '—')}
                    </p>
                  </div>
                  <div className="rounded-control border border-border-subtle bg-surface-muted/60 p-3">
                    <p className="text-caption text-ink-muted">{t('adminExtra.inventoryAvailable')}</p>
                    <p data-testid="product-inventory-available" className="font-sans text-price font-semibold text-ink tabular-nums">
                      {inventoryLoading ? '…' : inventoryTotals.available}
                    </p>
                  </div>
                </div>
                <p className="text-caption text-ink-muted">{t('adminExtra.inventoryManagedHint')}</p>
                {inventoryError && (
                  <div role="alert" className="flex flex-wrap items-center gap-2 text-caption text-lumex-error-text">
                    <span>{t('adminExtra.inventoryUnavailable')}</span>
                    <Button type="button" variant="secondary" size="sm" onClick={() => void refetchInventoryPictures()}>
                      {t('common.retry')}
                    </Button>
                  </div>
                )}
                {isEdit ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={inventoryOperation.busy || inventoryLoading}
                    onClick={openAdjust}
                  >
                    <ArrowDownUp className="size-3.5" aria-hidden="true" />
                    <span>{t('adminExtra.inventoryAdjust')}</span>
                  </Button>
                ) : (
                  <p className="text-caption text-ink-muted">{t('adminExtra.inventorySaveFirstHint')}</p>
                )}

                {hasVariants && isEdit && (
                  <div className="overflow-x-auto rounded-control border border-border-subtle">
                    <table className="w-full min-w-[480px] text-small">
                      <thead>
                        <tr className="border-b border-border-subtle bg-surface-muted/60 text-caption text-ink-muted">
                          <th scope="col" className="px-3 py-2 text-left font-medium">{t('retail.variant')}</th>
                          <th scope="col" className="px-3 py-2 text-right font-medium">{t('adminExtra.inventoryOnHand')}</th>
                          <th scope="col" className="px-3 py-2 text-right font-medium">{t('adminExtra.inventoryReserved')}</th>
                          <th scope="col" className="px-3 py-2 text-right font-medium">{t('adminExtra.inventoryAvailable')}</th>
                          <th scope="col" className="px-3 py-2 text-right font-medium" />
                        </tr>
                      </thead>
                      <tbody>
                        {productVariants.map((variant) => {
                          const picture = variantPictureMap.get(variant.id);
                          return (
                            <tr key={variant.id} className="border-b border-border-subtle last:border-b-0">
                              <td className="px-3 py-2 text-ink">
                                {getLocalized(variant.label, lang) || variant.sku || variant.id}
                              </td>
                              <td className="px-3 py-2 text-right font-sans tabular-nums text-ink">
                                {picture ? picture.totals.onHand : '…'}
                              </td>
                              <td className="px-3 py-2 text-right font-sans tabular-nums text-ink">
                                {picture ? picture.totals.reserved : '…'}
                              </td>
                              <td className="px-3 py-2 text-right font-sans tabular-nums text-ink">
                                {picture ? picture.totals.available : '…'}
                              </td>
                              <td className="px-3 py-2 text-right">
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  disabled={inventoryOperation.busy || inventoryLoading}
                                  onClick={() => openAdjustForVariant(variant.id)}
                                >
                                  <ArrowDownUp className="size-3.5" aria-hidden="true" />
                                  <span>{t('adminExtra.inventoryAdjust')}</span>
                                </Button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {isEdit && (
                  <details className="space-y-2" open>
                    <summary className="min-h-11 cursor-pointer font-semibold">
                      {t('adminExtra.stockLedgerTitle')}
                    </summary>
                    {movementsQuery.isError && (
                      <Button type="button" variant="secondary" size="sm" onClick={() => void movementsQuery.refetch()}>
                        {t('common.retry')}
                      </Button>
                    )}
                    {movementsQuery.isPending && <p role="status" className="text-caption text-ink-muted">{t('common.loading')}</p>}
                    {movementsQuery.data && movementsQuery.data.length === 0 && (
                      <p className="text-caption text-ink-muted">—</p>
                    )}
                    {movementsQuery.data?.slice(0, 12).map((movement) => (
                      <div key={movement.id} className="flex flex-wrap items-baseline gap-x-2 text-caption text-ink">
                        <span className="text-ink-muted">{formatDateTime(movement.createdAt, lang)}</span>
                        <span>{t(movementReasonKey(movement.reason))}</span>
                        {movement.variantId && (
                          <span className="font-mono text-ink-muted">
                            {productVariants.find((variant) => variant.id === movement.variantId)?.sku ?? movement.variantId}
                          </span>
                        )}
                        <span className="font-sans tabular-nums">
                          {movement.delta >= 0 ? `+${movement.delta}` : movement.delta} → {movement.nextStock}
                        </span>
                      </div>
                    ))}
                  </details>
                )}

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
          )}

          {activeTab === 'general' && !variantMode && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Truck className="h-4 w-4 text-lime-700" aria-hidden />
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
                      className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20"
                    >
                      <option value="">{t('delivery.admin.availabilityUnset')}</option>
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
          )}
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
      {categoryOpen && (
        <QuickCategoryDialog
          onClose={() => setCategoryOpen(false)}
          onCreated={(categoryId) => {
            // A user-driven category change may retire stale spec values.
            specPrunePending.current = true;
            setValue('categoryId', categoryId, { shouldDirty: true, shouldValidate: true });
          }}
        />
      )}
      {operationRequest && <ProductOperationDialog key={operationRequest.operationId} request={operationRequest} onClose={() => setOperationRequest(null)} />}
      {adjustOpen && !discardAdjust && (
        <Dialog
          open={adjustOpen && !discardAdjust}
          onOpenChange={(open) => {
            if (!open) {
              if (adjustReview) {
                if (!inventoryOperation.busy) setAdjustReview(null);
                return;
              }
              closeAdjust();
            }
          }}
        >
          <DialogContent width="md" className="lumex-admin-surface" showCloseButton={!inventoryOperation.busy}>
            <DialogHeader>
              <DialogTitle>{t('adminExtra.inventoryAdjust')}</DialogTitle>
            </DialogHeader>
            {productData && (
              <>
                <form
                  noValidate
                  onSubmit={adjustForm.handleSubmit(handleAdjustSubmit)}
                  className={adjustReview ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}
                >
                  <DialogBody className="flex flex-col gap-3 pt-0">
                    <div className="rounded-control border border-border-subtle bg-surface-muted/60 p-3 text-small">
                      <p className="font-medium text-ink">{getLocalized(productData.name, lang)}</p>
                      <p className="font-mono text-caption text-ink-muted">{productData.sku}</p>
                    </div>
                    {hasVariants && (
                      <FieldWrapper
                        htmlFor="product-adjust-variant"
                        label={t('retail.variant')}
                        required
                        error={
                          adjustForm.formState.errors.variantId?.message
                            ? t(adjustForm.formState.errors.variantId.message)
                            : undefined
                        }
                      >
                        <select
                          id="product-adjust-variant"
                          {...adjustForm.register('variantId')}
                          disabled={inventoryOperation.busy}
                          className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20"
                        >
                          <option value="">{t('retail.select')}</option>
                          {productVariants.map((variant) => {
                            const picture = variantPictureMap.get(variant.id);
                            return (
                              <option key={variant.id} value={variant.id}>
                                {getLocalized(variant.label, lang) || variant.id}
                                {picture ? ` · ${t('adminExtra.inventoryAvailable')}: ${picture.totals.available}` : ''}
                              </option>
                            );
                          })}
                        </select>
                      </FieldWrapper>
                    )}
                    {adjustPicture ? (
                      <dl className="grid grid-cols-2 gap-2 rounded-control border border-border-subtle bg-surface-muted/50 p-3 text-caption sm:grid-cols-3">
                        {(
                          [
                            ['onHand', t('adminExtra.inventoryOnHand'), adjustPicture.totals.onHand],
                            ['reserved', t('adminExtra.inventoryReserved'), adjustPicture.totals.reserved],
                            ['available', t('adminExtra.inventoryAvailable'), adjustPicture.totals.available],
                          ] as const
                        ).map(([key, label, value]) => (
                          <div key={key}>
                            <dt className="text-ink-muted">{label}</dt>
                            <dd className="font-sans text-small font-semibold text-ink tabular-nums">{value}</dd>
                          </div>
                        ))}
                      </dl>
                    ) : (
                      <p role="status" className="text-caption text-ink-muted">
                        {inventoryLoading ? t('common.loading') : t('adminExtra.inventoryUnavailable')}
                      </p>
                    )}
                    <FieldWrapper
                      htmlFor="product-adjust-delta"
                      label={t('adminExtra.stockDeltaLabel')}
                      error={
                        adjustForm.formState.errors.delta?.message
                          ? t(adjustForm.formState.errors.delta.message)
                          : undefined
                      }
                      required
                    >
                      <Input
                        id="product-adjust-delta"
                        type="number"
                        step="1"
                        {...adjustForm.register('delta', { valueAsNumber: true })}
                        className="font-sans tabular-nums"
                      />
                    </FieldWrapper>
                    <FieldWrapper
                      htmlFor="product-adjust-reason"
                      label={t('adminExtra.stockReasonLabel')}
                      required
                    >
                      <select
                        id="product-adjust-reason"
                        {...adjustForm.register('reason')}
                        className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20"
                      >
                        <option value="restock">{t('adminExtra.inventoryReasonRestock')}</option>
                        <option value="deduction">{t('retail.deduction')}</option>
                        <option value="damage">{t('adminExtra.inventoryReasonDamage')}</option>
                        <option value="correction">{t('adminExtra.inventoryReasonCorrection')}</option>
                      </select>
                    </FieldWrapper>
                    <FieldWrapper
                      htmlFor="product-adjust-note"
                      label={t('adminExtra.stockNoteLabel')}
                      required
                      error={
                        adjustForm.formState.errors.note?.message
                          ? t(adjustForm.formState.errors.note.message)
                          : undefined
                      }
                    >
                      <Input id="product-adjust-note" {...adjustForm.register('note')} />
                    </FieldWrapper>
                    <p className="text-caption text-ink-muted">{t('adminExtra.inventoryManagedHint')}</p>
                  </DialogBody>
                  <DialogFooter>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={closeAdjust}
                      disabled={inventoryOperation.busy}
                    >
                      {t('admin.common.cancel')}
                    </Button>
                    <Button
                      type="submit"
                      loading={inventoryOperation.busy}
                      disabled={inventoryOperation.busy || !adjustPicture}
                    >
                      <span>{t('admin.common.save')}</span>
                    </Button>
                  </DialogFooter>
                </form>
                {adjustReview && (
                  <div className="flex min-h-0 flex-1 flex-col">
                    <DialogBody className="flex flex-col gap-3 pt-0">
                      <div className="space-y-2 rounded-control border border-border-subtle bg-surface-muted/60 p-3 text-small">
                        <p className="font-medium text-ink">
                          {getLocalized(productData.name, lang)}
                          {adjustReview.variantId
                            ? ` · ${
                                getLocalized(
                                  productVariants.find((variant) => variant.id === adjustReview.variantId)?.label ?? { hy: '', ru: '' },
                                  lang,
                                ) || adjustReview.variantId
                              }`
                            : ''}
                        </p>
                        {adjustPicture && (
                          <p className="font-sans tabular-nums text-ink">
                            {t('adminExtra.inventoryAvailable')}: {adjustPicture.totals.available} →{' '}
                            {adjustPicture.totals.available + adjustReview.delta}
                          </p>
                        )}
                        <p className="text-caption text-ink-muted">
                          {t(adjustmentReasonKey(adjustReview.reason))}: {adjustReview.note}
                        </p>
                      </div>
                      <p className="text-caption text-ink-muted">{t('adminExtra.inventoryManagedHint')}</p>
                    </DialogBody>
                    <DialogFooter>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setAdjustReview(null)}
                        disabled={inventoryOperation.busy}
                      >
                        {t('admin.common.cancel')}
                      </Button>
                      <Button
                        type="button"
                        onClick={() => void commitAdjustment()}
                        loading={inventoryOperation.busy}
                        disabled={inventoryOperation.busy}
                      >
                        <span>{t('admin.common.confirm')}</span>
                      </Button>
                    </DialogFooter>
                  </div>
                )}
              </>
            )}
          </DialogContent>
        </Dialog>
      )}
      <ConfirmDialog
        open={discardAdjust}
        onOpenChange={setDiscardAdjust}
        title={t('retail.unsaved')}
        description={t('retail.unsavedHint')}
        onConfirm={() => {
          setDiscardAdjust(false);
          setAdjustReview(null);
          setAdjustOpen(false);
          adjustForm.reset({ delta: 1, reason: 'restock', note: '', variantId: '' });
        }}
      />
      {variantDialogOpen && (
        <Dialog
          open={variantDialogOpen}
          onOpenChange={(open) => {
            if (!open && !variantSaving) {
              setVariantDialogOpen(false);
              setEditingVariant(null);
            }
          }}
        >
          <DialogContent width="xl" className="lumex-admin-surface" showCloseButton={!variantSaving}>
            <form
              noValidate
              onSubmit={variantForm.handleSubmit(saveVariantDialog)}
              className="flex min-h-0 flex-1 flex-col"
            >
              <DialogHeader>
                <DialogTitle>
                  {editingVariant
                    ? t('adminExtra.variantEditTitle')
                    : t('adminExtra.variantCreateTitle')}
                </DialogTitle>
              </DialogHeader>
              <DialogBody className="flex flex-col gap-4 pt-0">
                <div className="grid gap-4 sm:grid-cols-2">
                  <FieldWrapper
                    htmlFor="variant-sku"
                    label={t('admin.products.form.sku')}
                    required
                    error={
                      variantForm.formState.errors.sku?.message
                        ? t(variantForm.formState.errors.sku.message)
                        : undefined
                    }
                  >
                    <Input
                      id="variant-sku"
                      type="text"
                      autoComplete="off"
                      maxLength={90}
                      className="font-mono"
                      aria-invalid={Boolean(variantForm.formState.errors.sku)}
                      {...variantForm.register('sku')}
                    />
                  </FieldWrapper>
                  <FieldWrapper
                    htmlFor="variant-price"
                    label={t('adminExtra.variantPrice')}
                    required
                    hint={`${t('adminExtra.variantBasePrice')}: ${formatAmd(baseVariantPrice)}`}
                    error={
                      variantForm.formState.errors.price?.message
                        ? t(variantForm.formState.errors.price.message)
                        : undefined
                    }
                  >
                    <div className="relative">
                      <Input
                        id="variant-price"
                        type="number"
                        min={0}
                        step={10}
                        inputMode="numeric"
                        className="pe-9"
                        aria-invalid={Boolean(variantForm.formState.errors.price)}
                        {...variantForm.register('price', { valueAsNumber: true })}
                      />
                      <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-caption text-ink-muted">֏</span>
                    </div>
                  </FieldWrapper>
                  <FieldWrapper htmlFor="variant-color" label={t('adminExtra.variantColor')}>
                    <div className="flex items-center gap-2">
                      <Input id="variant-color" type="text" maxLength={80} className="flex-1" {...variantForm.register('color')} />
                      <input
                        type="color"
                        aria-label={t('adminExtra.variantColor')}
                        value={/^#[0-9a-fA-F]{6}$/.test(variantColorHex ?? '') ? variantColorHex : `#${'888888'}`}
                        onChange={(event) => variantForm.setValue('colorHex', event.target.value, { shouldDirty: true })}
                        className="h-9 w-11 shrink-0 cursor-pointer rounded-control border border-border-strong bg-surface p-0.5"
                      />
                    </div>
                  </FieldWrapper>
                  <FieldWrapper htmlFor="variant-finish" label={t('adminExtra.variantFinish')}>
                    <Input id="variant-finish" type="text" maxLength={80} {...variantForm.register('finish')} />
                  </FieldWrapper>
                  <FieldWrapper htmlFor="variant-size" label={t('adminExtra.variantSize')}>
                    <Input id="variant-size" type="text" maxLength={80} {...variantForm.register('size')} />
                  </FieldWrapper>
                  <FieldWrapper
                    htmlFor="variant-barcode"
                    label={t('adminV7.barcode')}
                    hint={t('adminV7.barcodeHint')}
                    error={
                      variantForm.formState.errors.barcode?.message
                        ? t(variantForm.formState.errors.barcode.message)
                        : undefined
                    }
                  >
                    <Input
                      id="variant-barcode"
                      type="text"
                      maxLength={64}
                      className="font-mono"
                      {...variantForm.register('barcode')}
                    />
                  </FieldWrapper>
                  {canSeeCost && (
                    <FieldWrapper
                      htmlFor="variant-cost"
                      label={t('admin.products.pricing.cost')}
                      hint={t('adminExtra.variantCostHint')}
                      error={
                        variantForm.formState.errors.cost?.message
                          ? t(variantForm.formState.errors.cost.message)
                          : undefined
                      }
                    >
                      <Input
                        id="variant-cost"
                        type="number"
                        min={0}
                        step={1}
                        inputMode="numeric"
                        aria-invalid={Boolean(variantForm.formState.errors.cost)}
                        {...variantForm.register('cost', { setValueAs: variantCostInput })}
                      />
                    </FieldWrapper>
                  )}
                </div>
                <div className="flex items-start justify-between gap-4 rounded-control border border-border-subtle bg-surface-muted/50 p-3">
                  <div className="space-y-1">
                    <Label htmlFor="variant-active" className="text-small font-medium text-ink">
                      {t('admin.products.form.statusLabel')}
                    </Label>
                    <p className="text-caption text-ink-muted">{t('admin.products.form.statusHint')}</p>
                  </div>
                  <Switch
                    id="variant-active"
                    checked={Boolean(variantActive)}
                    onCheckedChange={(checked) => variantForm.setValue('isActive', Boolean(checked))}
                  />
                </div>
                <FieldWrapper htmlFor="variant-images" label={t('adminExtra.variantImages')}>
                  <ImageUploader
                    images={variantImages ?? []}
                    onChange={(next) => variantForm.setValue('images', next)}
                    maxImages={6}
                  />
                </FieldWrapper>
                {/* §3 — this variant's own typed overrides on top of the family's specs. */}
                {(definitions.length > 0 || Object.keys(variantForm.getValues('attributes') ?? {}).length > 0) && (
                  <FieldWrapper htmlFor="variant-attributes" label={t('adminExtra.variantSpecsTitle')}>
                    <CategoryAttributeEditor
                      definitions={definitions}
                      allDefinitions={allDefinitions}
                      values={variantForm.watch('attributes') ?? {}}
                      errors={variantAttrErrors}
                      disabled={variantSaving}
                      onRefresh={refreshAttributeDefinitions}
                      onChange={(code, value) => {
                        variantForm.setValue('attributes', { ...(variantForm.getValues('attributes') ?? {}), [code]: value }, { shouldDirty: true });
                        setVariantAttrErrors((previous) => { const next = { ...previous }; delete next[code]; return next; });
                      }}
                    />
                  </FieldWrapper>
                )}
              </DialogBody>
              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={variantSaving}
                  onClick={() => {
                    setVariantDialogOpen(false);
                    setEditingVariant(null);
                  }}
                >
                  {t('admin.common.cancel')}
                </Button>
                <Button type="submit" loading={variantSaving} disabled={variantSaving}>
                  <span>{t('admin.common.save')}</span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
      <ConfirmDialog
        open={Boolean(variantDeleteTarget)}
        onOpenChange={(open) => {
          if (!open && !variantDeleting) setVariantDeleteTarget(null);
        }}
        title={t('adminExtra.variantDeleteTitle')}
        description={t('adminExtra.variantDeleteDesc')}
        variant="destructive"
        loading={variantDeleting}
        onConfirm={() => void handleVariantDelete()}
      />
    </AdminPage>
  );
}
