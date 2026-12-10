import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Bookmark, BookmarkPlus, Check, X } from 'lucide-react';
import { toast } from 'sonner';
import { Input } from '../ui/input';
import {
  SAVED_VIEWS_MAX,
  isActiveSavedView,
  readSavedViews,
  upsertSavedView,
  writeSavedViews,
  type SavedView,
} from '../../lib/savedViews';
import { cn } from '../../lib/utils';

type SavedViewsProps = {
  /** Storage namespace, e.g. `orders` — one list per screen. */
  scope: string;
  /** Current query string (without `?`) that a new view will capture. */
  currentQuery: string;
  /** Applies a stored query to the screen's URL state. */
  onApply: (query: string) => void;
  className?: string;
};

/**
 * Per-screen set of named filter combinations persisted in localStorage.
 * Deliberately dependency-free (no dialog library): the save form is inline so
 * the control works inside dense filter bars and on touch widths.
 */
export function SavedViews({
  scope,
  currentQuery,
  onApply,
  className,
}: SavedViewsProps) {
  const { t } = useTranslation();
  const [views, setViews] = useState<SavedView[]>(() => readSavedViews(scope));
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState('');
  const saveViewTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setViews(readSavedViews(scope));
  }, [scope]);

  const persist = useCallback(
    (next: SavedView[]) => {
      setViews(next);
      writeSavedViews(scope, next);
    },
    [scope],
  );

  const restoreTriggerFocus = () => {
    window.requestAnimationFrame(() => {
      saveViewTriggerRef.current?.focus({ preventScroll: true });
    });
  };

  const handleSave = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const next = upsertSavedView(views, {
      id: `view-${Date.now()}`,
      name: trimmed.slice(0, 48),
      query: currentQuery,
    });
    persist(next);
    setName('');
    setFormOpen(false);
    toast.success(t('admin.savedViews.saved'));
    restoreTriggerFocus();
  };

  const handleRemove = (id: string) => {
    persist(views.filter((item) => item.id !== id));
    toast.success(t('admin.savedViews.removed'));
  };

  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      {views.length > 0 && (
        <ul
          aria-label={t('admin.savedViews.title')}
          className="flex flex-wrap items-center gap-2"
        >
          {views.map((view) => {
            const isActive = isActiveSavedView(view, currentQuery);
            return (
              <li key={view.id} className="inline-flex">
                <div
                  className={cn(
                    'inline-flex items-center rounded-control border text-caption font-medium transition-colors duration-(--motion-button) motion-reduce:transition-none',
                    isActive
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                      : 'border-border-subtle bg-surface text-ink-muted hover:border-emerald-600',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onApply(view.query)}
                    aria-label={`${t('admin.savedViews.apply')}: ${view.name}`}
                    aria-pressed={isActive}
                    className="inline-flex min-h-9 items-center gap-1.5 py-1 pr-1 pl-3 whitespace-nowrap transition-colors duration-(--motion-button) motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-1 [@media(pointer:coarse)]:min-h-11"
                  >
                    {isActive ? (
                      <Check className="size-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <Bookmark className="size-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span className="max-w-[180px] truncate">{view.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemove(view.id)}
                    aria-label={`${t('admin.savedViews.remove')}: ${view.name}`}
                    className="inline-flex size-8 items-center justify-center rounded-r-control text-ink-muted transition-colors duration-(--motion-button) hover:bg-surface-muted hover:text-status-danger motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 [@media(pointer:coarse)]:size-11"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {formOpen ? (
        <form onSubmit={handleSave} className="inline-flex items-center gap-2">
          <label className="sr-only" htmlFor={`saved-view-name-${scope}`}>
            {t('admin.savedViews.namePlaceholder')}
          </label>
          <Input
            id={`saved-view-name-${scope}`}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t('admin.savedViews.namePlaceholder')}
            maxLength={48}
            autoFocus
            className="h-9 w-44 text-caption"
          />
          <button
            type="submit"
            disabled={!name.trim()}
            className="inline-flex min-h-9 items-center rounded-control bg-emerald-700 px-3 text-caption font-semibold text-white transition-colors duration-(--motion-button) hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-1 [@media(pointer:coarse)]:min-h-11"
          >
            {t('common.save')}
          </button>
          <button
            type="button"
            onClick={() => {
              setFormOpen(false);
              setName('');
              restoreTriggerFocus();
            }}
            className="inline-flex min-h-9 items-center rounded-control px-2 text-caption font-medium text-ink-muted transition-colors duration-(--motion-button) hover:text-ink motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 [@media(pointer:coarse)]:min-h-11"
          >
            {t('common.cancel')}
          </button>
        </form>
      ) : (
        <button
          ref={saveViewTriggerRef}
          type="button"
          onClick={() => setFormOpen(true)}
          disabled={views.length >= SAVED_VIEWS_MAX}
          title={
            views.length >= SAVED_VIEWS_MAX
              ? t('admin.savedViews.limit', { count: SAVED_VIEWS_MAX })
              : undefined
          }
          className="inline-flex min-h-9 items-center gap-1.5 rounded-control border border-dashed border-border-strong px-3 text-caption font-medium text-ink-muted transition-colors duration-(--motion-button) hover:border-emerald-600 hover:text-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-1 [@media(pointer:coarse)]:min-h-11"
        >
          <BookmarkPlus className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{t('admin.savedViews.save')}</span>
        </button>
      )}
    </div>
  );
}
