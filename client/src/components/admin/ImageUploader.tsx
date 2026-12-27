import { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ImagePlus, Replace, Star, Trash2, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { cn } from '../../lib/utils';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { LumexImage } from '../common/LumexImage';
import { ProductImageViewer } from '../common/ProductImageViewer';
import { InlineProgressTrack } from '../common/MotionPrimitives';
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
  const [replaceIndex, setReplaceIndex] = useState<number | null>(null);
  const [replacementUrl, setReplacementUrl] = useState('');
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [viewerIdx, setViewerIdx] = useState<number | null>(null);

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

    setUploadingFiles(true);
    try {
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
    } finally {
      setUploadingFiles(false);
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
          'flex cursor-pointer flex-col items-center justify-center rounded-card border-2 border-dashed px-4 py-6 text-center transition-[colors,transform] duration-(--motion-button) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700',
          draggingOver
            ? 'scale-[1.01] border-lime-700 bg-lime-50/70 motion-reduce:scale-100'
            : 'border-border-strong bg-surface-muted/60 hover:border-lime-700',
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
        <div className="mb-3 text-ink">
          <Upload className="size-5" />
        </div>
        <p className="text-small font-semibold text-ink">
          {uploadingFiles ? t('admin.cms.mediaPicker.uploading') : t('admin.products.form.dropImages')}
        </p>
        <p className="mt-1 text-caption text-ink-muted">
          {t('admin.products.form.imageLimitHint')}
        </p>
      </div>
      <InlineProgressTrack active={uploadingFiles} label={t('admin.cms.mediaPicker.uploading')} />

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

      <p className="border-l-2 border-lime-300 pl-3 text-caption text-ink-secondary">
        {t('admin.products.form.photoGuidance')}
      </p>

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
                'group relative overflow-hidden rounded-card border bg-surface shadow-1 transition-[transform,opacity,border-color] duration-(--motion-button)',
                idx === 0 ? 'border-lime-700 ring-2 ring-lime-700/20' : 'border-border-subtle',
                dragIdx === idx && 'scale-[0.98] opacity-60 ring-2 ring-lime-600 motion-reduce:scale-100',
              )}
            >
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  setViewerIdx(idx);
                }}
                aria-label={t('product.openGallery', { name: `#${idx + 1}` })}
                className="block aspect-square w-full cursor-zoom-in bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lime-700"
              >
                <LumexImage
                  src={src}
                  alt={`#${idx + 1}`}
                  width={400}
                  height={400}
                  fit="contain"
                  sizes="(max-width: 640px) 45vw, 220px"
                  className="size-full"
                />
              </button>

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
                    onClick={() => { setReplaceIndex(idx); setReplacementUrl(src); }}
                    aria-label={t('admin.cms.mediaPicker.replace')}
                    title={t('admin.cms.mediaPicker.replace')}
                  >
                    <Replace className="size-4" aria-hidden="true" />
                  </Button>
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
                      <Star className="size-4 text-lime-700" />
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

      <ProductImageViewer
        open={viewerIdx !== null}
        onOpenChange={(open) => { if (!open) setViewerIdx(null); }}
        images={images}
        index={viewerIdx ?? 0}
        onIndexChange={setViewerIdx}
      />
      <Dialog open={replaceIndex !== null} onOpenChange={(open) => { if (!open) setReplaceIndex(null); }}>
        <DialogContent width="lg" className="lumex-admin-surface">
          <DialogHeader><DialogTitle>{t('admin.cms.mediaPicker.replace')}</DialogTitle></DialogHeader>
          <DialogBody className="pt-0">
          <LumexImage src={replacementUrl} alt={t('admin.cms.mediaPicker.replace')} fit="contain" className="aspect-square max-h-64 w-full bg-surface-muted" />
          <Input type="url" value={replacementUrl} onChange={(event) => setReplacementUrl(event.target.value)} aria-label={t('admin.products.form.imageUrlPlaceholder')} />
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setReplaceIndex(null)}>{t('common.cancel')}</Button>
            <Button type="button" onClick={() => {
              const clean = replacementUrl.trim();
              if (!clean || (!clean.startsWith('data:image/') && !clean.startsWith('/') && !/^https?:\/\/.+/.test(clean))) {
                toast.error(t('validation.urlInvalid'));
                return;
              }
              if (replaceIndex !== null) onChange(images.map((image, index) => index === replaceIndex ? clean : image));
              setReplaceIndex(null);
            }}>{t('common.save')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
