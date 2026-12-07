import { useEffect, useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { formatAmd } from '../../lib/utils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

type PriceRangeProps = {
  minPrice?: number;
  maxPrice?: number;
  priceCeiling?: number;
  onChange: (min?: number, max?: number) => void;
};

export function PriceRange({ minPrice, maxPrice, priceCeiling, onChange }: PriceRangeProps) {
  const { t } = useTranslation();
  const idPrefix = useId();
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

  const sliderMinValue = parsedMin !== undefined && Number.isFinite(parsedMin)
    ? Math.max(0, parsedMin)
    : 0;
  const sliderMaxValue = parsedMax !== undefined && Number.isFinite(parsedMax)
    ? Math.max(0, parsedMax)
    : undefined;
  const sliderMax = Math.ceil(
    Math.max(priceCeiling ?? 0, sliderMinValue, sliderMaxValue ?? 0) / 500,
  ) * 500;

  return (
    <form onSubmit={applyRange} className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <label
            htmlFor={`${idPrefix}-price-min`}
            className="block text-caption text-ink-muted"
          >
            {t('catalog.filters.priceMin')}
          </label>
          <Input
            id={`${idPrefix}-price-min`}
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
            aria-invalid={error || isInvalid}
            aria-describedby={error || isInvalid ? `${idPrefix}-error` : undefined}
            className="h-11 min-w-0 px-2 font-sans text-base tabular-nums md:text-base"
          />
        </div>
        <div className="space-y-1">
          <label
            htmlFor={`${idPrefix}-price-max`}
            className="block text-caption text-ink-muted"
          >
            {t('catalog.filters.priceMax')}
          </label>
          <Input
            id={`${idPrefix}-price-max`}
            type="number"
            min={0}
            step={500}
            inputMode="numeric"
            value={maxText}
            onChange={(e) => {
              setMaxText(e.target.value);
              if (error) setError(false);
            }}
            placeholder={priceCeiling ? String(priceCeiling) : undefined}
            aria-invalid={error || isInvalid}
            aria-describedby={error || isInvalid ? `${idPrefix}-error` : undefined}
            className="h-11 min-w-0 px-2 font-sans text-base tabular-nums md:text-base"
          />
        </div>
      </div>

      {sliderMax > 0 && (
        <div className="grid grid-cols-2 gap-3">
          <input
            type="range"
            min={0}
            max={sliderMax}
            step={500}
            value={sliderMinValue}
            aria-label={t('catalog.filters.priceMin')}
            aria-valuetext={formatAmd(sliderMinValue)}
            onChange={(event) => {
              setMinText(String(Math.min(Number(event.target.value), sliderMaxValue ?? sliderMax)));
              setError(false);
            }}
            className="h-11 w-full min-w-0 cursor-pointer accent-emerald-700"
          />
          <input
            type="range"
            min={0}
            max={sliderMax}
            step={500}
            value={sliderMaxValue ?? sliderMax}
            aria-label={t('catalog.filters.priceMax')}
            aria-valuetext={formatAmd(sliderMaxValue ?? sliderMax)}
            onChange={(event) => {
              setMaxText(String(Math.max(Number(event.target.value), sliderMinValue)));
              setError(false);
            }}
            className="h-11 w-full min-w-0 cursor-pointer accent-emerald-700"
          />
        </div>
      )}

      {(error || isInvalid) && (
        <p id={`${idPrefix}-error`} role="alert" className="text-caption text-status-danger">
          {t('catalog.filters.priceRangeError')}
        </p>
      )}

      <Button
        type="submit"
        size="sm"
        variant="secondary"
        className="min-h-11 w-full"
        disabled={isInvalid}
      >
        {t('common.apply')}
      </Button>
    </form>
  );
}
