import type { CSSProperties } from 'react';
import { cn } from '../../lib/utils';

/**
 * The approved LUMEX identity mark: a rounded plate holding a four-point
 * concave star. This file is the only in-app renderer of that geometry.
 *
 * `scripts/generate-brand-assets.mjs` and `scripts/generate-social-templates.mjs`
 * reproduce the same values for favicon, install icons, the share card and the
 * social templates. Keep them in step if the mark is ever redrawn — the design
 * guard treats `MARK` values as the source of truth for the in-app mark.
 */
const MARK = {
  viewBox: 64,
  plateRadius: 14,
  starRadius: 22,
  /** Cubic control offset as a fraction of the star radius (astroid arc). */
  starControl: 0.6096,
} as const;

const CENTER = MARK.viewBox / 2;

/** Four-point star path with the radius passed in, centred on the viewBox. */
function starPath(radius: number): string {
  const round = (value: number) => Number(value.toFixed(2));
  const c = radius * MARK.starControl;
  const cx = CENTER;
  const cy = CENTER;
  return [
    `M ${round(cx)} ${round(cy - radius)}`,
    `C ${round(cx)} ${round(cy - c)} ${round(cx + c)} ${round(cy)} ${round(cx + radius)} ${round(cy)}`,
    `C ${round(cx + c)} ${round(cy)} ${round(cx)} ${round(cy + c)} ${round(cx)} ${round(cy + radius)}`,
    `C ${round(cx)} ${round(cy + c)} ${round(cx - c)} ${round(cy)} ${round(cx - radius)} ${round(cy)}`,
    `C ${round(cx - c)} ${round(cy)} ${round(cx)} ${round(cy - c)} ${round(cx)} ${round(cy - radius)}`,
    'Z',
  ].join(' ');
}

/** Star-only mark, sized to its own box with the same proportions as the tile. */
const STAR_FILLING = starPath(MARK.viewBox / 2);
/** Star inside the identity plate, at the approved tile proportion. */
const STAR_IN_PLATE = starPath(MARK.starRadius);

type BrandStarProps = {
  /** Rendered size in pixels; defaults to the parent's font size. */
  size?: number;
  className?: string;
  style?: CSSProperties;
};

/**
 * Brand star for loading states, editorial accents and the logo fallback.
 * Inherits `currentColor`, so a tone is set by the caller's text color.
 */
export function BrandStar({ size, className, style }: BrandStarProps) {
  return (
    <svg
      viewBox={`0 0 ${MARK.viewBox} ${MARK.viewBox}`}
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
      style={style}
      className={cn('inline-block shrink-0', className)}
    >
      <path d={STAR_FILLING} />
    </svg>
  );
}

type BrandTileProps = {
  /** Rendered size in pixels. */
  size?: number;
  className?: string;
  /** Plate tone; the star stays champagne across every variant. */
  plateClassName?: string;
  starClassName?: string;
};

/**
 * Identity tile: the emerald plate plus champagne star used by the in-app
 * badge, the generated favicon/install icons and the share card.
 */
export function BrandTile({
  size = 36,
  className,
  plateClassName = 'fill-brand-800',
  starClassName = 'fill-champagne-300',
}: BrandTileProps) {
  return (
    <svg
      viewBox={`0 0 ${MARK.viewBox} ${MARK.viewBox}`}
      width={size}
      height={size}
      aria-hidden="true"
      className={cn('shrink-0', className)}
    >
      <rect width={MARK.viewBox} height={MARK.viewBox} rx={MARK.plateRadius} className={plateClassName} />
      <path d={STAR_IN_PLATE} className={starClassName} />
    </svg>
  );
}
