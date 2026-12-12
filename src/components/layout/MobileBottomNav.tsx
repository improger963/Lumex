import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Home, LayoutGrid, Search, ShoppingCart, User } from 'lucide-react';
import { useContentTranslator, useNavigation } from '../../hooks/useContent';
import { useVirtualKeyboardOpen } from '../../hooks/useVirtualKeyboardOpen';
import { safeUrl } from '../../lib/richText';
import { cn } from '../../lib/utils';
import { useAuthStore } from '../../store/authStore';
import { useCartStore } from '../../store/cartStore';

export function MobileBottomNav() {
  const { t } = useTranslation();
  const location = useLocation();
  const cartCount = useCartStore((s) => s.count);
  const user = useAuthStore((s) => s.user);
  const { navigation } = useNavigation();
  const tr = useContentTranslator();
  const keyboardOpen = useVirtualKeyboardOpen();

  const hideOnRoute =
    location.pathname.startsWith('/checkout') ||
    location.pathname.startsWith('/payment-simulator') ||
    location.pathname.startsWith('/invoice');

  if (hideOnRoute || keyboardOpen) {
    return null;
  }

  const isHome = location.pathname === '/';
  const isCatalog =
    location.pathname.startsWith('/catalog') ||
    location.pathname.startsWith('/category') ||
    location.pathname.startsWith('/brand');
  const isCart = location.pathname.startsWith('/cart');
  const isAccount =
    location.pathname.startsWith('/account') ||
    location.pathname.startsWith('/login') ||
    location.pathname.startsWith('/register');

  const itemClass = (active: boolean) =>
    cn(
      // Armenian labels are the longest at text-micro, so the five slots give up
      // their gap and inner padding: at 320px each label then fits on one line
      // instead of being cut with an ellipsis (which read as a broken word).
      'flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-control py-1 text-center text-micro font-semibold leading-tight transition-colors duration-(--motion-button) motion-reduce:transition-none',
      active ? 'bg-emerald-50 text-emerald-800' : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
    );

  // "Անձնական էջ" is the one label that wraps; without a shared slot the taller
  // item would centre its icon 6px above the other four. A two-line minimum
  // keeps every icon on the same baseline and the bar the same height in hy and ru.
  const labelClass = 'flex min-h-[2.5em] max-w-full items-center justify-center text-center';

  const cmsBottomLinks = (navigation?.bottomNav ?? []).filter(
    (item) => item.enabled && item.url.trim().length > 0,
  );

  const iconForPath = (url: string, active: boolean) => {
    const cls = cn('size-5', active && 'text-emerald-600');
    if (url === '/') return <Home className={cls} aria-hidden="true" />;
    if (url.startsWith('/cart')) {
      return (
        <span className="relative inline-flex">
          <ShoppingCart className={cls} aria-hidden="true" />
          {cartCount > 0 && (
            <span aria-hidden="true" className="absolute -top-1 -right-2 inline-flex min-w-4 items-center justify-center rounded-full bg-emerald-700 px-1 font-sans text-micro font-bold text-white tabular-nums">
              {cartCount}
            </span>
          )}
        </span>
      );
    }
    if (url.startsWith('/account') || url.startsWith('/login')) {
      return <User className={cls} aria-hidden="true" />;
    }
    if (url.startsWith('/search')) {
      return <Search className={cls} aria-hidden="true" />;
    }
    return <LayoutGrid className={cls} aria-hidden="true" />;
  };

  return (
    <nav
      aria-label={t('accessibility.mobileNavigation')}
      data-fixed-layer="navigation"
      className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-border-subtle bg-surface/95 backdrop-blur-lg safe-bottom md:hidden"
    >
      <div className="mx-auto flex max-w-md items-stretch justify-around px-0.5 py-1">
        {cmsBottomLinks.length > 0 ? (
          cmsBottomLinks.map((item) => {
            const url = safeUrl(item.url);
            const active =
              url === '/'
                ? isHome
                : location.pathname.startsWith(url.split('?')[0]);
            return (
              <Link
                key={item.id}
                to={url}
                aria-current={active ? 'page' : undefined}
                className={cn(itemClass(active), 'relative')}
              >
                {iconForPath(url, active)}
                <span className={labelClass}>{tr(item.label)}</span>
                {url.startsWith('/cart') && cartCount > 0 && <span className="sr-only">({cartCount})</span>}
              </Link>
            );
          })
        ) : (
          <>
            <Link to="/" aria-current={isHome ? 'page' : undefined} className={itemClass(isHome)}>
              <Home className={cn('size-5', isHome && 'text-emerald-600')} aria-hidden="true" />
              <span className={labelClass}>{t('nav.home')}</span>
            </Link>

            <Link to="/catalog" aria-current={isCatalog ? 'page' : undefined} className={itemClass(isCatalog)}>
              <LayoutGrid className={cn('size-5', isCatalog && 'text-emerald-600')} aria-hidden="true" />
              <span className={labelClass}>{t('nav.catalog')}</span>
            </Link>

            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('lumex:open-search'))}
              className={itemClass(false)}
            >
              <Search className="size-5" aria-hidden="true" />
              <span className={labelClass}>{t('nav.searchButton')}</span>
            </button>

            <Link to="/cart" aria-current={isCart ? 'page' : undefined} className={cn(itemClass(isCart), 'relative')}>
              <span className="relative inline-flex">
                <ShoppingCart className={cn('size-5', isCart && 'text-emerald-600')} aria-hidden="true" />
                {cartCount > 0 && (
                  <span aria-hidden="true" className="absolute -top-1 -right-2 inline-flex min-w-4 items-center justify-center rounded-full bg-emerald-700 px-1 font-sans text-micro font-bold text-white tabular-nums">
                    {cartCount}
                  </span>
                )}
              </span>
              <span className={labelClass}>{t('nav.cart')}</span>
              {cartCount > 0 && <span className="sr-only">({cartCount})</span>}
            </Link>

            <Link to={user ? '/account' : '/login'} aria-current={isAccount ? 'page' : undefined} className={itemClass(isAccount)}>
              <User className={cn('size-5', isAccount && 'text-emerald-600')} aria-hidden="true" />
              <span className={labelClass}>{t('nav.account')}</span>
            </Link>
          </>
        )}
      </div>
    </nav>
  );
}
