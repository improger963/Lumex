import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  Package,
  Search,
  ShoppingBag,
  Users,
} from 'lucide-react';
import { useAdminGlobalSearch } from '../../features/admin';
import { enterExitFade, useLumexVariants } from '../../lib/motion';
import { formatAmd } from '../../lib/utils';
import { getLocalized } from '../../lib/utils';
import type { Locale } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { SparkSpinner } from '../common/SparkSpinner';
import { ErrorState } from '../common/ErrorState';
import { Badge } from '../ui/badge';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { Skeleton } from '../ui/skeleton';
import { StatusBadge } from './StatusBadge';

type GlobalSearchModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function GlobalSearchModal({
  open,
  onOpenChange,
}: GlobalSearchModalProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lang = useUiStore((s) => s.lang) as Locale;
  const role = useAuthStore((s) => s.role);
  const fadeVariants = useLumexVariants(enterExitFade);
  const [rawQuery, setRawQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  useEffect(() => {
    if (!open) {
      setRawQuery('');
      setDebouncedQuery('');
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedQuery(rawQuery.trim());
    }, 180);
    return () => clearTimeout(timer);
  }, [rawQuery, open]);

  const searchQuery = useAdminGlobalSearch(debouncedQuery);
  const data = searchQuery.data;

  const go = (to: string) => {
    onOpenChange(false);
    navigate(to);
  };

  const quickShortcuts = [
    { label: t('admin.sidebar.products'), to: '/admin/products' },
    { label: t('admin.sidebar.orders'), to: '/admin/orders' },
    { label: t('adminExtra.navInventory'), to: '/admin/inventory' },
    { label: t('admin.sidebar.chats'), to: '/admin/chats' },
    ...(role === 'admin'
      ? [
          { label: t('admin.sidebar.users'), to: '/admin/users' },
          { label: t('admin.sidebar.settings'), to: '/admin/settings' },
        ]
      : []),
  ];

  const hasResults =
    Boolean(data?.products.length) ||
    Boolean(data?.orders.length) ||
    (role === 'admin' && Boolean(data?.users.length));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent fullScreenMobile width="xl" className="lumex-admin-surface">
        <DialogHeader>
          <DialogTitle>{t('admin.perfection.globalSearchTitle')}</DialogTitle>
          <DialogDescription>
            {t('admin.perfection.globalSearchHint')}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="overflow-y-hidden pt-0">
        <div className="relative shrink-0">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-subtle"
            aria-hidden="true"
          />
          <Input
            autoFocus
            value={rawQuery}
            onChange={(e) => setRawQuery(e.target.value)}
            placeholder={t('admin.perfection.globalSearchPlaceholder')}
            aria-label={t('admin.perfection.globalSearchTitle')}
            autoComplete="off"
            className="min-h-12 pl-9 pr-9"
          />
          {searchQuery.isFetching && (
            <span className="absolute top-1/2 right-3 -translate-y-1/2">
              <SparkSpinner size={16} />
            </span>
          )}
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain pr-1">
          <AnimatePresence mode="wait" initial={false}>
            {!debouncedQuery ? (
              <motion.div
                key="quick-links"
                variants={fadeVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="space-y-2"
              >
                <p className="text-micro font-semibold tracking-[0.08em] uppercase text-ink-muted">
                  {t('admin.perfection.quickLinks')}
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {quickShortcuts.map((item) => (
                    <button
                      key={item.to}
                      type="button"
                      onClick={() => go(item.to)}
                      className="flex min-h-11 items-center justify-between rounded-control border border-border-subtle bg-surface-muted px-3 py-2 text-left text-small font-medium text-ink transition-[colors,transform] duration-(--motion-button) hover:border-lime-200 hover:bg-lime-50/60 active:scale-[0.99] motion-reduce:transition-none motion-reduce:transform-none motion-reduce:active:scale-100"
                    >
                      <span className="truncate">{item.label}</span>
                      <ArrowRight className="size-4 shrink-0 text-ink-muted" />
                    </button>
                  ))}
                </div>
              </motion.div>
            ) : searchQuery.isError ? (
              <motion.div key="error" variants={fadeVariants} initial="hidden" animate="visible" exit="exit">
                <ErrorState onRetry={() => void searchQuery.refetch()} />
              </motion.div>
            ) : searchQuery.isLoading && !data ? (
              <motion.div
                key="loading"
                variants={fadeVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
                role="status"
                aria-label={t('common.loading')}
                className="space-y-2 py-2"
              >
                <Skeleton className="h-12 w-full rounded-control" />
                <Skeleton className="h-12 w-full rounded-control" />
                <Skeleton className="h-12 w-full rounded-control" />
              </motion.div>
            ) : !searchQuery.isLoading && !hasResults ? (
              <motion.p
                key="empty"
                variants={fadeVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="py-6 text-center text-small text-ink-muted"
              >
                {t('admin.perfection.globalSearchEmpty')}
              </motion.p>
            ) : (
              <motion.div
                key="results"
                variants={fadeVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="space-y-4"
              >
                {data && data.products.length > 0 && (
                  <div className="space-y-2">
                    <p className="flex items-center gap-2 text-micro font-semibold tracking-[0.08em] uppercase text-ink-muted">
                      <Package className="size-4" />
                      <span>{t('admin.sidebar.products')}</span>
                    </p>
                    <div className="divide-y divide-border-subtle rounded-control border border-border-subtle bg-surface">
                      {data.products.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => go(`/admin/products/${p.id}/edit`)}
                          className="flex min-h-11 w-full flex-wrap items-center justify-between gap-3 px-3 py-3 text-left transition-[colors,transform] duration-(--motion-button) hover:bg-lime-50/50 active:scale-[0.995] motion-reduce:transition-none motion-reduce:transform-none motion-reduce:active:scale-100"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-small font-semibold text-ink">
                              {getLocalized(p.name, lang)}
                            </p>
                            <p className="font-mono text-caption text-ink-muted">
                              #{p.internalCode} · {p.sku}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="text-small font-semibold text-ink tabular-nums">
                              {formatAmd(p.price)}
                            </span>
                            <Badge variant={p.active ? 'default' : 'secondary'}>
                              {p.active
                                ? t('admin.products.active')
                                : t('admin.products.inactive')}
                            </Badge>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {data && data.orders.length > 0 && (
                  <div className="space-y-2">
                    <p className="flex items-center gap-2 text-micro font-semibold tracking-[0.08em] uppercase text-ink-muted">
                      <ShoppingBag className="size-4" />
                      <span>{t('admin.sidebar.orders')}</span>
                    </p>
                    <div className="divide-y divide-border-subtle rounded-control border border-border-subtle bg-surface">
                      {data.orders.map((o) => (
                        <button
                          key={o.id}
                          type="button"
                          onClick={() => go(`/admin/orders/${o.id}`)}
                          className="flex min-h-11 w-full flex-wrap items-center justify-between gap-3 px-3 py-3 text-left transition-[colors,transform] duration-(--motion-button) hover:bg-lime-50/50 active:scale-[0.995] motion-reduce:transition-none motion-reduce:transform-none motion-reduce:active:scale-100"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="font-mono text-small font-semibold text-ink">
                              {o.id}
                            </p>
                            <p className="truncate text-caption text-ink-muted">
                              {o.customer.name} · {o.customer.phone}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="text-small font-semibold text-ink tabular-nums">
                              {formatAmd(o.total)}
                            </span>
                            <StatusBadge status={o.status} />
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {role === 'admin' && data && data.users.length > 0 && (
                  <div className="space-y-2">
                    <p className="flex items-center gap-2 text-micro font-semibold tracking-[0.08em] uppercase text-ink-muted">
                      <Users className="size-4" />
                      <span>{t('admin.sidebar.users')}</span>
                    </p>
                    <div className="divide-y divide-border-subtle rounded-control border border-border-subtle bg-surface">
                      {data.users.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() =>
                            go(`/admin/users?q=${encodeURIComponent(u.email)}`)
                          }
                          className="flex min-h-11 w-full flex-wrap items-center justify-between gap-3 px-3 py-3 text-left transition-[colors,transform] duration-(--motion-button) hover:bg-lime-50/50 active:scale-[0.995] motion-reduce:transition-none motion-reduce:transform-none motion-reduce:active:scale-100"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-small font-semibold text-ink">
                              {u.name}
                            </p>
                            <p className="truncate text-caption text-ink-muted">
                              {u.email} · {u.phone}
                            </p>
                          </div>
                          <Badge variant="outline">{u.role}</Badge>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
