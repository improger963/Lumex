import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, ImagePlus, Pencil, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPage } from '../../components/admin/AdminPage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { ErrorState } from '../../components/common/ErrorState';
import { getLocalized } from '../../lib/utils';
import { useUiStore } from '../../store/uiStore';
import { LocalizedField } from '../../components/admin/content/contentFields';
import { LumexImage } from '../../components/common/LumexImage';
import { InlineProgressTrack } from '../../components/common/MotionPrimitives';
import { SparkSpinner } from '../../components/common/SparkSpinner';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import {
  useCreateMediaAsset,
  useDeleteMediaAsset,
  useMediaAssets,
  useUpdateMediaAlt,
} from '../../hooks/useContent';
import { ApiError, type LocalizedString, type MediaAsset } from '../../services/types';

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(file);
  });
}

export function MediaLibraryPage() {
  const { t } = useTranslation();
  const lang = useUiStore((state) => state.lang);
  const assetsQuery = useMediaAssets();
  const createMutation = useCreateMediaAsset();
  const updateAltMutation = useUpdateMediaAlt();
  const deleteMutation = useDeleteMediaAsset();

  const inputRef = useRef<HTMLInputElement | null>(null);
  const [altTarget, setAltTarget] = useState<MediaAsset | null>(null);
  const [altDraft, setAltDraft] = useState<LocalizedString>({ hy: '', ru: '' });
  const [deleteTarget, setDeleteTarget] = useState<MediaAsset | null>(null);

  const [search, setSearch] = useState('');
  const assets = (assetsQuery.data ?? []).filter((asset) =>
    `${asset.filename} ${asset.alt.hy} ${asset.alt.ru}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );

  const handleFiles = async (files: FileList | null) => {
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
      // Both payloads travel together and the transport decides: the demo stores
      // the data URL, the server stores the bytes (`MEDIA_FILE_REQUIRED` if the
      // File is missing). Deciding belongs to mediaTransport, not to this screen.
      await createMutation.mutateAsync({
        file,
        url,
        filename: file.name,
        alt: { hy: '', ru: '' },
      });
      toast.success(t('admin.cms.media.uploaded'));
    } catch {
      toast.error(t('admin.cms.media.uploadFailed'));
    } finally {
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const openAltDialog = (asset: MediaAsset) => {
    setAltTarget(asset);
    setAltDraft(asset.alt);
  };

  const handleSaveAlt = async () => {
    if (!altTarget) return;
    try {
      await updateAltMutation.mutateAsync({ id: altTarget.id, alt: altDraft });
      toast.success(t('admin.cms.media.altSaved'));
      setAltTarget(null);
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
          ? (err.details?.usedBy as string[]).join(', ')
          : '';
        toast.error(t('admin.cms.media.inUse', { usedBy }));
      } else {
        toast.error(t('admin.cms.actionError'));
      }
    }
  };

  const copyId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      toast.success(t('admin.cms.media.copied'));
    } catch {
      toast.error(t('admin.cms.actionError'));
    }
  };

  return (
    <AdminPage
      title={t('admin.cms.kinds.media')}
      subtitle={t('admin.cms.media.subtitle')}
      actions={
        <Button
          type="button"
          size="sm"
          onClick={() => inputRef.current?.click()}
          disabled={createMutation.isPending}
        >
          {createMutation.isPending ? (
            <SparkSpinner size={15} />
          ) : (
            <Upload className="size-4" aria-hidden="true" />
          )}
          <span>{t('admin.cms.media.upload')}</span>
        </Button>
      }
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label={t('admin.cms.media.upload')}
        onChange={(e) => void handleFiles(e.target.files)}
      />
      <div className="space-y-3 border-l-2 border-lime-300 pl-4">
        <p className="text-small text-ink-secondary">{t('admin.cms.media.dimensionGuide')}</p>
        <p className="text-caption text-ink-muted">{t('admin.cms.media.sizeHint')}</p>
      </div>
      <Input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('admin.cms.mediaPicker.search')} aria-label={t('admin.cms.mediaPicker.search')} className="max-w-lg" />
      <InlineProgressTrack active={assetsQuery.isFetching && !assetsQuery.isLoading} />

      {assetsQuery.isLoading ? (
        <div className="flex justify-center py-12">
          <SparkSpinner size={22} />
        </div>
      ) : assetsQuery.isError ? (
        <ErrorState onRetry={() => void assetsQuery.refetch()} />
      ) : assets.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-card border border-dashed border-border-strong bg-surface p-10 text-center">
          <ImagePlus className="size-8 text-ink-muted" aria-hidden="true" />
          <p className="text-small text-ink-muted">{t('admin.cms.media.empty')}</p>
          <Button type="button" variant="secondary" size="sm" onClick={() => inputRef.current?.click()}>
            {t('admin.cms.media.upload')}
          </Button>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {assets.map((asset) => (
            <li
              key={asset.id}
              className="group flex min-w-0 flex-col overflow-hidden rounded-card border border-border-subtle bg-surface shadow-1 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:-translate-y-0.5 hover:border-border-strong hover:shadow-2 motion-reduce:transform-none"
            >
              <div className="overflow-hidden">
                <LumexImage
                  src={asset.url}
                  alt={getLocalized(asset.alt, lang) || asset.filename}
                  fit="contain"
                  className="aspect-[4/3] w-full transition-transform duration-(--motion-drawer) group-hover:scale-[1.03] motion-reduce:transform-none"
                  sizes="(max-width: 640px) 100vw, (max-width: 1280px) 50vw, 33vw"
                />
              </div>
              <div className="flex flex-1 flex-col gap-2 p-4">
                <p className="break-all text-small font-semibold text-ink">{asset.filename}</p>
                <p className="truncate font-mono text-micro text-ink-muted">{asset.id}</p>
                <p className="line-clamp-2 text-caption text-ink-muted">
                  {getLocalized(asset.alt, lang) || t('admin.cms.media.altMissing')}
                </p>
                {(!asset.alt.hy.trim() || !asset.alt.ru.trim()) && (
                  <p className="text-caption text-status-warning">{t('admin.cms.media.altLocaleMissing')}</p>
                )}
                <div className="mt-auto flex flex-wrap items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="[@media(pointer:coarse)]:size-11"
                    onClick={() => void copyId(asset.id)}
                    aria-label={t('admin.cms.media.copyId')}
                    title={t('admin.cms.media.copyId')}
                  >
                    <Copy className="size-4" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="[@media(pointer:coarse)]:size-11"
                    onClick={() => openAltDialog(asset)}
                    aria-label={t('admin.cms.media.editAlt')}
                    title={t('admin.cms.media.editAlt')}
                  >
                    <Pencil className="size-4" aria-hidden="true" />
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
          ))}
        </ul>
      )}

      <Dialog open={altTarget !== null} onOpenChange={(open) => { if (!open && !updateAltMutation.isPending) setAltTarget(null); }}>
        <DialogContent width="lg" showCloseButton={!updateAltMutation.isPending} className="lumex-admin-surface">
          <DialogHeader>
            <DialogTitle>{t('admin.cms.media.editAlt')}</DialogTitle>
            <DialogDescription className="break-all">{altTarget?.filename}</DialogDescription>
          </DialogHeader>
          <DialogBody className="pt-0">
            <LocalizedField
              idPrefix="media-alt"
              label={t('admin.cms.media.alt')}
              value={altDraft}
              onChange={setAltDraft}
              multiline
              rows={2}
            />
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setAltTarget(null)} disabled={updateAltMutation.isPending}>
              {t('admin.common.cancel')}
            </Button>
            <Button
              type="button"
              onClick={() => void handleSaveAlt()}
              loading={updateAltMutation.isPending}
            >
              {t('admin.common.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}
        title={t('admin.cms.media.delete')}
        description={t('admin.cms.media.deleteText')}
        confirmLabel={t('admin.common.delete')}
        variant="destructive"
        loading={deleteMutation.isPending}
        onConfirm={() => void handleDelete()}
      />
    </AdminPage>
  );
}
