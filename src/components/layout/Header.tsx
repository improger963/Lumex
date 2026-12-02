import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Menu,
  Phone,
  Search,
  ShoppingBag,
  ShoppingCart,
  User,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLogout } from '../../hooks/useAuth';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import { cn, formatPhone } from '../../lib/utils';
import { useAuthStore } from '../../store/authStore';
import { useCartStore } from '../../store/cartStore';
import { useUiStore } from '../../store/uiStore';
import { LanguageSwitch } from '../common/LanguageSwitch';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { Input } from '../ui/input';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '../ui/sheet';
import { Logo } from './Logo';

export function Header() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchTerm, setSearchTerm] = useState('');
  const [scrolled, setScrolled] = useState(false);
  const [cartBump, setCartBump] = useState(false);
  const [bumpSeq, setBumpSeq] = useState(0);
  const prefersReduced = useLumexReducedMotion();

  const { data: settings } = useStoreSettings();
  const cartCount = useCartStore((s) => s.count);
  const prevCountRef = useRef(cartCount);

  const user = useAuthStore((s) => s.user);
  const role = useAuthStore((s) => s.role);
  const mobileMenuOpen = useUiStore((s) => s.mobileMenuOpen);
  const setMobileMenuOpen = useUiStore((s) => s.setMobileMenuOpen);
  const logoutMutation = useLogout();

  const rawPhone = settings?.contactPhone || t('footer.phone');
  const formattedPhone = formatPhone(rawPhone);
  const telHref = `tel:${rawPhone.replace(/[^+\d]/g, '')}`;

  useEffect(() => {
    const onScroll = () => {
      const next = window.scrollY > 8;
      setScrolled((prev) => (prev === next ? prev : next));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (cartCount > prevCountRef.current) {
      setCartBump(true);
      setBumpSeq((seq) => seq + 1);
      timer = setTimeout(() => setCartBump(false), 300);
    }
    prevCountRef.current = cartCount;
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [cartCount]);

  const navItems = [
    { to: '/', label: t('nav.home'), end: true },
    { to: '/catalog', label: t('nav.catalog'), end: false },
    { to: '/brands', label: t('nav.brands'), end: false },
    { to: '/contact', label: t('nav.contact'), end: false },
  ];

  const isNavActive = (to: string, end: boolean) =>
    end ? location.pathname === to : location.pathname.startsWith(to);

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = searchTerm.trim();
    navigate(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : '/search');
    setMobileMenuOpen(false);
  };

  const handleSignOut = async () => {
    await logoutMutation.mutateAsync();
    setMobileMenuOpen(false);
    toast.success(t('auth.logoutSuccess'));
    navigate('/');
  };

  return (
    <header
      className={cn(
        'no-print sticky top-0 z-40 transition-shadow duration-200',
        scrolled && 'shadow-1',
      )}
    >
      {/* Tier 1: Obsidian utility top bar */}
      <div className="border-b border-obsidian-800 bg-obsidian-950 text-alabaster-50">
        <div className="mx-auto flex h-9 max-w-[1360px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-4 text-caption">
            <a
              href={telHref}
              className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium tracking-wider text-alabaster-100 tabular-nums transition-colors hover:text-emerald-500 whitespace-nowrap"
            >
              <Phone className="size-3 text-accent-brass" aria-hidden="true" />
              <span>{formattedPhone}</span>
            </a>
            <span aria-hidden="true" className="hidden h-3 w-px bg-obsidian-700 sm:inline-block" />
            <span className="hidden truncate text-[12px] text-ink-subtle sm:inline">
              {t('nav.deliveryNote')}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-4">
            <Link
              to="/track-order"
              className="hidden text-[12px] font-medium text-alabaster-200 transition-colors hover:text-alabaster-50 whitespace-nowrap md:inline-flex"
            >
              {t('nav.trackOrder')}
            </Link>
            <LanguageSwitch tone="dark" />
          </div>
        </div>
      </div>

      {/* Tier 2: Main Alabaster bar */}
      <div
        className={cn(
          'border-b border-alabaster-200 bg-alabaster-50/92 backdrop-blur-xl transition-colors duration-200',
          scrolled && 'bg-alabaster-50/98',
        )}
      >
        <div className="mx-auto flex h-[58px] max-w-[1360px] items-center justify-between gap-4 px-4 sm:px-6 md:h-[68px] lg:gap-7">
          <Link
            to="/"
            className="flex shrink-0 items-center rounded-xs transition-opacity duration-200 hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <Logo size="md" />
          </Link>

          <nav className="hidden shrink-0 items-center gap-5 md:flex lg:gap-6">
            {navItems.map((item) => {
              const active = isNavActive(item.to, item.end);
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={cn(
                    'group relative flex shrink-0 items-center py-2 text-[13px] font-medium tracking-[0.03em] whitespace-nowrap transition-colors',
                    active
                      ? 'font-semibold text-obsidian-950'
                      : 'text-ink-muted hover:text-obsidian-950',
                  )}
                >
                  {item.label}
                  {!active && (
                    <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] w-0 bg-emerald-600/75 transition-all duration-200 group-hover:w-full" />
                  )}
                  {active && (
                    <motion.span
                      layoutId="header-nav-underline"
                      transition={
                        prefersReduced
                          ? { duration: 0 }
                          : { duration: MOTION_DURATION.micro, ease: LUMEX_EASE }
                      }
                      className="absolute inset-x-0 bottom-0 h-[2px] bg-emerald-600"
                    />
                  )}
                </NavLink>
              );
            })}
          </nav>

          {/* Centered search input on desktop */}
          <form
            onSubmit={handleSearch}
            className="hidden flex-1 max-w-md items-center gap-1.5 lg:flex"
          >
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t('nav.searchPlaceholder')}
                className="h-10 border-alabaster-300 bg-alabaster-100/75 pl-10 text-small focus-visible:bg-alabaster-50"
                aria-label={t('nav.searchButton')}
              />
            </div>
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              className="h-10 shrink-0 px-4"
            >
              {t('nav.searchButton')}
            </Button>
          </form>

          <div className="flex shrink-0 items-center gap-2">
            {user ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-10 gap-1.5 px-2.5 text-ink whitespace-nowrap shrink-0"
                      aria-label={t('nav.account')}
                    />
                  }
                >
                  <User className="size-4 text-ink-muted" />
                  <span className="hidden xl:inline">
                    {user.name.split(' ')[0]}
                  </span>
                  <ChevronDown className="size-3.5 text-ink-muted" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel className="space-y-0.5">
                      <p className="truncate font-medium text-ink">
                        {user.name}
                      </p>
                      <p className="truncate text-caption font-normal text-ink-muted">
                        {user.email}
                      </p>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => navigate('/account')}>
                      <User className="size-4" />
                      <span>{t('account.sidebar.profile')}</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => navigate('/account/orders')}>
                      <ShoppingBag className="size-4" />
                      <span>{t('account.sidebar.orders')}</span>
                    </DropdownMenuItem>
                    {(role === 'admin' || role === 'manager') && (
                      <DropdownMenuItem onClick={() => navigate('/admin')}>
                        <LayoutDashboard className="size-4" />
                        <span>{t('admin.panelTitle')}</span>
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    disabled={logoutMutation.isPending}
                    onClick={() => void handleSignOut()}
                  >
                    <LogOut className="size-4" />
                    <span>{t('auth.logout')}</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Link
                to="/login"
                aria-label={t('nav.login')}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md px-3 text-small font-medium text-ink-muted transition-colors hover:bg-alabaster-100 hover:text-ink whitespace-nowrap"
              >
                <User className="size-4" />
                <span className="hidden xl:inline">{t('nav.login')}</span>
              </Link>
            )}

            <Link
              to="/cart"
              aria-label={t('nav.cart')}
              className={cn(
                'relative inline-flex h-10 shrink-0 items-center gap-2 rounded-md border border-alabaster-300 bg-alabaster-50 px-3 text-small font-semibold text-ink shadow-1 transition-colors duration-200 hover:border-obsidian-950 hover:bg-alabaster-100 whitespace-nowrap',
                cartBump && 'border-emerald-600 bg-emerald-50',
              )}
            >
              <ShoppingCart className="size-4 text-obsidian-950" strokeWidth={1.75} />
              <span className="hidden md:inline">{t('nav.cart')}</span>
              <motion.span
                key={bumpSeq}
                data-testid="cart-count"
                initial={bumpSeq > 0 ? { scale: 1 } : false}
                animate={
                  bumpSeq > 0 && !prefersReduced
                    ? { scale: [1, 1.15, 1] }
                    : { scale: 1 }
                }
                transition={
                  prefersReduced
                    ? { duration: 0 }
                    : { duration: 0.3, ease: LUMEX_EASE }
                }
                className="inline-flex min-w-5 items-center justify-center rounded-xs bg-emerald-600 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-alabaster-50 tabular-nums"
              >
                {cartCount}
              </motion.span>
            </Link>

            <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
              <SheetTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon"
                    className="md:hidden"
                    aria-label={t('common.openMenu')}
                  />
                }
              >
                <Menu className="size-5" />
              </SheetTrigger>
              <SheetContent side="right" className="w-[310px] p-0">
                <SheetHeader className="border-b border-alabaster-200 px-5 py-4">
                  <SheetTitle>
                    <Logo size="sm" />
                  </SheetTitle>
                </SheetHeader>
                <div className="flex flex-1 flex-col gap-5 p-5">
                  <form onSubmit={handleSearch} className="flex gap-2">
                    <Input
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder={t('nav.searchPlaceholder')}
                      aria-label={t('nav.searchButton')}
                      className="h-11"
                    />
                    <Button type="submit" size="icon" variant="secondary">
                      <Search className="size-4" />
                    </Button>
                  </form>

                  <nav className="flex flex-col gap-1">
                    {navItems.map((item) => (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        end={item.end}
                        onClick={() => setMobileMenuOpen(false)}
                        className={({ isActive }) =>
                          cn(
                            'flex items-center rounded-md px-3 py-2.5 text-small font-medium transition-colors',
                            isActive
                              ? 'border-l-2 border-emerald-600 bg-emerald-50 font-semibold text-ink'
                              : 'text-ink-muted hover:bg-alabaster-100 hover:text-ink',
                          )
                        }
                      >
                        {item.label}
                      </NavLink>
                    ))}
                    <NavLink
                      to="/track-order"
                      onClick={() => setMobileMenuOpen(false)}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center rounded-md px-3 py-2.5 text-small font-medium transition-colors',
                          isActive
                            ? 'border-l-2 border-emerald-600 bg-emerald-50 font-semibold text-ink'
                            : 'text-ink-muted hover:bg-alabaster-100 hover:text-ink',
                        )
                      }
                    >
                      {t('nav.trackOrder')}
                    </NavLink>
                  </nav>

                  <div className="flex flex-col gap-3 border-t border-alabaster-200 pt-4">
                    <LanguageSwitch />
                    {user ? (
                      <div className="flex flex-col gap-1.5">
                        <div className="px-3 py-1">
                          <p className="truncate text-small font-medium text-ink">
                            {user.name}
                          </p>
                          <p className="truncate text-caption text-ink-muted">
                            {user.email}
                          </p>
                        </div>
                        <Link
                          to="/account"
                          onClick={() => setMobileMenuOpen(false)}
                          className="rounded-md px-3 py-2 text-small font-medium text-ink hover:bg-alabaster-100"
                        >
                          {t('account.sidebar.profile')}
                        </Link>
                        <Link
                          to="/account/orders"
                          onClick={() => setMobileMenuOpen(false)}
                          className="rounded-md px-3 py-2 text-small font-medium text-ink hover:bg-alabaster-100"
                        >
                          {t('account.sidebar.orders')}
                        </Link>
                        {(role === 'admin' || role === 'manager') && (
                          <Link
                            to="/admin"
                            onClick={() => setMobileMenuOpen(false)}
                            className="rounded-md px-3 py-2 text-small font-medium text-emerald-700 hover:bg-alabaster-100"
                          >
                            {t('admin.panelTitle')}
                          </Link>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          className="mt-1 justify-start text-status-danger hover:text-status-danger"
                          onClick={() => void handleSignOut()}
                          disabled={logoutMutation.isPending}
                        >
                          <LogOut className="size-4" />
                          <span>{t('auth.logout')}</span>
                        </Button>
                      </div>
                    ) : (
                      <Link
                        to="/login"
                        onClick={() => setMobileMenuOpen(false)}
                        className="rounded-md px-3 py-2 text-small font-medium text-ink hover:bg-alabaster-100"
                      >
                        {t('nav.login')}
                      </Link>
                    )}
                  </div>

                  <div className="mt-auto space-y-1 border-t border-alabaster-200 pt-4 text-caption text-ink-muted">
                    <p className="font-mono font-medium text-ink">{formattedPhone}</p>
                    <p>{t('footer.hours')}</p>
                  </div>
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </div>
    </header>
  );
}
