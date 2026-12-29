import { useTranslation } from 'react-i18next';
import { ArrowDown, ArrowUp, Eye, EyeOff, Lock, LockOpen } from 'lucide-react';
import type { LabelElement } from '../../lib/priceLabels/types';
import { resolveFieldValue, type RenderContext } from '../../lib/priceLabels/render';

/**
 * The layer stack (§2). Ordered top-first (highest z at the top), each row selects,
 * locks, hides or re-orders its element. Locked and hidden elements stay visible in
 * the list (dimmed) so an operator never loses track of something they cannot see on
 * the canvas — the same principle the admin directory follows for soft-hidden rows.
 */

interface LayersPanelProps {
  elements: LabelElement[];
  selection: string[];
  onSelect: (ids: string[]) => void;
  onReorder: (id: string, op: 'front' | 'back' | 'forward' | 'backward') => void;
  onToggleLock: (id: string, locked: boolean) => void;
  onToggleVisible: (id: string, visible: boolean) => void;
}

export function LayersPanel({ elements, selection, onSelect, onReorder, onToggleLock, onToggleVisible }: LayersPanelProps) {
  const { t } = useTranslation();
  const selected = new Set(selection);
  const ordered = [...elements].reverse();

  if (ordered.length === 0) {
    return <p className="px-1 py-4 text-center text-xs text-[var(--ink-muted)]">{t('priceLabels.layers.empty')}</p>;
  }

  return (
    <div>
      <p className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">{t('priceLabels.layers.title')}</p>
      <ul className="space-y-0.5">
        {ordered.map((el) => {
          const name = el.name ?? labelFor(el);
          return (
            <li
              key={el.id}
              className={
                'group flex items-center gap-1 rounded-md px-1.5 py-1 text-xs ' +
                (selected.has(el.id) ? 'bg-[var(--surface-select)] text-[var(--ink)]' : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-muted)]') +
                (el.visible === false ? ' opacity-50' : '')
              }
            >
              <button type="button" className="min-w-0 flex-1 truncate text-left" onClick={() => onSelect([el.id])}>
                {name || t(`priceLabels.elements.${el.type}`)}
              </button>
              <IconAction title={el.locked ? t('priceLabels.designer.unlock') : t('priceLabels.designer.lock')} onClick={() => onToggleLock(el.id, !el.locked)}>
                {el.locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
              </IconAction>
              <IconAction title={el.visible === false ? t('priceLabels.layers.show') : t('priceLabels.layers.hide')} onClick={() => onToggleVisible(el.id, el.visible === false)}>
                {el.visible === false ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
              </IconAction>
              <IconAction title={t('priceLabels.layers.backward')} onClick={() => onReorder(el.id, 'backward')}><ArrowDown className="size-3.5" /></IconAction>
              <IconAction title={t('priceLabels.layers.forward')} onClick={() => onReorder(el.id, 'forward')}><ArrowUp className="size-3.5" /></IconAction>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function IconAction({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className="flex size-5 shrink-0 items-center justify-center rounded text-[var(--ink-muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
    >
      {children}
    </button>
  );
}

// A short preview name so the layer is recognisable even before it is labelled.
function labelFor(el: LabelElement): string {
  if (el.type === 'dynamic' && el.field) {
    const ctx: RenderContext = { data: null, store: EMPTY_STORE, locale: 'hy' };
    const value = resolveFieldValue(el.field, ctx);
    return value ?? el.field;
  }
  return '';
}

const EMPTY_STORE = { logoUrl: null, name: { hy: '', ru: '' }, website: '', phone: '', address: { hy: '', ru: '' } };
