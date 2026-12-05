import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

type PriceRangeProps = {
  minPrice?: number;
  maxPrice?: number;
  onChange: (min?: number, max?: number) => void;
};

export function PriceRange({ minPrice, maxPrice, onChange }: PriceRangeProps) {
  const { t } = useTranslation();
  const [minText, setMinText] = useState(
    minPrice !== undefined ? String(minPrice) : '',
  );
  const [maxText, setMaxText] = useState(
    maxPrice !== undefined ? String(maxPrice) : '',
  );
  const [error, setError] = useState(false);

  useEffect(() => {
    setMinText(minPrice !== undefined ? String(minPrice) : '');
  }, [minPrice]);

  useEffect(() => {
    setMaxText(maxPrice !== undefined ? String(maxPrice) : '');
  }, [maxPrice]);

  const parsedMin = minText.trim() !== '' ? Number(minText) : undefined;
  const parsedMax = maxText.trim() !== '' ? Number(maxText) : undefined;

  const isInvalid =
    parsedMin !== undefined &&
    parsedMax !== undefined &&
    Number.isFinite(parsedMin) &&
    Number.isFinite(parsedMax) &&
    parsedMin > parsedMax;

  const applyRange = (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (isInvalid) {
      setError(true);
      return;
    }
    setError(false);
    const validMin =
      parsedMin !== undefined && Number.isFinite(parsedMin) && parsedMin >= 0
        ? parsedMin
        : undefined;
    const validMax =
      parsedMax !== undefined && Number.isFinite(parsedMax) && parsedMax >= 0
        ? parsedMax
        : undefined;
    onChange(validMin, validMax);
  };

  return (
    <form onSubmit={applyRange} className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <label
            htmlFor="filter-price-min"
            className="block text-caption text-ink-muted"
          >
            {t('catalog.filters.priceMin')}
          </label>
          <Input
            id="filter-price-min"
            type="number"
            min={0}
            step={500}
            inputMode="numeric"
            value={minText}
            onChange={(e) => {
              setMinText(e.target.value);
              if (error) setError(false);
            }}
            placeholder="0"
            className="h-10 font-mono text-base tabular-nums md:text-small"
          />
        </div>
        <div className="space-y-1">
          <label
            htmlFor="filter-price-max"
            className="block text-caption text-ink-muted"
          >
            {t('catalog.filters.priceMax')}
          </label>
          <Input
            id="filter-price-max"
            type="number"
            min={0}
            step={500}
            inputMode="numeric"
            value={maxText}
            onChange={(e) => {
              setMaxText(e.target.value);
              if (error) setError(false);
            }}
            placeholder="250000"
            className="h-10 font-mono text-base tabular-nums md:text-small"
          />
        </div>
      </div>

      {(error || isInvalid) && (
        <p className="text-caption text-status-danger">
          {t('catalog.filters.priceRangeError')}
        </p>
      )}

      <Button
        type="submit"
        size="sm"
        variant="secondary"
        className="w-full"
        disabled={isInvalid}
      >
        {t('common.apply')}
      </Button>
    </form>
  );
}
