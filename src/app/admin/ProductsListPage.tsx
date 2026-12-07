import { useEffect, useMemo, useRef, useState } from 'react';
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
  Columns3,
  Copy,
  Download,
  FolderTree,
  MoreHorizontal,
  Pencil,
  Percent,
  Plus,
  Power,
  Rows3,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { AdminFilters } from '../../components/admin/AdminFilters';
import { SavedViews } from '../../components/admin/SavedViews';
import { AdminPage } from '../../components/admin/AdminPage';
import { AdminTable } from '../../components/admin/AdminTable';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import type { DataTableSortState } from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { ErrorState } from '../../components/common/ErrorState';
import { LumexImage } from '../../components/common/LumexImage';
import { StatusPill, getDeliveryModeTone } from '../../components/admin/StatusPill';
import { StockBadge } from '../../components/common/StockBadge';
import { SparkSpinner } from '../../components/common/SparkSpinner';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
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
  useAdminAdjustStock,
  useAdminBulkDeleteProducts,
  useAdminBulkToggleProducts,
  useAdminBulkUpdateMarkup,
  useAdminBulkUpdateProducts,
  useAdminDeleteProduct,
  useAdminDuplicateProduct,
  useAdminImportProductsCsv,
  useAdminOrderProductIds,
  useAdminProducts,
  useAdminRestoreProducts,
  useAdminToggleProduct,
  useAdminValidateProductsCsv,
  useStoreSettings,
} from '../../features/admin';
import { useBrands } from '../../hooks/useBrands';
import { useCategories } from '../../hooks/useCategories';
import { evaluatePriceWarning, resolveFinanceSettings } from '../../lib/finance';
import { canViewCostPrice } from '../../lib/permissions';
import { computeSellingPrice, roundTo10 } from '../../lib/pricing';
import { cn, formatAmd, getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import type {
  AdminProduct,
  AdminProductSort,
  CsvImportValidationResult,
  Locale,
  ProductAvailabilityType,
} from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';

const PRESETS_STORAGE_KEY = 'lumex_admin_product_filter_presets_v1';

type FilterPreset = {
  id: string;
  name: string;
  search: string;
  categoryId: string;
  brandId: string;
  status: string;
  stock: string;
};

function parseSortState(sortParam: string | null): DataTableSortState | null {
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
  if (next.key === 'name') return next.dir === 'asc' ? 'name' : 'name_desc';
  if (next.key === 'price') return next.dir === 'asc' ? 'price_asc' : 'price_desc';
  if (next.key === 'stock') return next.dir === 'asc' ? 'stock_asc' : 'stock_desc';
  if (next.key === 'internalCode') {
    return next.dir === 'asc' ? 'internalCode_asc' : 'internalCode_desc';
  }
  return next.dir === 'asc' ? 'createdAt_asc' : 'createdAt_desc';
}

export function ProductsListPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const lang = useUiStore((s) => s.lang) as Locale;
  const role = useAuthStore((s) => s.role);
  const canSeeCost = canViewCostPrice(role);

  const qParam = searchParams.get('q') ?? '';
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
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkMarkupOpen, setBulkMarkupOpen] = useState(false);
  const [bulkMarkupInput, setBulkMarkupInput] = useState('50');
  const [bulkMarkupError, setBulkMarkupError] = useState<string | null>(null);
  const [editingCell, setEditingCell] = useState<{
    id: string;
    field: 'price' | 'stock';
    value: string;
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
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvValidationResult, setCsvValidationResult] =
    useState<CsvImportValidationResult | null>(null);
  const [validatingCsv, setValidatingCsv] = useState(false);
  const [presetNameInput, setPresetNameInput] = useState('');
  const [savePresetOpen, setSavePresetOpen] = useState(false);
  const [presets, setPresets] = useState<FilterPreset[]>(() => {
    try {
      const raw = localStorage.getItem(PRESETS_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as FilterPreset[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
    } catch {}
  }, [presets]);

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
    stock: stockParam === 'all' ? undefined : stockParam,
    sort: sortParam,
    page,
    pageSize,
  });

  const toggleMutation = useAdminToggleProduct();
  const deleteMutation = useAdminDeleteProduct();
  const restoreMutation = useAdminRestoreProducts();
  const duplicateMutation = useAdminDuplicateProduct();
  const bulkToggleMutation = useAdminBulkToggleProducts();
  const bulkDeleteMutation = useAdminBulkDeleteProducts();
  const bulkMarkupMutation = useAdminBulkUpdateMarkup();
  const bulkUpdateMutation = useAdminBulkUpdateProducts();
  const adjustStockMutation = useAdminAdjustStock();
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
    const defaultMarkup = settingsQuery.data?.defaultMarkupPercent ?? 50;
    return csvValidationResult.validRows
      .map((row) => {
        const markup = row.markupPercent ?? defaultMarkup;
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

  const products = productsQuery.data?.items ?? [];

  const handleToggle = async (product: AdminProduct) => {
    try {
      await toggleMutation.mutateAsync(product.id);
      toast.success(t('admin.products.toggleToast'));
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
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
            });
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
        await toggleMutation.mutateAsync(deleteTarget.id);
      }
      toast.success(t('admin.products.delete.deactivatedToast'));
      setDeleteTarget(null);
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleBulkToggle = async (active: boolean) => {
    if (selectedIds.length === 0) return;
    try {
      await bulkToggleMutation.mutateAsync({ ids: selectedIds, active });
      toast.success(
        active
          ? t('admin.products.bulk.activateToast')
          : t('admin.products.bulk.deactivateToast'),
      );
      setRowSelection({});
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    const itemsSnapshot = products.filter((p) => rowSelection[p.id]);
    try {
      await bulkDeleteMutation.mutateAsync(selectedIds);
      toast.success(t('admin.products.bulk.deleteToast'), {
        duration: 5000,
        action: {
          label: t('admin.perfection.undo'),
          onClick: () => {
            void restoreMutation.mutateAsync(itemsSnapshot).then(() => {
              toast.success(t('admin.perfection.restoredToast'));
            });
          },
        },
      });
      setBulkDeleteOpen(false);
      setRowSelection({});
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleBulkMarkupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    const numeric = Number(bulkMarkupInput);
    if (!Number.isFinite(numeric) || numeric < 0 || numeric > 500) {
      setBulkMarkupError(t('admin.products.pricing.invalidMarkup'));
      return;
    }
    setBulkMarkupError(null);
    try {
      const updated = await bulkMarkupMutation.mutateAsync({
        ids: selectedIds,
        markupPercent: numeric,
      });
      toast.success(
        t('admin.products.bulk.markupUpdated', { count: updated.length }),
      );
      setBulkMarkupOpen(false);
      setRowSelection({});
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleDuplicate = async (productId: string) => {
    try {
      await duplicateMutation.mutateAsync(productId);
      toast.success(t('adminExtra.duplicateSuccess'));
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleBulkDuplicate = async () => {
    if (selectedIds.length === 0) return;
    try {
      for (const pid of selectedIds) {
        await duplicateMutation.mutateAsync(pid);
      }
      toast.success(t('adminExtra.duplicateSuccess'));
      setRowSelection({});
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleSaveInlineEdit = async (product: AdminProduct) => {
    if (!editingCell || editingCell.id !== product.id) return;
    const num = Number(editingCell.value);
    if (!Number.isFinite(num)) {
      setEditingCell(null);
      return;
    }
    try {
      if (editingCell.field === 'price') {
        if (num <= 0) return;
        await bulkUpdateMutation.mutateAsync({
          ids: [product.id],
          patch: { price: num },
        });
      } else {
        const nextStock = Math.max(0, Math.floor(num));
        const delta = nextStock - product.stock;
        if (delta !== 0) {
          await adjustStockMutation.mutateAsync({
            productId: product.id,
            delta,
            reason: 'correction',
            note: 'Inline edit',
          });
        }
      }
      toast.success(t('adminExtra.inlineSaved'));
      setEditingCell(null);
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleBulkCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0 || !bulkCategoryId) return;
    try {
      const updated = await bulkUpdateMutation.mutateAsync({
        ids: selectedIds,
        patch: { categoryId: bulkCategoryId },
      });
      toast.success(t('adminExtra.bulkUpdateSuccess', { count: updated.length }));
      setBulkCategoryOpen(false);
      setRowSelection({});
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleBulkBrandSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0 || !bulkBrandId) return;
    try {
      const updated = await bulkUpdateMutation.mutateAsync({
        ids: selectedIds,
        patch: { brandId: bulkBrandId },
      });
      toast.success(t('adminExtra.bulkUpdateSuccess', { count: updated.length }));
      setBulkBrandOpen(false);
      setRowSelection({});
    } catch {
      toast.error(t('common.error'));
    }
  };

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
      const updated = await bulkUpdateMutation.mutateAsync({
        ids: selectedIds,
        patch: {
          discount:
            bulkDiscountType === 'none'
              ? null
              : { type: bulkDiscountType, value: numeric, active: true },
        },
      });
      toast.success(t('adminExtra.bulkUpdateSuccess', { count: updated.length }));
      setBulkDiscountOpen(false);
      setRowSelection({});
    } catch {
      toast.error(t('common.error'));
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
    try {
      const updated = await bulkUpdateMutation.mutateAsync({
        ids: selectedIds,
        patch,
      });
      toast.success(t('adminExtra.bulkUpdateSuccess', { count: updated.length }));
      setBulkDeliveryOpen(false);
      setRowSelection({});
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleExportCsv = async () => {
    try {
      const firstPage = await api.adminGetProducts({
        q: qParam || undefined,
        categoryId: categoryId || undefined,
        brandId: brandId || undefined,
        status: statusParam,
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

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
        void handleRunCsvValidation(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRunCsvValidation = async (textToValidate: string) => {
    const lines = textToValidate
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      setCsvValidationResult({ validRows: [], errors: [], totalRows: 0 });
      return;
    }
    const headerLine = lines[0];
    const headers = headerLine.split(',').map((h) => h.trim().toLowerCase());
    const rawRows: Record<string, string>[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cells = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      const obj: Record<string, string> = {};
      for (let h = 0; h < headers.length; h++) {
        obj[headers[h]] = cells[h] ?? '';
      }
      rawRows.push(obj);
    }
    setValidatingCsv(true);
    try {
      const res = await validateCsvMutation.mutateAsync(rawRows);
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
      'sku,name_hy,name_ru,slug,cost,markupPercent,stock,categoryId,brandId,active,availabilityType,leadMin,leadMax,handlingDays,pickupReady',
      `LMX-DEMO-1,Գայլիկոնիչ 20V,Шуруповёрт 20V,lmx-demo-drill-20v,35000,45,12,${catId},${brId},true,in_stock,,,1,true`,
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
    try {
      const created = await importCsvMutation.mutateAsync(
        csvValidationResult.validRows,
      );
      toast.success(t('adminExtra.csvImportSuccess', { count: created.length }));
      setCsvImportOpen(false);
      setCsvText('');
      setCsvValidationResult(null);
    } catch {
      toast.error(t('common.error'));
    }
  };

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
        cell: ({ row }: CellContext<AdminProduct, unknown>) => {
          const code = row.original.internalCode;
          return (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void (async () => {
                  try {
                    await navigator.clipboard?.writeText(String(code));
                    toast.success(t('admin.products.codeCopied'));
                  } catch {
                    toast.error(t('common.error'));
                  }
                })();
              }}
              title={t('admin.products.fields.internalCode')}
              className="group inline-flex min-h-9 [@media(pointer:coarse)]:min-h-11 items-center gap-1 rounded-control px-2 py-1 font-mono text-small font-medium text-ink tabular-nums transition-colors hover:bg-surface-muted hover:text-emerald-800"
            >
              <span>{code}</span>
              <Copy className="size-3 text-ink-muted opacity-0 transition-opacity group-hover:opacity-100" />
            </button>
          );
        },
      },
      {
        id: 'name',
        header: t('admin.products.columns.product'),
        meta: { sortKey: 'name' },
        cell: ({ row }: CellContext<AdminProduct, unknown>) => {
          const p = row.original;
          return (
            <div className="flex min-w-[220px] items-center gap-3">
              <div className="size-12 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface p-1">
                <LumexImage
                  src={p.images[0] ?? ''}
                  alt={getLocalized(p.name, lang)}
                  fit="contain"
                  sizes="48px"
                  className="size-full"
                />
              </div>
              <div className="min-w-0">
                <Link
                  to={`/admin/products/${p.id}/edit`}
                  className="line-clamp-2 max-w-[240px] font-medium text-ink transition-colors hover:text-emerald-800"
                >
                  {getLocalized(p.name, lang)}
                </Link>
                <span className="font-mono text-caption text-ink-muted">
                  {p.sku}
                </span>
              </div>
            </div>
          );
        },
      },
      {
        id: 'category',
        header: t('admin.products.columns.category'),
        cell: ({ row }: CellContext<AdminProduct, unknown>) => (
          <span className="whitespace-nowrap text-ink-muted">
            {categoryMap.get(row.original.categoryId) ?? '—'}
          </span>
        ),
      },
      {
        id: 'brand',
        header: t('admin.products.columns.brand'),
        cell: ({ row }: CellContext<AdminProduct, unknown>) => (
          <span className="whitespace-nowrap text-ink">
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
                  onClick={() => setEditingCell(null)}
                >
                  <X className="size-4 text-ink-muted" />
                </Button>
              </div>
            );
          }
          const hasDiscount =
            typeof p.originalPrice === 'number' && p.originalPrice > p.price;
          return (
            <div className="flex items-center justify-end gap-1 text-right font-sans tabular-nums whitespace-nowrap">
              <div>
                <span className="font-semibold text-ink">
                  {formatAmd(p.price)}
                </span>
                {hasDiscount && (
                  <span className="block text-caption text-ink-muted line-through">
                    {formatAmd(p.originalPrice!)}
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
                  setEditingCell({
                    id: p.id,
                    field: 'price',
                    value: String(p.price),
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
        meta: { sortKey: 'stock', align: 'center' },
        cell: ({ row }: CellContext<AdminProduct, unknown>) => {
          const p = row.original;
          const isEditingThis =
            editingCell?.id === p.id && editingCell.field === 'stock';
          if (isEditingThis) {
            return (
              <div
                className="flex items-center justify-center gap-1"
                onClick={(e) => e.stopPropagation()}
              >
                <Input
                  type="number"
                  min={0}
                  aria-label={t('adminExtra.inlineStockLabel')}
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
                  className="h-8 w-20 text-center font-sans text-caption tabular-nums"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="[@media(pointer:coarse)]:size-11"
                  aria-label={t('adminExtra.inlineSave')}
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
                  onClick={() => setEditingCell(null)}
                >
                  <X className="size-4 text-ink-muted" />
                </Button>
              </div>
            );
          }
          return (
            <div className="flex flex-col items-center gap-1">
              <div className="flex items-center gap-1">
                <span className="font-sans text-caption font-semibold tabular-nums">
                  {p.stock}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="[@media(pointer:coarse)]:size-11"
                  aria-label={t('adminExtra.inlineStockLabel')}
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingCell({
                      id: p.id,
                      field: 'stock',
                      value: String(p.stock),
                    });
                  }}
                >
                  <Pencil className="size-4 text-ink-muted" />
                </Button>
              </div>
              <StockBadge stock={p.stock} threshold={p.lowStockThreshold} />
            </div>
          );
        },
      },
      {
        id: 'delivery',
        header: t('delivery.filters.group'),
        meta: { align: 'center' },
        cell: ({ row }: CellContext<AdminProduct, unknown>) => {
          const p = row.original;
          const availability =
            p.availabilityType ?? (p.stock > 0 ? 'in_stock' : 'on_order');
          const availabilityLabel =
            availability === 'in_stock'
              ? t('delivery.admin.availabilityInStock')
              : availability === 'on_order'
                ? t('delivery.admin.availabilityOnOrder')
                : availability === 'out_of_stock'
                  ? t('delivery.admin.availabilityOutOfStock')
                  : t('delivery.admin.availabilityDiscontinued');
          const tone = getDeliveryModeTone(
            availability,
            p.leadTimeDays?.max ?? (availability === 'in_stock' ? 1 : 5),
          );
          return (
            <div className="flex flex-col items-center gap-1">
              <StatusPill tone={tone}>{availabilityLabel}</StatusPill>
              {p.leadTimeDays && availability !== 'in_stock' && (
                <span className="font-sans text-caption text-ink-muted tabular-nums">
                  {p.leadTimeDays.min}–{p.leadTimeDays.max}{' '}
                  {t('delivery.admin.daysUnit')}
                </span>
              )}
              {p.pickupReady === false && (
                <span className="text-caption text-lumex-warning-text">
                  {t('delivery.product.pickupUnavailable')}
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
            <div className="flex items-center justify-center gap-2">
              <Switch
                checked={p.active}
                disabled={
                  toggleMutation.isPending && toggleMutation.variables === p.id
                }
                onCheckedChange={() => void handleToggle(p)}
                aria-label={t('admin.products.columns.status')}
              />
              <StatusPill tone={p.active ? 'success' : 'neutral'} dot>
                {p.active ? t('admin.common.active') : t('admin.common.inactive')}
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
                  <DropdownMenuItem onClick={() => void handleToggle(p)}>
                    <Power className="mr-2 size-4" />
                    <span>
                      {p.active
                        ? t('admin.products.bulk.deactivate')
                        : t('admin.products.bulk.activate')}
                    </span>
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
    [lang, t, categoryMap, brandMap, navigate, toggleMutation.isPending, toggleMutation.variables, editingCell, canSeeCost],
  );

  const activeFiltersCount = [
    qParam,
    categoryId,
    brandId,
    statusParam !== 'all' ? statusParam : '',
    stockParam !== 'all' ? stockParam : '',
  ].filter(Boolean).length;

  if (productsQuery.isError) {
    return <ErrorState onRetry={() => void productsQuery.refetch()} />;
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
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          <Button
            size="sm"
            nativeButton={false}
            render={<Link to="/admin/products/new" />}
          >
            <Plus className="size-4" />
            <span>{t('admin.products.add')}</span>
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <SavedViews
          scope="products"
          currentQuery={searchParams.toString()}
          onApply={applySavedView}
        />

        <AdminFilters
          activeCount={activeFiltersCount}
          onReset={resetFilters}
          search={
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t('admin.products.searchPlaceholder')}
                aria-label={t('admin.products.searchPlaceholder')}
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
                className="h-11 sm:h-10 w-full sm:w-auto rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20"
              >
                <option value="">{t('admin.products.filters.category')}</option>
                {(categoriesQuery.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.parentId ? `— ${getLocalized(c.name, lang)}` : getLocalized(c.name, lang)}
                  </option>
                ))}
              </select>

              <select
                value={brandId}
                onChange={(e) => updateParam('brandId', e.target.value)}
                aria-label={t('admin.products.filters.brand')}
                className="h-11 sm:h-10 w-full sm:w-auto rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20"
              >
                <option value="">{t('admin.products.filters.brand')}</option>
                {(brandsQuery.data ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>

              <select
                value={statusParam}
                onChange={(e) => updateParam('status', e.target.value)}
                aria-label={t('admin.products.filters.status')}
                className="h-11 sm:h-10 w-full sm:w-auto rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20"
              >
                <option value="all">
                  {t('admin.products.filters.status')}: {t('admin.common.all')}
                </option>
                <option value="active">{t('admin.common.active')}</option>
                <option value="inactive">{t('admin.common.inactive')}</option>
              </select>

              <select
                value={stockParam}
                onChange={(e) => updateParam('stock', e.target.value)}
                aria-label={t('admin.products.filters.stock')}
                className="h-11 sm:h-10 w-full sm:w-auto rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20"
              >
                <option value="all">{t('admin.products.filters.stockAll')}</option>
                <option value="low">{t('admin.products.filters.stockLow')}</option>
                <option value="out">{t('admin.products.filters.stockOut')}</option>
              </select>
            </>
          }
          actions={
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setSavePresetOpen(true)}
            >
              <span>{t('admin.perfection.savePreset')}</span>
            </Button>
          }
        />

        {presets.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-caption font-semibold text-ink-muted">
              {t('admin.perfection.savedPresets')}:
            </span>
            {presets.map((preset) => (
              <div
                key={preset.id}
                className="inline-flex min-h-8 [@media(pointer:coarse)]:min-h-11 items-center gap-1 rounded-full border border-border-subtle bg-surface px-3 py-1 text-caption text-ink shadow-1"
              >
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput(preset.search);
                    const next = new URLSearchParams();
                    if (preset.search) next.set('q', preset.search);
                    if (preset.categoryId) next.set('categoryId', preset.categoryId);
                    if (preset.brandId) next.set('brandId', preset.brandId);
                    if (preset.status && preset.status !== 'all')
                      next.set('status', preset.status);
                    if (preset.stock && preset.stock !== 'all')
                      next.set('stock', preset.stock);
                    setSearchParams(next);
                  }}
                  className="inline-flex min-h-11 items-center break-words font-medium hover:text-emerald-800"
                >
                  {preset.name}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPresets((prev) => prev.filter((p) => p.id !== preset.id))
                  }
                  className="flex size-8 [@media(pointer:coarse)]:size-11 items-center justify-center rounded-full text-ink-muted hover:text-status-danger"
                  aria-label={t('admin.common.deletePreset')}
                  title={t('admin.common.deletePreset')}
                >
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <AdminTable
          data={products}
          columns={columns}
          getRowId={(row) => row.id}
          isLoading={productsQuery.isLoading}
          rowSelection={rowSelection}
          onRowSelectionChange={setRowSelection}
          columnVisibility={columnVisibility}
          onColumnVisibilityChange={setColumnVisibility}
          sort={parseSortState(sortParam)}
          onSortChange={(next) => updateParam('sort', toApiSort(next), false)}
          density={density}
          virtualize={products.length > 25}
          maxHeightClassName="max-h-[680px]"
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
                    <div className="size-11 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface p-1">
                      <LumexImage
                        src={prod.images[0] ?? ''}
                        alt={getLocalized(prod.name, lang)}
                        fit="contain"
                        sizes="44px"
                        className="size-full"
                      />
                    </div>
                    <div className="min-w-0">
                      <Link
                        to={`/admin/products/${prod.id}/edit`}
                        className="font-medium text-ink hover:text-emerald-800"
                      >
                        <p className="break-words">{getLocalized(prod.name, lang)}</p>
                      </Link>
                      <div className="flex flex-wrap items-center gap-x-2 break-all font-mono text-caption text-ink-muted">
                        <span>#{prod.internalCode}</span>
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

        {selectedIds.length > 0 && (
          <div
            aria-live="polite"
            className="safe-bottom-bar sticky bottom-0 z-20 flex max-h-[45dvh] flex-wrap items-center justify-between gap-3 overflow-y-auto overscroll-contain rounded-card border border-emerald-200 bg-surface px-4 py-3 text-ink shadow-2 sm:bottom-3"
          >
            <span className="rounded-full bg-emerald-50 px-3 py-1 text-small font-semibold text-emerald-800">
              {t('admin.common.selected', { count: selectedIds.length })}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => void handleBulkDuplicate()}
                disabled={duplicateMutation.isPending}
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
              {canSeeCost && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setBulkMarkupError(null);
                    setBulkMarkupOpen(true);
                  }}
                  disabled={bulkMarkupMutation.isPending}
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
                disabled={bulkUpdateMutation.isPending}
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
                disabled={bulkToggleMutation.isPending}
              >
                {t('admin.products.bulk.activate')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => void handleBulkToggle(false)}
                disabled={bulkToggleMutation.isPending}
              >
                {t('admin.products.bulk.deactivate')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={() => setBulkDeleteOpen(true)}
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
          </div>
        )}

        <ConfirmDialog
          open={Boolean(deleteTarget)}
          onOpenChange={(open) => {
            if (!open) setDeleteTarget(null);
          }}
          title={t('admin.products.delete.title')}
          description={
            deleteTarget ? (
              <div className="space-y-2">
                <p>
                  {t('admin.products.delete.desc', {
                    name: getLocalized(deleteTarget.name, lang),
                  })}
                </p>
                {deleteTargetUsedInOrders && (
                  <p className="rounded-control border border-status-warning/30 bg-status-warning-soft p-3 text-caption font-medium text-ink">
                    {t('admin.products.delete.usedInOrdersWarning')}
                  </p>
                )}
              </div>
            ) : null
          }
          variant="destructive"
          confirmLabel={t('admin.common.delete')}
          loading={deleteMutation.isPending || toggleMutation.isPending}
          onConfirm={() => void handleConfirmDelete()}
          secondaryAction={
            deleteTargetUsedInOrders && deleteTarget?.active
              ? {
                  label: t('admin.products.delete.deactivateInstead'),
                  onClick: () => void handleDeactivateInstead(),
                }
              : undefined
          }
        />

        <ConfirmDialog
          open={bulkDeleteOpen}
          onOpenChange={setBulkDeleteOpen}
          title={t('admin.products.bulk.confirmDeleteTitle')}
          description={t('admin.products.bulk.confirmDeleteDesc')}
          variant="destructive"
          confirmLabel={t('admin.common.delete')}
          loading={bulkDeleteMutation.isPending}
          onConfirm={() => void handleBulkDelete()}
        />

        <Dialog open={bulkMarkupOpen} onOpenChange={setBulkMarkupOpen}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <form noValidate onSubmit={handleBulkMarkupSubmit} className="space-y-4">
              <DialogHeader>
                <DialogTitle>{t('admin.products.bulk.changeMarkup')}</DialogTitle>
              </DialogHeader>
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
              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setBulkMarkupOpen(false)}
                  disabled={bulkMarkupMutation.isPending}
                >
                  {t('admin.common.cancel')}
                </Button>
                <Button type="submit" disabled={bulkMarkupMutation.isPending}>
                  {bulkMarkupMutation.isPending && <SparkSpinner size={16} />}
                  <span>{t('admin.common.apply')}</span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={bulkCategoryOpen} onOpenChange={setBulkCategoryOpen}>
          <DialogContent>
            <form onSubmit={handleBulkCategorySubmit} className="space-y-4">
              <DialogHeader>
                <DialogTitle>{t('adminExtra.bulkChangeCategory')}</DialogTitle>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor="bulk-category-select">
                  {t('adminExtra.selectCategoryPrompt')}
                </Label>
                <select
                  id="bulk-category-select"
                  value={bulkCategoryId}
                  onChange={(e) => setBulkCategoryId(e.target.value)}
                  className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20"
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
              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setBulkCategoryOpen(false)}
                >
                  {t('admin.common.cancel')}
                </Button>
                <Button type="submit" disabled={bulkUpdateMutation.isPending}>
                  {bulkUpdateMutation.isPending && <SparkSpinner size={16} />}
                  <span>{t('admin.common.apply')}</span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={bulkBrandOpen} onOpenChange={setBulkBrandOpen}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <form onSubmit={handleBulkBrandSubmit} className="space-y-4">
              <DialogHeader>
                <DialogTitle>{t('adminExtra.bulkChangeBrand')}</DialogTitle>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor="bulk-brand-select">
                  {t('adminExtra.selectBrandPrompt')}
                </Label>
                <select
                  id="bulk-brand-select"
                  value={bulkBrandId}
                  onChange={(e) => setBulkBrandId(e.target.value)}
                  className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20"
                >
                  {(brandsQuery.data ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setBulkBrandOpen(false)}
                >
                  {t('admin.common.cancel')}
                </Button>
                <Button type="submit" disabled={bulkUpdateMutation.isPending}>
                  {bulkUpdateMutation.isPending && <SparkSpinner size={16} />}
                  <span>{t('admin.common.apply')}</span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={bulkDeliveryOpen} onOpenChange={setBulkDeliveryOpen}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <form onSubmit={handleBulkDeliverySubmit} className="space-y-4">
              <DialogHeader>
                <DialogTitle>{t('delivery.admin.bulkTitle')}</DialogTitle>
              </DialogHeader>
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
                  className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20"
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
              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setBulkDeliveryOpen(false)}
                  disabled={bulkUpdateMutation.isPending}
                >
                  {t('admin.common.cancel')}
                </Button>
                <Button
                  type="submit"
                  disabled={bulkUpdateMutation.isPending}
                  data-testid="admin-bulk-delivery-apply"
                >
                  {bulkUpdateMutation.isPending && <SparkSpinner size={16} />}
                  <span>{t('admin.common.apply')}</span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={bulkDiscountOpen} onOpenChange={setBulkDiscountOpen}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <form onSubmit={handleBulkDiscountSubmit} className="space-y-4">
              <DialogHeader>
                <DialogTitle>{t('adminExtra.bulkApplyDiscount')}</DialogTitle>
              </DialogHeader>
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
                    className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20"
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
              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setBulkDiscountOpen(false)}
                >
                  {t('admin.common.cancel')}
                </Button>
                <Button type="submit" disabled={bulkUpdateMutation.isPending}>
                  {bulkUpdateMutation.isPending && <SparkSpinner size={16} />}
                  <span>{t('admin.common.apply')}</span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={csvImportOpen} onOpenChange={setCsvImportOpen}>
          <DialogContent fullScreenMobile className="sm:max-w-xl">
            <DialogHeader>
              <DialogTitle>{t('adminExtra.csvImportTitle')}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <p className="text-caption text-ink-muted">
                {t('adminExtra.csvImportHint')}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control border border-border-subtle bg-surface px-3 py-2 text-small font-medium text-ink transition-colors hover:border-emerald-600">
                  <Upload className="size-4 text-emerald-700" />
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
                  void handleRunCsvValidation(e.target.value);
                }}
                placeholder={t('adminExtra.csvImportPlaceholder')}
                className="font-mono text-caption"
              />

              {validatingCsv && (
                <div className="flex items-center gap-2 text-small text-ink-muted">
                  <SparkSpinner size={16} />
                  <span>{t('admin.common.loading')}</span>
                </div>
              )}

              {csvValidationResult && (
                <div className="space-y-3 rounded-control border border-border-subtle bg-surface-muted p-4 text-small">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-medium">
                    <span className="text-emerald-800">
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
                    <div className="max-h-40 overflow-y-auto space-y-2 pt-1 font-mono text-caption">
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
                      <ul className="max-h-32 space-y-1 overflow-y-auto font-mono text-caption text-ink-muted">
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
            </div>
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

        <Dialog open={savePresetOpen} onOpenChange={setSavePresetOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{t('admin.perfection.savePresetTitle')}</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <Label htmlFor="preset-name">{t('admin.perfection.presetNameLabel')}</Label>
              <Input
                id="preset-name"
                value={presetNameInput}
                onChange={(e) => setPresetNameInput(e.target.value)}
                placeholder="e.g. Active Low Stock"
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setSavePresetOpen(false)}
              >
                {t('admin.common.cancel')}
              </Button>
              <Button
                type="button"
                disabled={!presetNameInput.trim()}
                onClick={() => {
                  const newPreset: FilterPreset = {
                    id: `preset-${Date.now()}`,
                    name: presetNameInput.trim(),
                    search: qParam,
                    categoryId,
                    brandId,
                    status: statusParam,
                    stock: stockParam,
                  };
                  setPresets((prev) => [...prev, newPreset]);
                  setPresetNameInput('');
                  setSavePresetOpen(false);
                  toast.success(t('admin.perfection.presetSaved'));
                }}
              >
                {t('admin.common.save')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </AdminPage>
  );
}
