import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Home, LayoutGrid, Search, ShoppingCart, User } from 'lucide-react';
import { useContentTranslator, useNavigation } from '../../hooks/useContent';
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
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  const hideOnRoute =
    location.pathname.startsWith('/checkout') ||
    location.pathname.startsWith('/payment-simulator') ||
    location.pathname.startsWith('/invoice');

  useEffect(() => {
    const isTextField = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (tag === 'INPUT') {
        const type = (el as HTMLInputElement).type;
        return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file'].includes(type);
      }
      return el.isContentEditable;
    };

    const onFocusIn = (e: FocusEvent) => {
      if (isTextField(e.target)) {
        setKeyboardOpen(true);
      }
    };
    const onFocusOut = () => {
      setTimeout(() => {
        if (!isTextField(document.activeElement)) {
          setKeyboardOpen(false);
        }
      }, 60);
    };

    const vv = window.visualViewport;
    let baselineWidth = window.innerWidth;
    let baselineHeight = window.innerHeight;
    const onViewportResize = () => {
      if (!vv) return;
      if (Math.abs(window.innerWidth - baselineWidth) > 40) {
        baselineWidth = window.innerWidth;
        baselineHeight = window.innerHeight;
      } else {
        baselineHeight = Math.max(baselineHeight, window.innerHeight);
      }
      const dropped = baselineHeight - vv.height > 140;
      const focusedInput = isTextField(document.activeElement);
      setKeyboardOpen(focusedInput || (dropped && vv.height < baselineHeight - 140));
    };

    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    vv?.addEventListener('resize', onViewportResize);

    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      vv?.removeEventListener('resize', onViewportResize);
    };
  }, []);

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
      'flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-control px-1 py-1 text-micro font-semibold transition-colors duration-150',
      active ? 'bg-emerald-50 text-emerald-800' : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
    );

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
      <div className="mx-auto flex max-w-md items-stretch justify-around gap-1 px-2 py-1">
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
                <span className="max-w-full truncate">{tr(item.label)}</span>
                {url.startsWith('/cart') && cartCount > 0 && <span className="sr-only">({cartCount})</span>}
              </Link>
            );
          })
        ) : (
          <>
            <Link to="/" aria-current={isHome ? 'page' : undefined} className={itemClass(isHome)}>
              <Home className={cn('size-5', isHome && 'text-emerald-600')} aria-hidden="true" />
              <span className="max-w-full truncate">{t('nav.home')}</span>
            </Link>

            <Link to="/catalog" aria-current={isCatalog ? 'page' : undefined} className={itemClass(isCatalog)}>
              <LayoutGrid className={cn('size-5', isCatalog && 'text-emerald-600')} aria-hidden="true" />
              <span className="max-w-full truncate">{t('nav.catalog')}</span>
            </Link>

            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('lumex:open-search'))}
              className={itemClass(false)}
            >
              <Search className="size-5" aria-hidden="true" />
              <span className="max-w-full truncate">{t('nav.searchButton')}</span>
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
              <span className="max-w-full truncate">{t('nav.cart')}</span>
              {cartCount > 0 && <span className="sr-only">({cartCount})</span>}
            </Link>

            <Link to={user ? '/account' : '/login'} aria-current={isAccount ? 'page' : undefined} className={itemClass(isAccount)}>
              <User className={cn('size-5', isAccount && 'text-emerald-600')} aria-hidden="true" />
              <span className="max-w-full truncate">{t('nav.account')}</span>
            </Link>
          </>
        )}
      </div>
    </nav>
  );
}
