import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  ShoppingBag,
  ShoppingCart,
  User,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLogout } from '../../hooks/useAuth';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import { cn, formatPhone } from '../../lib/utils';
import { useAuthStore } from '../../store/authStore';
import { useCartStore } from '../../store/cartStore';
import { useUiStore } from '../../store/uiStore';
import { LanguageSwitch } from '../common/LanguageSwitch';
import { Spark } from '../common/Spark';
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

  const cartCount = useCartStore((s) => s.count);
  const prevCountRef = useRef(cartCount);

  const user = useAuthStore((s) => s.user);
  const role = useAuthStore((s) => s.role);
  const mobileMenuOpen = useUiStore((s) => s.mobileMenuOpen);
  const setMobileMenuOpen = useUiStore((s) => s.setMobileMenuOpen);
  const logoutMutation = useLogout();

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
        'no-print sticky top-0 z-40 border-b border-lumex-mist/85 bg-lumex-white/88 backdrop-blur-xl transition-all duration-200',
        scrolled && 'bg-lumex-white/96 shadow-[0_8px_24px_-12px_rgba(21,21,19,0.12)]',
      )}
    >
      <div className="mx-auto flex h-[74px] max-w-[1280px] items-center justify-between gap-4 px-4 sm:px-6 lg:gap-8">
        <Link
          to="/"
          className="flex items-center shrink-0 transition-opacity duration-200 hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint rounded-sm"
        >
          <Logo size="md" />
        </Link>

        <nav className="hidden md:flex items-center gap-5 lg:gap-7">
          {navItems.map((item) => {
            const active = isNavActive(item.to, item.end);
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={cn(
                  'group relative py-2 text-[13px] tracking-[0.04em] font-medium whitespace-nowrap shrink-0 transition-colors flex items-center gap-1.5',
                  active
                    ? 'text-lumex-graphite font-semibold'
                    : 'text-lumex-stone hover:text-lumex-graphite',
                )}
              >
                {active && <Spark size={9} animated />}
                {item.label}
                {!active && (
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] w-0 bg-lumex-mint/75 transition-all duration-200 group-hover:w-full" />
                )}
                {active && (
                  <motion.span
                    layoutId="header-nav-underline"
                    transition={
                      prefersReduced
                        ? { duration: 0 }
                        : { duration: MOTION_DURATION.micro, ease: LUMEX_EASE }
                    }
                    className="absolute inset-x-0 bottom-0 h-[1.5px] bg-lumex-mint-deep"
                  />
                )}
              </NavLink>
            );
          })}
        </nav>

        <form
          onSubmit={handleSearch}
          className="hidden lg:flex w-full max-w-[260px] items-center gap-1.5 transition-all duration-200 focus-within:max-w-[310px]"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-lumex-stone" />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('nav.searchPlaceholder')}
              className="h-9 border-lumex-mist/90 bg-lumex-sand/45 pl-9 text-small focus-visible:bg-white"
              aria-label={t('nav.searchButton')}
            />
          </div>
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            className="h-9 px-3 shrink-0"
          >
            {t('nav.searchButton')}
          </Button>
        </form>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:block">
            <LanguageSwitch />
          </div>

          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-9 gap-1.5 px-2.5 text-lumex-graphite whitespace-nowrap shrink-0"
                    aria-label={t('nav.account')}
                  />
                }
              >
                <User className="size-4 text-lumex-stone" />
                <span className="hidden xl:inline">
                  {user.name.split(' ')[0]}
                </span>
                <ChevronDown className="size-3.5 text-lumex-stone" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="space-y-0.5">
                    <p className="truncate font-medium text-lumex-graphite">
                      {user.name}
                    </p>
                    <p className="truncate text-caption font-normal text-lumex-stone">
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
              className="inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-small font-medium text-lumex-stone transition-colors hover:bg-lumex-sand hover:text-lumex-graphite whitespace-nowrap shrink-0"
            >
              <User className="size-4" />
              <span className="hidden xl:inline">{t('nav.login')}</span>
            </Link>
          )}

          <Link
            to="/cart"
            aria-label={t('nav.cart')}
            className={cn(
              'relative inline-flex h-9 items-center gap-2 rounded-md border border-lumex-mist bg-white px-3 text-small font-medium text-lumex-graphite shadow-soft transition-colors duration-200 hover:border-lumex-silver hover:bg-lumex-sand/60 whitespace-nowrap shrink-0',
              cartBump && 'border-lumex-mint bg-lumex-mint-soft/60',
            )}
          >
            <ShoppingCart className="size-4 text-lumex-graphite" />
            <span className="hidden lg:inline">{t('nav.cart')}</span>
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
              className={cn(
                'inline-flex min-w-5 items-center justify-center rounded-sm px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums transition-colors duration-300',
                cartBump
                  ? 'bg-lumex-mint text-lumex-graphite'
                  : 'bg-lumex-graphite text-white',
              )}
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
            <SheetContent side="right" className="w-[300px] p-0">
              <SheetHeader className="border-b border-lumex-mist px-5 py-4">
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
                          'rounded-md px-3 py-2 text-small font-medium transition-colors flex items-center gap-2',
                          isActive
                            ? 'bg-lumex-mint-soft text-lumex-graphite font-semibold'
                            : 'text-lumex-stone hover:bg-lumex-sand hover:text-lumex-graphite',
                        )
                      }
                    >
                      {isNavActive(item.to, item.end) && <Spark size={12} />}
                      {item.label}
                    </NavLink>
                  ))}
                  <NavLink
                    to="/track-order"
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'rounded-md px-3 py-2 text-small font-medium transition-colors',
                        isActive
                          ? 'bg-lumex-mint-soft text-lumex-graphite font-semibold'
                          : 'text-lumex-stone hover:bg-lumex-sand hover:text-lumex-graphite',
                      )
                    }
                  >
                    {t('nav.trackOrder')}
                  </NavLink>
                </nav>

                <div className="flex flex-col gap-3 border-t border-lumex-mist pt-4">
                  <LanguageSwitch />
                  {user ? (
                    <div className="flex flex-col gap-1.5">
                      <div className="px-3 py-1">
                        <p className="truncate text-small font-medium text-lumex-graphite">
                          {user.name}
                        </p>
                        <p className="truncate text-caption text-lumex-stone">
                          {user.email}
                        </p>
                      </div>
                      <Link
                        to="/account"
                        onClick={() => setMobileMenuOpen(false)}
                        className="rounded-md px-3 py-2 text-small font-medium text-lumex-graphite hover:bg-lumex-sand"
                      >
                        {t('account.sidebar.profile')}
                      </Link>
                      <Link
                        to="/account/orders"
                        onClick={() => setMobileMenuOpen(false)}
                        className="rounded-md px-3 py-2 text-small font-medium text-lumex-graphite hover:bg-lumex-sand"
                      >
                        {t('account.sidebar.orders')}
                      </Link>
                      <Button
                        variant="outline"
                        size="sm"
                        className="justify-start text-lumex-error hover:text-lumex-error"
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
                      className="rounded-md px-3 py-2 text-small font-medium text-lumex-graphite hover:bg-lumex-sand"
                    >
                      {t('nav.login')}
                    </Link>
                  )}
                </div>

                <div className="mt-auto border-t border-lumex-mist pt-4 text-caption text-lumex-stone space-y-1">
                  <p className="font-mono text-lumex-graphite">{formatPhone(t('footer.phone'))}</p>
                  <p>{t('footer.hours')}</p>
                </div>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
