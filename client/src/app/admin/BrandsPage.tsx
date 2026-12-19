import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import type { ColumnDef } from '@tanstack/react-table';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Archive, ArchiveRestore, Eye, EyeOff, MoreHorizontal, Pencil, Plus, Power, Search, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPage } from '../../components/admin/AdminPage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { DataTable } from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { LumexImage } from '../../components/common/LumexImage';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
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
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { Input } from '../../components/ui/input';
import {
  useAdminBrandLifecycle,
  useAdminBrands,
  useAdminCreateBrand,
  useAdminPurgeBrand,
  useAdminProducts,
  useAdminRestoreBrand,
  useAdminUpdateBrand,
} from '../../features/admin';
import { mapCatalogConflict, type CatalogConflict } from '../../lib/catalogConflicts';
import { slugify } from '../../lib/utils';
import { brandFormSchema, type BrandFormValues } from '../../lib/validation';
import { ApiError, type Brand, type CatalogLifecycleAction } from '../../services/types';

export function BrandsPage() {
  const { t } = useTranslation();
  // Admin directory read (BUG-001): shows unpublished/inactive brands by default and
  // the archived set when toggled, so the row that owns a taken slug is always visible.
  const [showArchived, setShowArchived] = useState(false);
  const brandsQuery = useAdminBrands(showArchived);
  const allProductsQuery = useAdminProducts({ page: 1, pageSize: 1000 });
  const countsReady = allProductsQuery.isSuccess && allProductsQuery.data.totalPages <= 1;

  const createMutation = useAdminCreateBrand();
  const updateMutation = useAdminUpdateBrand();
  const lifecycleMutation = useAdminBrandLifecycle();
  const restoreMutation = useAdminRestoreBrand();
  const purgeMutation = useAdminPurgeBrand();

  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Brand | null>(null);
  const [purgeTarget, setPurgeTarget] = useState<Brand | null>(null);
  const [slugManual, setSlugManual] = useState(false);
  // A create/update refused for a taken identifier; when the owner is archived we
  // surface a one-click restore instead of leaving the operator stuck.
  const [conflict, setConflict] = useState<CatalogConflict | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const form = useForm<BrandFormValues>({
    resolver: zodResolver(brandFormSchema),
    defaultValues: {
      name: '',
      slug: '',
      logo: '',
    },
  });

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = form;

  const brandName = watch('name');
  const logoVal = watch('logo');

  useEffect(() => {
    if (!slugManual && !editing) {
      setValue('slug', brandName.trim() ? slugify(brandName) : '', {
        shouldValidate: false,
      });
    }
  }, [brandName, slugManual, editing, setValue]);

  const productCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of allProductsQuery.data?.items ?? []) {
      map.set(p.brandId, (map.get(p.brandId) ?? 0) + 1);
    }
    return map;
  }, [allProductsQuery.data]);

  const filteredBrands = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = brandsQuery.data ?? [];
    if (!q) return list;
    return list.filter(
      (b) =>
        b.name.toLowerCase().includes(q) || b.slug.toLowerCase().includes(q),
    );
  }, [brandsQuery.data, search]);

  const openCreate = () => {
    setEditing(null);
    setSlugManual(false);
    setConflict(null);
    reset({ name: '', slug: '', logo: '' });
    setModalOpen(true);
  };

  const openEdit = (brand: Brand) => {
    setEditing(brand);
    setSlugManual(true);
    setConflict(null);
    reset({ name: brand.name, slug: brand.slug, logo: brand.logo ?? '' });
    setModalOpen(true);
  };

  const handleLogoFile = (file: File | undefined) => {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      setValue('logo', String(reader.result), { shouldValidate: true });
    };
    reader.readAsDataURL(file);
  };

  const onSubmit = async (values: BrandFormValues) => {
    setConflict(null);
    try {
      const payload = {
        name: values.name,
        slug: values.slug,
        logo: values.logo || undefined,
      };
      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, payload });
        toast.success(t('admin.brands.updatedToast'));
      } else {
        await createMutation.mutateAsync(payload);
        toast.success(t('admin.brands.createdToast'));
      }
      setModalOpen(false);
    } catch (err) {
      // Map the backend conflict contract to the offending field and keep every typed
      // value on screen (the modal stays open, the form is not reset).
      const mapped = mapCatalogConflict(err);
      if (mapped?.field) {
        setConflict(mapped);
        setError(mapped.field as 'name' | 'slug', { message: mapped.messageKey });
        return;
      }
      toast.error(err instanceof ApiError ? err.message : t('common.error'));
    }
  };

  const handleRestoreConflict = async () => {
    if (!conflict?.conflictId) return;
    try {
      await restoreMutation.mutateAsync(conflict.conflictId);
      toast.success(t('admin.brands.restoredToast'));
      setConflict(null);
      setShowArchived(false);
      setModalOpen(false);
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleRestoreRow = async (brand: Brand) => {
    try {
      await restoreMutation.mutateAsync(brand.id);
      toast.success(t('admin.brands.restoredToast'));
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleLifecycle = async (brand: Brand, action: CatalogLifecycleAction) => {
    try {
      await lifecycleMutation.mutateAsync({
        id: brand.id,
        action,
        expectedVersion: brand.version,
      });
      toast.success(t('admin.lifecycle.actionDone'));
    } catch (err) {
      toast.error(
        err instanceof ApiError && err.code === 'BRAND_ARCHIVED'
          ? t('admin.brands.statusArchived')
          : t('common.error'),
      );
    }
  };

  const handleConfirmPurge = async () => {
    if (!purgeTarget) return;
    try {
      await purgeMutation.mutateAsync(purgeTarget.id);
      toast.success(t('admin.lifecycle.purgedToast'));
      setPurgeTarget(null);
    } catch (err) {
      toast.error(
        err instanceof ApiError && err.code === 'BRAND_PURGE_BLOCKED'
          ? t('admin.lifecycle.purgeBlocked')
          : t('common.error'),
      );
    }
  };

  const columns = useMemo<ColumnDef<Brand, unknown>[]>(
    () => [
      {
        id: 'brand',
        header: t('admin.brands.name'),
        cell: ({ row }) => {
          const b = row.original;
          return (
            <div className="flex items-center gap-3">
              <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-control border border-border-subtle bg-surface p-1 font-sans text-small font-bold text-lime-700">
                {b.logo ? (
                  <LumexImage
                    src={b.logo}
                    alt={b.name}
                    width={96}
                    height={96}
                    fit="contain"
                    sizes="48px"
                    className="size-full"
                  />
                ) : (
                  b.name.slice(0, 2).toUpperCase()
                )}
              </div>
              <span className="min-w-0 break-words font-medium text-ink">{b.name}</span>
            </div>
          );
        },
      },
      {
        id: 'slug',
        header: t('admin.brands.slug'),
        cell: ({ row }) => (
          <span className="font-mono text-caption text-ink-muted">
            /{row.original.slug}
          </span>
        ),
      },
      {
        id: 'status',
        header: t('admin.brands.status'),
        cell: ({ row }) => {
          const b = row.original;
          if (b.isTrashed) {
            return <Badge variant="secondary" className="bg-surface-muted font-sans text-ink-muted">{t('admin.brands.statusArchived')}</Badge>;
          }
          if (b.isPublished === false) {
            return <Badge variant="secondary" className="bg-status-warning/10 font-sans text-status-warning">{t('admin.brands.statusUnpublished')}</Badge>;
          }
          if (b.isActive === false) {
            return <Badge variant="secondary" className="bg-surface-muted font-sans text-ink-muted">{t('admin.brands.statusInactive')}</Badge>;
          }
          return <Badge variant="secondary" className="bg-status-success/10 font-sans text-status-success">{t('admin.brands.statusActive')}</Badge>;
        },
      },
      {
        id: 'count',
        header: t('admin.products.title'),
        meta: { align: 'center' },
        cell: ({ row }) => (
          <Badge variant="secondary" className="bg-surface-muted font-sans text-ink-muted tabular-nums">
            {countsReady ? t('admin.brands.productsCount', { count: productCounts.get(row.original.id) ?? 0 }) : t('customerSpace.dataUnavailable')}
          </Badge>
        ),
      },
      {
        id: 'actions',
        header: t('admin.common.actions'),
        meta: { align: 'right' },
        cell: ({ row }) => {
          const b = row.original;
          const busy = lifecycleMutation.isPending || restoreMutation.isPending;
          if (b.isTrashed) {
            return (
              <div className="flex items-center justify-end gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => void handleRestoreRow(b)}
                  disabled={busy}
                  aria-label={t('admin.brands.restore')}
                  className="[@media(pointer:coarse)]:size-11"
                >
                  <ArchiveRestore className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setPurgeTarget(b)}
                  disabled={purgeMutation.isPending}
                  aria-label={t('admin.lifecycle.permanentDelete')}
                  className="[@media(pointer:coarse)]:size-11 text-ink-muted hover:bg-status-danger/10 hover:text-status-danger"
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            );
          }
          return (
            <div className="flex items-center justify-end gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="[@media(pointer:coarse)]:size-11"
                onClick={() => openEdit(b)}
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
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuItem
                    disabled={busy}
                    onClick={() => void handleLifecycle(b, b.isPublished === false ? 'publish' : 'unpublish')}
                  >
                    {b.isPublished === false ? (
                      <Eye className="mr-2 size-4" />
                    ) : (
                      <EyeOff className="mr-2 size-4" />
                    )}
                    <span>
                      {t(b.isPublished === false ? 'admin.lifecycle.publish' : 'admin.lifecycle.unpublish')}
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={busy}
                    onClick={() => void handleLifecycle(b, b.isActive === false ? 'activate' : 'deactivate')}
                  >
                    <Power className="mr-2 size-4" />
                    <span>
                      {t(b.isActive === false ? 'admin.lifecycle.activate' : 'admin.lifecycle.deactivate')}
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled={busy} onClick={() => void handleLifecycle(b, 'archive')}>
                    <Archive className="mr-2 size-4" />
                    <span>{t('admin.lifecycle.archive')}</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    variant="destructive"
                    disabled={purgeMutation.isPending}
                    onClick={() => setPurgeTarget(b)}
                  >
                    <Trash2 className="mr-2 size-4" />
                    <span>{t('admin.lifecycle.permanentDelete')}</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      },
    ],
    [t, productCounts, countsReady, restoreMutation.isPending, lifecycleMutation.isPending, purgeMutation.isPending],
  );

  if (brandsQuery.isError) {
    return <ErrorState onRetry={() => void brandsQuery.refetch()} />;
  }

  const purgeProductsCount = purgeTarget
    ? (productCounts.get(purgeTarget.id) ?? 0)
    : 0;
  const saving = isSubmitting || createMutation.isPending || updateMutation.isPending;

  return (
    <AdminPage
      title={t('admin.brands.title')}
      subtitle={t('admin.brands.subtitle')}
      actions={
        <Button size="sm" onClick={openCreate}>
          <Plus className="size-4" />
          <span>{t('admin.brands.add')}</span>
        </Button>
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative max-w-sm flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('admin.brands.searchPlaceholder')}
            aria-label={t('admin.brands.searchPlaceholder')}
            className="h-11 sm:h-10 bg-surface pl-9"
          />
        </div>
        {/* BUG-001: an archived brand still owns its slug, so the directory needs a
            way to reach it and restore it rather than only ever seeing live rows. */}
        <Button
          type="button"
          variant={showArchived ? 'secondary' : 'ghost'}
          size="sm"
          className="h-11 shrink-0 sm:h-10"
          aria-pressed={showArchived}
          onClick={() => setShowArchived((v) => !v)}
        >
          <ArchiveRestore className="size-4" />
          <span>{t(showArchived ? 'admin.brands.showingArchived' : 'admin.brands.showArchived')}</span>
        </Button>
      </div>

      <DataTable
        data={filteredBrands}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={brandsQuery.isLoading}
        isFetching={brandsQuery.isFetching}
        emptyState={
          <EmptyStateAdmin
            title={t('admin.common.noResults')}
            description={t('admin.common.noResultsDesc')}
            action={
              <Button size="sm" onClick={openCreate}>
                <Plus className="size-4" />
                <span>{t('admin.brands.add')}</span>
              </Button>
            }
          />
        }
      />

      <Dialog open={modalOpen} onOpenChange={(open) => { if (!saving) setModalOpen(open); }}>
        <DialogContent width="lg" showCloseButton={!saving} className="lumex-admin-surface">
          <DialogHeader>
            <DialogTitle>
              {editing ? t('admin.brands.editTitle') : t('admin.brands.newTitle')}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit(onSubmit)} className="flex min-h-0 flex-1 flex-col">
            <DialogBody className="pt-0">
            <FieldWrapper
              htmlFor="brand-name"
              label={t('admin.brands.name')}
              error={errors.name?.message ? t(errors.name.message) : undefined}
              required
            >
              <Input id="brand-name" {...register('name')} />
            </FieldWrapper>

            <FieldWrapper
              htmlFor="brand-slug"
              label={t('admin.brands.slug')}
              error={errors.slug?.message ? t(errors.slug.message) : undefined}
              required
            >
              <Input
                id="brand-slug"
                {...register('slug', { onChange: () => setSlugManual(true) })}
                className="font-mono"
              />
            </FieldWrapper>

            {conflict?.archived && conflict.conflictId && (
              <div className="-mt-2 mb-4 flex flex-wrap items-center gap-2 rounded-control border border-status-warning/40 bg-status-warning/10 p-3 text-caption text-ink">
                <span>
                  {t('admin.brands.archivedConflict', { name: conflict.conflictName ?? '' })}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  loading={restoreMutation.isPending}
                  onClick={() => void handleRestoreConflict()}
                >
                  <ArchiveRestore className="size-4" />
                  <span>{t('admin.brands.restoreArchived')}</span>
                </Button>
              </div>
            )}

            <FieldWrapper
              htmlFor="brand-logo"
              label={t('admin.brands.logo')}
              error={errors.logo?.message ? t(errors.logo.message) : undefined}
            >
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <Input
                    id="brand-logo"
                    className="min-w-0 flex-1 basis-48"
                    placeholder="https://..."
                    {...register('logo')}
                  />
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      handleLogoFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => logoInputRef.current?.click()}
                    className="h-11 shrink-0"
                  >
                    <Upload className="size-4" />
                    <span>{t('admin.brands.uploadLogo')}</span>
                  </Button>
                </div>
                {logoVal && (
                  <div className="flex size-16 items-center justify-center overflow-hidden rounded-control border border-border-subtle bg-surface p-2">
                    <LumexImage
                      src={logoVal}
                      alt={brandName || t('admin.brands.logo')}
                      width={128}
                      height={128}
                      fit="contain"
                      sizes="64px"
                      className="size-full"
                    />
                  </div>
                )}
              </div>
            </FieldWrapper>
            </DialogBody>

            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setModalOpen(false)}
                disabled={saving}
              >
                {t('admin.common.cancel')}
              </Button>
              <Button type="submit" loading={saving} disabled={saving}>
                <span>{t('admin.common.save')}</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(purgeTarget)}
        onOpenChange={(open) => {
          if (!open) setPurgeTarget(null);
        }}
        title={t('admin.lifecycle.permanentDeleteTitle')}
        description={
          purgeTarget
            ? t('admin.lifecycle.permanentDeleteDesc', { name: purgeTarget.name })
            : undefined
        }
        variant="destructive"
        confirmLabel={t('admin.lifecycle.permanentDelete')}
        loading={purgeMutation.isPending}
        onConfirm={() => void handleConfirmPurge()}
      >
        {purgeTarget && purgeProductsCount > 0 && (
          <div className="space-y-2 rounded-control border border-status-danger/30 bg-status-danger/10 p-3 text-caption text-status-danger">
            <p className="font-medium">{t('admin.lifecycle.purgeBlocked')}</p>
            <Link
              to={`/admin/products?brandId=${purgeTarget.id}`}
              onClick={() => setPurgeTarget(null)}
              className="inline-block font-semibold underline"
            >
              {t('admin.brands.viewProducts')} ({purgeProductsCount})
            </Link>
          </div>
        )}
      </ConfirmDialog>
    </AdminPage>
  );
}
