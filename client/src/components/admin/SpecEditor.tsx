import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Settings2, Trash2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import type {
  CategoryProductAttribute,
  ProductAttributes,
  ProductAttributeType,
  ProductAttributeValue,
  ProductSpec,
} from '../../services/types';
import { api } from '../../services/apiClient';
import { ApiError } from '../../services/types';
import { getLocalized } from '../../lib/utils';
import { useUiStore } from '../../store/uiStore';
import { FieldWrapper } from '../common/FieldWrapper';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';

const ATTRIBUTE_TYPES: ProductAttributeType[] = [
  'text',
  'integer',
  'decimal',
  'boolean',
  'select',
  'multi_select',
  'measurement',
];

function isEmptyAttributeValue(raw: ProductAttributeValue | undefined): boolean {
  if (raw === null || raw === undefined) return true;
  if (typeof raw === 'string') return raw.trim() === '';
  if (Array.isArray(raw)) return raw.length === 0;
  if (typeof raw === 'object') {
    const value = raw.value ?? raw.text;
    return value === null || value === undefined || (typeof value === 'string' && value.trim() === '');
  }
  return false;
}

function defaultValueFor(definition: CategoryProductAttribute): ProductAttributeValue {
  if (definition.type === 'multi_select') return [];
  if (definition.type === 'measurement') return { value: '', unit: definition.unit ?? '' };
  return '';
}

export function validateProductAttributes(definitions: CategoryProductAttribute[], values: ProductAttributes, publishing: boolean): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const definition of definitions) {
    const raw = values[definition.code];
    if (isEmptyAttributeValue(raw)) {
      if (publishing && definition.isRequired) errors[definition.code] = 'productEditor.requiredAttribute';
      continue;
    }
    const value = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw.value ?? raw.text : raw;
    const structured = raw !== null && typeof raw === 'object';
    if ((definition.type !== 'measurement' && definition.type !== 'multi_select' && structured)
      || (definition.type === 'multi_select' && !Array.isArray(raw))) {
      errors[definition.code] = 'productEditor.invalidValue';
      continue;
    }
    if (definition.type === 'integer' || definition.type === 'decimal') {
      const number = Number(value);
      if ((typeof value !== 'number' && typeof value !== 'string') || !Number.isFinite(number) || (definition.type === 'integer' && !Number.isInteger(number))) errors[definition.code] = 'productEditor.invalidNumber';
    } else if (definition.type === 'measurement' && structured) {
      if (Array.isArray(raw) || Object.values(raw).some((entry) => entry !== null && entry !== undefined && typeof entry !== 'string' && typeof entry !== 'number')) errors[definition.code] = 'productEditor.invalidValue';
      else if (raw.value != null && raw.value !== '' && !Number.isFinite(Number(raw.value))) errors[definition.code] = 'productEditor.invalidNumber';
    } else if (definition.type === 'boolean' && typeof value !== 'boolean') {
      errors[definition.code] = 'productEditor.invalidValue';
    } else if (definition.type === 'select' || definition.type === 'multi_select') {
      const selected = Array.isArray(value) ? value : [value];
      if (selected.some((option) => !definition.options?.some((accepted) => accepted.value === option))) errors[definition.code] = 'productEditor.invalidOption';
    }
  }
  return errors;
}

// Native <input type="color"> needs a 7-char #rrggbb; a stored option hex may be
// bare ("rrggbb") or unset. Fall back to a neutral grey placeholder (never a real
// product colour) so the picker always has a valid starting value.
export function swatchInput(value: string | null | undefined): string {
  const raw = (value ?? '').trim();
  const withHash = raw === '' ? '' : raw.startsWith('#') ? raw : `#${raw}`;
  return /^#[0-9a-fA-F]{6}$/.test(withHash) ? withHash : `#${'888888'}`;
}

function OptionManager({ definition, disabled, onRefresh }: {
  definition: CategoryProductAttribute;
  disabled?: boolean;
  onRefresh?: () => void | Promise<void>;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [edits, setEdits] = useState<Record<string, { value: string; hy: string; ru: string; colorHex: string }>>({});
  const [newValue, setNewValue] = useState('');
  const [newHy, setNewHy] = useState('');
  const [newRu, setNewRu] = useState('');
  const [newColorHex, setNewColorHex] = useState('');
  const [busy, setBusy] = useState(false);
  const options = useMemo(
    () => [...(definition.options ?? [])].sort((a, b) => a.order - b.order),
    [definition.options],
  );

  const reportError = (error: unknown) => {
    const code = error instanceof ApiError ? error.code : 'ERROR';
    toast.error(t(`retail.errors.${code}`, { defaultValue: t('common.error') }));
  };

  const addOption = async () => {
    const value = newValue.trim();
    const hy = newHy.trim();
    const ru = newRu.trim();
    if (!value || !hy) {
      toast.error(t('productEditor.optionRequired'));
      return;
    }
    setBusy(true);
    try {
      await api.adminCreateAttributeOption(definition.id, {
        value,
        label: { hy, ru: ru || hy },
        colorHex: newColorHex.trim() ? newColorHex.trim() : null,
        order: options.length ? Math.max(...options.map((option) => option.order)) + 1 : 0,
      });
      setNewValue('');
      setNewHy('');
      setNewRu('');
      setNewColorHex('');
      await onRefresh?.();
      toast.success(t('productEditor.optionSaved'));
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  };

  const saveOption = async (optionId: string) => {
    const option = options.find((entry) => entry.id === optionId);
    const edit = edits[optionId];
    if (!option || !edit) return;
    const value = edit.value.trim();
    const hy = edit.hy.trim();
    const ru = edit.ru.trim();
    if (!value || !hy) {
      toast.error(t('productEditor.optionRequired'));
      return;
    }
    setBusy(true);
    try {
      await api.adminUpdateAttributeOption(definition.id, optionId, {
        value,
        label: { hy, ru: ru || hy },
        colorHex: edit.colorHex.trim() ? edit.colorHex.trim() : null,
      });
      setEdits((previous) => {
        const next = { ...previous };
        delete next[optionId];
        return next;
      });
      await onRefresh?.();
      toast.success(t('productEditor.optionSaved'));
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  };

  const removeOption = async (optionId: string) => {
    setBusy(true);
    try {
      await api.adminDeleteAttributeOption(definition.id, optionId);
      await onRefresh?.();
      toast.success(t('productEditor.optionRemoved'));
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-control border border-border-subtle bg-surface-muted/50">
      <button
        type="button"
        className="flex min-h-10 w-full items-center justify-between gap-2 px-3 text-caption font-medium text-ink-muted hover:text-ink"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="inline-flex items-center gap-2">
          <Settings2 className="size-3.5" aria-hidden="true" />
          {t('productEditor.manageOptions')}
        </span>
        <span className="font-mono tabular-nums">{options.length}</span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-border-subtle p-3">
          {options.length === 0 && <p className="text-caption text-ink-muted">{t('productEditor.noOptions')}</p>}
          {options.map((option) => {
            const edit = edits[option.id] ?? {
              value: option.value,
              hy: option.label.hy,
              ru: option.label.ru,
              colorHex: option.colorHex ?? '',
            };
            const updateEdit = (patch: Partial<typeof edit>) => {
              setEdits((previous) => ({ ...previous, [option.id]: { ...edit, ...patch } }));
            };
            return (
              <div key={option.id} className="grid grid-cols-1 gap-2 sm:grid-cols-[auto_1fr_1fr_1fr_auto] sm:items-end">
                <input
                  type="color"
                  aria-label={t('adminExtra.variantColor')}
                  value={swatchInput(edit.colorHex)}
                  disabled={disabled || busy}
                  onChange={(event) => updateEdit({ colorHex: event.target.value })}
                  className="h-9 w-10 shrink-0 cursor-pointer rounded-control border border-border-strong bg-surface p-0.5 disabled:cursor-not-allowed"
                />
                <Input
                  aria-label={t('productEditor.optionValue')}
                  value={edit.value}
                  disabled={disabled || busy}
                  onChange={(event) => updateEdit({ value: event.target.value })}
                  className="h-9 font-mono"
                />
                <Input
                  aria-label={t('productEditor.optionLabelHy')}
                  value={edit.hy}
                  disabled={disabled || busy}
                  onChange={(event) => updateEdit({ hy: event.target.value })}
                  className="h-9"
                />
                <Input
                  aria-label={t('productEditor.optionLabelRu')}
                  value={edit.ru}
                  disabled={disabled || busy}
                  onChange={(event) => updateEdit({ ru: event.target.value })}
                  className="h-9"
                />
                <div className="flex items-center justify-end gap-1">
                  {edits[option.id] && (
                    <Button
                      type="button"
                      size="xs"
                      variant="secondary"
                      disabled={disabled || busy}
                      onClick={() => void saveOption(option.id)}
                    >
                      {t('adminExtra.inlineSave')}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={t('admin.common.delete')}
                    disabled={disabled || busy}
                    onClick={() => void removeOption(option.id)}
                    className="text-lumex-error-text hover:bg-status-danger/10"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
          <div className="grid grid-cols-1 gap-2 border-t border-border-subtle pt-3 sm:grid-cols-[auto_1fr_1fr_1fr_auto] sm:items-end">
            <input
              type="color"
              aria-label={t('adminExtra.variantColor')}
              value={swatchInput(newColorHex)}
              disabled={disabled || busy}
              onChange={(event) => setNewColorHex(event.target.value)}
              className="h-9 w-10 shrink-0 cursor-pointer rounded-control border border-border-strong bg-surface p-0.5 disabled:cursor-not-allowed"
            />
            <Input
              aria-label={t('productEditor.optionValue')}
              placeholder={t('productEditor.optionValue')}
              value={newValue}
              disabled={disabled || busy}
              onChange={(event) => setNewValue(event.target.value)}
              className="h-9 font-mono"
            />
            <Input
              aria-label={t('productEditor.optionLabelHy')}
              placeholder={t('productEditor.optionLabelHy')}
              value={newHy}
              disabled={disabled || busy}
              onChange={(event) => setNewHy(event.target.value)}
              className="h-9"
            />
            <Input
              aria-label={t('productEditor.optionLabelRu')}
              placeholder={t('productEditor.optionLabelRu')}
              value={newRu}
              disabled={disabled || busy}
              onChange={(event) => setNewRu(event.target.value)}
              className="h-9"
            />
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={disabled || busy}
              onClick={() => void addOption()}
            >
              <Plus className="size-3.5" />
              {t('productEditor.addOption')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function AttributeCreator({ disabled, onCreated, onRefresh }: {
  disabled?: boolean;
  onCreated: (code: string) => void;
  onRefresh?: () => void | Promise<void>;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [type, setType] = useState<ProductAttributeType>('text');
  const [hy, setHy] = useState('');
  const [ru, setRu] = useState('');
  const [unit, setUnit] = useState('');
  const [busy, setBusy] = useState(false);

  const create = async () => {
    const normalizedCode = code.trim().toLowerCase();
    const normalizedHy = hy.trim();
    if (!/^[a-z0-9_]+$/.test(normalizedCode) || !normalizedHy) {
      toast.error(t('productEditor.attributeRequired'));
      return;
    }
    setBusy(true);
    try {
      await api.adminCreateAttribute({
        code: normalizedCode,
        type,
        label: { hy: normalizedHy, ru: ru.trim() || normalizedHy },
        unit: unit.trim() || null,
      });
      await onRefresh?.();
      onCreated(normalizedCode);
      setCode('');
      setHy('');
      setRu('');
      setUnit('');
      setType('text');
      setOpen(false);
      toast.success(t('productEditor.attributeCreated'));
    } catch (error) {
      const errorCode = error instanceof ApiError ? error.code : 'ERROR';
      toast.error(t(`retail.errors.${errorCode}`, { defaultValue: t('common.error') }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-control border border-dashed border-border-subtle bg-surface-muted/30 p-3">
      <button
        type="button"
        className="flex min-h-10 w-full items-center justify-between gap-2 text-caption font-semibold text-ink-muted hover:text-ink"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="inline-flex items-center gap-2">
          <Plus className="size-3.5" aria-hidden="true" />
          {t('productEditor.createAttribute')}
        </span>
      </button>
      {open && (
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="new-attribute-code" className="text-caption">{t('productEditor.attributeCode')}</Label>
            <Input
              id="new-attribute-code"
              value={code}
              disabled={disabled || busy}
              onChange={(event) => setCode(event.target.value)}
              placeholder="power"
              className="h-9 font-mono"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="new-attribute-type" className="text-caption">{t('productEditor.attributeType')}</Label>
            <select
              id="new-attribute-type"
              value={type}
              disabled={disabled || busy}
              onChange={(event) => setType(event.target.value as ProductAttributeType)}
              className="h-9 w-full rounded-control border border-border-subtle bg-surface px-3 text-small text-ink"
            >
              {ATTRIBUTE_TYPES.map((value) => (
                <option key={value} value={value}>{t(`productEditor.attributeTypes.${value}`)}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="new-attribute-hy" className="text-caption">{t('productEditor.attributeLabelHy')}</Label>
            <Input
              id="new-attribute-hy"
              value={hy}
              disabled={disabled || busy}
              onChange={(event) => setHy(event.target.value)}
              className="h-9"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="new-attribute-ru" className="text-caption">{t('productEditor.attributeLabelRu')}</Label>
            <Input
              id="new-attribute-ru"
              value={ru}
              disabled={disabled || busy}
              onChange={(event) => setRu(event.target.value)}
              className="h-9"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="new-attribute-unit" className="text-caption">{t('productEditor.attributeUnit')}</Label>
            <Input
              id="new-attribute-unit"
              value={unit}
              disabled={disabled || busy}
              onChange={(event) => setUnit(event.target.value)}
              className="h-9"
            />
          </div>
          <div className="flex items-end justify-end">
            <Button
              type="button"
              size="sm"
              disabled={disabled || busy}
              onClick={() => void create()}
            >
              {t('productEditor.createAttribute')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function CategoryAttributeEditor({ definitions, allDefinitions = [], values, errors, onChange, disabled, onRefresh }: {
  definitions: CategoryProductAttribute[];
  allDefinitions?: CategoryProductAttribute[];
  values: ProductAttributes;
  errors: Record<string, string>;
  onChange: (code: string, value: ProductAttributeValue) => void;
  disabled?: boolean;
  onRefresh?: () => void | Promise<void>;
}) {
  const { t } = useTranslation();
  const lang = useUiStore((state) => state.lang);
  const [extraCodes, setExtraCodes] = useState<string[]>([]);
  const [addCode, setAddCode] = useState('');

  const categoryCodes = useMemo(() => new Set(definitions.map((definition) => definition.code)), [definitions]);
  const definitionByCode = useMemo(() => {
    const map = new Map<string, CategoryProductAttribute>();
    allDefinitions.forEach((definition) => map.set(definition.code, definition));
    definitions.forEach((definition) => map.set(definition.code, definition));
    return map;
  }, [allDefinitions, definitions]);

  const valueCodes = useMemo(
    () => Object.entries(values)
      .filter(([code, value]) => !categoryCodes.has(code) && !isEmptyAttributeValue(value))
      .map(([code]) => code),
    [categoryCodes, values],
  );
  const extraDefinitions = useMemo(() => {
    const codes = Array.from(new Set([
      ...valueCodes,
      ...extraCodes.filter((code) => code in values),
    ])).filter((code) => !categoryCodes.has(code));
    return codes
      .map((code) => definitionByCode.get(code) ?? {
        id: '',
        code,
        label: { hy: code, ru: code },
        type: 'text' as const,
        unit: null,
        isRequired: false,
        order: 999,
      })
      .sort((a, b) => a.order - b.order || a.code.localeCompare(b.code));
  }, [categoryCodes, definitionByCode, extraCodes, valueCodes]);
  const availableDefinitions = useMemo(
    () => allDefinitions.filter((definition) => {
      if (categoryCodes.has(definition.code)) return false;
      return !extraDefinitions.some((extra) => extra.code === definition.code);
    }),
    [allDefinitions, categoryCodes, extraDefinitions],
  );

  const renderField = (definition: CategoryProductAttribute, incompatible: boolean) => {
    const id = `product-attribute-${definition.code}`;
    const raw = values[definition.code];
    const scalar = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw.value ?? raw.text ?? '' : raw ?? '';
    const common = {
      id,
      name: `attributes.${definition.code}`,
      disabled,
      'aria-required': definition.isRequired,
      'aria-invalid': Boolean(errors[definition.code]),
      'aria-describedby': errors[definition.code] ? `${id}-error` : definition.unit ? `${id}-hint` : undefined,
    };
    const options = [...(definition.options ?? [])].sort((a, b) => a.order - b.order);
    const measurement = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : undefined;
    const measurementUnit = measurement?.unit ?? definition.unit ?? '';
    return (
      <div key={definition.code} className="rounded-control border border-border-subtle bg-surface/60 p-3">
        {incompatible && (
          <p className="mb-2 flex flex-wrap items-center gap-2 text-caption text-lumex-warning-text">
            <span className="rounded-full bg-status-warning/15 px-2 py-0.5 font-medium">
              {t('productEditor.incompatibleAttribute')}
            </span>
            <span>{t('productEditor.incompatibleHint')}</span>
          </p>
        )}
        <FieldWrapper
          htmlFor={id}
          label={getLocalized(definition.label, lang) || definition.code}
          required={definition.isRequired}
          hint={definition.unit || undefined}
          error={errors[definition.code] ? t(errors[definition.code]) : undefined}
        >
          {definition.type === 'boolean' ? (
            <select
              {...common}
              className="h-11 w-full rounded-control border border-border-subtle bg-surface px-3"
              value={raw === true ? 'true' : raw === false ? 'false' : ''}
              onChange={(event) => onChange(definition.code, event.target.value === '' ? null : event.target.value === 'true')}
            >
              <option value="">{t('productEditor.choose')}</option>
              <option value="true">{t('productEditor.yes')}</option>
              <option value="false">{t('productEditor.no')}</option>
            </select>
          ) : definition.type === 'select' || definition.type === 'multi_select' ? (
            <div className="space-y-2">
              <select
                {...common}
                multiple={definition.type === 'multi_select'}
                className="min-h-11 w-full rounded-control border border-border-subtle bg-surface px-3 py-2"
                value={definition.type === 'multi_select' ? (Array.isArray(raw) ? raw : []) : String(scalar)}
                onChange={(event) => onChange(
                  definition.code,
                  definition.type === 'multi_select'
                    ? Array.from(event.target.selectedOptions, (option) => option.value)
                    : event.target.value,
                )}
              >
                {definition.type === 'select' && <option value="">{t('productEditor.choose')}</option>}
                {options.map((option) => (
                  <option key={option.id} value={option.value}>
                    {getLocalized(option.label, lang) || option.value}
                  </option>
                ))}
              </select>
              {definition.id && (
                <OptionManager definition={definition} disabled={disabled} onRefresh={onRefresh} />
              )}
            </div>
          ) : definition.type === 'measurement' ? (
            <div className="flex gap-2">
              <Input
                {...common}
                inputMode="decimal"
                value={typeof scalar === 'number' && !Number.isFinite(scalar) ? '' : String(scalar)}
                onChange={(event) => onChange(definition.code, {
                  ...(measurement ?? {}),
                  value: event.target.value,
                  unit: measurementUnit,
                })}
                className="min-w-0 flex-1"
              />
              <Input
                aria-label={t('productEditor.attributeUnit')}
                value={String(measurementUnit ?? '')}
                disabled={disabled}
                onChange={(event) => onChange(definition.code, {
                  ...(measurement ?? {}),
                  unit: event.target.value,
                })}
                className="w-20"
              />
            </div>
          ) : (
            <Input
              {...common}
              inputMode={definition.type === 'integer' || definition.type === 'decimal' ? 'decimal' : undefined}
              value={typeof scalar === 'number' && !Number.isFinite(scalar) ? '' : String(scalar)}
              onChange={(event) => onChange(definition.code, event.target.value)}
            />
          )}
        </FieldWrapper>
        {incompatible && (
          <div className="mt-2 flex justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => {
                onChange(definition.code, null);
                setExtraCodes((previous) => previous.filter((code) => code !== definition.code));
              }}
            >
              <Trash2 className="size-3.5" />
              {t('productEditor.removeAttribute')}
            </Button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <p className="text-small text-ink-muted">{t('productEditor.attributesHint')}</p>
      {definitions.length === 0 && extraDefinitions.length === 0 && (
        <p className="text-small text-ink-muted">{t('productEditor.noAttributes')}</p>
      )}
      <div className="space-y-4">
        {definitions.map((definition) => renderField(definition, false))}
      </div>
      {extraDefinitions.length > 0 && (
        <div className="space-y-3">
          <div>
            <p className="text-small font-semibold text-ink">{t('productEditor.additionalAttributes')}</p>
            <p className="text-caption text-ink-muted">{t('productEditor.additionalAttributesHint')}</p>
          </div>
          {extraDefinitions.map((definition) => renderField(definition, true))}
        </div>
      )}
      {availableDefinitions.length > 0 && (
        <div className="flex flex-col gap-2 rounded-control border border-border-subtle bg-surface-muted/40 p-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1 space-y-1">
            <Label htmlFor="product-attribute-add" className="text-caption">{t('productEditor.addAttribute')}</Label>
            <select
              id="product-attribute-add"
              className="h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-small text-ink"
              value={addCode}
              disabled={disabled}
              onChange={(event) => setAddCode(event.target.value)}
            >
              <option value="">{t('productEditor.choose')}</option>
              {availableDefinitions.map((definition) => (
                <option key={definition.code} value={definition.code}>
                  {getLocalized(definition.label, lang) || definition.code}
                </option>
              ))}
            </select>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={disabled || !addCode}
            onClick={() => {
              const definition = availableDefinitions.find((entry) => entry.code === addCode);
              if (!definition) return;
              setExtraCodes((previous) => [...previous, definition.code]);
              onChange(definition.code, defaultValueFor(definition));
              setAddCode('');
            }}
          >
            <Plus className="size-4" />
            <span>{t('productEditor.addAttribute')}</span>
          </Button>
        </div>
      )}
      <AttributeCreator
        disabled={disabled}
        onCreated={(code) => {
          setExtraCodes((previous) => (previous.includes(code) ? previous : [...previous, code]));
          onChange(code, '');
        }}
        onRefresh={onRefresh}
      />
    </div>
  );
}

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
