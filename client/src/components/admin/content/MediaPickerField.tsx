import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ImagePlus, Search, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog';
import { LumexImage } from '../../common/LumexImage';
import { cn } from '../../../lib/utils';
import { useCreateMediaAsset, useMediaAssets } from '../../../hooks/useContent';
import type { MediaAsset } from '../../../services/types';

/**
 * Media-library image field for the merchandising editors.
 *
 * The stored value is always a media asset id so the upload lives in the same
 * library (and quota) as every other CMS image; `fallbackUrl` renders bundled
 * studio artwork that was seeded without going through the library, so the
 * editor never shows an empty frame for content it does not own yet.
 */

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('read_failed'));
    reader.readAsDataURL(file);
  });
}

export function MediaPickerField({
  id,
  label,
  value,
  fallbackUrl,
  onChange,
  hint,
  required = false,
  previewClassName = 'aspect-[16/9]',
}: {
  id: string;
  label: string;
  value?: string;
  fallbackUrl?: string;
  onChange: (mediaId: string | undefined) => void;
  hint?: string;
  required?: boolean;
  previewClassName?: string;
}) {
  const { t } = useTranslation();
  const assetsQuery = useMediaAssets();
  const createMutation = useCreateMediaAsset();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [uploading, setUploading] = useState(false);

  const assets = assetsQuery.data ?? [];
  const selected = useMemo(
    () => assets.find((asset) => asset.id === value) ?? null,
    [assets, value],
  );
  const previewUrl = selected?.url ?? fallbackUrl ?? '';
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return assets;
    return assets.filter((asset) =>
      asset.filename.toLowerCase().includes(needle),
    );
  }, [assets, search]);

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
    setUploading(true);
    try {
      const url = await readAsDataUrl(file);
      const asset = await createMutation.mutateAsync({
        // The File is what the server stores; the data URL is what the demo
        // stores. mediaTransport picks the one its mode requires.
        file,
        url,
        filename: file.name,
        alt: { hy: '', ru: '' },
      });
      onChange(asset.id);
      toast.success(t('admin.cms.media.uploaded'));
    } catch {
      toast.error(t('admin.cms.media.uploadFailed'));
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const pick = (asset: MediaAsset) => {
    onChange(asset.id);
    setPickerOpen(false);
    setSearch('');
  };

  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={`${id}-pick`} className="text-small font-medium text-ink">
        {label}
        {required && <span className="ml-1 text-status-danger">*</span>}
      </Label>

      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start">
        <div
          className={cn(
            'w-full shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface-muted/60 sm:w-40',
            previewClassName,
          )}
        >
          {previewUrl ? (
            <LumexImage
              src={previewUrl}
              alt={selected ? selected.filename : ''}
              width={480}
              height={320}
              fit="cover"
              sizes="(max-width: 640px) 100vw, 160px"
              className="size-full"
            />
          ) : (
            <div className="flex size-full items-center justify-center text-ink-subtle">
              <ImagePlus className="size-6" aria-hidden="true" />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button
              id={`${id}-pick`}
              type="button"
              variant="secondary"
              size="sm"
              className="h-11"
              onClick={() => setPickerOpen(true)}
            >
              <ImagePlus className="size-4" aria-hidden="true" />
              <span>
                {value
                  ? t('admin.cms.mediaPicker.replace')
                  : t('admin.cms.mediaPicker.choose')}
              </span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-11"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
            >
              <Upload className="size-4" aria-hidden="true" />
              <span>
                {uploading
                  ? t('admin.cms.mediaPicker.uploading')
                  : t('admin.cms.mediaPicker.upload')}
              </span>
            </Button>
            {value && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-11 text-ink-muted"
                onClick={() => onChange(undefined)}
              >
                <X className="size-4" aria-hidden="true" />
                <span>{t('admin.cms.mediaPicker.clear')}</span>
              </Button>
            )}
          </div>
          <p className="text-caption text-ink-muted">
            {selected ? selected.filename : hint}
          </p>
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label={`${label} — ${t('admin.cms.mediaPicker.upload')}`}
        onChange={(e) => void handleFiles(e.target.files)}
      />

      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent width="3xl" className="lumex-admin-surface">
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
                    aria-pressed={asset.id === value}
                    className={cn(
                      'group block w-full overflow-hidden rounded-control border bg-surface text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700',
                      asset.id === value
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
