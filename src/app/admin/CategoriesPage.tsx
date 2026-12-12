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
import { AdminPage } from '../../components/admin/AdminPage';
import { BilingualInput } from '../../components/admin/BilingualInput';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { CollapseRegion, InlineProgressTrack } from '../../components/common/MotionPrimitives';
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
  const [dragOverId, setDragOverId] = useState<string | null>(null);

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
  const artworkUrl = watch('image') ?? '';
  useEffect(() => {
    if (!slugManual && !editing) {
      setValue('slug', nameHy.trim() ? slugify(nameHy) : '', {
        shouldValidate: false,
      });
    }
  }, [nameHy, slugManual, editing, setValue]);

  const categories = categoriesQuery.data ?? [];
  const countsReady = allProductsQuery.isSuccess && allProductsQuery.data.totalPages <= 1;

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
    setDragOverId(null);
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
    <AdminPage
      title={t('admin.categories.title')}
      subtitle={t('admin.categories.subtitle')}
      actions={
        <Button size="sm" onClick={() => openCreateModal(null)}>
          <Plus className="size-4" />
          <span>{t('admin.categories.addRoot')}</span>
        </Button>
      }
    >
      <InlineProgressTrack active={categoriesQuery.isFetching && !categoriesQuery.isLoading} />

      {categoriesQuery.isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-card" />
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
        <div className="overflow-hidden rounded-card border border-border-subtle bg-surface shadow-1">
          <div className="divide-y divide-border-subtle">
            {roots.map((root, rootIdx) => {
              const children = childrenByParent.get(root.id) ?? [];
              const isExpanded = expanded[root.id] ?? true;
              const rootProducts = productCounts.get(root.id) ?? 0;

              return (
                <Fragment key={root.id}>
                  <div
                    draggable
                    onDragStart={() => setDragId(root.id)}
                    onDragEnd={() => { setDragId(null); setDragOverId(null); }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragId && dragId !== root.id) setDragOverId(root.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverId === root.id) setDragOverId(null);
                    }}
                    onDrop={() => void handleDropReorder(roots, null, root.id)}
                    className={cn(
                      'flex min-h-14 flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors duration-(--motion-button) hover:bg-surface-muted/70',
                      dragId === root.id && 'border-y border-emerald-600 bg-emerald-50/70 opacity-75',
                      dragOverId === root.id && dragId !== root.id && 'border-t-2 border-t-emerald-600 bg-emerald-50/40',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <GripVertical className="size-4 shrink-0 cursor-grab text-ink-subtle" />
                      <button
                        type="button"
                        onClick={() =>
                          setExpanded((prev) => ({
                            ...prev,
                            [root.id]: !isExpanded,
                          }))
                        }
                        disabled={children.length === 0}
                        aria-expanded={children.length > 0 ? isExpanded : undefined}
                        className="flex size-8 [@media(pointer:coarse)]:size-11 items-center justify-center rounded-control text-ink-muted transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-surface-muted active:scale-95 disabled:opacity-30"
                        aria-label={t('admin.common.toggleChildren')}
                        title={t('admin.common.toggleChildren')}
                      >
                        <ChevronRight
                          className={cn(
                            'size-4 transition-transform duration-(--motion-button) motion-reduce:transition-none',
                            isExpanded && 'rotate-90',
                          )}
                        />
                      </button>
                      {root.image ? (
                        <LumexImage src={root.image} alt="" fit="contain" sizes="44px" className="size-11 shrink-0 rounded-control bg-surface-muted" />
                      ) : <FolderTree className="size-5 shrink-0 text-emerald-700" aria-hidden="true" />}
                      <div className="min-w-0">
                        <p className="font-medium text-ink">
                          {getLocalized(root.name, lang)}
                        </p>
                        <p className="font-mono text-caption text-ink-muted">
                          /{root.slug}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant="secondary"
                        className="bg-surface-muted font-sans text-ink-muted tabular-nums"
                      >
                        {countsReady ? t('admin.categories.productsCount', { count: rootProducts }) : t('customerSpace.dataUnavailable')}
                      </Badge>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        className="[@media(pointer:coarse)]:size-11"
                        disabled={rootIdx === 0 || reorderMutation.isPending}
                        onClick={() => void handleMove(roots, null, rootIdx, -1)}
                        aria-label={t('admin.common.moveUp')}
                        title={t('admin.common.moveUp')}
                      >
                        <ArrowUp className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        className="[@media(pointer:coarse)]:size-11"
                        disabled={
                          rootIdx === roots.length - 1 || reorderMutation.isPending
                        }
                        onClick={() => void handleMove(roots, null, rootIdx, 1)}
                        aria-label={t('admin.common.moveDown')}
                        title={t('admin.common.moveDown')}
                      >
                        <ArrowDown className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="xs"
                        className="[@media(pointer:coarse)]:min-h-11"
                        onClick={() => openCreateModal(root.id)}
                        aria-label={t('admin.categories.addChild')}
                        title={t('admin.categories.addChild')}
                      >
                        <Plus className="size-4" aria-hidden="true" />
                        <span className="hidden sm:inline">
                          {t('admin.categories.addChild')}
                        </span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="[@media(pointer:coarse)]:size-11"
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
                        className="[@media(pointer:coarse)]:size-11 text-ink-muted hover:bg-status-danger/10 hover:text-status-danger"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>

                  <CollapseRegion open={isExpanded && children.length > 0}>
                    <div className="divide-y divide-border-subtle">
                      {children.map((child, childIdx) => {
                        const childCount = productCounts.get(child.id) ?? 0;
                        return (
                          <div
                            key={child.id}
                            draggable
                            onDragStart={() => setDragId(child.id)}
                            onDragEnd={() => { setDragId(null); setDragOverId(null); }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              if (dragId && dragId !== child.id) setDragOverId(child.id);
                            }}
                            onDragLeave={() => {
                              if (dragOverId === child.id) setDragOverId(null);
                            }}
                            onDrop={() =>
                              void handleDropReorder(children, root.id, child.id)
                            }
                            className={cn(
                              'flex min-h-12 flex-wrap items-center justify-between gap-3 border-l-2 border-emerald-200 bg-surface-muted/45 py-3 pr-4 pl-5 transition-colors duration-(--motion-button) hover:bg-surface-muted sm:pl-12',
                              dragId === child.id && 'border-y border-emerald-600 bg-emerald-50/70 opacity-75',
                              dragOverId === child.id && dragId !== child.id && 'border-t-2 border-t-emerald-600 bg-emerald-50/40',
                            )}
                          >
                          <div className="flex min-w-0 items-center gap-3">
                            <GripVertical className="size-4 shrink-0 cursor-grab text-ink-subtle" />
                            <div className="min-w-0">
                              <p className="text-small font-medium text-ink">
                                {getLocalized(child.name, lang)}
                              </p>
                              <p className="font-mono text-caption text-ink-muted">
                                /{child.slug}
                              </p>
                            </div>
                          </div>

                          <div className="flex max-w-full flex-wrap items-center gap-2">
                            <Badge
                              variant="secondary"
                              className="bg-surface-muted font-sans text-ink-muted tabular-nums"
                            >
                              {countsReady ? t('admin.categories.productsCount', { count: childCount }) : t('customerSpace.dataUnavailable')}
                            </Badge>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              className="[@media(pointer:coarse)]:size-11"
                              disabled={
                                childIdx === 0 || reorderMutation.isPending
                              }
                              onClick={() =>
                                void handleMove(children, root.id, childIdx, -1)
                              }
                              aria-label={t('admin.common.moveUp')}
                              title={t('admin.common.moveUp')}
                            >
                              <ArrowUp className="size-4" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              className="[@media(pointer:coarse)]:size-11"
                              disabled={
                                childIdx === children.length - 1 ||
                                reorderMutation.isPending
                              }
                              onClick={() =>
                                void handleMove(children, root.id, childIdx, 1)
                              }
                              aria-label={t('admin.common.moveDown')}
                              title={t('admin.common.moveDown')}
                            >
                              <ArrowDown className="size-4" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              className="[@media(pointer:coarse)]:size-11"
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
                              className="[@media(pointer:coarse)]:size-11 text-ink-muted hover:bg-status-danger/10 hover:text-status-danger"
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </div>
                          </div>
                        );
                      })}
                    </div>
                  </CollapseRegion>
                </Fragment>
              );
            })}
          </div>
        </div>
      )}

      <Dialog open={modalOpen} onOpenChange={(open) => { if (!saving) setModalOpen(open); }}>
        <DialogContent className="lumex-admin-surface max-h-[90dvh] overflow-y-auto sm:max-w-2xl" showCloseButton={!saving}>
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
                className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20 disabled:opacity-60"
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
              <p className="text-caption text-ink-muted">{t('admin.categories.artworkHint')}</p>
              <LumexImage src={artworkUrl} alt={nameHy || t('admin.categories.image')} fallbackIcon={FolderTree} fit="cover" width={1200} height={900} className="aspect-[4/3] w-full max-w-sm rounded-category bg-surface-warm" />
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
                <div className="space-y-2 rounded-control border border-status-danger/30 bg-status-danger/10 p-3 text-caption text-status-danger">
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
    </AdminPage>
  );
}
