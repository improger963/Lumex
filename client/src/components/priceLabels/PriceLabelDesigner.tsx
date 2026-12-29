import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical,
  AlignStartHorizontal, AlignStartVertical, Copy, Group, Lock, Redo2,
  Trash2, Undo2, ZoomIn, ZoomOut,
} from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '../ui/select';
import { Separator } from '../ui/separator';
import { mmToPx, pxToMm, clamp, MIN_LABEL_MM, MAX_LABEL_MM, orientedSize } from '../../lib/priceLabels/geometry';
import type { LabelLocale, RenderContext } from '../../lib/priceLabels/render';
import {
  historyReducer, createElement, selectionBounds, newElementId,
  type Alignment, type DesignerAction, type DesignerDoc,
} from '../../lib/priceLabels/designer';
import type { LabelElement, LabelElementType } from '../../lib/priceLabels/types';
import { LabelSvg } from './LabelSvg';
import { ElementPalette } from './ElementPalette';
import { PropertiesPanel } from './PropertiesPanel';
import { LayersPanel } from './LayersPanel';

/**
 * The Canva-like visual designer (§2/§13).
 *
 * A dedicated workspace — not a cramped modal — with a left palette, a millimetre
 * canvas that supports select, marquee-free multi-select (shift-click), drag-move,
 * 8-point resize, keyboard nudge, copy/paste/duplicate, delete, alignment, grouping,
 * layer re-ordering, per-element lock, live undo/redo and screen zoom. Zoom only
 * scales the projection; every value that reaches the document is millimetres, so
 * changing zoom can never alter the printed size (§2).
 */

interface PriceLabelDesignerProps {
  initialDoc: DesignerDoc;
  previewCtx: RenderContext;
  locale: LabelLocale;
  onSave: (doc: DesignerDoc) => Promise<void> | void;
  saving?: boolean;
  /** Reveal unsaved-change protection to the parent (route guard / tab switch). */
  onDirtyChange?: (dirty: boolean) => void;
}

interface LiveDrag {
  mode: 'move' | 'resize';
  ids: string[];
  startX: number;
  startY: number;
  orig: Record<string, { x: number; y: number; width: number; height: number }>;
  handle?: HandleId;
  changes: Array<Pick<LabelElement, 'id' | 'x' | 'y' | 'width' | 'height'>>;
}

type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

const HANDLES: Array<{ id: HandleId; top: number; left: number; cursor: string }> = [
  { id: 'nw', top: 0, left: 0, cursor: 'nwse-resize' },
  { id: 'n', top: 0, left: 0.5, cursor: 'ns-resize' },
  { id: 'ne', top: 0, left: 1, cursor: 'nesw-resize' },
  { id: 'e', top: 0.5, left: 1, cursor: 'ew-resize' },
  { id: 'se', top: 1, left: 1, cursor: 'nwse-resize' },
  { id: 's', top: 1, left: 0.5, cursor: 'ns-resize' },
  { id: 'sw', top: 1, left: 0, cursor: 'nesw-resize' },
  { id: 'w', top: 0.5, left: 0, cursor: 'ew-resize' },
];

export function PriceLabelDesigner({ initialDoc, previewCtx, locale, onSave, saving, onDirtyChange }: PriceLabelDesignerProps) {
  const { t } = useTranslation();
  const [history, dispatch] = useReducer(historyReducer, { past: [], present: initialDoc, future: [] });
  const doc = history.present;
  const [selection, setSelection] = useState<string[]>([]);
  const [zoom, setZoom] = useState(3);
  const [drag, setDrag] = useState<LiveDrag | null>(null);
  const [clipboard, setClipboard] = useState<LabelElement[]>([]);
  const baselineRef = useRef<string>(JSON.stringify(initialDoc));
  const wrapRef = useRef<HTMLDivElement>(null);

  const dirty = useMemo(() => JSON.stringify(doc) !== baselineRef.current, [doc]);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

  // Warn on accidental tab close while there are unsaved edits (§13).
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const size = orientedSize(doc.widthMm, doc.heightMm, doc.orientation);
  const canvasPxW = mmToPx(size.w, zoom);
  const canvasPxH = mmToPx(size.h, zoom);

  const viewElements = useMemo(() => {
    if (!drag || drag.changes.length === 0) return doc.elements;
    const byId = new Map(drag.changes.map((c) => [c.id, c]));
    return doc.elements.map((el) => {
      const c = byId.get(el.id);
      return c ? { ...el, x: c.x, y: c.y, width: c.width, height: c.height } : el;
    });
  }, [doc.elements, drag]);

  const sorted = useMemo(() => [...viewElements].sort((a, b) => (a.z ?? 0) - (b.z ?? 0)), [viewElements]);
  const selectedSet = useMemo(() => new Set(selection), [selection]);
  const primary = selection.length === 1 ? doc.elements.find((el) => el.id === selection[0]) ?? null : null;
  const bounds = useMemo(() => selectionBounds(viewElements, selection), [viewElements, selection]);

  // --- keyboard shortcuts ---------------------------------------------------
  const onKeyDown = useCallback((e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
    const meta = e.ctrlKey || e.metaKey;
    if (meta && e.key.toLowerCase() === 'z') { e.preventDefault(); dispatch({ type: 'undo' }); return; }
    if (meta && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); dispatch({ type: 'redo' }); return; }
    if (selection.length === 0) return;
    if (meta && e.key.toLowerCase() === 'd') { e.preventDefault(); handleDuplicate(); return; }
    if (meta && e.key.toLowerCase() === 'c') { e.preventDefault(); copySelection(); return; }
    if (meta && e.key.toLowerCase() === 'v') { e.preventDefault(); pasteClipboard(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); dispatch({ type: 'remove', ids: selection }); setSelection((prev) => prev.filter((id) => doc.elements.find((el) => el.id === id)?.locked)); return; }
    if (e.key === 'Escape') { setSelection([]); return; }
    const step = e.shiftKey ? 5 : 1;
    const move: Partial<Record<string, [number, number]>> = { ArrowUp: [0, -step], ArrowDown: [0, step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] };
    const delta = move[e.key];
    if (delta) {
      e.preventDefault();
      const changes = doc.elements.filter((el) => selection.includes(el.id) && !el.locked)
        .map((el) => ({ id: el.id, x: el.x + delta[0], y: el.y + delta[1], width: el.width, height: el.height }));
      if (changes.length) dispatch({ type: 'geometry', changes });
    }
  }, [selection, doc.elements, clipboard]);

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onKeyDown]);

  function copySelection() {
    const picked = doc.elements.filter((el) => selection.includes(el.id));
    setClipboard(picked);
    if (picked.length) toast.success(t('priceLabels.designer.copied', { count: picked.length }));
  }
  function pasteClipboard() {
    if (clipboard.length === 0) return;
    const newIds = clipboard.map(() => newElementId('paste'));
    const elements = clipboard.map((el, i) => ({ ...el, id: newIds[i], x: el.x + 3, y: el.y + 3, groupId: null }));
    dispatch({ type: 'addMany', elements });
    setSelection(newIds);
  }
  function handleDuplicate() {
    if (selection.length === 0) return;
    const newIds = selection.map(() => newElementId('copy'));
    dispatch({ type: 'duplicate', ids: selection, newIds });
    setSelection(newIds);
  }
  function addElement(type: LabelElementType, patch: Partial<LabelElement> = {}) {
    const el = createElement(type, { w: size.w, h: size.h }, patch);
    dispatch({ type: 'add', element: el });
    setSelection([el.id]);
  }
  function updateSelected(patch: Partial<LabelElement>) {
    if (selection.length === 0) return;
    dispatch({ type: 'patch', ids: selection, patch });
  }
  function updateGeometry(next: Pick<LabelElement, 'x' | 'y' | 'width' | 'height'>) {
    if (!primary) return;
    dispatch({ type: 'geometry', changes: [{ id: primary.id, ...next }] });
  }
  function align(alignment: Alignment) {
    if (selection.length === 0) return;
    const b = selection.length > 1 ? bounds : { x: 0, y: 0, w: size.w, h: size.h };
    dispatch({ type: 'align', ids: selection, alignment, bounds: b });
  }
  function toggleGroup() {
    if (selection.length < 2) return;
    const picked = doc.elements.filter((el) => selection.includes(el.id));
    if (picked.length < 2) return;
    // Ungroup only when every selected element already shares one and the same group.
    const shared = picked.every((el) => el.groupId && el.groupId === picked[0].groupId);
    dispatch({ type: 'group', ids: picked.map((el) => el.id), groupId: shared ? null : newElementId('g') });
  }
  function toggleLock() {
    if (!primary) return;
    dispatch({ type: 'patch', ids: [primary.id], patch: { locked: !primary.locked } });
  }

  // --- pointer interactions -------------------------------------------------
  function onElementPointerDown(e: React.PointerEvent, el: LabelElement) {
    e.stopPropagation();
    if (e.shiftKey) {
      setSelection((prev) => (prev.includes(el.id) ? prev.filter((id) => id !== el.id) : [...prev, el.id]));
      return;
    }
    let active = selection;
    if (!selection.includes(el.id)) { setSelection([el.id]); active = [el.id]; }
    if (el.locked) return;
    const orig: LiveDrag['orig'] = {};
    doc.elements.filter((x) => active.includes(x.id) && !x.locked).forEach((x) => { orig[x.id] = { x: x.x, y: x.y, width: x.width, height: x.height }; });
    setDrag({ mode: 'move', ids: active, startX: e.clientX, startY: e.clientY, orig, changes: [] });
  }

  function onHandlePointerDown(e: React.PointerEvent, handle: HandleId) {
    e.stopPropagation();
    if (selection.length !== 1 || !primary || primary.locked) return;
    const orig = { [primary.id]: { x: primary.x, y: primary.y, width: primary.width, height: primary.height } };
    setDrag({ mode: 'resize', ids: [primary.id], startX: e.clientX, startY: e.clientY, orig, handle, changes: [] });
  }

  function onCanvasPointerMove(e: React.PointerEvent) {
    if (!drag) return;
    const dxMm = pxToMm(e.clientX - drag.startX, zoom);
    const dyMm = pxToMm(e.clientY - drag.startY, zoom);
    const changes: LiveDrag['changes'] = [];
    for (const id of Object.keys(drag.orig)) {
      const o = drag.orig[id];
      if (drag.mode === 'move') {
        changes.push({ id, x: round(o.x + dxMm), y: round(o.y + dyMm), width: o.width, height: o.height });
      } else {
        let { x, y, width, height } = o;
        const h = drag.handle!;
        if (h.includes('w')) { x = o.x + dxMm; width = o.width - dxMm; }
        if (h.includes('e')) { width = o.width + dxMm; }
        if (h.includes('n')) { y = o.y + dyMm; height = o.height - dyMm; }
        if (h.includes('s')) { height = o.height + dyMm; }
        if (width < 0.5) { width = 0.5; }
        if (height < 0.5) { height = 0.5; }
        changes.push({ id, x: round(x), y: round(y), width: round(width), height: round(height) });
      }
    }
    setDrag({ ...drag, changes });
  }

  function onCanvasPointerUp() {
    if (!drag) return;
    if (drag.changes.length) dispatch({ type: 'geometry', changes: drag.changes });
    setDrag(null);
  }

  function onCanvasPointerDown() { setSelection([]); }

  async function handleSave() {
    if (!doc.name.trim()) { toast.error(t('priceLabels.designer.nameRequired')); return; }
    await onSave(doc);
    baselineRef.current = JSON.stringify(doc);
    onDirtyChange?.(false);
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border)] bg-[var(--surface)] px-3 py-2">
        <ToolbarButton onClick={() => dispatch({ type: 'undo' })} disabled={history.past.length === 0} label={t('priceLabels.designer.undo')}><Undo2 className="size-4" /></ToolbarButton>
        <ToolbarButton onClick={() => dispatch({ type: 'redo' })} disabled={history.future.length === 0} label={t('priceLabels.designer.redo')}><Redo2 className="size-4" /></ToolbarButton>
        <Separator orientation="vertical" className="mx-1 h-5" />
        <div className="flex items-center gap-1">
          <ToolbarButton onClick={() => setZoom((z) => clamp(z - 0.5, 0.5, 8))} label={t('priceLabels.designer.zoomOut')}><ZoomOut className="size-4" /></ToolbarButton>
          <span className="w-12 text-center text-xs tabular-nums text-[var(--ink-secondary)]">{Math.round(zoom * 100)}%</span>
          <ToolbarButton onClick={() => setZoom((z) => clamp(z + 0.5, 0.5, 8))} label={t('priceLabels.designer.zoomIn')}><ZoomIn className="size-4" /></ToolbarButton>
        </div>
        <Separator orientation="vertical" className="mx-1 h-5" />
        <ToolbarButton onClick={() => align('left')} disabled={!selection.length} label={t('priceLabels.designer.alignLeft')}><AlignStartVertical className="size-4" /></ToolbarButton>
        <ToolbarButton onClick={() => align('center')} disabled={!selection.length} label={t('priceLabels.designer.alignCenter')}><AlignCenterVertical className="size-4" /></ToolbarButton>
        <ToolbarButton onClick={() => align('right')} disabled={!selection.length} label={t('priceLabels.designer.alignRight')}><AlignEndVertical className="size-4" /></ToolbarButton>
        <ToolbarButton onClick={() => align('top')} disabled={!selection.length} label={t('priceLabels.designer.alignTop')}><AlignStartHorizontal className="size-4" /></ToolbarButton>
        <ToolbarButton onClick={() => align('middle')} disabled={!selection.length} label={t('priceLabels.designer.alignMiddle')}><AlignCenterHorizontal className="size-4" /></ToolbarButton>
        <ToolbarButton onClick={() => align('bottom')} disabled={!selection.length} label={t('priceLabels.designer.alignBottom')}><AlignEndHorizontal className="size-4" /></ToolbarButton>
        <Separator orientation="vertical" className="mx-1 h-5" />
        <ToolbarButton onClick={toggleGroup} disabled={selection.length < 2} label={t('priceLabels.designer.group')}><Group className="size-4" /></ToolbarButton>
        <ToolbarButton onClick={toggleLock} disabled={!primary} label={primary?.locked ? t('priceLabels.designer.unlock') : t('priceLabels.designer.lock')}><Lock className="size-4" /></ToolbarButton>
        <ToolbarButton onClick={handleDuplicate} disabled={!selection.length} label={t('priceLabels.designer.duplicate')}><Copy className="size-4" /></ToolbarButton>
        <ToolbarButton onClick={() => { dispatch({ type: 'remove', ids: selection }); setSelection((prev) => prev.filter((id) => doc.elements.find((el) => el.id === id)?.locked)); }} disabled={!selection.length} label={t('priceLabels.designer.delete')} danger><Trash2 className="size-4" /></ToolbarButton>
        <div className="ml-auto flex items-center gap-2">
          {dirty && <span className="text-xs text-[var(--ink-muted)]">{t('priceLabels.designer.unsaved')}</span>}
          <Button size="sm" onClick={handleSave} disabled={saving}>{saving ? t('priceLabels.designer.saving') : t('priceLabels.designer.save')}</Button>
        </div>
      </div>

      {/* Body */}
      <div className="flex min-h-0 flex-1">
        <div className="w-52 shrink-0 overflow-y-auto border-r border-[var(--border)] p-2">
          <ElementPalette onAdd={addElement} />
          <Separator className="my-3" />
          <MetaEditor doc={doc} dispatch={dispatch} />
        </div>

        <div className="flex min-w-0 flex-1 items-start justify-center overflow-auto bg-[var(--bg-page)] p-8" onPointerDown={onCanvasPointerDown}>
          <div
            ref={wrapRef}
            className="relative shadow-lg ring-1 ring-[var(--border)]"
            style={{ width: canvasPxW, height: canvasPxH }}
            onPointerMove={onCanvasPointerMove}
            onPointerUp={onCanvasPointerUp}
            onPointerLeave={onCanvasPointerUp}
          >
            <LabelSvg
              widthMm={doc.widthMm}
              heightMm={doc.heightMm}
              orientation={doc.orientation}
              layout={doc.layout}
              elements={viewElements}
              ctx={previewCtx}
              mode="design"
              style={{ width: canvasPxW, height: canvasPxH, display: 'block', pointerEvents: 'none' }}
            />
            {/* Interaction overlay */}
            <div className="absolute inset-0">
              {sorted.map((el) => {
                const isSel = selectedSet.has(el.id);
                return (
                  <div
                    key={el.id}
                    className={isSel ? 'cursor-move' : 'cursor-pointer'}
                    style={{
                      position: 'absolute',
                      left: mmToPx(el.x, zoom),
                      top: mmToPx(el.y, zoom),
                      width: mmToPx(el.width, zoom),
                      height: mmToPx(el.height, zoom),
                      outline: isSel ? '1px solid var(--lime-600, #65A30D)' : '1px dashed transparent',
                      transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
                      transformOrigin: 'center',
                    }}
                    onPointerDown={(e) => onElementPointerDown(e, el)}
                  />
                );
              })}
              {selection.length > 0 && (
                <div
                  className="pointer-events-none absolute"
                  style={{ left: mmToPx(bounds.x, zoom), top: mmToPx(bounds.y, zoom), width: mmToPx(bounds.w, zoom), height: mmToPx(bounds.h, zoom), outline: '1.5px solid #65A30D' }}
                >
                  {selection.length === 1 && primary && !primary.locked && HANDLES.map((hd) => (
                    <div
                      key={hd.id}
                      onPointerDown={(e) => onHandlePointerDown(e, hd.id)}
                      style={{
                        position: 'absolute',
                        top: `calc(${hd.top * 100}% - 4px)`,
                        left: `calc(${hd.left * 100}% - 4px)`,
                        width: 9, height: 9, cursor: hd.cursor,
                        background: '#fff', border: '1.5px solid #65A30D', borderRadius: 2, pointerEvents: 'auto',
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex w-64 shrink-0 flex-col overflow-hidden border-l border-[var(--border)]">
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <PropertiesPanel element={primary} doc={doc} locale={locale} onUpdate={updateSelected} onGeometry={updateGeometry} onDispatch={dispatch} />
          </div>
          <div className="max-h-56 shrink-0 overflow-y-auto border-t border-[var(--border)] p-2">
            <LayersPanel
              elements={sorted}
              selection={selection}
              onSelect={setSelection}
              onReorder={(id, op) => dispatch({ type: 'zOrder', id, op })}
              onToggleLock={(id, locked) => dispatch({ type: 'patch', ids: [id], patch: { locked } })}
              onToggleVisible={(id, visible) => dispatch({ type: 'patch', ids: [id], patch: { visible } })}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function round(v: number): number { return Math.round(v * 10) / 10; }

function ToolbarButton({ onClick, disabled, label, danger, children }: { onClick: () => void; disabled?: boolean; label: string; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={
        'flex size-8 items-center justify-center rounded-md border border-transparent text-[var(--ink-secondary)] transition-colors ' +
        'hover:bg-[var(--surface-muted)] disabled:opacity-40 ' + (danger ? 'hover:text-[var(--status-danger)]' : 'hover:text-[var(--ink)]')
      }
    >
      {children}
    </button>
  );
}

function MetaEditor({ doc, dispatch }: { doc: DesignerDoc; dispatch: (a: DesignerAction) => void }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">{t('priceLabels.designer.canvas')}</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-[var(--ink-secondary)]">{t('priceLabels.designer.widthMm')}
          <Input type="number" className="mt-1 h-8" value={doc.widthMm} min={MIN_LABEL_MM} max={MAX_LABEL_MM}
            onChange={(e) => dispatch({ type: 'setMeta', widthMm: Number(e.target.value) })} />
        </label>
        <label className="text-xs text-[var(--ink-secondary)]">{t('priceLabels.designer.heightMm')}
          <Input type="number" className="mt-1 h-8" value={doc.heightMm} min={MIN_LABEL_MM} max={MAX_LABEL_MM}
            onChange={(e) => dispatch({ type: 'setMeta', heightMm: Number(e.target.value) })} />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-[var(--ink-secondary)]">{t('priceLabels.designer.orientation')}
          <Select value={doc.orientation} onValueChange={(v) => dispatch({ type: 'setMeta', orientation: v as 'portrait' | 'landscape' })}>
            <SelectTrigger className="mt-1 h-8"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="portrait">{t('priceLabels.designer.portrait')}</SelectItem>
              <SelectItem value="landscape">{t('priceLabels.designer.landscape')}</SelectItem>
            </SelectContent>
          </Select>
        </label>
        <label className="text-xs text-[var(--ink-secondary)]">{t('priceLabels.designer.marginMm')}
          <Input type="number" className="mt-1 h-8" value={doc.layout.marginMm?.top ?? 0} min={0} max={50}
            onChange={(e) => { const m = Number(e.target.value); dispatch({ type: 'setLayout', patch: { marginMm: { top: m, right: m, bottom: m, left: m } } }); }} />
        </label>
      </div>
      <div className="flex items-center gap-2">
        <label className="text-xs text-[var(--ink-secondary)]">{t('priceLabels.designer.background')}
          <Input type="color" className="mt-1 h-8 w-16 p-0.5" value={doc.layout.backgroundColor ?? '#FFFFFF'}
            onChange={(e) => dispatch({ type: 'setLayout', patch: { backgroundColor: e.target.value } })} />
        </label>
      </div>
    </div>
  );
}
