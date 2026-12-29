import { memo, type CSSProperties } from 'react';
import {
  isElementVisible,
  resolveBarcodeValue,
  resolveFieldValue,
  resolveImageSrc,
  resolveQrValue,
  barcodePatternFor,
  qrMatrixFor,
  type RenderContext,
} from '../../lib/priceLabels/render';
import { barsFromWidths } from '../../lib/priceLabels/barcode';
import { qrToSvgPath } from '../../lib/priceLabels/qr';
import { orientedSize } from '../../lib/priceLabels/geometry';
import type { LabelCanvasLayout, LabelElement, LabelOrientation } from '../../lib/priceLabels/types';

/**
 * The single label renderer (§11). Preview, PDF and print all mount THIS component,
 * so there is no second layout engine that could drift.
 *
 * Geometry is authored and drawn in millimetres: the `<svg>` uses a millimetre
 * `viewBox`, so every coordinate, radius, stroke and font size is a physical
 * measurement. The parent controls the on-screen size (zoom) or the printed size
 * (exact mm) purely through the element's CSS width/height — the internal layout is
 * identical either way, which is precisely why a zoom can never change what prints.
 *
 * `mode` splits the two honest roles:
 *   • 'final'  → strict conditional visibility, nothing empty ever renders (§4/§6).
 *   • 'design' → every element is shown so the operator can see and edit slots that
 *     would otherwise be data-gated, with a light placeholder where a value is empty.
 */

export type LabelRenderMode = 'final' | 'design';

interface LabelSvgProps {
  widthMm: number;
  heightMm: number;
  orientation: LabelOrientation;
  layout: LabelCanvasLayout;
  elements: LabelElement[];
  ctx: RenderContext;
  mode: LabelRenderMode;
  /** CSS size of the rendered label; pass mm for print or px (mm×zoom) for screen. */
  style?: CSSProperties;
  className?: string;
}

const DEFAULT_TEXT = '#18181B';

function LabelSvgImpl({
  widthMm,
  heightMm,
  orientation,
  layout,
  elements,
  ctx,
  mode,
  style,
  className,
}: LabelSvgProps) {
  const { w, h } = orientedSize(widthMm, heightMm, orientation);
  const margin = layout.marginMm ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const ordered = [...elements].sort((a, b) => (a.z ?? 0) - (b.z ?? 0));

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="xMidYMid meet"
      style={style}
      className={className}
      xmlns="http://www.w3.org/2000/svg"
      // Print: never let the SVG clip element overflow softly onto neighbours.
      overflow="visible"
      shapeRendering="geometricPrecision"
      textRendering="geometricPrecision"
    >
      <rect x={0} y={0} width={w} height={h} fill={layout.backgroundColor ?? '#FFFFFF'} rx={layout.radiusMm ?? 0} />
      {(layout.borderWidthMm ?? 0) > 0 && (
        <rect
          x={layout.borderWidthMm! / 2}
          y={layout.borderWidthMm! / 2}
          width={Math.max(0, w - layout.borderWidthMm!)}
          height={Math.max(0, h - layout.borderWidthMm!)}
          fill="none"
          stroke={layout.borderColor ?? '#E4E4E7'}
          strokeWidth={layout.borderWidthMm}
          rx={layout.radiusMm ?? 0}
        />
      )}

      {ordered.map((element) => (
        <ElementNode
          key={element.id}
          element={element}
          ctx={ctx}
          mode={mode}
          canvasW={w}
          canvasH={h}
        />
      ))}

      {mode === 'design' && layout.showCutGuides && (
        <rect
          x={margin.left}
          y={margin.top}
          width={Math.max(0, w - margin.left - margin.right)}
          height={Math.max(0, h - margin.top - margin.bottom)}
          fill="none"
          stroke="#84CC16"
          strokeWidth={0.2}
          strokeDasharray="1 1"
        />
      )}
      {mode === 'design' && layout.showGrid && (
        <GridOverlay w={w} h={h} step={layout.gridMm ?? 5} />
      )}
    </svg>
  );
}

function GridOverlay({ w, h, step }: { w: number; h: number; step: number }) {
  const lines: React.ReactNode[] = [];
  for (let x = step; x < w; x += step) lines.push(<line key={`gx${x}`} x1={x} y1={0} x2={x} y2={h} stroke="#E4E4E7" strokeWidth={0.1} />);
  for (let y = step; y < h; y += step) lines.push(<line key={`gy${y}`} x1={0} y1={y} x2={w} y2={y} stroke="#E4E4E7" strokeWidth={0.1} />);
  return <g opacity={0.6}>{lines}</g>;
}

interface ElementNodeProps {
  element: LabelElement;
  ctx: RenderContext;
  mode: LabelRenderMode;
  canvasW: number;
  canvasH: number;
}

function ElementNode({ element, ctx, mode, canvasW, canvasH }: ElementNodeProps) {
  if (element.visible === false) return null;
  if (mode === 'final' && !isElementVisible(element, ctx)) return null;

  const rotation = element.rotation ?? 0;
  const cx = element.x + element.width / 2;
  const cy = element.y + element.height / 2;
  const transform = rotation ? `rotate(${rotation} ${cx} ${cy})` : undefined;

  const inner = renderElement(element, ctx, mode);
  if (inner === null) return null;
  return <g transform={transform}>{inner}</g>;
}

function renderElement(element: LabelElement, ctx: RenderContext, mode: LabelRenderMode): React.ReactNode {
  switch (element.type) {
    case 'text': {
      const value = element.text ?? '';
      if (mode === 'final' && value.trim() === '') return null;
      return renderText(element, value || placeholder(element));
    }
    case 'dynamic': {
      const text = resolveFieldValue(element.field!, ctx);
      // A dynamic image field (product image / logo) renders as an image, not text.
      if (element.field === 'product.image' || element.field === 'store.logo') {
        const src = resolveImageSrc(element, ctx);
        if (src === null) return mode === 'final' ? null : placeholderBox(element, 'IMG');
        return renderImage(element, src);
      }
      if (text === null) return mode === 'final' ? null : placeholderText(element, fieldLabel(element.field!));
      return renderText(element, text);
    }
    case 'image': {
      const src = resolveImageSrc(element, ctx);
      if (src === null) return mode === 'final' ? null : placeholderBox(element, 'IMG');
      return renderImage(element, src);
    }
    case 'qr': {
      const value = resolveQrValue(element, ctx);
      if (value === null) return mode === 'final' ? null : placeholderBox(element, 'QR');
      const matrix = qrMatrixFor(value);
      if (matrix === null) return mode === 'final' ? null : placeholderBox(element, 'QR');
      return renderQr(element, matrix);
    }
    case 'barcode': {
      const symbology = element.barcodeSymbology ?? 'ean13';
      const value = resolveBarcodeValue(element, ctx);
      if (value === null) return mode === 'final' ? null : placeholderBox(element, symbology.toUpperCase());
      const pattern = barcodePatternFor(symbology, value);
      if (pattern === null) return mode === 'final' ? null : placeholderBox(element, symbology.toUpperCase());
      return renderBarcode(element, pattern.widths, pattern.text);
    }
    case 'line': {
      const stroke = element.box?.strokeColor ?? DEFAULT_TEXT;
      const sw = element.box?.strokeWidthMm ?? 0.3;
      // A line is horizontal across its box; the box height is decorative.
      return <line x1={element.x} y1={element.y} x2={element.x + element.width} y2={element.y} stroke={stroke} strokeWidth={sw} />;
    }
    case 'rect': {
      return (
        <rect
          x={element.x}
          y={element.y}
          width={element.width}
          height={element.height}
          rx={element.box?.radiusMm ?? 0}
          fill={element.box?.fillColor ?? 'transparent'}
          stroke={element.box?.strokeColor ?? 'none'}
          strokeWidth={element.box?.strokeColor ? (element.box?.strokeWidthMm ?? 0.3) : 0}
          opacity={element.box?.opacity ?? 1}
        />
      );
    }
    case 'circle': {
      const r = Math.min(element.width, element.height) / 2;
      return (
        <circle
          cx={element.x + element.width / 2}
          cy={element.y + element.height / 2}
          r={r}
          fill={element.box?.fillColor ?? 'transparent'}
          stroke={element.box?.strokeColor ?? 'none'}
          strokeWidth={element.box?.strokeColor ? (element.box?.strokeWidthMm ?? 0.3) : 0}
          opacity={element.box?.opacity ?? 1}
        />
      );
    }
    default:
      return null;
  }
}

function renderText(element: LabelElement, value: string): React.ReactNode {
  const s = element.style ?? {};
  const fontSize = s.fontSizeMm ?? 4;
  const boxStyle: CSSProperties = {
    boxSizing: 'border-box',
    width: '100%',
    height: '100%',
    margin: 0,
    padding: 0,
    fontFamily: s.fontFamily ?? "Noto Sans Armenian, Noto Sans, system-ui, sans-serif",
    fontSize: `${fontSize}px`, // px == SVG user units == mm inside the viewBox
    fontWeight: s.fontWeight ?? 400,
    fontStyle: s.italic ? 'italic' : 'normal',
    color: s.color ?? DEFAULT_TEXT,
    textAlign: s.align ?? 'left',
    lineHeight: (s.lineHeightFactor ?? 1.25) as number,
    letterSpacing: s.letterSpacingMm ? `${s.letterSpacingMm}px` : undefined,
    textTransform: s.textTransform === 'uppercase' ? 'uppercase' : s.textTransform === 'capitalize' ? 'capitalize' : 'none',
    textDecoration: [s.lineThrough ? 'line-through' : null, s.underline ? 'underline' : null].filter(Boolean).join(' ') || undefined,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: s.align === 'center' ? 'center' : 'flex-start',
  };
  return (
    <foreignObject x={element.x} y={element.y} width={element.width} height={element.height} overflow="visible">
      <div style={boxStyle}>{value}</div>
    </foreignObject>
  );
}

function placeholderText(element: LabelElement, label: string): React.ReactNode {
  return (
    <g>
      <rect x={element.x} y={element.y} width={element.width} height={element.height} fill="none" stroke="#A3E635" strokeWidth={0.15} strokeDasharray="0.8 0.8" rx={0.6} />
      {renderText({ ...element, style: { ...element.style, color: '#52525B', fontSizeMm: Math.min(element.style?.fontSizeMm ?? 3, element.height * 0.5) } }, label)}
    </g>
  );
}

function placeholderBox(element: LabelElement, label: string): React.ReactNode {
  return (
    <g>
      <rect x={element.x} y={element.y} width={element.width} height={element.height} fill="#F4F4F5" stroke="#A3E635" strokeWidth={0.15} strokeDasharray="0.8 0.8" rx={0.6} />
      <foreignObject x={element.x} y={element.y} width={element.width} height={element.height}>
        <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#52525B', fontSize: `${Math.min(3, element.height * 0.4)}px`, fontFamily: 'system-ui, sans-serif' }}>{label}</div>
      </foreignObject>
    </g>
  );
}

function renderImage(element: LabelElement, src: string): React.ReactNode {
  const radius = element.image?.radiusMm ?? 0;
  const clipId = `clip-${element.id}`;
  return (
    <g opacity={element.image?.opacity ?? 1}>
      {radius > 0 && (
        <clipPath id={clipId}><rect x={element.x} y={element.y} width={element.width} height={element.height} rx={radius} /></clipPath>
      )}
      <image
        href={src}
        x={element.x}
        y={element.y}
        width={element.width}
        height={element.height}
        preserveAspectRatio={element.image?.fit === 'fill' ? 'none' : element.image?.fit === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet'}
        clipPath={radius > 0 ? `url(#${clipId})` : undefined}
      />
    </g>
  );
}

function renderQr(element: LabelElement, matrix: ReturnType<typeof qrMatrixFor>): React.ReactNode {
  if (matrix === null) return null;
  const { d, viewSize } = qrToSvgPath(matrix);
  const color = element.style?.color ?? DEFAULT_TEXT;
  const scale = Math.min(element.width, element.height) / viewSize;
  return (
    <g transform={`translate(${element.x} ${element.y}) scale(${scale}) translate(${(element.width / scale - viewSize) / 2} ${(element.height / scale - viewSize) / 2})`}>
      <path d={d} fill={color} />
    </g>
  );
}

function renderBarcode(element: LabelElement, widths: number[], text: string | null): React.ReactNode {
  const geo = barsFromWidths(widths);
  const color = element.style?.color ?? DEFAULT_TEXT;
  const textMm = element.style?.fontSizeMm ?? Math.min(2.6, element.height * 0.22);
  const barHeight = Math.max(1, element.height - (text ? textMm * 1.25 : 0));
  const scale = element.width / geo.total;
  const bars = geo.bars.map(([start, bw], i) => (
    <rect key={i} x={element.x + start * scale} y={element.y} width={Math.max(0.08, bw * scale)} height={barHeight} fill={color} />
  ));
  return (
    <g>
      {bars}
      {text !== null && (
        <text
          x={element.x + element.width / 2}
          y={element.y + barHeight + textMm}
          textAnchor="middle"
          fontFamily="ui-monospace, monospace"
          fontSize={textMm}
          fill={color}
        >{text}</text>
      )}
    </g>
  );
}

function placeholder(element: LabelElement): string {
  return element.name ?? 'Text';
}

function fieldLabel(field: string): string {
  return field.replace('.', ' · ');
}

export const LabelSvg = memo(LabelSvgImpl);
