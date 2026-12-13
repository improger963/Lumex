import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import type { ProductSpec } from '../../services/types';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';

type SpecEditorProps = {
  specs: ProductSpec[];
  onChange: (next: ProductSpec[]) => void;
  error?: string;
};

export function SpecEditor({ specs, onChange, error }: SpecEditorProps) {
  const { t } = useTranslation();
  const prefersReduced = useLumexReducedMotion();

  const handleFieldChange = (
    index: number,
    part: 'key' | 'value',
    locale: 'hy' | 'ru',
    val: string,
  ) => {
    const next = specs.map((row, idx) =>
      idx === index
        ? {
            ...row,
            [part]: {
              ...row[part],
              [locale]: val,
            },
          }
        : row,
    );
    onChange(next);
  };

  const handleAdd = () => {
    onChange([
      ...specs,
      {
        key: { hy: '', ru: '' },
        value: { hy: '', ru: '' },
      },
    ]);
  };

  const handleMove = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= specs.length) return;
    const next = [...specs];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onChange(next);
  };

  const handleRemove = (index: number) => {
    if (specs.length <= 1) return;
    onChange(specs.filter((_, idx) => idx !== index));
  };

  return (
    <div className="space-y-3">
      <div className="space-y-3">
        <AnimatePresence initial={false}>
          {specs.map((spec, idx) => (
            <motion.div
              key={idx}
              initial={prefersReduced ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? { opacity: 1 } : { opacity: 0, y: -4 }}
              transition={{ duration: prefersReduced ? 0 : MOTION_DURATION.micro, ease: LUMEX_EASE }}
              className="grid grid-cols-1 gap-3 rounded-control border border-border-subtle bg-surface-muted/60 p-3 sm:grid-cols-12 sm:items-end"
            >
              <div className="space-y-1 sm:col-span-3">
                <Label htmlFor={`spec-${idx}-key-hy`} className="text-caption text-ink-muted">
                  {t('admin.products.form.specKeyHy')}
                </Label>
                <Input
                  id={`spec-${idx}-key-hy`}
                  value={spec.key.hy}
                  onChange={(e) => handleFieldChange(idx, 'key', 'hy', e.target.value)}
                  placeholder="Հզորություն"
                  className="h-10 sm:h-9"
                />
              </div>
              <div className="space-y-1 sm:col-span-3">
                <Label htmlFor={`spec-${idx}-key-ru`} className="text-caption text-ink-muted">
                  {t('admin.products.form.specKeyRu')}
                </Label>
                <Input
                  id={`spec-${idx}-key-ru`}
                  value={spec.key.ru}
                  onChange={(e) => handleFieldChange(idx, 'key', 'ru', e.target.value)}
                  placeholder="Мощность"
                  className="h-10 sm:h-9"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor={`spec-${idx}-val-hy`} className="text-caption text-ink-muted">
                  {t('admin.products.form.specValHy')}
                </Label>
                <Input
                  id={`spec-${idx}-val-hy`}
                  value={spec.value.hy}
                  onChange={(e) => handleFieldChange(idx, 'value', 'hy', e.target.value)}
                  placeholder="1200 Վտ"
                  className="h-10 sm:h-9"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor={`spec-${idx}-val-ru`} className="text-caption text-ink-muted">
                  {t('admin.products.form.specValRu')}
                </Label>
                <Input
                  id={`spec-${idx}-val-ru`}
                  value={spec.value.ru}
                  onChange={(e) => handleFieldChange(idx, 'value', 'ru', e.target.value)}
                  placeholder="1200 Вт"
                  className="h-10 sm:h-9"
                />
              </div>
              <div className="flex items-center justify-end gap-1 sm:col-span-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="[@media(pointer:coarse)]:size-11"
                  onClick={() => handleMove(idx, -1)}
                  disabled={idx === 0}
                  aria-label={t('admin.products.form.moveUp')}
                  title={t('admin.products.form.moveUp')}
                >
                  <ArrowUp className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="[@media(pointer:coarse)]:size-11"
                  onClick={() => handleMove(idx, 1)}
                  disabled={idx === specs.length - 1}
                  aria-label={t('admin.products.form.moveDown')}
                  title={t('admin.products.form.moveDown')}
                >
                  <ArrowDown className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => handleRemove(idx)}
                  disabled={specs.length <= 1}
                  aria-label={t('admin.common.delete')}
                  className="text-lumex-error-text hover:bg-status-danger/10 [@media(pointer:coarse)]:size-11"
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <div className="flex items-center justify-between gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={handleAdd}>
          <Plus className="size-4" />
          <span>{t('admin.products.form.addSpec')}</span>
        </Button>
        {error && <p className="text-caption text-lumex-error-text">{error}</p>}
      </div>
    </div>
  );
}
