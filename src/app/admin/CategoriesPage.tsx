import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  FolderTree,
  GripVertical,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { BilingualInput } from '../../components/admin/BilingualInput';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { SparkSpinner } from '../../components/common/SparkSpinner';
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
import { Skeleton } from '../../components/ui/skeleton';
import {
  useAdminCreateCategory,
  useAdminDeleteCategory,
  useAdminProducts,
  useAdminReorderCategories,
  useAdminUpdateCategory,
} from '../../features/admin';
import { useCategories } from '../../hooks/useCategories';
import { cn, getLocalized, slugify } from '../../lib/utils';
import {
  categoryFormSchema,
  type CategoryFormValues,
} from '../../lib/validation';
import { ApiError, type Category, type Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

export function CategoriesPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;

  const categoriesQuery = useCategories();
  const allProductsQuery = useAdminProducts({ page: 1, pageSize: 1000 });
  const createMutation = useAdminCreateCategory();
  const updateMutation = useAdminUpdateCategory();
  const deleteMutation = useAdminDeleteCategory();
  const reorderMutation = useAdminReorderCategories();

  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);
  const [slugManual, setSlugManual] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);

  const form = useForm<CategoryFormValues>({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: {
      name: { hy: '', ru: '' },
      slug: '',
      parentId: null,
      image: '',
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

  const nameHy = watch('name.hy');
  useEffect(() => {
    if (!slugManual && !editing) {
      setValue('slug', nameHy.trim() ? slugify(nameHy) : '', {
        shouldValidate: false,
      });
    }
  }, [nameHy, slugManual, editing, setValue]);

  const categories = categoriesQuery.data ?? [];

  const productCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of allProductsQuery.data?.items ?? []) {
      map.set(p.categoryId, (map.get(p.categoryId) ?? 0) + 1);
    }
    return map;
  }, [allProductsQuery.data]);

  const roots = useMemo(
    () =>
      categories
        .filter((c) => c.parentId === null)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [categories],
  );

  const childrenByParent = useMemo(() => {
    const map = new Map<string, Category[]>();
    for (const c of categories) {
      if (c.parentId) {
        const list = map.get(c.parentId) ?? [];
        list.push(c);
        map.set(c.parentId, list);
      }
    }
    for (const [k, list] of map.entries()) {
      map.set(
        k,
        list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
      );
    }
    return map;
  }, [categories]);

  const openCreateModal = (parentId: string | null = null) => {
    setEditing(null);
    setSlugManual(false);
    reset({
      name: { hy: '', ru: '' },
      slug: '',
      parentId,
      image: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (category: Category) => {
    setEditing(category);
    setSlugManual(true);
    reset({
      name: category.name,
      slug: category.slug,
      parentId: category.parentId,
      image: category.image ?? '',
    });
    setModalOpen(true);
  };

  const onSubmit = async (values: CategoryFormValues) => {
    try {
      const payload = {
        name: values.name,
        slug: values.slug,
        parentId: values.parentId || null,
        image: values.image || undefined,
      };
      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, payload });
        toast.success(t('admin.categories.updatedToast'));
      } else {
        await createMutation.mutateAsync(payload);
        toast.success(t('admin.categories.createdToast'));
      }
      setModalOpen(false);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'SLUG_TAKEN') {
        setError('slug', { message: 'admin.products.errors.slugTaken' });
        return;
      }
      toast.error(err instanceof ApiError ? err.message : t('common.error'));
    }
  };

  const handleMove = async (
    siblings: Category[],
    parentId: string | null,
    index: number,
    dir: -1 | 1,
  ) => {
    const targetIdx = index + dir;
    if (targetIdx < 0 || targetIdx >= siblings.length) return;
    const ordered = [...siblings];
    const [item] = ordered.splice(index, 1);
    ordered.splice(targetIdx, 0, item);
    try {
      await reorderMutation.mutateAsync({
        parentId,
        orderedIds: ordered.map((c) => c.id),
      });
      toast.success(t('admin.categories.reorderedToast'));
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleDropReorder = async (
    siblings: Category[],
    parentId: string | null,
    targetId: string,
  ) => {
    if (!dragId || dragId === targetId) return;
    const fromIdx = siblings.findIndex((c) => c.id === dragId);
    const toIdx = siblings.findIndex((c) => c.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const ordered = [...siblings];
    const [moved] = ordered.splice(fromIdx, 1);
    ordered.splice(toIdx, 0, moved);
    setDragId(null);
    try {
      await reorderMutation.mutateAsync({
        parentId,
        orderedIds: ordered.map((c) => c.id),
      });
      toast.success(t('admin.categories.reorderedToast'));
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      toast.success(t('admin.categories.deletedToast'));
      setDeleteTarget(null);
    } catch (err) {
      toast.error(
        err instanceof ApiError && err.code === 'CATEGORY_IN_USE'
          ? t('admin.categories.cannotDelete')
          : t('common.error'),
      );
    }
  };

  if (categoriesQuery.isError) {
    return <ErrorState onRetry={() => void categoriesQuery.refetch()} />;
  }

  const deleteChildrenCount = deleteTarget
    ? (childrenByParent.get(deleteTarget.id)?.length ?? 0)
    : 0;
  const deleteProductsCount = deleteTarget
    ? (productCounts.get(deleteTarget.id) ?? 0)
    : 0;
  const deleteBlocked = deleteChildrenCount > 0 || deleteProductsCount > 0;
  const saving = isSubmitting || createMutation.isPending || updateMutation.isPending;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={t('admin.categories.title')}
        subtitle={t('admin.categories.subtitle')}
        actions={
          <Button size="sm" onClick={() => openCreateModal(null)}>
            <Plus className="size-4" />
            <span>{t('admin.categories.addRoot')}</span>
          </Button>
        }
      />

      {categoriesQuery.isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-lg" />
          ))}
        </div>
      ) : roots.length === 0 ? (
        <EmptyStateAdmin
          title={t('admin.common.noResults')}
          action={
            <Button size="sm" onClick={() => openCreateModal(null)}>
              <Plus className="size-4" />
              <span>{t('admin.categories.addRoot')}</span>
            </Button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-lumex-mist bg-white shadow-card">
          <div className="divide-y divide-lumex-mist">
            {roots.map((root, rootIdx) => {
              const children = childrenByParent.get(root.id) ?? [];
              const isExpanded = expanded[root.id] ?? true;
              const rootProducts = productCounts.get(root.id) ?? 0;

              return (
                <Fragment key={root.id}>
                  <div
                    draggable
                    onDragStart={() => setDragId(root.id)}
                    onDragEnd={() => setDragId(null)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => void handleDropReorder(roots, null, root.id)}
                    className={cn(
                      'flex min-h-14 flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-lumex-sand/50',
                      dragId === root.id && 'border-y border-lumex-mint bg-lumex-mint-soft/25',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <GripVertical className="size-4 shrink-0 cursor-grab text-lumex-silver" />
                      <button
                        type="button"
                        onClick={() =>
                          setExpanded((prev) => ({
                            ...prev,
                            [root.id]: !isExpanded,
                          }))
                        }
                        disabled={children.length === 0}
                        className="flex size-6 items-center justify-center rounded text-lumex-stone hover:bg-lumex-sand disabled:opacity-30"
                        aria-label="Toggle children"
                      >
                        {isExpanded ? (
                          <ChevronDown className="size-4" />
                        ) : (
                          <ChevronRight className="size-4" />
                        )}
                      </button>
                      <FolderTree className="size-4 shrink-0 text-lumex-mint-deep" />
                      <div className="min-w-0">
                        <p className="font-medium text-lumex-graphite">
                          {getLocalized(root.name, lang)}
                        </p>
                        <p className="font-mono text-caption text-lumex-stone">
                          /{root.slug}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant="secondary"
                        className="bg-lumex-sand font-mono text-lumex-stone"
                      >
                        {t('admin.categories.productsCount', {
                          count: rootProducts,
                        })}
                      </Badge>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        disabled={rootIdx === 0 || reorderMutation.isPending}
                        onClick={() => void handleMove(roots, null, rootIdx, -1)}
                        aria-label="Move up"
                      >
                        <ArrowUp className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        disabled={
                          rootIdx === roots.length - 1 || reorderMutation.isPending
                        }
                        onClick={() => void handleMove(roots, null, rootIdx, 1)}
                        aria-label="Move down"
                      >
                        <ArrowDown className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => openCreateModal(root.id)}
                      >
                        <Plus className="size-3.5" />
                        <span className="hidden sm:inline">
                          {t('admin.categories.addChild')}
                        </span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => openEditModal(root)}
                        aria-label={t('admin.common.edit')}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setDeleteTarget(root)}
                        aria-label={t('admin.common.delete')}
                        className="text-lumex-stone hover:bg-lumex-error/10 hover:text-lumex-error"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>

                  {isExpanded &&
                    children.map((child, childIdx) => {
                      const childCount = productCounts.get(child.id) ?? 0;
                      return (
                        <div
                          key={child.id}
                          draggable
                          onDragStart={() => setDragId(child.id)}
                          onDragEnd={() => setDragId(null)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() =>
                            void handleDropReorder(children, root.id, child.id)
                          }
                          className={cn(
                            'flex min-h-12 flex-wrap items-center justify-between gap-3 bg-lumex-sand/25 py-2.5 pr-4 pl-12 transition-colors hover:bg-lumex-sand/55',
                            dragId === child.id && 'border-y border-lumex-mint bg-lumex-mint-soft/25',
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <GripVertical className="size-4 shrink-0 cursor-grab text-lumex-silver" />
                            <div className="min-w-0">
                              <p className="text-small font-medium text-lumex-graphite">
                                {getLocalized(child.name, lang)}
                              </p>
                              <p className="font-mono text-caption text-lumex-stone">
                                /{child.slug}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <Badge
                              variant="secondary"
                              className="bg-lumex-sand font-mono text-lumex-stone"
                            >
                              {t('admin.categories.productsCount', {
                                count: childCount,
                              })}
                            </Badge>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              disabled={
                                childIdx === 0 || reorderMutation.isPending
                              }
                              onClick={() =>
                                void handleMove(children, root.id, childIdx, -1)
                              }
                              aria-label="Move up"
                            >
                              <ArrowUp className="size-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              disabled={
                                childIdx === children.length - 1 ||
                                reorderMutation.isPending
                              }
                              onClick={() =>
                                void handleMove(children, root.id, childIdx, 1)
                              }
                              aria-label="Move down"
                            >
                              <ArrowDown className="size-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => openEditModal(child)}
                              aria-label={t('admin.common.edit')}
                            >
                              <Pencil className="size-4" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => setDeleteTarget(child)}
                              aria-label={t('admin.common.delete')}
                              className="text-lumex-stone hover:bg-lumex-error/10 hover:text-lumex-error"
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                </Fragment>
              );
            })}
          </div>
        </div>
      )}

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing
                ? t('admin.categories.editTitle')
                : t('admin.categories.newTitle')}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <BilingualInput
              idPrefix="cat-name"
              labelHy={t('admin.categories.nameHy')}
              labelRu={t('admin.categories.nameRu')}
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

            <FieldWrapper
              htmlFor="cat-slug"
              label={t('admin.categories.slug')}
              error={errors.slug?.message ? t(errors.slug.message) : undefined}
              required
            >
              <Input
                id="cat-slug"
                {...register('slug', { onChange: () => setSlugManual(true) })}
                className="font-mono"
              />
            </FieldWrapper>

            <FieldWrapper htmlFor="cat-parent" label={t('admin.categories.parent')}>
              <select
                id="cat-parent"
                value={watch('parentId') ?? ''}
                onChange={(e) =>
                  setValue('parentId', e.target.value ? e.target.value : null)
                }
                disabled={Boolean(
                  editing && (childrenByParent.get(editing.id)?.length ?? 0) > 0,
                )}
                className="h-11 sm:h-10 w-full rounded-md border border-lumex-mist bg-card px-2.5 text-small text-lumex-graphite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint-deep disabled:opacity-60"
              >
                <option value="">{t('admin.categories.noParent')}</option>
                {roots
                  .filter((r) => r.id !== editing?.id)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {getLocalized(r.name, lang)}
                    </option>
                  ))}
              </select>
            </FieldWrapper>

            <FieldWrapper
              htmlFor="cat-image"
              label={t('admin.categories.image')}
              error={errors.image?.message ? t(errors.image.message) : undefined}
            >
              <Input
                id="cat-image"
                type="url"
                placeholder="https://..."
                {...register('image')}
              />
            </FieldWrapper>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalOpen(false)}
              >
                {t('admin.common.cancel')}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <SparkSpinner size={15} />}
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
        title={t('admin.categories.deleteTitle')}
        description={
          deleteTarget ? (
            <div className="space-y-2">
              <p>
                {t('admin.categories.deleteDesc', {
                  name: getLocalized(deleteTarget.name, lang),
                })}
              </p>
              {deleteBlocked && (
                <div className="space-y-2 rounded-md border border-lumex-error/30 bg-lumex-error/10 p-3 text-caption text-lumex-error">
                  <p className="font-medium">{t('admin.categories.cannotDelete')}</p>
                  {deleteProductsCount > 0 && (
                    <Link
                      to={`/admin/products?categoryId=${deleteTarget.id}`}
                      onClick={() => setDeleteTarget(null)}
                      className="inline-block font-semibold underline"
                    >
                      {t('admin.categories.viewProducts')} ({deleteProductsCount})
                    </Link>
                  )}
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
