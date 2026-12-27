import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  FolderTree,
  GripVertical,
  MoreHorizontal,
  Pencil,
  Plus,
  Power,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { AdminPage } from '../../components/admin/AdminPage';
import { BilingualInput } from '../../components/admin/BilingualInput';
import { CategoryImageField } from '../../components/admin/CategoryImageField';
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
import { Skeleton } from '../../components/ui/skeleton';
import {
  useAdminCategories,
  useAdminCategoryLifecycle,
  useAdminCreateCategory,
  useAdminProducts,
  useAdminPurgeCategory,
  useAdminReorderCategories,
  useAdminRestoreCategory,
  useAdminUpdateCategory,
} from '../../features/admin';
import { mapCatalogConflict, type CatalogConflict } from '../../lib/catalogConflicts';
import { cn, getLocalized, slugify } from '../../lib/utils';
import {
  categoryFormSchema,
  type CategoryFormValues,
} from '../../lib/validation';
import { ApiError, type CatalogLifecycleAction, type Category, type Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

export function CategoriesPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;

  // Admin category feed (BUG-001/BUG-002): surfaces unpublished, deactivated and —
  // when toggled — archived nodes that the public `useCategories` hides, so the actual
  // status is visible and an archived row stays reachable for restore/purge.
  const [showArchived, setShowArchived] = useState(false);
  const categoriesQuery = useAdminCategories(showArchived);
  const allProductsQuery = useAdminProducts({ page: 1, pageSize: 1000 });
  const createMutation = useAdminCreateCategory();
  const updateMutation = useAdminUpdateCategory();
  const lifecycleMutation = useAdminCategoryLifecycle();
  const reorderMutation = useAdminReorderCategories();
  const restoreMutation = useAdminRestoreCategory();
  const purgeMutation = useAdminPurgeCategory();

  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [purgeTarget, setPurgeTarget] = useState<Category | null>(null);
  const [slugManual, setSlugManual] = useState(false);
  // A create/update refused for a taken slug; when an archived node owns it we
  // surface a one-click restore instead of an opaque "taken" (BUG-001).
  const [conflict, setConflict] = useState<CatalogConflict | null>(null);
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
    control,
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
  const countsReady = allProductsQuery.isSuccess && allProductsQuery.data.totalPages <= 1;

  const productCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of allProductsQuery.data?.items ?? []) {
      map.set(p.categoryId, (map.get(p.categoryId) ?? 0) + 1);
    }
    return map;
  }, [allProductsQuery.data]);

  const roots = useMemo(() => {
    const ids = new Set(categories.map((c) => c.id));
    // A node is a rendered root when it has no parent or its parent is not in the
    // current feed (e.g. an archived child under a still-live parent) so it never
    // silently disappears from the tree.
    return categories
      .filter((c) => c.parentId === null || !ids.has(c.parentId))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }, [categories]);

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
    setConflict(null);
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
    setConflict(null);
    reset({
      name: category.name,
      slug: category.slug,
      parentId: category.parentId,
      image: category.image ?? '',
    });
    setModalOpen(true);
  };

  const onSubmit = async (values: CategoryFormValues) => {
    setConflict(null);
    try {
      const payload = {
        name: values.name,
        slug: values.slug,
        parentId: values.parentId || null,
        // Always carry the key so clearing the image persists: an empty value
        // reaches the server as null (ConvertEmptyStringsToNull) and UpsertCategory
        // only skips the column when the key is absent. Re-sending an unchanged URL
        // is a no-op, so editing other fields never wipes the picture.
        image: values.image ?? '',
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
      // Map the backend conflict contract to the slug field and keep every typed
      // value on screen (the modal stays open, the form is not reset).
      const mapped = mapCatalogConflict(err);
      if (mapped?.field) {
        setConflict(mapped);
        setError(mapped.field as 'slug', { message: mapped.messageKey });
        return;
      }
      toast.error(err instanceof ApiError ? err.message : t('common.error'));
    }
  };

  const handleRestoreConflict = async () => {
    if (!conflict?.conflictId) return;
    try {
      await restoreMutation.mutateAsync(conflict.conflictId);
      toast.success(t('admin.categories.restoredToast'));
      setConflict(null);
      setModalOpen(false);
    } catch {
      toast.error(t('common.error'));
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

  const handleLifecycle = async (category: Category, action: CatalogLifecycleAction) => {
    try {
      await lifecycleMutation.mutateAsync({
        id: category.id,
        action,
        expectedVersion: category.version,
      });
      toast.success(t('admin.lifecycle.actionDone'));
    } catch (err) {
      toast.error(
        err instanceof ApiError && err.code === 'CATEGORY_ARCHIVED'
          ? t('admin.categories.statusArchived')
          : t('common.error'),
      );
    }
  };

  const handleRestoreRow = async (category: Category) => {
    try {
      await restoreMutation.mutateAsync(category.id);
      toast.success(t('admin.categories.restoredToast'));
    } catch {
      toast.error(t('common.error'));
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
        err instanceof ApiError && err.code === 'CATEGORY_PURGE_BLOCKED'
          ? t('admin.lifecycle.purgeBlocked')
          : t('common.error'),
      );
    }
  };

  if (categoriesQuery.isError) {
    return <ErrorState onRetry={() => void categoriesQuery.refetch()} />;
  }

  const purgeChildrenCount = purgeTarget
    ? (childrenByParent.get(purgeTarget.id)?.length ?? 0)
    : 0;
  const purgeProductsCount = purgeTarget
    ? (productCounts.get(purgeTarget.id) ?? 0)
    : 0;
  const purgeBlocked = purgeChildrenCount > 0 || purgeProductsCount > 0;
  const saving = isSubmitting || createMutation.isPending || updateMutation.isPending;

  const busy = lifecycleMutation.isPending || restoreMutation.isPending;

  const renderStatusBadge = (c: Category) => {
    if (c.isTrashed) {
      return <Badge variant="secondary" className="bg-surface-muted font-sans text-ink-muted">{t('admin.categories.statusArchived')}</Badge>;
    }
    if (c.isPublished === false) {
      return <Badge variant="secondary" className="bg-status-warning/10 font-sans text-status-warning">{t('admin.categories.statusUnpublished')}</Badge>;
    }
    if (c.isActive === false) {
      return <Badge variant="secondary" className="bg-surface-muted font-sans text-ink-muted">{t('admin.categories.statusInactive')}</Badge>;
    }
    return <Badge variant="secondary" className="bg-status-success/10 font-sans text-status-success">{t('admin.categories.statusActive')}</Badge>;
  };

  // Live rows get the explicit lifecycle verbs (publish/unpublish, activate/deactivate,
  // archive) plus permanent delete; archived rows only expose restore + permanent delete,
  // and restore never auto-publishes (the backend enforces this).
  const renderCategoryActions = (c: Category) => {
    if (c.isTrashed) {
      return (
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => void handleRestoreRow(c)}
            disabled={busy}
            aria-label={t('admin.categories.restore')}
            title={t('admin.categories.restore')}
            className="[@media(pointer:coarse)]:size-11"
          >
            <ArchiveRestore className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => setPurgeTarget(c)}
            disabled={purgeMutation.isPending}
            aria-label={t('admin.lifecycle.permanentDelete')}
            title={t('admin.lifecycle.permanentDelete')}
            className="[@media(pointer:coarse)]:size-11 text-ink-muted hover:bg-status-danger/10 hover:text-status-danger"
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      );
    }
    return (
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
            onClick={() => void handleLifecycle(c, c.isPublished === false ? 'publish' : 'unpublish')}
          >
            {c.isPublished === false ? <Eye className="mr-2 size-4" /> : <EyeOff className="mr-2 size-4" />}
            <span>{t(c.isPublished === false ? 'admin.lifecycle.publish' : 'admin.lifecycle.unpublish')}</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={busy}
            onClick={() => void handleLifecycle(c, c.isActive === false ? 'activate' : 'deactivate')}
          >
            <Power className="mr-2 size-4" />
            <span>{t(c.isActive === false ? 'admin.lifecycle.activate' : 'admin.lifecycle.deactivate')}</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={busy} onClick={() => void handleLifecycle(c, 'archive')}>
            <Archive className="mr-2 size-4" />
            <span>{t('admin.lifecycle.archive')}</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            disabled={purgeMutation.isPending}
            onClick={() => setPurgeTarget(c)}
          >
            <Trash2 className="mr-2 size-4" />
            <span>{t('admin.lifecycle.permanentDelete')}</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-caption text-ink-muted">{t('admin.categories.subtitle')}</span>
        {/* BUG-001/BUG-002: an archived node still reserves its slug, so the tree needs
            a way to reach it and restore or permanently delete it, not only see live rows. */}
        <Button
          type="button"
          variant={showArchived ? 'secondary' : 'ghost'}
          size="sm"
          className="h-11 shrink-0 sm:h-10"
          aria-pressed={showArchived}
          onClick={() => setShowArchived((v) => !v)}
        >
          <ArchiveRestore className="size-4" />
          <span>{t(showArchived ? 'admin.categories.showingArchived' : 'admin.categories.showArchived')}</span>
        </Button>
      </div>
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
                      dragId === root.id && 'border-y border-lime-700 bg-lime-50/70 opacity-75',
                      dragOverId === root.id && dragId !== root.id && 'border-t-2 border-t-lime-700 bg-lime-50/40',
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
                      ) : <FolderTree className="size-5 shrink-0 text-lime-700" aria-hidden="true" />}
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
                      {renderStatusBadge(root)}
                      <Badge
                        variant="secondary"
                        className="bg-surface-muted font-sans text-ink-muted tabular-nums"
                      >
                        {countsReady ? t('admin.categories.productsCount', { count: rootProducts }) : t('customerSpace.dataUnavailable')}
                      </Badge>
                      {!showArchived && (
                        <>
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
                        </>
                      )}
                      {renderCategoryActions(root)}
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
                              'flex min-h-12 flex-wrap items-center justify-between gap-3 border-l-2 border-lime-200 bg-surface-muted/45 py-3 pr-4 pl-5 transition-colors duration-(--motion-button) hover:bg-surface-muted sm:pl-12',
                              dragId === child.id && 'border-y border-lime-700 bg-lime-50/70 opacity-75',
                              dragOverId === child.id && dragId !== child.id && 'border-t-2 border-t-lime-700 bg-lime-50/40',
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
                            {renderStatusBadge(child)}
                            <Badge
                              variant="secondary"
                              className="bg-surface-muted font-sans text-ink-muted tabular-nums"
                            >
                              {countsReady ? t('admin.categories.productsCount', { count: childCount }) : t('customerSpace.dataUnavailable')}
                            </Badge>
                            {!showArchived && (
                              <>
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
                              </>
                            )}
                            {renderCategoryActions(child)}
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
        <DialogContent width="lg" className="lumex-admin-surface" showCloseButton={!saving}>
          <DialogHeader>
            <DialogTitle>
              {editing
                ? t('admin.categories.editTitle')
                : t('admin.categories.newTitle')}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit(onSubmit)} className="flex min-h-0 flex-1 flex-col">
            <DialogBody className="pt-0">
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

            {conflict?.archived && conflict.conflictId && (
              <div className="-mt-2 mb-4 flex flex-wrap items-center gap-2 rounded-control border border-status-warning/40 bg-status-warning/10 p-3 text-caption text-ink">
                <span>
                  {t('admin.categories.archivedConflict', { name: conflict.conflictName ?? '' })}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  loading={restoreMutation.isPending}
                  onClick={() => void handleRestoreConflict()}
                >
                  <ArchiveRestore className="size-4" />
                  <span>{t('admin.categories.restoreArchived')}</span>
                </Button>
              </div>
            )}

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
                className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20 disabled:opacity-60"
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

            <Controller
              control={control}
              name="image"
              render={({ field }) => (
                <CategoryImageField
                  id="cat-image"
                  label={t('admin.categories.image')}
                  value={field.value ?? ''}
                  alt={nameHy || undefined}
                  error={errors.image?.message ? t(errors.image.message) : undefined}
                  onChange={field.onChange}
                />
              )}
            />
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
            ? t('admin.lifecycle.permanentDeleteDesc', {
                name: getLocalized(purgeTarget.name, lang),
              })
            : undefined
        }
        variant="destructive"
        confirmLabel={t('admin.lifecycle.permanentDelete')}
        loading={purgeMutation.isPending}
        onConfirm={() => void handleConfirmPurge()}
      >
        {purgeTarget && purgeBlocked && (
          <div className="space-y-2 rounded-control border border-status-danger/30 bg-status-danger/10 p-3 text-caption text-status-danger">
            <p className="font-medium">{t('admin.lifecycle.purgeBlocked')}</p>
            {purgeProductsCount > 0 && (
              <Link
                to={`/admin/products?categoryId=${purgeTarget.id}`}
                onClick={() => setPurgeTarget(null)}
                className="inline-block font-semibold underline"
              >
                {t('admin.categories.viewProducts')} ({purgeProductsCount})
              </Link>
            )}
          </div>
        )}
      </ConfirmDialog>
    </AdminPage>
  );
}
