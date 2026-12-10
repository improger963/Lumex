import { useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { SlidersHorizontal, X } from 'lucide-react';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import { cn } from '../../lib/utils';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '../ui/sheet';

export type AdminFilterChip = {
  key: string;
  label: string;
  onRemove: () => void;
};

type AdminFiltersProps = {
  search?: ReactNode;
  filters?: ReactNode;
  actions?: ReactNode;
  /** Active filters shown as individually removable chips under the toolbar. */
  activeFilters?: AdminFilterChip[];
  activeCount?: number;
  onReset?: () => void;
  className?: string;
};

export function AdminFilters({
  search,
  filters,
  actions,
  activeFilters = [],
  activeCount = 0,
  onReset,
  className,
}: AdminFiltersProps) {
  const { t } = useTranslation();
  const [sheetOpen, setSheetOpen] = useState(false);
  const mobileFilterTriggerRef = useRef<HTMLButtonElement | null>(null);
  const prefersReduced = useLumexReducedMotion();

  return (
    <div
      className={cn(
        'min-w-0 w-full rounded-card border border-border-subtle bg-surface p-4 shadow-1',
        className,
      )}
    >
      {/* Mobile compact bar + bottom filter sheet */}
      <div className="flex flex-col gap-3 sm:hidden">
        {search && <div className="w-full">{search}</div>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {filters && (
            <Button
              ref={mobileFilterTriggerRef}
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              onClick={() => setSheetOpen(true)}
            >
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              <span>{t('admin.perfection.filtersButton')}</span>
              {activeCount > 0 && (
                <Badge variant="default" className="ml-1 h-5 px-2 text-micro">
                  {activeCount}
                </Badge>
              )}
            </Button>
          )}
          {activeCount > 0 && onReset && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-11"
              onClick={onReset}
            >
              <X className="size-4" aria-hidden="true" />
              <span>{t('admin.perfection.resetFilters')}</span>
            </Button>
          )}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </div>

      {/* Desktop / tablet inline filter bar */}
      <div className="hidden min-w-0 flex-col gap-3 sm:flex">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
            {search && <div className="min-w-0 w-full sm:w-72 xl:w-80">{search}</div>}
            {filters}
            {activeCount > 0 && onReset && (
              <Button type="button" variant="ghost" size="sm" onClick={onReset}>
                <X className="size-4" aria-hidden="true" />
                <span>{t('admin.perfection.resetFilters')}</span>
              </Button>
            )}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </div>

      <AnimatePresence initial={false}>
        {activeFilters.length > 0 && (
          <motion.div
            key="admin-filter-chips"
            initial={prefersReduced ? false : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? { opacity: 1 } : { opacity: 0, y: -4 }}
            transition={{ duration: prefersReduced ? 0 : MOTION_DURATION.micro, ease: LUMEX_EASE }}
            className="mt-3 flex min-w-0 flex-wrap items-center gap-2 border-t border-border-subtle pt-3"
          >
            <span className="text-micro font-semibold uppercase tracking-wide text-ink-muted">
              {t('admin.perfection.activeFilters')}
            </span>
            <AnimatePresence initial={false}>
              {activeFilters.map((filter) => (
                <motion.button
                  key={filter.key}
                  layout={!prefersReduced}
                  initial={prefersReduced ? false : { opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={prefersReduced ? { opacity: 1 } : { opacity: 0, scale: 0.94 }}
                  transition={{ duration: prefersReduced ? 0 : MOTION_DURATION.micro, ease: LUMEX_EASE }}
                  type="button"
                  onClick={filter.onRemove}
                  className="inline-flex max-w-full min-h-8 items-center gap-1.5 rounded-full border border-border-strong bg-surface-muted px-2.5 py-1 text-caption font-medium text-ink transition-colors duration-(--motion-button) hover:bg-surface-soft active:scale-95 motion-reduce:transition-none motion-reduce:transform-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 [@media(pointer:coarse)]:min-h-11"
                >
                  <span className="sr-only">{t('admin.perfection.removeFilter')} </span>
                  <span className="max-w-[26ch] truncate">{filter.label}</span>
                  <X className="size-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
                </motion.button>
              ))}
            </AnimatePresence>
            {onReset && activeFilters.length > 1 && (
              <Button type="button" variant="ghost" size="sm" onClick={onReset}>
                {t('admin.perfection.resetFilters')}
              </Button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {filters && (
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetContent
            side="bottom"
            finalFocus={mobileFilterTriggerRef}
            className="lumex-admin-surface max-h-[90dvh] gap-0 rounded-t-hero border-t border-border-subtle bg-surface p-4 safe-bottom-bar"
          >
            <SheetHeader className="px-0 pb-4 pt-0 pr-12">
              <SheetTitle>{t('admin.perfection.filtersTitle')}</SheetTitle>
            </SheetHeader>
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain py-1 [&>*]:w-full">
              {filters}
            </div>
            <div className="mt-4 flex items-center justify-end gap-2 border-t border-border-subtle pt-3">
              {onReset && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    onReset();
                    setSheetOpen(false);
                  }}
                >
                  {t('admin.perfection.resetFilters')}
                </Button>
              )}
              <Button type="button" onClick={() => setSheetOpen(false)}>
                {t('admin.perfection.applyFilters')}
              </Button>
            </div>
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}
