import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type {
  CellContext,
  ColumnDef,
  HeaderContext,
  RowSelectionState,
  VisibilityState,
} from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import {
  Check,
  ChevronDown,
  Columns3,
  Copy,
  Download,
  FolderTree,
  Layers,
  MoreHorizontal,
  Pencil,
  Percent,
  Plus,
  Power,
  Rows3,
  Search,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiErrorReference } from '../../services/http/client';
import { AnimatePresence, motion } from 'motion/react';
import { AdminFilters, type AdminFilterChip } from '../../components/admin/AdminFilters';
import { SavedViews } from '../../components/admin/SavedViews';
import { ProductOperationDialog } from '../../components/admin/ProductOperationDialog';
import { ProductConvertDialog } from '../../components/admin/ProductConvertDialog';
import { TabAmImportDialog } from '../../components/admin/TabAmImportDialog';
import { useAdminProductOperation } from '../../hooks/admin/useAdminProducts';
import { useCanViewPriceLabels } from '../../hooks/admin/usePriceLabels';
import {
  useRemoveProductPromotion,
  useSaveProductPromotion,
} from '../../hooks/admin/useAdminPromotions';
import { describeBulkDiscountOutcome } from '../../lib/promotions';
import { AdminPage } from '../../components/admin/AdminPage';
import { AdminTable } from '../../components/admin/AdminTable';
import { CollapseRegion } from '../../components/common/MotionPrimitives';
import { ProductImageViewer } from '../../components/common/ProductImageViewer';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import type { DataTableSortState } from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { ErrorState } from '../../components/common/ErrorState';
import { LumexImage } from '../../components/common/LumexImage';
import { StatusPill, getDeliveryModeTone } from '../../components/admin/StatusPill';
import { StockBadge } from '../../components/common/StockBadge';
import { SparkSpinner } from '../../components/common/SparkSpinner';
import { enterExitSlideUp, useLumexVariants } from '../../lib/motion';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Checkbox } from '../../components/ui/checkbox';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Switch } from '../../components/ui/switch';
import { Textarea } from '../../components/ui/textarea';
import {
  useAdminDeleteProduct,
  useAdminImportProductsCsv,
  useAdminOrderProductIds,
  useAdminProducts,
  useAdminRestoreProducts,
  useAdminValidateProductsCsv,
  useStoreSettings,
} from '../../features/admin';
import { useBrands } from '../../hooks/useBrands';
import { useCategories } from '../../hooks/useCategories';
import { useVirtualKeyboardOpen } from '../../hooks/useVirtualKeyboardOpen';
import { evaluatePriceWarning, resolveFinanceSettings } from '../../lib/finance';
import { canViewCostPrice } from '../../lib/permissions';
import { computeSellingPrice, roundTo10 } from '../../lib/pricing';
import { cn, formatAmd, formatNumber, getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import type {
  AdminProduct,
  AdminProductSort,
  CsvImportValidationResult,
  Locale,
  ProductAvailabilityType,
  ProductOperation,
  ProductOperationRequest,
  GetProductsParams,
} from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';

/**
 * The API has one ordering over the manufacturer article (`sort=name` sorts by
 * `sku`), and the directory surfaces it under two headers - SKU and Product.
 * `sortCol` remembers which header the operator clicked so only that one renders
 * the direction arrow, while the request itself stays exactly as before.
 */
function parseSortState(
  sortParam: string | null,
  sortCol?: string | null,
): DataTableSortState | null {
  if (
    (sortCol === 'sku' || sortCol === 'name') &&
    (sortParam === 'name' || sortParam === 'name_desc')
  ) {
    return { key: sortCol, dir: sortParam === 'name' ? 'asc' : 'desc' };
  }
  switch (sortParam) {
    case 'name':
      return { key: 'name', dir: 'asc' };
    case 'name_desc':
      return { key: 'name', dir: 'desc' };
    case 'price_asc':
      return { key: 'price', dir: 'asc' };
    case 'price_desc':
      return { key: 'price', dir: 'desc' };
    case 'stock_asc':
      return { key: 'stock', dir: 'asc' };
    case 'stock_desc':
      return { key: 'stock', dir: 'desc' };
    case 'internalCode_asc':
      return { key: 'internalCode', dir: 'asc' };
    case 'internalCode_desc':
      return { key: 'internalCode', dir: 'desc' };
    case 'createdAt_asc':
      return { key: 'createdAt', dir: 'asc' };
    case 'createdAt_desc':
      return { key: 'createdAt', dir: 'desc' };
    default:
      return { key: 'createdAt', dir: 'desc' };
  }
}

function toApiSort(next: DataTableSortState): AdminProductSort {
  if (next.key === 'name' || next.key === 'sku') return next.dir === 'asc' ? 'name' : 'name_desc';
  if (next.key === 'price') return next.dir === 'asc' ? 'price_asc' : 'price_desc';
  if (next.key === 'stock') return next.dir === 'asc' ? 'stock_asc' : 'stock_desc';
  if (next.key === 'internalCode') {
    return next.dir === 'asc' ? 'internalCode_asc' : 'internalCode_desc';
  }
  return next.dir === 'asc' ? 'createdAt_asc' : 'createdAt_desc';
}

/**
 * The toolbar only folds its secondary filters away on the desktop inline bar.
 * Inside the mobile filter sheet every control already sits behind the Filters
 * button, so there the panel stays open.
 */
function useDesktopToolbar() {
  const [isDesktop, setIsDesktop] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(min-width: 640px)').matches;
  });
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(min-width: 640px)');
    const onChange = (event: MediaQueryListEvent) => setIsDesktop(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return isDesktop;
}

/**
 * Admin product thumbnail: a 60x60 white frame where the subject fills the box
 * (`contain`, so nothing is cropped or distorted) and a larger preview appears on
 * hover. The preview is portalled to <body> with fixed coordinates because the
 * table body virtualizes inside an overflow + transform scroll container, which
 * would clip an absolutely-positioned child.
 */
function ProductThumb({ src, alt, onClick }: { src: string; alt: string; onClick?: () => void }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [preview, setPreview] = useState<{ left: number; top: number } | null>(null);

  const openPreview = () => {
    const el = hostRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const size = 260;
    // Prefer the right side; flip left when it would leave the viewport.
    let left = r.right + 10;
    if (left + size > window.innerWidth - 8) left = Math.max(8, r.left - size - 10);
    // Center vertically on the thumbnail, clamped inside the viewport.
    let top = r.top + r.height / 2 - size / 2;
    top = Math.min(Math.max(8, top), window.innerHeight - size - 8);
    setPreview({ left, top });
  };

  // A scroll or resize would strand a fixed preview away from its cell.
  useEffect(() => {
    if (!preview) return;
    const close = () => setPreview(null);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [preview]);

  return (
    <div
      ref={hostRef}
      onMouseEnter={openPreview}
      onMouseLeave={() => setPreview(null)}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-label={onClick ? alt : undefined}
      onKeyDown={
        onClick
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={cn(
        'size-[60px] shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface',
        onClick && 'cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700',
      )}
    >
      <LumexImage
        src={src}
        alt={alt}
        fit="contain"
        containPad="p-0.5"
        surface="white"
        sizes="60px"
        className="size-full"
      />
      {preview &&
        createPortal(
          <div
            role="presentation"
            className="pointer-events-none fixed z-50 size-[260px] overflow-hidden rounded-card border border-border-subtle bg-surface shadow-1"
            style={{ left: preview.left, top: preview.top }}
          >
            <LumexImage
              src={src}
              alt=""
              fit="contain"
              containPad="p-3"
              surface="white"
              sizes="260px"
              className="size-full"
            />
          </div>,
          document.body,
        )}
    </div>
  );
}

/**
 * Directory identifier: monospace, one click copies it. Both the internal code
 * and the manufacturer article get handed to suppliers and spreadsheets, so each
 * is its own copy target instead of plain text.
 */
function CopyIdButton({
  value,
  label,
  onCopied,
  onFailed,
}: {
  value: string;
  label: string;
  onCopied: () => void;
  onFailed: () => void;
}) {
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        void (async () => {
          try {
            await navigator.clipboard?.writeText(String(value));
            onCopied();
          } catch {
            onFailed();
          }
        })();
      }}
      title={label}
      className="group inline-flex min-h-9 [@media(pointer:coarse)]:min-h-11 items-center gap-1 whitespace-nowrap rounded-control px-2 py-1 font-mono text-small font-medium text-ink tabular-nums transition-colors hover:bg-surface-muted hover:text-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
    >
      <span className="whitespace-nowrap">{value}</span>
      <Copy className="size-3 shrink-0 text-ink-muted opacity-70 transition-opacity duration-(--motion-button) group-hover:opacity-100 motion-reduce:transition-none" aria-hidden="true" />
    </button>
  );
}

export function ProductsListPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const lang = useUiStore((s) => s.lang) as Locale;
  const role = useAuthStore((s) => s.role);
  const canSeeCost = canViewCostPrice(role);
  const canPrintLabels = useCanViewPriceLabels();
  const isDesktopToolbar = useDesktopToolbar();

  const qParam = searchParams.get('q') ?? '';
  const archived = searchParams.get('archived') === 'true';
  const rawHealth = searchParams.get('health');
  const health: GetProductsParams['health'] = rawHealth === 'missingPhotos' || rawHealth === 'missingPrices' || (rawHealth === 'profitWarnings' && canSeeCost) ? rawHealth : undefined;
  const categoryId = searchParams.get('categoryId') ?? '';
  const brandId = searchParams.get('brandId') ?? '';
  const statusParam = (searchParams.get('status') ?? 'all') as
    | 'all'
    | 'active'
    | 'inactive';
  const stockParam = (searchParams.get('stock') ?? 'all') as
    | 'all'
    | 'low'
    | 'out';
  const sortParam = (searchParams.get('sort') ?? 'createdAt_desc') as AdminProductSort;
  // Which header the article ordering was clicked from (see parseSortState).
  const sortColParam = searchParams.get('sortCol');
  const page = Math.max(1, Number(searchParams.get('page') ?? 1) || 1);
  const pageSize = Math.min(
    1000,
    Math.max(20, Number(searchParams.get('pageSize') ?? 20) || 20),
  );

  const [searchInput, setSearchInput] = useState(qParam);
  const prevQRef = useRef(qParam);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({
    cost: canSeeCost,
    margin: canSeeCost,
  });
  // Secondary filters (brand, stock level, data health, archive) fold into a
  // panel on the desktop toolbar so search and the everyday controls stay put.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [density, setDensity] = useState<'comfortable' | 'compact'>(() => {
    try {
      return localStorage.getItem('lumex_admin_table_density') === 'compact'
        ? 'compact'
        : 'comfortable';
    } catch {
      return 'comfortable';
    }
  });
  const toggleDensity = () => {
    setDensity((prev) => {
      const next = prev === 'comfortable' ? 'compact' : 'comfortable';
      try {
        localStorage.setItem('lumex_admin_table_density', next);
      } catch {}
      return next;
    });
  };
  const [deleteTarget, setDeleteTarget] = useState<AdminProduct | null>(null);
  const [operationRequest, setOperationRequest] = useState<ProductOperationRequest | null>(null);
  const [viewerProduct, setViewerProduct] = useState<{ images: string[]; title: string } | null>(null);
  // §5: the row menu only stages the target; the dialog owns the preview and the refusal.
  const [convertTarget, setConvertTarget] = useState<AdminProduct | null>(null);
  const [bulkValueKind, setBulkValueKind] = useState<'price' | null>(null);
  const [bulkValue, setBulkValue] = useState('');
  const [bulkMarkupOpen, setBulkMarkupOpen] = useState(false);
  // No implicit markup: the operator types the percentage explicitly (the old
  // pre-filled global default of 50 would silently re-price selected rows).
  const [bulkMarkupInput, setBulkMarkupInput] = useState('');
  const [bulkMarkupError, setBulkMarkupError] = useState<string | null>(null);
  const [editingCell, setEditingCell] = useState<{
    id: string;
    field: 'price';
    value: string;
    version: number;
  } | null>(null);
  const [bulkCategoryOpen, setBulkCategoryOpen] = useState(false);
  const [bulkCategoryId, setBulkCategoryId] = useState('');
  const [bulkBrandOpen, setBulkBrandOpen] = useState(false);
  const [bulkBrandId, setBulkBrandId] = useState('');
  const [bulkDiscountOpen, setBulkDiscountOpen] = useState(false);
  const [bulkDiscountType, setBulkDiscountType] = useState<'percent' | 'fixed' | 'none'>('percent');
  const [bulkDiscountValue, setBulkDiscountValue] = useState('15');
  const [bulkDeliveryOpen, setBulkDeliveryOpen] = useState(false);
  const [bulkAvailability, setBulkAvailability] = useState<ProductAvailabilityType | ''>('');
  const [bulkLeadMin, setBulkLeadMin] = useState('');
  const [bulkLeadMax, setBulkLeadMax] = useState('');
  const [csvImportOpen, setCsvImportOpen] = useState(searchParams.get('import') === '1');
  useEffect(() => {
    if (searchParams.get('import') !== '1') return;
    setCsvImportOpen(true);
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete('import');
      return next;
    }, { replace: true });
  }, [searchParams, setSearchParams]);
  const [csvText, setCsvText] = useState('');
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvProgress, setCsvProgress] = useState<{ processed: number; total: number } | null>(null);
  const [csvValidationResult, setCsvValidationResult] =
    useState<CsvImportValidationResult | null>(null);
  const [validatingCsv, setValidatingCsv] = useState(false);
  const [tabAmImportOpen, setTabAmImportOpen] = useState(false);
  const csvTextDebounce = useRef<number | null>(null);
  useEffect(() => {
    if (prevQRef.current !== qParam) {
      prevQRef.current = qParam;
      setSearchInput(qParam);
    }
  }, [qParam]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const trimmed = searchInput.trim();
      if (trimmed === qParam) return;
      prevQRef.current = trimmed;
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (trimmed) {
            next.set('q', trimmed);
          } else {
            next.delete('q');
          }
          next.set('page', '1');
          return next;
        },
        { replace: true },
      );
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, qParam, setSearchParams]);

  const updateParam = (key: string, value: string, resetPage = true) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === 'all') {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    if (resetPage) next.set('page', '1');
    setSearchParams(next);
    setRowSelection({});
  };

  const resetFilters = () => {
    setSearchInput('');
    setSearchParams(new URLSearchParams());
    setRowSelection({});
  };

  const handleSortChange = (next: DataTableSortState) => {
    const apiSort = toApiSort(next);
    setSearchParams((prev) => {
      const nextParams = new URLSearchParams(prev);
      nextParams.set('sort', apiSort);
      if (next.key === 'sku' || next.key === 'name') {
        nextParams.set('sortCol', next.key);
      } else {
        nextParams.delete('sortCol');
      }
      return nextParams;
    });
    setRowSelection({});
  };

  const applySavedView = (query: string) => {
    const next = new URLSearchParams(query);
    setSearchInput(next.get('q') ?? '');
    setSearchParams(next);
    setRowSelection({});
  };

  const categoriesQuery = useCategories();
  const brandsQuery = useBrands();
  const orderProductIdsQuery = useAdminOrderProductIds();
  const productsQuery = useAdminProducts({
    q: qParam || undefined,
    categoryId: categoryId || undefined,
    brandId: brandId || undefined,
    status: statusParam,
    health,
    archived,
    stock: stockParam === 'all' ? undefined : stockParam,
    sort: sortParam,
    page,
    pageSize,
  });

  const deleteMutation = useAdminDeleteProduct();
  const restoreMutation = useAdminRestoreProducts();
  const operationMutation = useAdminProductOperation();
  const saveCampaignMutation = useSaveProductPromotion();
  const removeDiscountMutation = useRemoveProductPromotion();
  const bulkDiscountPending =
    saveCampaignMutation.isPending || removeDiscountMutation.isPending;
  const { mutateAsync: commitOperation } = operationMutation;
  const quickOperationLock = useRef(false);
  const quickRequest = useRef<{ key: string; request: ProductOperationRequest } | null>(null);
  const validateCsvMutation = useAdminValidateProductsCsv();
  const importCsvMutation = useAdminImportProductsCsv();
  const settingsQuery = useStoreSettings();

  /**
   * Import-diff profitability warnings (admin only): preview the retail price
   * each CSV row would create and flag rows that cannot absorb shipping, the
   * payment fee and packaging — same rule as the product editor.
   */
  const csvProfitWarnings = useMemo(() => {
    if (!canSeeCost || !csvValidationResult) return [];
    const finance = resolveFinanceSettings(settingsQuery.data);
    return csvValidationResult.validRows
      .map((row) => {
        // Neutral per-product default: no global markup exists anymore, so a
        // CSV row without its own markup previews at 0%.
        const markup = row.markupPercent ?? 0;
        const cost =
          row.cost && row.cost > 0
            ? row.cost
            : roundTo10((row.price ?? 10000) / (1 + markup / 100));
        const price =
          row.price && row.price > 0 ? roundTo10(row.price) : computeSellingPrice(cost, markup);
        const warning = evaluatePriceWarning({ price, cost, finance });
        return { sku: row.sku, price, warning };
      })
      .filter((entry) => entry.warning.level !== 'ok');
  }, [canSeeCost, csvValidationResult, settingsQuery.data]);

  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categoriesQuery.data ?? []) {
      map.set(c.id, getLocalized(c.name, lang));
    }
    return map;
  }, [categoriesQuery.data, lang]);

  const brandMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of brandsQuery.data ?? []) {
      map.set(b.id, b.name);
    }
    return map;
  }, [brandsQuery.data]);

  const orderProductIds = useMemo(
    () => new Set(orderProductIdsQuery.data ?? []),
    [orderProductIdsQuery.data],
  );

  const selectedIds = useMemo(
    () => Object.keys(rowSelection).filter((id) => rowSelection[id]),
    [rowSelection],
  );
  const keyboardOpen = useVirtualKeyboardOpen(selectedIds.length > 0);

  const products = productsQuery.data?.items ?? [];

  const runQuickOperation = useCallback(async (id: string, version: number, operation: ProductOperation) => {
    if (quickOperationLock.current) return false;
    quickOperationLock.current = true;
    const key = JSON.stringify({ id, version, operation });
    if (quickRequest.current?.key !== key) {
      quickRequest.current = { key, request: {
        operationId: crypto.randomUUID(), ids: [id],
        expectedVersions: { [id]: version }, operation,
      } };
    }
    try {
      const [result] = await commitOperation(quickRequest.current.request);
      if (!result || result.errorCode) {
        toast.error(result?.errorCode ? t(`adminV7.errors.${result.errorCode}`, { defaultValue: t('common.error') }) : t('common.error'));
        return false;
      }
      quickRequest.current = null;
      return true;
    } catch {
      // Keep the request ID so a lost response can be retried without reapplying.
      toast.error(t('adminV7.operationError'));
      return false;
    } finally {
      quickOperationLock.current = false;
    }
  }, [commitOperation, t]);

  const handleToggle = useCallback(async (product: AdminProduct) => {
    if (product.archivedAt) return;
    if (await runQuickOperation(product.id, product.version ?? 1, { kind: 'update', patch: { active: !product.active } })) {
      toast.success(t('admin.products.toggleToast'));
    }
  }, [runQuickOperation, t]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    if (orderProductIds.has(deleteTarget.id)) {
      setDeleteTarget(null);
      stageOperation({ kind: 'update', patch: { archived: true } }, [deleteTarget.id]);
      return;
    }
    const snapshot = [deleteTarget];
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      toast.success(t('admin.products.delete.deletedToast'), {
        duration: 5000,
        action: {
          label: t('admin.perfection.undo'),
          onClick: () => {
            void restoreMutation.mutateAsync(snapshot).then(() => {
              toast.success(t('admin.perfection.restoredToast'));
            }).catch(() => toast.error(t('common.error')));
          },
        },
      });
      setDeleteTarget(null);
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleDeactivateInstead = async () => {
    if (!deleteTarget) return;
    try {
      if (deleteTarget.active) {
        if (!await runQuickOperation(deleteTarget.id, deleteTarget.version ?? 1, { kind: 'update', patch: { active: false } })) return;
      }
      toast.success(t('admin.products.delete.deactivatedToast'));
      setDeleteTarget(null);
    } catch {
      toast.error(t('common.error'));
    }
  };

  const stageOperation = useCallback((operation: ProductOperation, ids = selectedIds) => {
    if (!ids.length) return;
    setOperationRequest({ operationId: crypto.randomUUID(), ids: [...ids], operation });
  }, [selectedIds]);

  const handleBulkToggle = (active: boolean) => stageOperation({ kind: 'update', patch: { active } });

  const handleBulkMarkupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    const numeric = Number(bulkMarkupInput);
    if (!bulkMarkupInput.trim() || !Number.isFinite(numeric) || numeric < 0 || numeric > 500) {
      setBulkMarkupError(t('admin.products.pricing.invalidMarkup'));
      return;
    }
    setBulkMarkupError(null);
    setBulkMarkupOpen(false);
    stageOperation({ kind: 'update', patch: { markupPercent: numeric } });
  };

  const handleDuplicate = useCallback((productId: string) => stageOperation({ kind: 'duplicate' }, [productId]), [stageOperation]);
  const handleBulkDuplicate = () => stageOperation({ kind: 'duplicate' });

  // §6: a variant is managed through its parent's editor, opened on that exact sellable.
  const editVariant = useCallback((productId: string, variantId: string) => {
    navigate(`/admin/products/${productId}/edit?variant=${variantId}`);
  }, [navigate]);

  const handleSaveInlineEdit = useCallback(async (product: AdminProduct) => {
    if (!editingCell || editingCell.id !== product.id) return;
    const num = Number(editingCell.value);
    if (!editingCell.value.trim() || !Number.isFinite(num) || num < 10) {
      toast.error(t('adminV7.invalidValue'));
      return;
    }
    const edited = editingCell;
    if (await runQuickOperation(product.id, edited.version, { kind: 'update', patch: { [edited.field]: num } })) {
      toast.success(t('adminExtra.inlineSaved'));
      setEditingCell((current) => current === edited ? null : current);
    }
  }, [editingCell, runQuickOperation, t]);

  const handleBulkCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0 || !bulkCategoryId) return;
    setBulkCategoryOpen(false);
    stageOperation({ kind: 'update', patch: { categoryId: bulkCategoryId } });
  };

  const handleBulkBrandSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0 || !bulkBrandId) return;
    setBulkBrandOpen(false);
    stageOperation({ kind: 'update', patch: { brandId: bulkBrandId } });
  };

  /**
   * The directory's bulk discount writes a campaign through the promotion engine.
   *
   * It used to be staged as a product patch, but the catalog has no discount contract:
   * the field was validated away, nothing was stored, and the dialog still listed every
   * row as applied (BUG-017). One campaign covers the whole selection — the same shape
   * the campaign editor produces — and "none" removes it, so the toast states what the
   * engine actually saved or moved.
   */
  const handleBulkDiscountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    const numeric = Number(bulkDiscountValue);
    if (
      bulkDiscountType !== 'none' &&
      (!Number.isFinite(numeric) ||
        numeric <= 0 ||
        (bulkDiscountType === 'percent' && numeric > 100))
    ) {
      toast.error(t('admin.products.pricing.invalidDiscountValue'));
      return;
    }

    try {
      if (bulkDiscountType === 'none') {
        const outcome = describeBulkDiscountOutcome(
          await removeDiscountMutation.mutateAsync(selectedIds),
        );
        if (outcome.kind === 'applied') {
          toast.success(t('toast.discountDeleted'));
        } else {
          toast.warning(
            t('admin.discounts.partialToast', {
              changed: outcome.changed,
              refused: outcome.refused,
            }),
          );
        }
      } else {
        const saved = await saveCampaignMutation.mutateAsync({
          productIds: selectedIds,
          discount: { type: bulkDiscountType, value: numeric, active: true },
        });
        toast.success(
          saved.status === 'draft'
            ? t('admin.promotions.toast.draftSaved')
            : saved.effectiveStatus === 'scheduled'
              ? t('admin.promotions.toast.scheduled')
              : t('admin.promotions.toast.savedCount', { count: saved.productIds.length }),
        );
      }
      setBulkDiscountOpen(false);
      setRowSelection({});
    } catch (error) {
      // The engine's refusal stays quotable (same rule as BUG-016): the machine code is
      // the useful part, and the screen invents no explanation for it.
      toast.error(t('common.error'), {
        description: apiErrorReference(error) ?? undefined,
      });
    }
  };

  const handleBulkDeliverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    const patch: Parameters<typeof api.adminBulkUpdateProducts>[1] = {};
    if (bulkAvailability) patch.availabilityType = bulkAvailability;
    if (bulkLeadMin.trim() !== '' || bulkLeadMax.trim() !== '') {
      const min = Number(bulkLeadMin);
      const max = Number(bulkLeadMax);
      if (
        bulkLeadMin.trim() === '' ||
        bulkLeadMax.trim() === '' ||
        !Number.isInteger(min) ||
        !Number.isInteger(max) ||
        min < 0 ||
        max > 365 ||
        min > max
      ) {
        toast.error(t('delivery.admin.leadRangeInvalid'));
        return;
      }
      patch.leadTimeDays = { min, max };
    }
    if (Object.keys(patch).length === 0) return;
    setBulkDeliveryOpen(false);
    stageOperation({ kind: 'update', patch });
  };

  const handleExportCsv = async () => {
    try {
      const firstPage = await api.adminGetProducts({
        q: qParam || undefined,
        categoryId: categoryId || undefined,
        brandId: brandId || undefined,
        status: statusParam,
        health,
        archived,
        stock: stockParam === 'all' ? undefined : stockParam,
        sort: sortParam,
        page: 1,
        pageSize: 1000,
      });
      const all: AdminProduct[] = [...firstPage.items];
      for (let p = 2; p <= firstPage.totalPages; p++) {
        const nextPage = await api.adminGetProducts({
          q: qParam || undefined,
          categoryId: categoryId || undefined,
          brandId: brandId || undefined,
          status: statusParam,
          health,
          archived,
          stock: stockParam === 'all' ? undefined : stockParam,
          sort: sortParam,
          page: p,
          pageSize: 1000,
        });
        all.push(...nextPage.items);
      }
      const escapeCell = (val: string | number | boolean) => {
        const s = String(val);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const headers = [
        'internalCode',
        'sku',
        'barcode',
        'slug',
        'name_hy',
        'name_ru',
        'categoryId',
        'brandId',
        ...(canSeeCost ? ['cost', 'markupPercent'] : []),
        'price',
        'stock',
        'active',
        'availabilityType',
        'leadMin',
        'leadMax',
        'handlingDays',
        'pickupReady',
      ];
      const rows = all.map((p) => [
        escapeCell(p.internalCode),
        escapeCell(p.sku),
        escapeCell(p.barcode ?? ''),
        escapeCell(p.slug),
        escapeCell(p.name.hy),
        escapeCell(p.name.ru),
        escapeCell(p.categoryId),
        escapeCell(p.brandId),
        ...(canSeeCost ? [escapeCell(p.cost), escapeCell(p.markupPercent)] : []),
        escapeCell(p.price),
        escapeCell(p.stock),
        escapeCell(p.active),
        escapeCell(p.availabilityType ?? ''),
        escapeCell(p.leadTimeDays?.min ?? ''),
        escapeCell(p.leadTimeDays?.max ?? ''),
        escapeCell(p.handlingDays ?? ''),
        escapeCell(p.pickupReady ?? ''),
      ]);
      const csv = `\uFEFF${[headers.join(','), ...rows.map((r) => r.join(','))].join('\n')}`;
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `lumex-products-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success(t('admin.orders.exportedToast'));
    } catch {
      toast.error(t('common.error'));
    }
  };

  const csvTextToFile = (text: string): File =>
    new File([text], `lumex-import-${Date.now()}.csv`, { type: 'text/csv' });

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setCsvText(reader.result);
    };
    reader.readAsText(file);
    setCsvFile(file);
    void handleRunCsvValidation(file);
    e.target.value = '';
  };

  const handleRunCsvValidation = async (file: File) => {
    setValidatingCsv(true);
    setCsvProgress(null);
    try {
      const res = await validateCsvMutation.mutateAsync({
        file,
        onTick: (p) => setCsvProgress(p),
      });
      setCsvValidationResult(res);
    } catch {
      toast.error(t('common.error'));
    } finally {
      setValidatingCsv(false);
    }
  };

  const handleDownloadSampleCsv = () => {
    const catId = categoriesQuery.data?.[0]?.id ?? 'cat-1';
    const brId = brandsQuery.data?.[0]?.id ?? 'brand-1';
    const sample = [
      'sku,name_hy,name_ru,slug,cost,markupPercent,categoryId,brandId,active,availabilityType,leadMin,leadMax,handlingDays,pickupReady',
      `LMX-DEMO-1,Գայլիկոնիչ 20V,Шуруповёрт 20V,lmx-demo-drill-20v,35000,45,${catId},${brId},true,in_stock,,,1,true`,
    ].join('\n');
    const blob = new Blob([`\uFEFF${sample}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'lumex-products-sample.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleConfirmCsvImport = async () => {
    if (!csvValidationResult || csvValidationResult.validRows.length === 0) return;
    const file = csvFile ?? csvTextToFile(csvText);
    try {
      const created = await importCsvMutation.mutateAsync({
        file,
        mode: 'create',
        onTick: (p) => setCsvProgress(p),
      });
      toast.success(t('adminExtra.csvImportSuccess', { count: created.created }));
      setCsvImportOpen(false);
      setCsvText('');
      setCsvFile(null);
      setCsvProgress(null);
      setCsvValidationResult(null);
    } catch {
      toast.error(t('common.error'));
    }
  };

  const notifyCodeCopied = useCallback(() => toast.success(t('admin.products.codeCopied')), [t]);
  const notifyCodeCopyFailed = useCallback(() => toast.error(t('common.error')), [t]);
  // Same store-wide fallback StockBadge uses, so the directory never invents a
  // second definition of "low".
  const lowStockFallback = settingsQuery.data?.defaultLowStockThreshold ?? 3;

  const columns = useMemo<ColumnDef<AdminProduct, unknown>[]>(
    () => [
      {
        id: 'select',
        header: ({ table }: HeaderContext<AdminProduct, unknown>) => (
          <Checkbox
            checked={table.getIsAllPageRowsSelected()}
            onCheckedChange={(val) => table.toggleAllPageRowsSelected(Boolean(val))}
            aria-label={t('admin.common.selectAll')}
          />
        ),
        cell: ({ row }: CellContext<AdminProduct, unknown>) => (
          <Checkbox
            checked={row.getIsSelected()}
            onCheckedChange={(val) => row.toggleSelected(Boolean(val))}
            aria-label={getLocalized(row.original.name, lang)}
          />
        ),
      },
      {
        id: 'internalCode',
        header: t('admin.products.columns.code'),
        meta: { sortKey: 'internalCode', align: 'left', sticky: true },
        cell: ({ row }: CellContext<AdminProduct, unknown>) => (
          <CopyIdButton
            value={row.original.internalCode}
            label={t('admin.products.fields.internalCode')}
            onCopied={notifyCodeCopied}
            onFailed={notifyCodeCopyFailed}
          />
        ),
      },
      {
        id: 'sku',
        header: t('admin.products.columns.sku'),
        meta: { sortKey: 'sku', align: 'left' },
        cell: ({ row }: CellContext<AdminProduct, unknown>) => (
          <CopyIdButton
            value={row.original.sku}
            label={t('admin.products.columns.sku')}
            onCopied={notifyCodeCopied}
            onFailed={notifyCodeCopyFailed}
          />
        ),
      },
      {
        id: 'name',
        header: t('admin.products.columns.product'),
        meta: { sortKey: 'name' },
        cell: ({ row }: CellContext<AdminProduct, unknown>) => {
          const p = row.original;
          const nestedVariants = p.variants?.length ?? 0;
          return (
            <div className="flex items-center gap-2.5">
              <ProductThumb
                src={p.images[0] ?? ''}
                alt={getLocalized(p.name, lang)}
                onClick={() => setViewerProduct({ images: p.images, title: getLocalized(p.name, lang) })}
              />
              <div className="min-w-0">
                {/* The article has its own column now, so the name gets the room. */}
                <Link
                  to={`/admin/products/${p.id}/edit`}
                  className="line-clamp-2 min-w-[140px] max-w-[288px] font-medium text-ink transition-colors hover:text-lime-700"
                >
                  {getLocalized(p.name, lang)}
                </Link>
                {/* Subtle family marker: the row is a sellable family, and its
                    configurations are one click away in the expander. */}
                {nestedVariants > 0 && (
                  <span
                    title={t('adminExtra.variantsTitle')}
                    className="mt-1 inline-flex items-center gap-1 rounded-full bg-lime-50 px-1.5 py-0.5 text-micro font-semibold text-lime-700"
                  >
                    <Layers className="size-3" aria-hidden="true" />
                    <span className="tabular-nums">{nestedVariants}</span>
                  </span>
                )}
              </div>
            </div>
          );
        },
      },
      {
        id: 'category',
        header: t('admin.products.columns.category'),
        cell: ({ row }: CellContext<AdminProduct, unknown>) => (
          <span
            title={categoryMap.get(row.original.categoryId)}
            className="block max-w-[96px] truncate text-ink-muted"
          >
            {categoryMap.get(row.original.categoryId) ?? '—'}
          </span>
        ),
      },
      {
        id: 'brand',
        header: t('admin.products.columns.brand'),
        cell: ({ row }: CellContext<AdminProduct, unknown>) => (
          <span
            title={brandMap.get(row.original.brandId)}
            className="block max-w-[88px] truncate text-ink"
          >
            {brandMap.get(row.original.brandId) ?? '—'}
          </span>
        ),
      },
      {
        id: 'cost',
        header: t('admin.products.columns.cost'),
        meta: { align: 'right' },
        cell: ({ row }: CellContext<AdminProduct, unknown>) => (
          <span className="block text-right font-sans text-small font-medium text-ink-muted tabular-nums whitespace-nowrap">
            {formatAmd(row.original.cost)}
          </span>
        ),
      },
      {
        id: 'price',
        header: t('admin.products.columns.price'),
        meta: { sortKey: 'price', align: 'right' },
        cell: ({ row }: CellContext<AdminProduct, unknown>) => {
          const p = row.original;
          const isEditingThis =
            editingCell?.id === p.id && editingCell.field === 'price';
          if (isEditingThis) {
            return (
              <div
                className="flex items-center justify-end gap-1"
                onClick={(e) => e.stopPropagation()}
              >
                <Input
                  type="number"
                  min={10}
                  step="10"
                  aria-label={t('adminExtra.inlinePriceLabel')}
                  disabled={operationMutation.isPending}
                  value={editingCell?.value ?? ''}
                  onChange={(e) =>
                    editingCell && setEditingCell({ ...editingCell, value: e.target.value })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSaveInlineEdit(p);
                    } else if (e.key === 'Escape') {
                      setEditingCell(null);
                    }
                  }}
                  className="h-8 w-24 text-right font-sans text-caption tabular-nums"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="[@media(pointer:coarse)]:size-11"
                  aria-label={t('adminExtra.inlineSave')}
                  disabled={operationMutation.isPending}
                  onClick={() => void handleSaveInlineEdit(p)}
                >
                  <Check className="size-4 text-status-success" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="[@media(pointer:coarse)]:size-11"
                  aria-label={t('admin.common.cancel')}
                  disabled={operationMutation.isPending}
                  onClick={() => setEditingCell(null)}
                >
                  <X className="size-4 text-ink-muted" />
                </Button>
              </div>
            );
          }
          const hasDiscount =
            typeof p.originalPrice === 'number' && p.originalPrice > p.price;
          const discountPercent =
            typeof p.discountPercent === 'number' && p.discountPercent > 0
              ? Math.round(p.discountPercent)
              : hasDiscount && p.originalPrice
                ? Math.round((1 - p.price / p.originalPrice) * 100)
                : 0;
          return (
            <div className="flex items-center justify-end gap-1.5 whitespace-nowrap text-right font-sans tabular-nums">
              {/* Three signals, three tiers: the live price owns the line, the base
                  price sits under it crossed out and bare of the currency sign, the
                  discount keeps its own chip. Stacking instead of chaining also
                  frees the widest column in the directory. */}
              <div className="flex flex-col items-end gap-0.5 leading-tight">
                <span className="text-small font-semibold text-ink">{formatAmd(p.price)}</span>
                {hasDiscount && (
                  <span className="flex items-center gap-1 text-micro font-medium text-ink-muted">
                    <span title={formatAmd(p.originalPrice!)} className="line-through">
                      {formatNumber(p.originalPrice!)}
                    </span>
                    {discountPercent > 0 && (
                      <Badge variant="default" className="shrink-0 px-1.5 py-0 text-micro font-sans font-bold tabular-nums">
                        <span>-{discountPercent}%</span>
                      </Badge>
                    )}
                  </span>
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="[@media(pointer:coarse)]:size-11"
                aria-label={t('adminExtra.inlinePriceLabel')}
                onClick={(e) => {
                  e.stopPropagation();
                  // The inline editor writes the stored BASE price, so it must be
                  // prefilled with the original price, not the discounted one.
                  setEditingCell({
                    id: p.id,
                    field: 'price',
                    value: String(p.originalPrice ?? p.price),
                    version: p.version ?? 1,
                  });
                }}
              >
                <Pencil className="size-4 text-ink-muted" />
              </Button>
            </div>
          );
        },
      },
      {
        id: 'margin',
        header: t('admin.products.columns.margin'),
        meta: { align: 'right' },
        cell: ({ row }: CellContext<AdminProduct, unknown>) => {
          const pct = row.original.marginPercent;
          const formatted = `${pct.toFixed(1).replace(/\.0$/, '')}%`;
          return (
            <span
              className={cn(
                'block text-right font-sans font-medium tabular-nums whitespace-nowrap',
                pct >= 30 ? 'text-lumex-success-text' : 'text-ink-muted',
              )}
            >
              {formatted}
            </span>
          );
        },
      },
      {
        id: 'stock',
        header: t('admin.products.columns.stock'),
        meta: { sortKey: 'stock', align: 'right' },
        cell: ({ row }: CellContext<AdminProduct, unknown>) => {
          const p = row.original;
          // Physical stock is owned by the inventory engine (BUG-015); the
          // directory only reports the authoritative available quantity. The
          // availability column carries the qualitative state, so the number
          // needs no second badge - colour alone flags low and out rows, over the
          // same threshold StockBadge resolves.
          const threshold = p.lowStockThreshold ?? lowStockFallback;
          return (
            <span
              className={cn(
                'block text-right font-sans font-semibold tabular-nums',
                p.stock <= 0
                  ? 'text-lumex-error-text'
                  : p.stock <= threshold
                    ? 'text-lumex-warning-text'
                    : 'text-ink',
              )}
            >
              {p.stock}
            </span>
          );
        },
      },
      {
        id: 'delivery',
        header: t('catalog.filters.availability'),
        meta: { align: 'center' },
        cell: ({ row }: CellContext<AdminProduct, unknown>) => {
          const p = row.original;
          const availability = p.availabilityType;
          const availabilityLabel = !availability
            ? t('delivery.admin.availabilityUnset')
            : availability === 'in_stock'
              ? t('delivery.admin.availabilityInStock')
              : availability === 'on_order'
                ? t('delivery.admin.availabilityOnOrder')
                : availability === 'out_of_stock'
                  ? t('delivery.admin.availabilityOutOfStock')
                  : t('delivery.admin.availabilityDiscontinued');
          const tone = availability
            ? getDeliveryModeTone(availability, p.leadTimeDays?.max ?? 0)
            : 'neutral';
          return (
            <div className="flex flex-wrap items-center justify-center gap-1 whitespace-nowrap">
              <StatusPill tone={tone}>{availabilityLabel}</StatusPill>
              {p.leadTimeDays && availability !== 'in_stock' && (
                <span className="font-sans text-caption text-ink-muted tabular-nums">
                  {p.leadTimeDays.min}–{p.leadTimeDays.max}{' '}
                  {t('delivery.admin.daysUnit')}
                </span>
              )}
              {p.pickupReady === false && (
                // Icon + accessible name instead of a second text line: the row
                // stays one line tall while the warning keeps its meaning.
                <span
                  title={t('delivery.product.pickupUnavailable')}
                  className="inline-flex items-center text-lumex-warning-text"
                >
                  <Truck className="size-3.5" aria-hidden="true" />
                  <span className="sr-only">{t('delivery.product.pickupUnavailable')}</span>
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'status',
        header: t('admin.products.columns.status'),
        meta: { align: 'center' },
        cell: ({ row }: CellContext<AdminProduct, unknown>) => {
          const p = row.original;
          return (
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <Switch
                checked={p.active}
                disabled={Boolean(p.archivedAt) || operationMutation.isPending}
                onCheckedChange={() => void handleToggle(p)}
                aria-label={t('admin.products.columns.status')}
              />
              <StatusPill tone={p.active ? 'success' : 'neutral'} dot>
                {p.archivedAt ? t('adminV7.archived') : p.active ? t('admin.common.active') : t('admin.common.inactive')}
              </StatusPill>
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: t('admin.products.columns.actions'),
        meta: { align: 'right' },
        cell: ({ row }: CellContext<AdminProduct, unknown>) => {
          const p = row.original;
          return (
            <div className="flex items-center justify-end gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="[@media(pointer:coarse)]:size-11"
                onClick={() => navigate(`/admin/products/${p.id}/edit`)}
                aria-label={t('admin.common.edit')}
              >
                <Pencil className="size-4" />
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="[@media(pointer:coarse)]:size-11"
                      aria-label={t('admin.common.more')}
                    />
                  }
                >
                  <MoreHorizontal className="size-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem onClick={() => navigate(`/admin/products/${p.id}/edit`)}>
                    <Pencil className="mr-2 size-4" />
                    <span>{t('admin.common.edit')}</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void handleDuplicate(p.id)}>
                    <Copy className="mr-2 size-4" />
                    <span>{t('adminExtra.bulkDuplicate')}</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={Boolean(p.archivedAt) || operationMutation.isPending} onClick={() => void handleToggle(p)}>
                    <Power className="mr-2 size-4" />
                    <span>
                      {p.active
                        ? t('admin.products.bulk.deactivate')
                        : t('admin.products.bulk.activate')}
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setConvertTarget(p)}>
                    <Layers className="mr-2 size-4" />
                    <span>{t('adminExtra.convertAction')}</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => stageOperation({ kind: 'update', patch: { archived: !p.archivedAt } }, [p.id])}>
                    {t(p.archivedAt ? 'adminV7.restore' : 'adminV7.archive')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setDeleteTarget(p)}
                    className="text-status-danger focus:text-status-danger"
                  >
                    <Trash2 className="mr-2 size-4" />
                    <span>{t('admin.common.delete')}</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      },
    ].filter((col) => canSeeCost || (col.id !== 'cost' && col.id !== 'margin')),
    [lang, t, categoryMap, brandMap, navigate, operationMutation.isPending, editingCell, canSeeCost, handleToggle, handleSaveInlineEdit, handleDuplicate, editVariant, stageOperation, notifyCodeCopied, notifyCodeCopyFailed, lowStockFallback],
  );

  const secondaryFiltersCount = [
    brandId,
    stockParam !== 'all' ? stockParam : '',
    health,
    archived ? 'archived' : '',
  ].filter(Boolean).length;
  // An active secondary filter always reveals the panel, so its control - and the
  // chip it can be cleared from - are never hidden behind a closed toggle.
  const showSecondaryFilters = filtersOpen || secondaryFiltersCount > 0;

  const activeFiltersCount = [
    qParam,
    categoryId,
    brandId,
    statusParam !== 'all' ? statusParam : '',
    stockParam !== 'all' ? stockParam : '',
    health,
    archived ? 'archived' : '',
  ].filter(Boolean).length;

  const activeFilterChips: AdminFilterChip[] = [];
  if (qParam) {
    activeFilterChips.push({
      key: 'q',
      label: qParam,
      onRemove: () => {
        setSearchInput('');
        updateParam('q', '');
      },
    });
  }
  if (categoryId) {
    const category = categoriesQuery.data?.find((item) => item.id === categoryId);
    activeFilterChips.push({
      key: 'categoryId',
      label: `${t('admin.products.filters.category')}: ${category ? getLocalized(category.name, lang) : categoryId}`,
      onRemove: () => updateParam('categoryId', ''),
    });
  }
  if (brandId) {
    const brand = brandsQuery.data?.find((item) => item.id === brandId);
    activeFilterChips.push({
      key: 'brandId',
      label: `${t('admin.products.filters.brand')}: ${brand ? brand.name : brandId}`,
      onRemove: () => updateParam('brandId', ''),
    });
  }
  if (statusParam !== 'all') {
    activeFilterChips.push({
      key: 'status',
      label: `${t('admin.products.filters.status')}: ${t(statusParam === 'active' ? 'admin.common.active' : 'admin.common.inactive')}`,
      onRemove: () => updateParam('status', 'all'),
    });
  }
  if (stockParam !== 'all') {
    activeFilterChips.push({
      key: 'stock',
      label: t(stockParam === 'low' ? 'admin.products.filters.stockLow' : 'admin.products.filters.stockOut'),
      onRemove: () => updateParam('stock', 'all'),
    });
  }
  if (health) {
    activeFilterChips.push({
      key: 'health',
      label: `${t('adminV7.health')}: ${t(`adminV7.${health}`)}`,
      onRemove: () => updateParam('health', ''),
    });
  }
  if (archived) {
    activeFilterChips.push({
      key: 'archived',
      label: t('adminV7.archived'),
      onRemove: () => updateParam('archived', 'false'),
    });
  }

  const bulkBarVariants = useLumexVariants(enterExitSlideUp);

  if (productsQuery.isError) {
    return <ErrorState error={productsQuery.error} onRetry={() => void productsQuery.refetch()} />;
  }

  const deleteTargetUsedInOrders = Boolean(
    deleteTarget && orderProductIds.has(deleteTarget.id),
  );

  return (
    <AdminPage
      title={t('admin.products.title')}
      subtitle={
        productsQuery.data
          ? t('admin.products.subtitleCount', { count: productsQuery.data.total })
          : t('admin.products.subtitle')
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            nativeButton={false}
            render={<Link to="/admin/products/new" />}
          >
            <Plus className="size-4" />
            <span>{t('admin.products.add')}</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void handleExportCsv()}
          >
            <Download className="size-4" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">{t('adminExtra.csvExport')}</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setCsvImportOpen(true)}
          >
            <Upload className="size-4" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">{t('adminExtra.csvImport')}</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setTabAmImportOpen(true)}
          >
            <Sparkles className="size-4" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">{t('tabam.trigger')}</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={toggleDensity}
            title={t('admin.perfection.densityLabel')}
          >
            <Rows3 className="size-4" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">
              {density === 'compact'
                ? t('admin.perfection.densityCompact')
                : t('admin.perfection.densityComfortable')}
            </span>
          </Button>
          {canSeeCost && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button type="button" variant="secondary" size="sm" />
                }
              >
                <Columns3 className="size-4" aria-hidden="true" />
                <span className="sr-only sm:not-sr-only">
                  {t('admin.products.columns.visibility')}
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                {/* BUG-012: a Base UI GroupLabel must sit inside Menu.Group or the
                    MenuGroupContext is missing and the whole page crashes. */}
                <DropdownMenuGroup>
                  <DropdownMenuLabel>
                    {t('admin.products.columns.visibility')}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuCheckboxItem
                    checked={columnVisibility.cost !== false}
                    onCheckedChange={(checked) =>
                      setColumnVisibility((prev) => ({
                        ...prev,
                        cost: Boolean(checked),
                      }))
                    }
                  >
                    {t('admin.products.columns.cost')}
                  </DropdownMenuCheckboxItem>
                  <DropdownMenuCheckboxItem
                    checked={columnVisibility.margin !== false}
                    onCheckedChange={(checked) =>
                      setColumnVisibility((prev) => ({
                        ...prev,
                        margin: Boolean(checked),
                      }))
                    }
                  >
                    {t('admin.products.columns.margin')}
                  </DropdownMenuCheckboxItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        <SavedViews
          scope="products"
          currentQuery={searchParams.toString()}
          onApply={applySavedView}
        />

        <AdminFilters
          activeCount={activeFiltersCount}
          activeFilters={activeFilterChips}
          onReset={resetFilters}
          search={
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t('adminV7.searchProducts')}
                aria-label={t('adminV7.searchProducts')}
                data-testid="admin-products-search"
                className="h-11 sm:h-10 pl-9"
              />
            </div>
          }
          filters={
            <>
              <select
                value={categoryId}
                onChange={(e) => updateParam('categoryId', e.target.value)}
                aria-label={t('admin.products.filters.category')}
                className="h-11 sm:h-10 w-full sm:w-auto rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20"
              >
                <option value="">{t('admin.products.filters.category')}</option>
                {(categoriesQuery.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.parentId ? `— ${getLocalized(c.name, lang)}` : getLocalized(c.name, lang)}
                  </option>
                ))}
              </select>

              <select
                value={statusParam}
                onChange={(e) => updateParam('status', e.target.value)}
                aria-label={t('admin.products.filters.status')}
                className="h-11 sm:h-10 w-full sm:w-auto rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20"
              >
                <option value="all">
                  {t('admin.products.filters.status')}: {t('admin.common.all')}
                </option>
                <option value="active">{t('admin.common.active')}</option>
                <option value="inactive">{t('admin.common.inactive')}</option>
              </select>

              {/* The less frequent filters (brand, stock level, data health, archive)
                  fold into a panel so search plus category/status stay reachable in a
                  single row. The mobile sheet already hides every filter behind the
                  Filters button, so it keeps the flat list. */}
              {isDesktopToolbar && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setFiltersOpen((prev) => !prev)}
                  aria-expanded={showSecondaryFilters}
                  className="h-11 gap-1.5 sm:h-10"
                >
                  <SlidersHorizontal className="size-4" aria-hidden="true" />
                  <span>{t('admin.perfection.filtersButton')}</span>
                  {secondaryFiltersCount > 0 && (
                    <Badge variant="default" className="h-5 min-w-5 justify-center px-1 text-micro">
                      {secondaryFiltersCount}
                    </Badge>
                  )}
                  <ChevronDown
                    className={cn(
                      'size-3.5 transition-transform duration-(--motion-button) motion-reduce:transition-none',
                      showSecondaryFilters && 'rotate-180',
                    )}
                    aria-hidden="true"
                  />
                </Button>
              )}

              <CollapseRegion open={!isDesktopToolbar || showSecondaryFilters} className="w-full">
                <div
                  className={cn(
                    'flex items-center gap-2',
                    isDesktopToolbar
                      ? 'flex-wrap border-t border-border-subtle pt-3'
                      : 'w-full flex-col gap-3',
                  )}
                >
                  <select
                    value={brandId}
                    onChange={(e) => updateParam('brandId', e.target.value)}
                    aria-label={t('admin.products.filters.brand')}
                    className="h-11 sm:h-10 w-full sm:w-auto rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20"
                  >
                    <option value="">{t('admin.products.filters.brand')}</option>
                    {(brandsQuery.data ?? []).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={stockParam}
                    onChange={(e) => updateParam('stock', e.target.value)}
                    aria-label={t('admin.products.filters.stock')}
                    className="h-11 sm:h-10 w-full sm:w-auto rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20"
                  >
                    <option value="all">{t('admin.products.filters.stockAll')}</option>
                    <option value="low">{t('admin.products.filters.stockLow')}</option>
                    <option value="out">{t('admin.products.filters.stockOut')}</option>
                  </select>

                  <select
                    value={health ?? ''}
                    onChange={(e) => updateParam('health', e.target.value)}
                    aria-label={t('adminV7.health')}
                    className="h-11 w-full rounded-control border border-border-subtle bg-surface px-3 text-base text-ink sm:h-10 sm:w-auto sm:text-small"
                  >
                    <option value="">{t('adminV7.health')}</option>
                    <option value="missingPhotos">{t('adminV7.missingPhotos')}</option>
                    <option value="missingPrices">{t('adminV7.missingPrices')}</option>
                    {canSeeCost && <option value="profitWarnings">{t('adminV7.profitWarnings')}</option>}
                  </select>

                  <select
                    value={String(archived)}
                    onChange={(e) => updateParam('archived', e.target.value)}
                    aria-label={t('adminV7.archived')}
                    className="h-11 w-full rounded-control border border-border-subtle bg-surface px-3 text-base text-ink sm:h-10 sm:w-auto sm:text-small"
                  >
                    <option value="false">{t('adminV7.currentProducts')}</option>
                    <option value="true">{t('adminV7.archived')}</option>
                  </select>
                </div>
              </CollapseRegion>
            </>
          }
        />

        <AdminTable
          data={products}
          columns={columns}
          getRowId={(row) => row.id}
          isLoading={productsQuery.isLoading}
          isFetching={productsQuery.isFetching}
          rowSelection={rowSelection}
          onRowSelectionChange={setRowSelection}
          columnVisibility={columnVisibility}
          onColumnVisibilityChange={setColumnVisibility}
          sort={parseSortState(sortParam, sortColParam)}
          onSortChange={handleSortChange}
          density={density}
          estimateRowHeight={84}
          virtualize={products.length > 25}
          // §6: variants are manageable sellables, but they are never duplicated into
          // the paged result set - they expand underneath the product that owns them.
          canExpandRow={(prod) => (prod.variants?.length ?? 0) > 0}
          renderSubRow={(prod) => (
            <VariantSellableRows
              product={prod}
              lang={lang}
              canSeeCost={canSeeCost}
              onEditVariant={editVariant}
              onPreviewImages={(images, title) => setViewerProduct({ images, title })}
            />
          )}
          // The directory carries thirteen columns, so its cells borrow the
          // shared scroll-region className slot to tighten the inline rhythm a
          // notch below the standard table padding (see index.css
          // `.lumex-products-grid`); the columns stay scannable instead of
          // pushing the money columns off-screen.
          maxHeightClassName="max-h-[680px] lumex-products-grid"
          renderMobileCard={(prod, { isSelected, onToggleSelect }) => {
            const hasDiscount =
              typeof prod.originalPrice === 'number' && prod.originalPrice > prod.price;
            return (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2">
                    {onToggleSelect && (
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={() => onToggleSelect()}
                        aria-label={getLocalized(prod.name, lang)}
                      />
                    )}
                    <ProductThumb
                      src={prod.images[0] ?? ''}
                      alt={getLocalized(prod.name, lang)}
                      onClick={() => setViewerProduct({ images: prod.images, title: getLocalized(prod.name, lang) })}
                    />
                    <div className="min-w-0">
                      <Link
                        to={`/admin/products/${prod.id}/edit`}
                        className="font-medium text-ink hover:text-lime-700"
                      >
                        <p className="break-words">{getLocalized(prod.name, lang)}</p>
                      </Link>
                      <div className="flex flex-wrap items-center gap-x-2 break-all font-mono text-caption text-ink-muted">
                        <span>{prod.internalCode}</span>
                        <span>·</span>
                        <span>{prod.sku}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="[@media(pointer:coarse)]:size-11"
                      onClick={() => navigate(`/admin/products/${prod.id}/edit`)}
                      aria-label={t('admin.common.edit')}
                    >
                      <Pencil className="size-4" />
                    </Button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2 text-small">
                  <div>
                    <span className="font-sans font-bold text-ink tabular-nums">
                      {formatAmd(prod.price)}
                    </span>
                    {hasDiscount && (
                      <span className="ml-2 font-sans text-caption text-ink-muted line-through tabular-nums">
                        {formatAmd(prod.originalPrice!)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <StockBadge stock={prod.stock} threshold={prod.lowStockThreshold} />
                    <Switch
                      checked={prod.active}
                      onCheckedChange={() => void handleToggle(prod)}
                      aria-label={t('admin.products.columns.status')}
                    />
                  </div>
                </div>

                <VariantSellableRows
                  product={prod}
                  lang={lang}
                  canSeeCost={canSeeCost}
                  onEditVariant={editVariant}
                  onPreviewImages={(images, title) => setViewerProduct({ images, title })}
                />
              </div>
            );
          }}
          emptyState={
            <EmptyStateAdmin
              title={
                activeFiltersCount > 0
                  ? t('admin.common.noResults')
                  : t('admin.products.empty')
              }
              description={
                activeFiltersCount > 0
                  ? t('admin.common.noResultsDesc')
                  : t('admin.products.emptyDesc')
              }
              action={
                activeFiltersCount > 0 ? (
                  <Button variant="secondary" size="sm" onClick={resetFilters}>
                    {t('admin.common.reset')}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    nativeButton={false}
                    render={<Link to="/admin/products/new" />}
                  >
                    <Plus className="size-4" />
                    <span>{t('admin.products.addFirst')}</span>
                  </Button>
                )
              }
            />
          }
          pagination={
            productsQuery.data
              ? {
                  page: productsQuery.data.page,
                  pageSize: productsQuery.data.pageSize,
                  total: productsQuery.data.total,
                  totalPages: productsQuery.data.totalPages,
                  pageSizeOptions: [20, 50, 100],
                  onPageChange: (p) => updateParam('page', String(p), false),
                  onPageSizeChange: (ps) => {
                    const next = new URLSearchParams(searchParams);
                    next.set('pageSize', String(ps));
                    next.set('page', '1');
                    setSearchParams(next);
                  },
                }
              : undefined
          }
        />

        <AnimatePresence initial={false}>
          {selectedIds.length > 0 && (
            <motion.div
              key="products-bulk-bar"
              variants={bulkBarVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              aria-live="polite"
              className={cn(
                'safe-bottom-bar sticky bottom-0 z-20 flex max-h-[45dvh] flex-wrap items-center justify-between gap-3 overflow-y-auto overscroll-contain rounded-card border border-lime-200 bg-surface px-4 py-3 text-ink shadow-2 sm:bottom-3',
                keyboardOpen && 'hidden sm:flex',
              )}
            >
              <span className="rounded-full bg-lime-50 px-3 py-1 text-small font-semibold text-lime-700 tabular-nums">
                {t('admin.common.selected', { count: selectedIds.length })}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => { setBulkValue(''); setBulkValueKind('price'); }}>{t('adminV7.bulkPrice')}</Button>
                <Button size="sm" variant="secondary" onClick={() => stageOperation({ kind: 'update', patch: { archived: !archived } })}>{t(archived ? 'adminV7.restore' : 'adminV7.archive')}</Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleBulkDuplicate()}
                  disabled={operationMutation.isPending}
                >
                  <Copy className="size-3.5" aria-hidden="true" />
                  <span>{t('adminExtra.bulkDuplicate')}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setBulkCategoryId(categoriesQuery.data?.[0]?.id ?? '');
                    setBulkCategoryOpen(true);
                  }}
                >
                  <FolderTree className="size-3.5" aria-hidden="true" />
                  <span>{t('adminExtra.bulkChangeCategory')}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setBulkBrandId(brandsQuery.data?.[0]?.id ?? '');
                    setBulkBrandOpen(true);
                  }}
                >
                  <Tag className="size-3.5" aria-hidden="true" />
                  <span>{t('adminExtra.bulkChangeBrand')}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setBulkDiscountOpen(true)}
                >
                  <Sparkles className="size-3.5" aria-hidden="true" />
                  <span>{t('adminExtra.bulkApplyDiscount')}</span>
                </Button>
                {canPrintLabels && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => navigate(`/admin/price-labels?tab=print&products=${selectedIds.join(',')}`)}
                  >
                    <Tag className="size-3.5" aria-hidden="true" />
                    <span>{t('priceLabels.bulk.printLabels')}</span>
                  </Button>
                )}
                {canSeeCost && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setBulkMarkupError(null);
                      setBulkMarkupOpen(true);
                    }}
                    disabled={operationMutation.isPending}
                  >
                    <Percent className="size-3.5" aria-hidden="true" />
                    <span>{t('admin.products.bulk.changeMarkup')}</span>
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setBulkAvailability('');
                    setBulkLeadMin('');
                    setBulkLeadMax('');
                    setBulkDeliveryOpen(true);
                  }}
                  disabled={operationMutation.isPending}
                  data-testid="admin-bulk-delivery"
                >
                  <Truck className="size-3.5" aria-hidden="true" />
                  <span>{t('delivery.admin.bulkTitle')}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="default"
                  onClick={() => void handleBulkToggle(true)}
                  disabled={operationMutation.isPending}
                >
                  {t('admin.products.bulk.activate')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => void handleBulkToggle(false)}
                  disabled={operationMutation.isPending}
                >
                  {t('admin.products.bulk.deactivate')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={() => stageOperation({ kind: 'delete' })}
                >
                  {t('admin.products.bulk.delete')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setRowSelection({})}
                >
                  {t('admin.common.clearSelection')}
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <ConfirmDialog
          open={Boolean(deleteTarget)}
          onOpenChange={(open) => {
            if (!open) setDeleteTarget(null);
          }}
          title={t('admin.products.delete.title')}
          description={
            deleteTarget
              ? t('admin.products.delete.desc', {
                  name: getLocalized(deleteTarget.name, lang),
                })
              : undefined
          }
          variant="destructive"
          confirmLabel={t(deleteTargetUsedInOrders ? 'adminV7.archive' : 'admin.common.delete')}
          loading={deleteMutation.isPending || operationMutation.isPending}
          onConfirm={() => void handleConfirmDelete()}
          secondaryAction={
            deleteTargetUsedInOrders && deleteTarget?.active
              ? {
                  label: t('admin.products.delete.deactivateInstead'),
                  onClick: () => void handleDeactivateInstead(),
                }
              : undefined
          }
        >
          {deleteTargetUsedInOrders && (
            <p className="rounded-control border border-status-warning/30 bg-status-warning-soft p-3 text-caption font-medium text-ink">
              {t('admin.products.delete.usedInOrdersWarning')}
            </p>
          )}
        </ConfirmDialog>

        {operationRequest && <ProductOperationDialog key={operationRequest.operationId} request={operationRequest} onClose={() => { setOperationRequest(null); setRowSelection({}); }} />}
        {convertTarget && (
          <ProductConvertDialog
            product={convertTarget}
            onClose={() => setConvertTarget(null)}
            onConverted={() => void productsQuery.refetch()}
          />
        )}
        <ProductImageViewer
          open={viewerProduct !== null}
          onOpenChange={(open) => { if (!open) setViewerProduct(null); }}
          images={viewerProduct?.images ?? []}
          title={viewerProduct?.title}
        />
        <Dialog open={bulkValueKind !== null} onOpenChange={(open) => { if (!open) setBulkValueKind(null); }}>
          <DialogContent width="sm">
            <DialogHeader><DialogTitle>{t('adminV7.bulkPrice')}</DialogTitle></DialogHeader>
            <DialogBody className="pt-0">
              <Label htmlFor="bulk-value">{t('adminV7.newValue')}</Label>
              <Input id="bulk-value" type="number" min={10} step={10} value={bulkValue} onChange={(e) => setBulkValue(e.target.value)} />
            </DialogBody>
            <DialogFooter><Button onClick={() => {
              const value = Number(bulkValue);
              if (!bulkValue.trim() || !Number.isFinite(value) || value < 10) { toast.error(t('adminV7.invalidValue')); return; }
              stageOperation({ kind: 'update', patch: { price: value } });
              setBulkValueKind(null);
            }}>{t('adminV7.previewChanges')}</Button></DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={bulkMarkupOpen} onOpenChange={setBulkMarkupOpen}>
          <DialogContent width="md">
            <form noValidate onSubmit={handleBulkMarkupSubmit} className="flex min-h-0 flex-1 flex-col">
              <DialogHeader>
                <DialogTitle>{t('admin.products.bulk.changeMarkup')}</DialogTitle>
              </DialogHeader>
              <DialogBody className="pt-0">
              <div className="space-y-2">
                <Label htmlFor="bulk-markup-input">
                  {t('admin.products.pricing.markup')}
                </Label>
                <div className="relative">
                  <Input
                    id="bulk-markup-input"
                    type="number"
                    min={0}
                    max={500}
                    step="0.1"
                    value={bulkMarkupInput}
                    onChange={(e) => {
                      setBulkMarkupInput(e.target.value);
                      if (bulkMarkupError) setBulkMarkupError(null);
                    }}
                    className="pr-8 font-mono"
                  />
                  <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-small text-ink-muted">
                    %
                  </span>
                </div>
                <p className="text-caption text-ink-muted">
                  {t('admin.products.pricing.markupHint')}
                </p>
                {bulkMarkupError && (
                  <p className="text-small text-status-danger" role="alert">
                    {bulkMarkupError}
                  </p>
                )}
              </div>
              </DialogBody>
              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setBulkMarkupOpen(false)}
                  disabled={operationMutation.isPending}
                >
                  {t('admin.common.cancel')}
                </Button>
                <Button type="submit" disabled={operationMutation.isPending}>
                  {operationMutation.isPending && <SparkSpinner size={16} />}
                  <span>{t('admin.common.apply')}</span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={bulkCategoryOpen} onOpenChange={setBulkCategoryOpen}>
          <DialogContent width="md">
            <form onSubmit={handleBulkCategorySubmit} className="flex min-h-0 flex-1 flex-col">
              <DialogHeader>
                <DialogTitle>{t('adminExtra.bulkChangeCategory')}</DialogTitle>
              </DialogHeader>
              <DialogBody className="pt-0">
              <div className="space-y-2">
                <Label htmlFor="bulk-category-select">
                  {t('adminExtra.selectCategoryPrompt')}
                </Label>
                <select
                  id="bulk-category-select"
                  value={bulkCategoryId}
                  onChange={(e) => setBulkCategoryId(e.target.value)}
                  className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20"
                >
                  {(categoriesQuery.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.parentId
                        ? `— ${getLocalized(c.name, lang)}`
                        : getLocalized(c.name, lang)}
                    </option>
                  ))}
                </select>
              </div>
              </DialogBody>
              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setBulkCategoryOpen(false)}
                >
                  {t('admin.common.cancel')}
                </Button>
                <Button type="submit" disabled={operationMutation.isPending}>
                  {operationMutation.isPending && <SparkSpinner size={16} />}
                  <span>{t('admin.common.apply')}</span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={bulkBrandOpen} onOpenChange={setBulkBrandOpen}>
          <DialogContent width="md">
            <form onSubmit={handleBulkBrandSubmit} className="flex min-h-0 flex-1 flex-col">
              <DialogHeader>
                <DialogTitle>{t('adminExtra.bulkChangeBrand')}</DialogTitle>
              </DialogHeader>
              <DialogBody className="pt-0">
              <div className="space-y-2">
                <Label htmlFor="bulk-brand-select">
                  {t('adminExtra.selectBrandPrompt')}
                </Label>
                <select
                  id="bulk-brand-select"
                  value={bulkBrandId}
                  onChange={(e) => setBulkBrandId(e.target.value)}
                  className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20"
                >
                  {(brandsQuery.data ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              </DialogBody>
              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setBulkBrandOpen(false)}
                >
                  {t('admin.common.cancel')}
                </Button>
                <Button type="submit" disabled={operationMutation.isPending}>
                  {operationMutation.isPending && <SparkSpinner size={16} />}
                  <span>{t('admin.common.apply')}</span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={bulkDeliveryOpen} onOpenChange={setBulkDeliveryOpen}>
          <DialogContent width="md">
            <form onSubmit={handleBulkDeliverySubmit} className="flex min-h-0 flex-1 flex-col">
              <DialogHeader>
                <DialogTitle>{t('delivery.admin.bulkTitle')}</DialogTitle>
              </DialogHeader>
              <DialogBody className="pt-0">
              <p className="text-caption text-ink-muted">
                {t('delivery.admin.bulkSelected', { count: selectedIds.length })}
              </p>
              <div className="space-y-2">
                <Label htmlFor="bulk-availability-select">
                  {t('delivery.admin.bulkAvailability')}
                </Label>
                <select
                  id="bulk-availability-select"
                  value={bulkAvailability}
                  onChange={(e) =>
                    setBulkAvailability(e.target.value as ProductAvailabilityType | '')
                  }
                  className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20"
                >
                  <option value="">{t('delivery.admin.bulkUnchanged')}</option>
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
              </div>
              <div className="space-y-2">
                <Label>{t('delivery.admin.bulkLead')}</Label>
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    type="number"
                    min={0}
                    max={365}
                    value={bulkLeadMin}
                    onChange={(e) => setBulkLeadMin(e.target.value)}
                    placeholder={t('delivery.admin.leadMin')}
                    aria-label={t('delivery.admin.leadMin')}
                    data-testid="admin-bulk-lead-min"
                    className="font-mono"
                  />
                  <Input
                    type="number"
                    min={0}
                    max={365}
                    value={bulkLeadMax}
                    onChange={(e) => setBulkLeadMax(e.target.value)}
                    placeholder={t('delivery.admin.leadMax')}
                    aria-label={t('delivery.admin.leadMax')}
                    data-testid="admin-bulk-lead-max"
                    className="font-mono"
                  />
                </div>
              </div>
              </DialogBody>
              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setBulkDeliveryOpen(false)}
                  disabled={operationMutation.isPending}
                >
                  {t('admin.common.cancel')}
                </Button>
                <Button
                  type="submit"
                  disabled={operationMutation.isPending}
                  data-testid="admin-bulk-delivery-apply"
                >
                  {operationMutation.isPending && <SparkSpinner size={16} />}
                  <span>{t('admin.common.apply')}</span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={bulkDiscountOpen} onOpenChange={setBulkDiscountOpen}>
          <DialogContent width="md">
            <form onSubmit={handleBulkDiscountSubmit} className="flex min-h-0 flex-1 flex-col">
              <DialogHeader>
                <DialogTitle>{t('adminExtra.bulkApplyDiscount')}</DialogTitle>
              </DialogHeader>
              <DialogBody className="pt-0">
              <div className="space-y-3">
                <div className="space-y-1">
                  <Label htmlFor="bulk-discount-type">
                    {t('adminExtra.discountTypeLabel')}
                  </Label>
                  <select
                    id="bulk-discount-type"
                    value={bulkDiscountType}
                    onChange={(e) =>
                      setBulkDiscountType(
                        e.target.value as 'percent' | 'fixed' | 'none',
                      )
                    }
                    className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20"
                  >
                    <option value="percent">{t('discount.percent')}</option>
                    <option value="fixed">{t('discount.fixed')}</option>
                    <option value="none">{t('discount.none')}</option>
                  </select>
                </div>
                {bulkDiscountType !== 'none' && (
                  <div className="space-y-1">
                    <Label htmlFor="bulk-discount-value">
                      {t('adminExtra.discountValueLabel')}
                    </Label>
                    <Input
                      id="bulk-discount-value"
                      type="number"
                      min={1}
                      max={bulkDiscountType === 'percent' ? 100 : undefined}
                      value={bulkDiscountValue}
                      onChange={(e) => setBulkDiscountValue(e.target.value)}
                      className="font-sans tabular-nums"
                    />
                  </div>
                )}
              </div>
              </DialogBody>
              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setBulkDiscountOpen(false)}
                  disabled={bulkDiscountPending}
                >
                  {t('admin.common.cancel')}
                </Button>
                <Button type="submit" disabled={bulkDiscountPending}>
                  {bulkDiscountPending && <SparkSpinner size={16} />}
                  <span>{t('admin.common.apply')}</span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={csvImportOpen} onOpenChange={setCsvImportOpen}>
          <DialogContent fullScreenMobile width="xl">
            <DialogHeader>
              <DialogTitle>{t('adminExtra.csvImportTitle')}</DialogTitle>
            </DialogHeader>
            <DialogBody>
              <p className="text-caption text-ink-muted">
                {t('adminExtra.csvImportHint')}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control border border-border-subtle bg-surface px-3 py-2 text-small font-medium text-ink transition-colors hover:border-lime-700">
                  <Upload className="size-4 text-lime-700" />
                  <span>{t('adminExtra.csvImportPaste')}</span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleCsvFileUpload}
                    className="sr-only"
                  />
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleDownloadSampleCsv}
                >
                  <Download className="size-4" />
                  <span>{t('adminExtra.csvDownloadSample')}</span>
                </Button>
              </div>
              <Textarea
                rows={6}
                value={csvText}
                onChange={(e) => {
                  setCsvText(e.target.value);
                  setCsvFile(null);
                  if (csvTextDebounce.current) window.clearTimeout(csvTextDebounce.current);
                  const next = e.target.value;
                  csvTextDebounce.current = window.setTimeout(() => {
                    void handleRunCsvValidation(csvTextToFile(next));
                  }, 600);
                }}
                placeholder={t('adminExtra.csvImportPlaceholder')}
                className="font-mono text-caption"
              />

              {validatingCsv && (
                <div className="flex items-center gap-2 text-small text-ink-muted">
                  <SparkSpinner size={16} />
                  <span>
                    {csvProgress && csvProgress.total > 0
                      ? t('tabam.csvProgress', {
                          processed: csvProgress.processed,
                          total: csvProgress.total,
                        })
                      : t('admin.common.loading')}
                  </span>
                </div>
              )}

              {csvValidationResult && (
                <div className="space-y-3 rounded-control border border-border-subtle bg-surface-muted p-4 text-small">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-medium">
                    <span className="text-lime-700">
                      {t('admin.perfection.csvValidCount', {
                        count: csvValidationResult.validRows.length,
                      })}
                    </span>
                    {csvValidationResult.errors.length > 0 && (
                      <span className="text-status-danger">
                        {t('admin.perfection.csvErrorCount', {
                          count: csvValidationResult.errors.length,
                        })}
                      </span>
                    )}
                  </div>

                  {csvValidationResult.errors.length > 0 && (
                    <div className="space-y-2 pt-1 font-mono text-caption">
                      {csvValidationResult.errors.map((err, idx) => (
                        <div key={idx} className="flex items-center justify-between rounded-control bg-surface p-2 text-status-danger">
                          <span>
                            Row {err.rowNumber} {err.sku ? `(${err.sku})` : ''}
                          </span>
                          <span className="font-sans">{t(err.messageKey)}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {csvProfitWarnings.length > 0 && (
                    <div className="space-y-1.5 border-t border-border-subtle pt-3">
                      <p className="font-medium text-lumex-warning-text">
                        {t('admin.perfection.csvMarginWarn', {
                          count: csvProfitWarnings.length,
                        })}
                      </p>
                      <ul className="space-y-1 font-mono text-caption text-ink-muted">
                        {csvProfitWarnings.slice(0, 6).map((entry, idx) => (
                          <li key={`${entry.sku}-${idx}`}>
                            {t('admin.perfection.csvMarginRow', {
                              sku: entry.sku,
                              price: formatAmd(entry.price),
                              contribution: formatAmd(entry.warning.netContribution),
                            })}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </DialogBody>
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setCsvImportOpen(false)}
              >
                {t('admin.common.cancel')}
              </Button>
              <Button
                type="button"
                disabled={
                  !csvValidationResult ||
                  csvValidationResult.validRows.length === 0 ||
                  importCsvMutation.isPending
                }
                onClick={() => void handleConfirmCsvImport()}
              >
                {importCsvMutation.isPending && <SparkSpinner size={16} />}
                <span>{t('adminExtra.csvImportConfirm')}</span>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <TabAmImportDialog
          open={tabAmImportOpen}
          onOpenChange={setTabAmImportOpen}
          categories={categoriesQuery.data ?? []}
          brands={brandsQuery.data ?? []}
          lang={lang}
        />

      </div>
    </AdminPage>
  );
}

/**
 * The configurations a product row owns (§6). Every variant is its own sellable, so
 * each line carries its own thumbnail, LX code next to the manufacturer article, own
 * name/label, own selling price, own stock and own state, plus a direct edit action
 * and the link back to the parent. The rows are derived from the very same admin
 * projection the editor uses - no second fetch, no duplicated sellable and no
 * variant promoted into the paged product list.
 */
function VariantSellableRows({
  product,
  lang,
  canSeeCost,
  onEditVariant,
  onPreviewImages,
}: {
  product: AdminProduct;
  lang: Locale;
  canSeeCost: boolean;
  onEditVariant: (productId: string, variantId: string) => void;
  onPreviewImages: (images: string[], title: string) => void;
}) {
  const { t } = useTranslation();
  const variants = product.variants ?? [];
  if (variants.length === 0) return null;

  return (
    <div className="space-y-2" data-stop-row-click>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption font-semibold uppercase tracking-wide text-ink-muted">
        <Layers className="size-3.5" aria-hidden="true" />
        <span>{t('adminExtra.variantsTitle')}</span>
        <span className="tabular-nums">({variants.length})</span>
        <span aria-hidden="true">·</span>
        <Link
          to={`/admin/products/${product.id}/edit`}
          className="min-w-0 max-w-[320px] truncate font-sans normal-case text-ink-muted hover:text-lime-700"
        >
          {t('adminExtra.parentTitle')}: {getLocalized(product.name, lang)}
        </Link>
      </div>
      <ul className="space-y-1.5">
        {variants.map((variant) => {
          const title = getLocalized(variant.label, lang) || variant.sku || variant.id;
          const images = variant.images?.length ? variant.images : product.images;
          const variantPrice = product.price + (variant.priceDelta ?? 0);
          const inactive = variant.isActive === false;
          return (
            <li
              key={variant.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-border-subtle bg-surface px-3 py-2 text-small"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <ProductThumb
                  src={images[0] ?? ''}
                  alt={title}
                  onClick={() => onPreviewImages(images, title)}
                />
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 break-words font-medium text-ink">
                    <span className="truncate">{title}</span>
                    {inactive && (
                      <Badge variant="secondary" className="text-micro">
                        {t('adminExtra.variantInactiveBadge')}
                      </Badge>
                    )}
                  </p>
                  <p className="flex flex-wrap items-center gap-x-2 break-all font-mono text-caption text-ink-muted">
                    <span>{variant.internalCode ?? '—'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{variant.sku ?? '—'}</span>
                    {variant.barcode && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{variant.barcode}</span>
                      </>
                    )}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-caption text-ink-muted">
                <span className="font-sans font-semibold text-ink tabular-nums">
                  {formatAmd(variantPrice)}
                </span>
                {canSeeCost && typeof variant.cost === 'number' && (
                  <span className="tabular-nums">
                    {t('admin.products.pricing.cost')}: {formatAmd(variant.cost)}
                  </span>
                )}
                {typeof variant.stock === 'number' && (
                  <StockBadge stock={variant.stock} threshold={product.lowStockThreshold} />
                )}
                <StatusPill tone={inactive ? 'warning' : 'success'} dot>
                  {inactive ? t('admin.common.inactive') : t('admin.common.active')}
                </StatusPill>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="[@media(pointer:coarse)]:size-11"
                  aria-label={t('admin.common.edit')}
                  title={t('admin.common.edit')}
                  onClick={() => onEditVariant(product.id, variant.id)}
                >
                  <Pencil className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
