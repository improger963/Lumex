import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FolderTree, ImagePlus, Search, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { LumexImage } from '../common/LumexImage';
import { InlineProgressTrack } from '../common/MotionPrimitives';
import { cn } from '../../lib/utils';
import { useCreateMediaAsset, useMediaAssets } from '../../hooks/useContent';
import type { MediaAsset } from '../../services/types';

/**
 * Direct image field for the Admin category editor.
 *
 * The stored value is the public media URL (the same string the storefront reads
 * from `category.image`), so an upload, a library pick or a pasted URL all funnel
 * through one source of truth. Files are pushed through the existing Laravel media
 * pipeline (`/api/v1/admin/media`), which stores the bytes on the public disk and
 * writes an aspect-preserving WebP derivative — optimization happens server-side,
 * never by distorting or cropping the operator's artwork.
 */

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const ACCEPT_ATTR = 'image/jpeg,image/png,image/webp';

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('read_failed'));
    reader.readAsDataURL(file);
  });
}

type CategoryImageFieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  hint?: string;
  error?: string;
  alt?: string;
  required?: boolean;
};

export function CategoryImageField({
  id,
  label,
  value,
  onChange,
  hint,
  error,
  alt,
  required = false,
}: CategoryImageFieldProps) {
  const { t } = useTranslation();
  const assetsQuery = useMediaAssets();
  const createMutation = useCreateMediaAsset();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  // Instant local paint while the optimized asset is still traveling back.
  const [pendingPreview, setPendingPreview] = useState('');

  const assets = assetsQuery.data ?? [];
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return assets;
    return assets.filter((asset) =>
      asset.filename.toLowerCase().includes(needle),
    );
  }, [assets, search]);

  const displayUrl = uploading && pendingPreview ? pendingPreview : value;

  const handleFiles = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (!ACCEPTED_TYPES.includes(file.type)) {
      toast.error(t('admin.cms.media.sizeHint'));
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      toast.error(t('admin.cms.media.sizeHint'));
      return;
    }
    setUploading(true);
    setPendingPreview('');
    try {
      const dataUrl = await readAsDataUrl(file);
      setPendingPreview(dataUrl);
      const asset = await createMutation.mutateAsync({
        // The File is what the server stores; the data URL only feeds the preview
        // and the legacy demo path. mediaTransport picks the real bytes.
        file,
        url: dataUrl,
        filename: file.name,
        alt: { hy: '', ru: '' },
        folder: 'categories',
      });
      onChange(asset.url);
      toast.success(t('admin.cms.media.uploaded'));
    } catch {
      toast.error(t('admin.cms.media.uploadFailed'));
    } finally {
      setUploading(false);
      setPendingPreview('');
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const pick = (asset: MediaAsset) => {
    onChange(asset.url);
    setPickerOpen(false);
    setSearch('');
  };

  const openFilePicker = () => {
    if (!uploading) inputRef.current?.click();
  };

  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={`${id}-url`} className="text-small font-medium text-ink">
        {label}
        {required && <span className="ml-1 text-status-danger">*</span>}
      </Label>

      {/* Preview / drag-and-drop target: click to browse, drop to replace. */}
      <div
        role="button"
        tabIndex={0}
        aria-label={t('admin.products.form.dropImages')}
        onClick={openFilePicker}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openFilePicker();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          void handleFiles(e.dataTransfer.files);
        }}
        className={cn(
          'relative aspect-[4/3] w-full max-w-xs cursor-pointer overflow-hidden rounded-category border-2 border-dashed transition-[border-color,background-color] duration-(--motion-button) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700',
          dragOver
            ? 'border-lime-700 bg-lime-50/70'
            : value
              ? 'border-border-subtle bg-surface-muted hover:border-lime-700'
              : 'border-border-strong bg-surface-muted/60 hover:border-lime-700',
        )}
      >
        {displayUrl ? (
          <LumexImage
            src={displayUrl}
            alt={alt || t('admin.categories.image')}
            fallbackIcon={FolderTree}
            fit="cover"
            width={1200}
            height={900}
            sizes="(max-width: 640px) 100vw, 320px"
            className="size-full"
          />
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-2 px-4 text-center">
            <ImagePlus className="size-7 text-ink-subtle" aria-hidden="true" />
            <p className="text-caption text-ink-muted">
              {t('admin.products.form.dropImages')}
            </p>
          </div>
        )}

        {uploading && (
          <div className="absolute inset-0 flex items-center justify-center bg-surface/75 text-caption font-medium text-ink">
            {t('admin.cms.mediaPicker.uploading')}
          </div>
        )}
      </div>
      <InlineProgressTrack active={uploading} label={t('admin.cms.mediaPicker.uploading')} />

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="h-11"
          disabled={uploading}
          onClick={openFilePicker}
        >
          <Upload className="size-4" aria-hidden="true" />
          <span>
            {uploading
              ? t('admin.cms.mediaPicker.uploading')
              : value
                ? t('admin.cms.mediaPicker.replace')
                : t('admin.cms.mediaPicker.upload')}
          </span>
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="h-11"
          onClick={() => setPickerOpen(true)}
        >
          <ImagePlus className="size-4" aria-hidden="true" />
          <span>{t('admin.cms.mediaPicker.choose')}</span>
        </Button>
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-11 text-ink-muted"
            disabled={uploading}
            onClick={() => onChange('')}
          >
            <X className="size-4" aria-hidden="true" />
            <span>{t('admin.cms.mediaPicker.clear')}</span>
          </Button>
        )}
      </div>

      {/* URL remains an optional alternative and mirrors the same field value. */}
      <Input
        id={`${id}-url`}
        type="url"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t('admin.products.form.imageUrlPlaceholder')}
        aria-label={t('admin.products.form.imageUrlPlaceholder')}
      />

      <p className="text-caption text-ink-muted">
        {hint ?? t('admin.categories.artworkHint')}
      </p>
      <p className="text-caption text-ink-muted">{t('admin.cms.media.sizeHint')}</p>

      {error && (
        <p className="text-small text-lumex-error-text" role="alert">
          {error}
        </p>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT_ATTR}
        className="hidden"
        aria-label={`${label} — ${t('admin.cms.mediaPicker.upload')}`}
        onChange={(e) => void handleFiles(e.target.files)}
      />

      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent width="2xl" className="lumex-admin-surface">
          <DialogHeader>
            <DialogTitle>{t('admin.cms.mediaPicker.title')}</DialogTitle>
            <DialogDescription>
              {t('admin.cms.mediaPicker.description')}
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="overflow-y-hidden pt-0">
            <div className="relative shrink-0">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-subtle"
                aria-hidden="true"
              />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('admin.cms.mediaPicker.search')}
                aria-label={t('admin.cms.mediaPicker.search')}
                className="pl-9"
              />
            </div>

            {assetsQuery.isLoading ? (
              <p className="py-6 text-center text-small text-ink-muted">
                {t('common.loading')}
              </p>
            ) : filtered.length === 0 ? (
              <p className="py-6 text-center text-small text-ink-muted">
                {t('admin.cms.mediaPicker.empty')}
              </p>
            ) : (
              <ul className="grid min-h-0 flex-1 grid-cols-2 gap-3 overflow-y-auto overscroll-contain sm:grid-cols-3 md:grid-cols-4">
                {filtered.map((asset) => (
                  <li key={asset.id}>
                    <button
                      type="button"
                      onClick={() => pick(asset)}
                      aria-pressed={Boolean(value) && asset.url === value}
                      className={cn(
                        'group block w-full overflow-hidden rounded-control border bg-surface text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700',
                        value && asset.url === value
                          ? 'border-lime-700 ring-2 ring-lime-700/25'
                          : 'border-border-subtle hover:border-lime-700',
                      )}
                    >
                      <span className="block aspect-[4/3] w-full bg-surface-muted">
                        <LumexImage
                          src={asset.url}
                          alt=""
                          width={320}
                          height={240}
                          fit="cover"
                          sizes="(max-width: 640px) 45vw, 200px"
                          className="size-full"
                        />
                      </span>
                      <span className="block truncate px-2 py-1.5 text-micro text-ink-muted">
                        {asset.filename}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </div>
  );
}
