import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import type { ColumnDef } from '@tanstack/react-table';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Loader2, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { DataTable } from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { ErrorState } from '../../components/common/ErrorState';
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
import { Label } from '../../components/ui/label';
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
              <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-lumex-mist bg-lumex-sand font-heading text-small font-bold text-lumex-stone">
                {b.logo ? (
                  <img
                    src={b.logo}
                    alt={b.name}
                    className="size-full object-contain p-1"
                  />
                ) : (
                  b.name.slice(0, 2).toUpperCase()
                )}
              </div>
              <span className="font-medium text-lumex-graphite">{b.name}</span>
            </div>
          );
        },
      },
      {
        id: 'slug',
        header: t('admin.brands.slug'),
        cell: ({ row }) => (
          <span className="font-mono text-caption text-lumex-stone">
            /{row.original.slug}
          </span>
        ),
      },
      {
        id: 'count',
        header: t('admin.products.title'),
        meta: { align: 'center' },
        cell: ({ row }) => (
          <Badge variant="secondary" className="font-mono">
            {t('admin.brands.productsCount', {
              count: productCounts.get(row.original.id) ?? 0,
            })}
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
                className="text-lumex-error hover:bg-lumex-error/10"
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          );
        },
      },
    ],
    [t, productCounts],
  );

  if (brandsQuery.isError) {
    return <ErrorState onRetry={() => void brandsQuery.refetch()} />;
  }

  const deleteProductsCount = deleteTarget
    ? (productCounts.get(deleteTarget.id) ?? 0)
    : 0;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={t('admin.brands.title')}
        subtitle={t('admin.brands.subtitle')}
        actions={
          <Button size="sm" onClick={openCreate}>
            <Plus className="size-4" />
            <span>{t('admin.brands.add')}</span>
          </Button>
        }
      />

      <div className="relative max-w-sm">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-lumex-stone" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('admin.brands.searchPlaceholder')}
          className="bg-white pl-9"
        />
      </div>

      <DataTable
        data={filteredBrands}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={brandsQuery.isLoading}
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

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editing ? t('admin.brands.editTitle') : t('admin.brands.newTitle')}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="brand-name">
                {t('admin.brands.name')}
                <span className="ml-0.5 text-lumex-error">*</span>
              </Label>
              <Input id="brand-name" {...register('name')} />
              {errors.name?.message && (
                <p className="text-caption text-lumex-error">
                  {t(errors.name.message)}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="brand-slug">
                {t('admin.brands.slug')}
                <span className="ml-0.5 text-lumex-error">*</span>
              </Label>
              <Input
                id="brand-slug"
                {...register('slug', { onChange: () => setSlugManual(true) })}
                className="font-mono"
              />
              {errors.slug?.message && (
                <p className="text-caption text-lumex-error">
                  {t(errors.slug.message)}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="brand-logo">{t('admin.brands.logo')}</Label>
              <div className="flex gap-2">
                <Input
                  id="brand-logo"
                  placeholder="https://..."
                  {...register('logo')}
                />
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    handleLogoFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => logoInputRef.current?.click()}
                  className="shrink-0"
                >
                  <Upload className="size-4" />
                  <span>{t('admin.brands.uploadLogo')}</span>
                </Button>
              </div>
              {logoVal && (
                <div className="flex size-16 items-center justify-center overflow-hidden rounded-md border border-lumex-mist bg-lumex-sand p-1.5">
                  <img
                    src={logoVal}
                    alt="Brand logo preview"
                    className="size-full object-contain"
                  />
                </div>
              )}
              {errors.logo?.message && (
                <p className="text-caption text-lumex-error">
                  {t(errors.logo.message)}
                </p>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalOpen(false)}
              >
                {t('admin.common.cancel')}
              </Button>
              <Button
                type="submit"
                disabled={
                  isSubmitting ||
                  createMutation.isPending ||
                  updateMutation.isPending
                }
              >
                {(isSubmitting ||
                  createMutation.isPending ||
                  updateMutation.isPending) && (
                  <Loader2 className="mr-1.5 size-4 animate-spin" />
                )}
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
                <div className="space-y-2 rounded-md border border-lumex-error/30 bg-lumex-error/10 p-3 text-caption text-lumex-error">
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
    </div>
  );
}
