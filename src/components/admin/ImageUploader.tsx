import { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ImagePlus, Star, Trash2, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { cn } from '../../lib/utils';
import { STUDIO_IMAGES_POOL } from '../../lib/studioImages';
import { LumexImage } from '../common/LumexImage';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

type ImageUploaderProps = {
  images: string[];
  onChange: (next: string[]) => void;
  maxImages?: number;
  error?: string;
};

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function ImageUploader({
  images,
  onChange,
  maxImages = 6,
  error,
}: ImageUploaderProps) {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [draggingOver, setDraggingOver] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [urlInput, setUrlInput] = useState('');

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const remaining = maxImages - images.length;
    if (remaining <= 0) {
      toast.warning(t('admin.products.form.maxImagesWarning'));
      return;
    }

    const picked = Array.from(fileList).slice(0, remaining);
    if (fileList.length > remaining) {
      toast.warning(t('admin.products.form.maxImagesWarning'));
    }

    const nextUrls: string[] = [];
    for (const file of picked) {
      if (!file.type.startsWith('image/')) continue;
      if (file.size > 1024 * 1024) {
        toast.warning(t('admin.products.form.largeFileWarning'));
      }
      const dataUrl = await readFileAsDataUrl(file);
      nextUrls.push(dataUrl);
    }

    if (nextUrls.length > 0) {
      onChange([...images, ...nextUrls]);
    }
  };

  const handleAddUrl = () => {
    const clean = urlInput.trim();
    if (!clean) return;
    if (images.length >= maxImages) {
      toast.warning(t('admin.products.form.maxImagesWarning'));
      return;
    }
    if (
      !clean.startsWith('data:image/') &&
      !clean.startsWith('/') &&
      !/^https?:\/\/.+/.test(clean)
    ) {
      toast.error(t('validation.urlInvalid'));
      return;
    }
    onChange([...images, clean]);
    setUrlInput('');
  };

  const handleSetPrimary = (idx: number) => {
    if (idx === 0) return;
    const next = [...images];
    const [picked] = next.splice(idx, 1);
    next.unshift(picked);
    onChange(next);
  };

  const handleMove = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= images.length) return;
    const next = [...images];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    onChange(next);
  };

  const handleRemove = (idx: number) => {
    onChange(images.filter((_, i) => i !== idx));
  };

  const handleItemDrop = (targetIdx: number) => {
    if (dragIdx === null || dragIdx === targetIdx) return;
    const next = [...images];
    const [moved] = next.splice(dragIdx, 1);
    next.splice(targetIdx, 0, moved);
    onChange(next);
    setDragIdx(null);
  };

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDraggingOver(true);
        }}
        onDragLeave={() => setDraggingOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDraggingOver(false);
          void handleFiles(e.dataTransfer.files);
        }}
        onClick={() => fileInputRef.current?.click()}
        aria-label={t('admin.products.form.dropImages')}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        className={cn(
          'flex cursor-pointer flex-col items-center justify-center rounded-card border-2 border-dashed px-4 py-6 text-center transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600',
          draggingOver
            ? 'border-emerald-600 bg-emerald-50/70'
            : 'border-border-strong bg-surface-muted/60 hover:border-emerald-600',
        )}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            void handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
          <Upload className="size-5" />
        </div>
        <p className="text-small font-semibold text-ink">
          {t('admin.products.form.dropImages')}
        </p>
        <p className="mt-1 text-caption text-ink-muted">
          {t('admin.products.form.imageLimitHint')}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Input
          type="url"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder={t('admin.products.form.imageUrlPlaceholder')}
          aria-label={t('admin.products.form.imageUrlPlaceholder')}
          className="min-w-0 flex-1 basis-48"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAddUrl();
            }
          }}
        />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={handleAddUrl}
          disabled={images.length >= maxImages}
          className="h-11 shrink-0"
          aria-label={t('admin.products.form.addImageUrl')}
          title={t('admin.products.form.addImageUrl')}
        >
          <ImagePlus className="size-4" aria-hidden="true" />
          <span className="hidden sm:inline">
            {t('admin.products.form.addImageUrl')}
          </span>
        </Button>
      </div>

      <div className="space-y-2">
        <p className="text-caption font-medium text-ink-muted">
          {t('adminExtra.studioImagePicker')}
        </p>
        <div className="flex flex-wrap gap-2">
          {STUDIO_IMAGES_POOL.map((studioSrc, idx) => {
            const alreadyAdded = images.includes(studioSrc);
            return (
              <button
                key={idx}
                type="button"
                disabled={alreadyAdded || images.length >= maxImages}
                onClick={() => onChange([...images, studioSrc])}
                className={cn(
                  'size-12 overflow-hidden rounded-control border bg-surface p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-45',
                  alreadyAdded
                    ? 'border-emerald-600 ring-2 ring-emerald-600/30'
                    : 'border-border-subtle hover:border-emerald-600',
                )}
                aria-label={`${t('adminExtra.studioImagePicker')} #${idx + 1}`}
              >
                <LumexImage
                  src={studioSrc}
                  alt=""
                  width={96}
                  height={96}
                  fit="contain"
                  sizes="48px"
                  className="size-full"
                />
              </button>
            );
          })}
        </div>
      </div>

      {images.length > 0 && (
        <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 2xl:grid-cols-3">
          {images.map((src, idx) => (
            <div
              key={`${idx}-${src.slice(0, 32)}`}
              draggable
              onDragStart={() => setDragIdx(idx)}
              onDragEnd={() => setDragIdx(null)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => handleItemDrop(idx)}
              className={cn(
                'group relative overflow-hidden rounded-card border bg-surface shadow-1',
                idx === 0 ? 'border-emerald-600 ring-2 ring-emerald-600/20' : 'border-border-subtle',
              )}
            >
              <div className="aspect-square w-full bg-surface p-2">
                <LumexImage
                  src={src}
                  alt={`#${idx + 1}`}
                  width={400}
                  height={400}
                  fit="contain"
                  sizes="(max-width: 640px) 45vw, 220px"
                  className="size-full"
                />
              </div>

              {idx === 0 && (
                <Badge variant="status" className="absolute top-2 left-2 shadow-1">
                  {t('admin.products.form.primaryBadge')}
                </Badge>
              )}

              <div className="flex flex-wrap items-center justify-between gap-1 border-t border-border-subtle bg-surface p-2">
                <div className="flex flex-wrap items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="[@media(pointer:coarse)]:size-11"
                    disabled={idx === 0}
                    onClick={() => handleMove(idx, -1)}
                    aria-label={t('admin.common.moveLeft')}
                    title={t('admin.common.moveLeft')}
                  >
                    <ArrowLeft className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="[@media(pointer:coarse)]:size-11"
                    disabled={idx === images.length - 1}
                    onClick={() => handleMove(idx, 1)}
                    aria-label={t('admin.common.moveRight')}
                    title={t('admin.common.moveRight')}
                  >
                    <ArrowRight className="size-4" />
                  </Button>
                  {idx !== 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      className="[@media(pointer:coarse)]:size-11"
                      onClick={() => handleSetPrimary(idx)}
                      title={t('admin.products.form.setPrimary')}
                      aria-label={t('admin.products.form.setPrimary')}
                    >
                      <Star className="size-4 text-emerald-700" />
                    </Button>
                  )}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => handleRemove(idx)}
                  aria-label={t('admin.common.delete')}
                  className="text-lumex-error-text hover:bg-status-danger/10 [@media(pointer:coarse)]:size-11"
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {error && <p className="text-caption text-lumex-error-text">{error}</p>}
    </div>
  );
}
