import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import type { ColumnDef } from '@tanstack/react-table';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Pencil, Plus, Search, Trash2, Upload } from 'lucide-react';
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
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import {
  useAdminCreateBrand,
  useAdminDeleteBrand,
  useAdminProducts,
  useAdminUpdateBrand,
} from '../../features/admin';
import { useBrands } from '../../hooks/useBrands';
import { slugify } from '../../lib/utils';
import { brandFormSchema, type BrandFormValues } from '../../lib/validation';
import { ApiError, type Brand } from '../../services/types';

export function BrandsPage() {
  const { t } = useTranslation();
  const brandsQuery = useBrands();
  const allProductsQuery = useAdminProducts({ page: 1, pageSize: 1000 });
  const countsReady = allProductsQuery.isSuccess && allProductsQuery.data.totalPages <= 1;

  const createMutation = useAdminCreateBrand();
  const updateMutation = useAdminUpdateBrand();
  const deleteMutation = useAdminDeleteBrand();

  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Brand | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Brand | null>(null);
  const [slugManual, setSlugManual] = useState(false);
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
    reset({ name: '', slug: '', logo: '' });
    setModalOpen(true);
  };

  const openEdit = (brand: Brand) => {
    setEditing(brand);
    setSlugManual(true);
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
      if (err instanceof ApiError && err.code === 'SLUG_TAKEN') {
        setError('slug', { message: 'admin.products.errors.slugTaken' });
        return;
      }
      toast.error(t('common.error'));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      toast.success(t('admin.brands.deletedToast'));
      setDeleteTarget(null);
    } catch (err) {
      toast.error(
        err instanceof ApiError && err.code === 'BRAND_IN_USE'
          ? t('admin.brands.cannotDelete')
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
              <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-control border border-border-subtle bg-surface p-1 font-sans text-small font-bold text-emerald-700">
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
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setDeleteTarget(b)}
                aria-label={t('admin.common.delete')}
                className="[@media(pointer:coarse)]:size-11 text-ink-muted hover:bg-status-danger/10 hover:text-status-danger"
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          );
        },
      },
    ],
    [t, productCounts, countsReady],
  );

  if (brandsQuery.isError) {
    return <ErrorState onRetry={() => void brandsQuery.refetch()} />;
  }

  const deleteProductsCount = deleteTarget
    ? (productCounts.get(deleteTarget.id) ?? 0)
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
      <div className="relative max-w-sm">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('admin.brands.searchPlaceholder')}
          aria-label={t('admin.brands.searchPlaceholder')}
          className="h-11 sm:h-10 bg-surface pl-9"
        />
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
        <DialogContent className="lumex-admin-surface max-h-[90dvh] overflow-y-auto sm:max-w-lg" showCloseButton={!saving}>
          <DialogHeader>
            <DialogTitle>
              {editing ? t('admin.brands.editTitle') : t('admin.brands.newTitle')}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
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
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={t('admin.brands.deleteTitle')}
        description={
          deleteTarget ? (
            <div className="space-y-2">
              <p>
                {t('admin.brands.deleteDesc', { name: deleteTarget.name })}
              </p>
              {deleteProductsCount > 0 && (
                <div className="space-y-2 rounded-control border border-status-danger/30 bg-status-danger/10 p-3 text-caption text-status-danger">
                  <p className="font-medium">{t('admin.brands.cannotDelete')}</p>
                  <Link
                    to={`/admin/products?brandId=${deleteTarget.id}`}
                    onClick={() => setDeleteTarget(null)}
                    className="inline-block font-semibold underline"
                  >
                    {t('admin.brands.viewProducts')} ({deleteProductsCount})
                  </Link>
                </div>
              )}
            </div>
          ) : null
        }
        variant="destructive"
        confirmLabel={t('admin.common.delete')}
        loading={deleteMutation.isPending}
        onConfirm={() => void handleConfirmDelete()}
      />
    </AdminPage>
  );
}
