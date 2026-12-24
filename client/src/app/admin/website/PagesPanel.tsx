import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { FileText, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/dialog';
import { ConfirmDialog } from '../../../components/admin/ConfirmDialog';
import { ContentRecordEditor } from '../../../components/admin/content/ContentRecordEditor';
import { SimpleRecordPanel } from './SimpleRecordPanel';
import { cn } from '../../../lib/utils';
import { can } from '../../../lib/permissions';
import { useAuthStore } from '../../../store/authStore';
import {
  useContentList,
  useCreateContentPage,
  useDeleteContentPage,
} from '../../../hooks/useContent';
import { ApiError } from '../../../services/types';

/**
 * Phase 05 §5 — content pages, in one place.
 *
 * The page list and its editor live side by side and the selected slug stays in
 * the URL (`?tab=pages&page=about`), so a reload or a browser back step returns
 * to the same document. The legal/cookie record is the second view of the same
 * tab (`?tab=pages&view=legal`) because it authors the same kind of storefront
 * copy. Creating and deleting use the existing validated page contract: the
 * server owns the `page:{slug}` key, refuses a duplicate slug and refuses to
 * delete a record that is still published.
 */

type PagesView = 'pages' | 'legal';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function PagesPanel({
  onDirtyChange,
}: {
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const role = useAuthStore((s) => s.role);

  const mayEditPages = can(role, 'content.pages');
  const mayEditLegal = can(role, 'content.legal');

  const requested = (searchParams.get('view') ?? '') as PagesView;
  const view: PagesView =
    requested === 'legal' && mayEditLegal
      ? 'legal'
      : mayEditPages
        ? 'pages'
        : 'legal';

  const slugParam = searchParams.get('page');
  const slug = slugParam && SLUG_PATTERN.test(slugParam) ? slugParam : null;

  const patchParams = (patch: Record<string, string | null>) => {
    setSearchParams(
      (previous) => {
        const params = new URLSearchParams(previous);
        for (const [key, value] of Object.entries(patch)) {
          if (value === null) params.delete(key);
          else params.set(key, value);
        }
        return params;
      },
      { replace: true },
    );
  };

  const listQuery = useContentList(mayEditPages ? 'page' : undefined);
  const entries = useMemo(() => listQuery.data ?? [], [listQuery.data]);

  const createMutation = useCreateContentPage();
  const deleteMutation = useDeleteContentPage();
  const [createOpen, setCreateOpen] = useState(false);
  const [newSlug, setNewSlug] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleted, setDeleted] = useState(false);

  const slugError =
    newSlug.trim().length === 0
      ? t('admin.website.pages.slugRequired')
      : SLUG_PATTERN.test(newSlug.trim())
        ? undefined
        : t('admin.website.pages.slugInvalid');

  const handleCreate = async () => {
    const slugValue = newSlug.trim();
    if (!SLUG_PATTERN.test(slugValue)) return;
    try {
      await createMutation.mutateAsync({
        slug: slugValue,
        title: { hy: '', ru: '' },
        status: 'draft',
      });
      toast.success(t('admin.website.pages.created'));
      setCreateOpen(false);
      setNewSlug('');
      patchParams({ view: 'pages', page: slugValue });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CONTENT_EXISTS') {
        toast.error(t('admin.website.pages.slugTaken'));
        return;
      }
      if (err instanceof ApiError && err.code === 'CONTENT_INVALID') {
        toast.error(t('admin.website.pages.slugInvalid'));
        return;
      }
      toast.error(t('admin.cms.actionError'));
    }
  };

  const handleDelete = async () => {
    if (!slug) return;
    try {
      await deleteMutation.mutateAsync(slug);
      toast.success(t('admin.website.pages.deleted'));
      setDeleteOpen(false);
      setDeleted(true);
      patchParams({ page: null });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CONTENT_PUBLISHED') {
        toast.error(t('admin.website.pages.deleteNeedsUnpublish'));
        return;
      }
      toast.error(t('admin.cms.actionError'));
    }
  };

  if (view === 'legal') {
    return (
      <div className="min-w-0 space-y-4">
        {mayEditPages && (
          <button
            type="button"
            onClick={() => patchParams({ view: null, page: null })}
            className="inline-flex min-h-11 items-center text-small font-semibold text-lime-700 underline underline-offset-4 hover:text-lime-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
          >
            {t('admin.website.pages.backToList')}
          </button>
        )}
        <SimpleRecordPanel tab="consent" onDirtyChange={onDirtyChange} />
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-caption text-ink-muted">{t('admin.cms.pages.seededNote')}</p>
        <div className="flex flex-wrap items-center gap-2">
          {mayEditPages && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="size-4" aria-hidden="true" />
              <span>{t('admin.website.pages.create')}</span>
            </Button>
          )}
          {mayEditLegal && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => patchParams({ view: 'legal', page: null })}
            >
              <span>{t('admin.website.pages.legal')}</span>
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] xl:items-start">
        <nav
          aria-label={t('admin.cms.kinds.pages')}
          className="rounded-card border border-border-subtle bg-surface p-2"
        >
          {listQuery.isLoading ? (
            <p className="p-3 text-small text-ink-muted">{t('common.loading')}</p>
          ) : listQuery.isError ? (
            <p className="p-3 text-small text-status-danger">{t('admin.cms.actionError')}</p>
          ) : entries.length === 0 ? (
            <p className="p-3 text-small text-ink-muted">{t('admin.cms.pages.empty')}</p>
          ) : (
            <ul className="space-y-1">
              {entries.map((entry) => {
                const entrySlug = entry.key.replace(/^page:/, '');
                const active = entrySlug === slug;
                return (
                  <li key={entry.key}>
                    <button
                      type="button"
                      onClick={() => patchParams({ page: entrySlug })}
                      aria-current={active ? 'true' : undefined}
                      className={cn(
                        'flex min-h-11 w-full flex-wrap items-center justify-between gap-2 rounded-control px-3 py-3 text-left text-small transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 motion-reduce:transform-none',
                        active
                          ? 'bg-lime-50 font-semibold text-lime-800'
                          : 'text-ink hover:bg-surface-muted',
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <FileText className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
                        <span className="break-all">/{entrySlug}</span>
                      </span>
                      <Badge
                        variant={entry.status === 'published' ? 'success' : 'secondary'}
                        className="shrink-0 text-micro"
                      >
                        {t(`admin.cms.status.${entry.status}`)}
                      </Badge>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </nav>

        <div className="min-w-0 space-y-4">
          {!slug ? (
            <div className="flex min-h-40 items-center justify-center rounded-card border border-dashed border-border-strong bg-surface p-6 text-center">
              <p className="text-small text-ink-muted">{t('admin.cms.pages.select')}</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border-subtle bg-surface p-3">
                <Link
                  to={`/page/${slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-2 font-mono text-caption font-semibold text-lime-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
                >
                  /{slug}
                </Link>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="text-ink-muted hover:bg-status-danger/10 hover:text-status-danger"
                  onClick={() => setDeleteOpen(true)}
                  disabled={deleted}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                  <span>{t('admin.cms.media.delete')}</span>
                </Button>
              </div>
              {!deleted && (
                <ContentRecordEditor
                  kind="page"
                  recordKey={`page:${slug}`}
                  title={`/${slug}`}
                  hintKey="pages"
                  onDirtyChange={onDirtyChange}
                />
              )}
            </>
          )}
        </div>
      </div>

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (!open && !createMutation.isPending) setCreateOpen(false);
        }}
      >
        <DialogContent width="xl" showCloseButton={!createMutation.isPending} className="lumex-admin-surface">
          <DialogHeader>
            <DialogTitle>{t('admin.website.pages.create')}</DialogTitle>
            <DialogDescription>{t('admin.website.pages.createHint')}</DialogDescription>
          </DialogHeader>
          <DialogBody className="pt-0">
            <div className="space-y-2">
              <Label htmlFor="new-page-slug">{t('admin.cms.field.slug')}</Label>
              <Input
                id="new-page-slug"
                value={newSlug}
                onChange={(event) => setNewSlug(event.target.value)}
                placeholder="shipping-conditions"
                aria-invalid={newSlug.trim().length > 0 && slugError ? true : undefined}
                aria-describedby="new-page-slug-hint"
              />
              <p id="new-page-slug-hint" className="text-caption text-ink-muted">
                {t('admin.cms.page.slugHint')}
              </p>
              {newSlug.trim().length > 0 && slugError && (
                <p role="alert" className="text-caption text-status-danger">
                  {slugError}
                </p>
              )}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setCreateOpen(false)}
              disabled={createMutation.isPending}
            >
              {t('admin.common.cancel')}
            </Button>
            <Button
              type="button"
              onClick={() => void handleCreate()}
              loading={createMutation.isPending}
              disabled={Boolean(slugError)}
            >
              {t('admin.website.pages.createConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!open) setDeleteOpen(false);
        }}
        title={t('admin.website.pages.deleteTitle')}
        description={t('admin.website.pages.deleteText', { slug: slug ? `/${slug}` : '' })}
        confirmLabel={t('admin.common.delete')}
        variant="destructive"
        loading={deleteMutation.isPending}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
