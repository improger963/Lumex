import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { SlidersHorizontal, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '../ui/sheet';

type AdminFiltersProps = {
  search?: ReactNode;
  filters?: ReactNode;
  actions?: ReactNode;
  activeCount?: number;
  onReset?: () => void;
  className?: string;
};

export function AdminFilters({
  search,
  filters,
  actions,
  activeCount = 0,
  onReset,
  className,
}: AdminFiltersProps) {
  const { t } = useTranslation();
  const [sheetOpen, setSheetOpen] = useState(false);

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
            {search && <div className="min-w-0 w-full sm:w-64 lg:w-72">{search}</div>}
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

      {filters && (
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetContent
            side="bottom"
            className="max-h-[85dvh] rounded-t-hero border-t border-border-subtle bg-surface p-5 safe-bottom-bar"
          >
            <SheetHeader className="pb-3">
              <SheetTitle>{t('admin.perfection.filtersTitle')}</SheetTitle>
            </SheetHeader>
            <div className="flex max-h-[58dvh] flex-col gap-3 overflow-y-auto py-1">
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
