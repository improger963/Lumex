import type {
  LabelCanvasLayout,
  LabelElement,
  LabelElementType,
  LabelOrientation,
  PriceLabelPrintPreferences,
} from './types';
import { roundMm, clamp, MIN_LABEL_MM, MAX_LABEL_MM } from './geometry';

/**
 * The designer document model and its reducer (§2).
 *
 * All editing flows through `designerReducer` so undo/redo is a single coherent
 * history: geometry mutations are recorded, non-mutating UI state (zoom, selection,
 * clipboard, snap guides) lives OUTSIDE the history stack so cancelling a drag never
 * pollutes it. Element coordinates are millimetres; every mutation rounds to a tenth
 * of a millimetre, keeping the stored design stable and print-accurate.
 */

export interface DesignerDoc {
  name: string;
  widthMm: number;
  heightMm: number;
  orientation: LabelOrientation;
  layout: LabelCanvasLayout;
  elements: LabelElement[];
  printPreferences: PriceLabelPrintPreferences | null;
}

export interface DesignerHistory {
  past: DesignerDoc[];
  present: DesignerDoc;
  future: DesignerDoc[];
}

export type Alignment = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

export type DesignerAction =
  | { type: 'setDoc'; doc: DesignerDoc }
  | { type: 'rename'; name: string }
  | { type: 'setMeta'; widthMm?: number; heightMm?: number; orientation?: LabelOrientation }
  | { type: 'setLayout'; patch: Partial<LabelCanvasLayout> }
  | { type: 'setPrint'; patch: Partial<PriceLabelPrintPreferences> | null }
  | { type: 'add'; element: LabelElement }
  | { type: 'addMany'; elements: LabelElement[] }
  | { type: 'patch'; ids: string[]; patch: Partial<LabelElement> }
  | { type: 'geometry'; changes: Array<Pick<LabelElement, 'id' | 'x' | 'y' | 'width' | 'height'>> }
  | { type: 'remove'; ids: string[] }
  | { type: 'duplicate'; ids: string[]; newIds: string[] }
  | { type: 'zOrder'; id: string; op: 'front' | 'back' | 'forward' | 'backward' }
  | { type: 'align'; ids: string[]; alignment: Alignment; bounds: { x: number; y: number; w: number; h: number } }
  | { type: 'group'; ids: string[]; groupId: string | null }
  | { type: 'undo' }
  | { type: 'redo' };

let idCounter = 0;
export function newElementId(prefix = 'el'): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
}

const HISTORY_LIMIT = 60;

/** Actions that change stored geometry/content and therefore deserve an undo step. */
function isHistoryAction(action: DesignerAction): boolean {
  switch (action.type) {
    case 'undo':
    case 'redo':
    case 'setDoc':
      return false;
    default:
      return true;
  }
}

export function applyDocAction(doc: DesignerDoc, action: DesignerAction): DesignerDoc {
  switch (action.type) {
    case 'setDoc':
      return action.doc;
    case 'rename':
      return { ...doc, name: action.name };
    case 'setMeta': {
      const widthMm = action.widthMm !== undefined ? clamp(roundMm(action.widthMm), MIN_LABEL_MM, MAX_LABEL_MM) : doc.widthMm;
      const heightMm = action.heightMm !== undefined ? clamp(roundMm(action.heightMm), MIN_LABEL_MM, MAX_LABEL_MM) : doc.heightMm;
      return { ...doc, widthMm, heightMm, orientation: action.orientation ?? doc.orientation };
    }
    case 'setLayout':
      return { ...doc, layout: { ...doc.layout, ...action.patch } };
    case 'setPrint':
      return { ...doc, printPreferences: action.patch === null ? null : { ...(doc.printPreferences ?? { mode: 'thermal' }), ...action.patch } };
    case 'add':
      return { ...doc, elements: [...doc.elements, action.element] };
    case 'addMany':
      return { ...doc, elements: [...doc.elements, ...action.elements] };
    case 'patch': {
      const set = new Set(action.ids);
      return { ...doc, elements: doc.elements.map((el) => (set.has(el.id) ? { ...el, ...action.patch } : el)) };
    }
    case 'geometry': {
      const byId = new Map(action.changes.map((c) => [c.id, c]));
      return {
        ...doc,
        elements: doc.elements.map((el) => {
          const change = byId.get(el.id);
          if (!change) return el;
          return {
            ...el,
            x: el.locked ? el.x : roundMm(change.x),
            y: el.locked ? el.y : roundMm(change.y),
            width: el.locked ? el.width : roundMm(Math.max(0.5, change.width)),
            height: el.locked ? el.height : roundMm(Math.max(0.5, change.height)),
          };
        }),
      };
    }
    case 'remove': {
      const set = new Set(action.ids);
      // A locked element cannot be deleted, matching the lock rules in 'geometry'/'align'.
      const next = doc.elements.filter((el) => !set.has(el.id) || el.locked);
      if (next.length === doc.elements.length) return doc;
      return { ...doc, elements: next };
    }
    case 'duplicate': {
      const set = new Set(action.ids);
      const clones = doc.elements.filter((el) => set.has(el.id));
      const offset = 2;
      const pasted = clones.map((el, i) => ({
        ...el,
        id: action.newIds[i] ?? newElementId(),
        x: roundMm(el.x + offset),
        y: roundMm(el.y + offset),
        groupId: el.groupId ? `${el.groupId}-c${Date.now().toString(36)}` : el.groupId,
      }));
      return { ...doc, elements: [...doc.elements, ...pasted] };
    }
    case 'zOrder': {
      const sorted = [...doc.elements].sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
      const idx = sorted.findIndex((el) => el.id === action.id);
      if (idx === -1) return doc;
      const target = sorted[idx];
      const others = sorted.filter((el) => el.id !== action.id);
      let insertAt = idx;
      if (action.op === 'front') insertAt = others.length;
      else if (action.op === 'back') insertAt = 0;
      else if (action.op === 'forward') insertAt = Math.min(others.length, idx + 1);
      else insertAt = Math.max(0, idx - 1);
      const next = [...others];
      next.splice(insertAt, 0, target);
      return { ...doc, elements: next.map((el, i) => ({ ...el, z: i + 1 })) };
    }
    case 'align': {
      const set = new Set(action.ids);
      const b = action.bounds;
      return {
        ...doc,
        elements: doc.elements.map((el) => {
          if (!set.has(el.id) || el.locked) return el;
          let { x, y } = el;
          if (action.alignment === 'left') x = b.x;
          else if (action.alignment === 'center') x = roundMm(b.x + (b.w - el.width) / 2);
          else if (action.alignment === 'right') x = roundMm(b.x + b.w - el.width);
          else if (action.alignment === 'top') y = b.y;
          else if (action.alignment === 'middle') y = roundMm(b.y + (b.h - el.height) / 2);
          else if (action.alignment === 'bottom') y = roundMm(b.y + b.h - el.height);
          return { ...el, x: roundMm(x), y };
        }),
      };
    }
    case 'group': {
      const set = new Set(action.ids);
      return { ...doc, elements: doc.elements.map((el) => (set.has(el.id) ? { ...el, groupId: action.groupId } : el)) };
    }
    default:
      return doc;
  }
}

export function historyReducer(state: DesignerHistory, action: DesignerAction): DesignerHistory {
  if (action.type === 'undo') {
    if (state.past.length === 0) return state;
    const previous = state.past[state.past.length - 1];
    return { past: state.past.slice(0, -1), present: previous, future: [state.present, ...state.future] };
  }
  if (action.type === 'redo') {
    if (state.future.length === 0) return state;
    const next = state.future[0];
    return { past: [...state.past, state.present], present: next, future: state.future.slice(1) };
  }
  const present = applyDocAction(state.present, action);
  if (present === state.present) return state;
  if (!isHistoryAction(action)) return { ...state, present };
  const past = [...state.past, state.present].slice(-HISTORY_LIMIT);
  return { past, present, future: [] };
}

// --- element factory ------------------------------------------------------

const FONT_STACK = 'Noto Sans Armenian, Noto Sans, system-ui, sans-serif';

/** Build a new element of the given type with sane, centred millimetre defaults. */
export function createElement(
  type: LabelElementType,
  bounds: { w: number; h: number },
  overrides: Partial<LabelElement> = {},
): LabelElement {
  const base: LabelElement = {
    id: newElementId(type),
    type,
    x: roundMm(bounds.w * 0.25),
    y: roundMm(bounds.h * 0.4),
    width: roundMm(bounds.w * 0.5),
    height: roundMm(bounds.h * 0.2),
    z: 999,
    rotation: 0,
    groupId: null,
    visible: true,
    locked: false,
  };
  switch (type) {
    case 'text':
      return { ...base, text: 'Text', style: { fontFamily: FONT_STACK, fontSizeMm: 5, fontWeight: 600, color: '#18181B' }, ...overrides };
    case 'dynamic':
      return { ...base, field: 'product.name', style: { fontFamily: FONT_STACK, fontSizeMm: 5, fontWeight: 600, color: '#18181B' }, visibility: 'always', ...overrides };
    case 'image':
      return { ...base, width: roundMm(bounds.w * 0.35), height: roundMm(bounds.h * 0.5), image: { fit: 'contain' }, ...overrides };
    case 'qr':
      return { ...base, width: 14, height: 14, x: roundMm(bounds.w - 18), y: roundMm(bounds.h - 18), qrSource: 'product', style: { color: '#18181B' }, ...overrides };
    case 'barcode':
      return { ...base, width: roundMm(bounds.w * 0.5), height: 10, barcodeSymbology: 'ean13', barcodeField: 'product.barcode', style: { color: '#18181B' }, visibility: 'onlyWhenHasData', ...overrides };
    case 'line':
      return { ...base, height: 0.4, y: roundMm(bounds.h * 0.5), box: { strokeColor: '#E4E4E7', strokeWidthMm: 0.4 }, ...overrides };
    case 'rect':
      return { ...base, box: { fillColor: '#ECFCCB', radiusMm: 1.5 }, ...overrides };
    case 'circle':
      return { ...base, width: 16, height: 16, box: { fillColor: '#A3E635' }, ...overrides };
    default:
      return { ...base, ...overrides };
  }
}

/** Axis-aligned bounding box of a set of elements (used for alignment + handles). */
export function selectionBounds(elements: LabelElement[], ids: string[]): { x: number; y: number; w: number; h: number } {
  const set = new Set(ids);
  const picked = elements.filter((el) => set.has(el.id));
  if (picked.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  const minX = Math.min(...picked.map((el) => el.x));
  const minY = Math.min(...picked.map((el) => el.y));
  const maxX = Math.max(...picked.map((el) => el.x + el.width));
  const maxY = Math.max(...picked.map((el) => el.y + el.height));
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}
