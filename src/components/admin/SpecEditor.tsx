import { Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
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

  const handleRemove = (index: number) => {
    if (specs.length <= 1) return;
    onChange(specs.filter((_, idx) => idx !== index));
  };

  return (
    <div className="space-y-3">
      <div className="space-y-2.5">
        {specs.map((spec, idx) => (
          <div
            key={idx}
            className="grid grid-cols-1 gap-2 rounded-lg border border-lumex-mist bg-lumex-sand/35 p-3 sm:grid-cols-12 sm:items-end"
          >
            <div className="space-y-1 sm:col-span-3">
              <Label className="text-caption">{t('admin.products.form.specKeyHy')}</Label>
              <Input
                value={spec.key.hy}
                onChange={(e) => handleFieldChange(idx, 'key', 'hy', e.target.value)}
                placeholder="Հզորություն"
              />
            </div>
            <div className="space-y-1 sm:col-span-3">
              <Label className="text-caption">{t('admin.products.form.specKeyRu')}</Label>
              <Input
                value={spec.key.ru}
                onChange={(e) => handleFieldChange(idx, 'key', 'ru', e.target.value)}
                placeholder="Мощность"
              />
            </div>
            <div className="space-y-1 sm:col-span-3">
              <Label className="text-caption">{t('admin.products.form.specValHy')}</Label>
              <Input
                value={spec.value.hy}
                onChange={(e) => handleFieldChange(idx, 'value', 'hy', e.target.value)}
                placeholder="1200 Վտ"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label className="text-caption">{t('admin.products.form.specValRu')}</Label>
              <Input
                value={spec.value.ru}
                onChange={(e) => handleFieldChange(idx, 'value', 'ru', e.target.value)}
                placeholder="1200 Вт"
              />
            </div>
            <div className="flex justify-end sm:col-span-1">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => handleRemove(idx)}
                disabled={specs.length <= 1}
                aria-label={t('admin.common.delete')}
                className="text-lumex-error hover:bg-lumex-error/10"
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2">
        <Button type="button" variant="outline" size="sm" onClick={handleAdd}>
          <Plus className="size-4" />
          <span>{t('admin.products.form.addSpec')}</span>
        </Button>
        {error && <p className="text-caption text-lumex-error">{error}</p>}
      </div>
    </div>
  );
}
