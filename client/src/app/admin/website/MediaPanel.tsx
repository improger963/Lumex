import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Folder, ImageIcon, Pencil, RefreshCw, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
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
import { LumexImage } from '../../../components/common/LumexImage';
import { InlineProgressTrack } from '../../../components/common/MotionPrimitives';
import { SparkSpinner } from '../../../components/common/SparkSpinner';
import { LocalizedField } from '../../../components/admin/content/contentFields';
import { MEDIA_FOLDERS, SINGLETON_CONTENT_KEYS } from '../../../lib/contentRules';
import { cn, getLocalized } from '../../../lib/utils';
import { useUiStore } from '../../../store/uiStore';
import {
  useCreateMediaAsset,
  useDeleteMediaAsset,
  useMediaAssets,
  useMediaUsage,
  useReplaceMediaAsset,
  useUpdateMediaAlt,
} from '../../../hooks/useContent';
import { ApiError, type MediaAsset } from '../../../services/types';

/**
 * Phase 05 §7 — the media library, organized.
 *
 * Search and folder filtering run on the server, so the library scales past the
 * one page a client-side filter can handle. Alt text and folder live in one edit
 * dialog, "replace" swaps the bytes behind an existing asset (the id survives, so
 * every record referencing it keeps rendering), and a delete always states the
 * content records that still use the image before it is attempted. No uuid, path
 * or internal identifier is offered for copying: an operator names a picture by
 * its file name and its folder.
 */

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

type MediaAssetRow = MediaAsset & { folder?: string | null };

const FOLDER_LABEL_KEYS = Object.fromEntries(
  MEDIA_FOLDERS.map((folder) => [folder, `admin.website.media.folders.${folder}`]),
) as Record<string, string>;

/** A content record key becomes the editor name the operator recognizes. */
const KEY_TO_TITLE = Object.fromEntries(
  Object.entries(SINGLETON_CONTENT_KEYS).map(([kind, key]) => [key, kind]),
) as Record<string, string>;

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(file);
  });
}

export function MediaPanel() {
  const { t } = useTranslation();
  const lang = useUiStore((state) => state.lang);

  const [search, setSearch] = useState('');
  const [folder, setFolder] = useState<string>('');

  const assetsQuery = useMediaAssets({
    q: search.trim() || undefined,
    folder: folder || undefined,
  });
  const assets = assetsQuery.data ?? [];

  const createMutation = useCreateMediaAsset();
  const updateMutation = useUpdateMediaAlt();
  const replaceMutation = useReplaceMediaAsset();
  const deleteMutation = useDeleteMediaAsset();

  const uploadRef = useRef<HTMLInputElement | null>(null);
  const replaceRef = useRef<HTMLInputElement | null>(null);
  const [replaceTarget, setReplaceTarget] = useState<MediaAsset | null>(null);
  const [editTarget, setEditTarget] = useState<MediaAsset | null>(null);
  const [altDraft, setAltDraft] = useState<{ hy: string; ru: string }>({ hy: '', ru: '' });
  const [folderDraft, setFolderDraft] = useState('general');
  const [deleteTarget, setDeleteTarget] = useState<MediaAsset | null>(null);
  const usageQuery = useMediaUsage(deleteTarget?.id);

  const usageLabels = (usageQuery.data ?? []).map((key) => {
    const titleKey = KEY_TO_TITLE[key] ?? (key.startsWith('page:') ? 'pages' : undefined);
    return titleKey ? t(`admin.cms.kinds.${titleKey}`) : key;
  });

  const inUse = usageQuery.isSuccess && usageLabels.length > 0;

  const handleUpload = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error(t('admin.cms.media.uploadFailed'));
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      toast.error(t('admin.cms.media.sizeHint'));
      return;
    }
    try {
      const url = await readAsDataUrl(file);
      if (!url) throw new Error('empty');
      await createMutation.mutateAsync({
        file,
        url,
        filename: file.name,
        alt: { hy: '', ru: '' },
        ...(folder ? { folder } : {}),
      });
      toast.success(t('admin.cms.media.uploaded'));
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        toast.error(t('admin.cms.media.sizeHint'));
        return;
      }
      toast.error(t('admin.cms.media.uploadFailed'));
    } finally {
      if (uploadRef.current) uploadRef.current.value = '';
    }
  };

  const handleReplace = async (files: FileList | null) => {
    const file = files?.[0];
    const target = replaceTarget;
    if (!file || !target) return;
    try {
      await replaceMutation.mutateAsync({ id: target.id, file });
      toast.success(t('admin.website.media.replaced'));
    } catch {
      toast.error(t('admin.cms.media.uploadFailed'));
    } finally {
      if (replaceRef.current) replaceRef.current.value = '';
      setReplaceTarget(null);
    }
  };

  const openEdit = (asset: MediaAssetRow) => {
    setEditTarget(asset);
    setAltDraft(asset.alt);
    setFolderDraft(asset.folder ?? 'general');
  };

  const handleSaveEdit = async () => {
    if (!editTarget) return;
    try {
      await updateMutation.mutateAsync({
        id: editTarget.id,
        alt: altDraft,
        folder: folderDraft,
      });
      toast.success(t('admin.cms.media.altSaved'));
      setEditTarget(null);
    } catch {
      toast.error(t('admin.cms.actionError'));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      toast.success(t('admin.cms.media.deleted'));
      setDeleteTarget(null);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'MEDIA_IN_USE') {
        const usedBy = Array.isArray(err.details?.usedBy)
          ? (err.details?.usedBy as string[]).map((key) => KEY_TO_TITLE[key] ?? key).join(', ')
          : '';
        toast.error(t('admin.cms.media.inUse', { usedBy }));
        return;
      }
      toast.error(t('admin.cms.actionError'));
    }
  };

  return (
    <div className="min-w-0 space-y-4">
      <input
        ref={uploadRef}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label={t('admin.cms.media.upload')}
        onChange={(event) => void handleUpload(event.target.files)}
      />
      <input
        ref={replaceRef}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label={t('admin.website.media.replace')}
        onChange={(event) => void handleReplace(event.target.files)}
      />

      <div className="space-y-2 rounded-card border border-lime-200 bg-lime-50 p-4 text-small text-lime-800">
        <p>{t('admin.cms.media.dimensionGuide')}</p>
        <p className="text-caption">{t('admin.cms.media.sizeHint')}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t('admin.cms.mediaPicker.search')}
          aria-label={t('admin.cms.mediaPicker.search')}
          className="w-full max-w-sm"
        />
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('admin.website.media.folder')}>
          <button
            type="button"
            onClick={() => setFolder('')}
            aria-current={folder === '' ? 'true' : undefined}
            className={cn(
              'inline-flex min-h-11 items-center rounded-control border px-3 text-caption font-semibold transition-colors duration-(--motion-button) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 motion-reduce:transition-none',
              folder === ''
                ? 'border-lime-700 bg-lime-50 text-lime-800'
                : 'border-border-subtle bg-surface text-ink hover:bg-surface-muted',
            )}
          >
            {t('admin.website.media.folderAll')}
          </button>
          {MEDIA_FOLDERS.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setFolder(value)}
              aria-current={folder === value ? 'true' : undefined}
              className={cn(
                'inline-flex min-h-11 items-center gap-1.5 rounded-control border px-3 text-caption font-semibold transition-colors duration-(--motion-button) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 motion-reduce:transition-none',
                folder === value
                  ? 'border-lime-700 bg-lime-50 text-lime-800'
                  : 'border-border-subtle bg-surface text-ink hover:bg-surface-muted',
              )}
            >
              <Folder className="size-3.5" aria-hidden="true" />
              {t(FOLDER_LABEL_KEYS[value])}
            </button>
          ))}
        </div>
        <Button
          type="button"
          size="sm"
          className="ms-auto"
          onClick={() => uploadRef.current?.click()}
          disabled={createMutation.isPending}
        >
          {createMutation.isPending ? <SparkSpinner size={15} /> : <Upload className="size-4" aria-hidden="true" />}
          <span>{t('admin.cms.media.upload')}</span>
        </Button>
      </div>

      <InlineProgressTrack active={assetsQuery.isFetching && !assetsQuery.isLoading} />

      {assetsQuery.isLoading ? (
        <div className="flex justify-center py-12">
          <SparkSpinner size={22} />
        </div>
      ) : assets.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-card border border-dashed border-border-strong bg-surface p-10 text-center">
          <ImageIcon className="size-8 text-ink-muted" aria-hidden="true" />
          <p className="text-small text-ink-muted">{t('admin.cms.media.empty')}</p>
          <Button type="button" variant="secondary" size="sm" onClick={() => uploadRef.current?.click()}>
            {t('admin.cms.media.upload')}
          </Button>
        </div>
      ) : (
        <>
          <p className="text-caption text-ink-muted">
            {t('admin.cms.media.count', { count: assets.length })}
          </p>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {assets.map((asset) => {
              const row = asset as MediaAssetRow;
              const alt = getLocalized(asset.alt, lang);
              return (
                <li
                  key={asset.id}
                  className="group flex min-w-0 flex-col overflow-hidden rounded-card border border-border-subtle bg-surface shadow-1 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:border-border-strong hover:shadow-2 motion-reduce:transform-none"
                >
                  <button
                    type="button"
                    onClick={() => openEdit(asset)}
                    className="block aspect-[4/3] w-full overflow-hidden bg-surface-muted text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
                    aria-label={alt || asset.filename}
                  >
                    <LumexImage
                      src={asset.url}
                      alt={alt || asset.filename}
                      fit="contain"
                      className="size-full transition-transform duration-(--motion-drawer) group-hover:scale-[1.03] motion-reduce:transform-none"
                      sizes="(max-width: 640px) 100vw, (max-width: 1280px) 50vw, 33vw"
                    />
                  </button>
                  <div className="flex flex-1 flex-col gap-2 p-4">
                    <p className="break-all text-small font-semibold text-ink">{asset.filename}</p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="secondary" className="text-micro">
                        {t(FOLDER_LABEL_KEYS[row.folder ?? 'general'] ?? FOLDER_LABEL_KEYS.general)}
                      </Badge>
                      {asset.width && asset.height ? (
                        <span className="font-mono text-micro text-ink-muted">
                          {asset.width}×{asset.height}
                        </span>
                      ) : null}
                    </div>
                    <p className="line-clamp-2 text-caption text-ink-muted">
                      {alt || t('admin.cms.media.altMissing')}
                    </p>
                    {!asset.alt.hy.trim() || !asset.alt.ru.trim() ? (
                      <p className="text-caption text-status-warning">
                        {t('admin.cms.media.altLocaleMissing')}
                      </p>
                    ) : null}
                    <div className="mt-auto flex flex-wrap items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="[@media(pointer:coarse)]:size-11"
                        onClick={() => openEdit(asset)}
                        aria-label={t('admin.website.media.editTitle')}
                        title={t('admin.website.media.editTitle')}
                      >
                        <Pencil className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="[@media(pointer:coarse)]:size-11"
                        onClick={() => {
                          setReplaceTarget(asset);
                          replaceRef.current?.click();
                        }}
                        aria-label={t('admin.website.media.replace')}
                        title={t('admin.website.media.replace')}
                      >
                        <RefreshCw className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="text-ink-muted hover:bg-status-danger/10 hover:text-status-danger [@media(pointer:coarse)]:size-11"
                        onClick={() => setDeleteTarget(asset)}
                        aria-label={t('admin.cms.media.delete')}
                        title={t('admin.cms.media.delete')}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <Dialog
        open={editTarget !== null}
        onOpenChange={(open) => {
          if (!open && !updateMutation.isPending) setEditTarget(null);
        }}
      >
        <DialogContent width="xl" showCloseButton={!updateMutation.isPending} className="lumex-admin-surface">
          <DialogHeader>
            <DialogTitle>{t('admin.website.media.editTitle')}</DialogTitle>
            <DialogDescription className="break-all">{editTarget?.filename}</DialogDescription>
          </DialogHeader>
          <DialogBody className="pt-0 space-y-4">
            {editTarget ? (
              <div className="max-h-56 overflow-hidden rounded-control border border-border-subtle bg-surface-muted">
                <LumexImage
                  src={editTarget.url}
                  alt={getLocalized(editTarget.alt, lang) || editTarget.filename}
                  fit="contain"
                  className="max-h-56 w-full"
                  sizes="(max-width: 640px) 100vw, 600px"
                />
              </div>
            ) : null}
            <LocalizedField
              idPrefix="media-alt"
              label={t('admin.cms.media.alt')}
              value={altDraft}
              onChange={setAltDraft}
              multiline
              rows={2}
            />
            <fieldset className="space-y-2">
              <legend className="text-small font-medium text-ink">
                {t('admin.website.media.moveTo')}
              </legend>
              <div className="flex flex-wrap gap-2">
                {MEDIA_FOLDERS.map((value) => (
                  <label
                    key={value}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control border border-border-subtle bg-surface px-3 text-caption font-medium text-ink has-checked:border-lime-700 has-checked:bg-lime-50 has-checked:text-lime-800"
                  >
                    <input
                      type="radio"
                      name="media-folder"
                      value={value}
                      checked={folderDraft === value}
                      onChange={() => setFolderDraft(value)}
                      className="size-4 accent-lime-700"
                    />
                    {t(FOLDER_LABEL_KEYS[value])}
                  </label>
                ))}
              </div>
            </fieldset>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setEditTarget(null)}
              disabled={updateMutation.isPending}
            >
              {t('admin.common.cancel')}
            </Button>
            <Button type="button" onClick={() => void handleSaveEdit()} loading={updateMutation.isPending}>
              {t('admin.common.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={inUse ? t('admin.website.media.inUseTitle') : t('admin.cms.media.delete')}
        description={
          usageQuery.isFetching
            ? t('common.loading')
            : inUse
              ? t('admin.website.media.inUseText')
              : t('admin.cms.media.deleteText')
        }
        confirmLabel={inUse ? t('admin.common.close') : t('admin.common.delete')}
        variant={inUse ? 'default' : 'destructive'}
        loading={deleteMutation.isPending}
        onConfirm={() => {
          // Usage protection is stated before the attempt: the server also refuses
          // with MEDIA_IN_USE, but an operator should never start a doomed delete.
          if (inUse) {
            setDeleteTarget(null);
            return;
          }
          void handleDelete();
        }}
      >
        {inUse && (
          <ul className="mt-2 space-y-1">
            {usageLabels.map((label) => (
              <li key={label} className="text-caption text-ink-secondary">
                {label}
              </li>
            ))}
          </ul>
        )}
      </ConfirmDialog>
    </div>
  );
}
