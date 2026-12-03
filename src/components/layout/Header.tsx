import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  Clock,
  GitCompareArrows,
  Heart,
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
import { useSearchSuggestions, useWishlist } from '../../hooks/useCommerce';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import { cn, formatPhone, getLocalized } from '../../lib/utils';
import type { Locale } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useCartStore } from '../../store/cartStore';
import { useCompareStore } from '../../store/compareStore';
import { useRecentSearchesStore } from '../../store/recentSearchesStore';
import { useUiStore } from '../../store/uiStore';
import { LanguageSwitch } from '../common/LanguageSwitch';
import { LumexImage } from '../common/LumexImage';
import { Money } from '../common/Money';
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
  const lang = useUiStore((s) => s.lang) as Locale;
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [cartBump, setCartBump] = useState(false);
  const [bumpSeq, setBumpSeq] = useState(0);
  const prefersReduced = useLumexReducedMotion();
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const { data: settings } = useStoreSettings();
  const cartCount = useCartStore((s) => s.count);
  const { items: wishlistItems } = useWishlist();
  const compareIds = useCompareStore((s) => s.ids);
  const recentSearches = useRecentSearchesStore((s) => s.queries);
  const pushRecentSearch = useRecentSearchesStore((s) => s.push);
  const clearRecentSearches = useRecentSearchesStore((s) => s.clear);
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
    const timer = setTimeout(() => {
      setDebouncedQuery(searchTerm.trim());
    }, 180);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const suggestionsQuery = useSearchSuggestions(debouncedQuery);

  useEffect(() => {
    setSearchFocused(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (searchInputRef.current) {
          e.preventDefault();
          searchInputRef.current.focus();
          setSearchFocused(true);
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target as Node)
      ) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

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
    if (trimmed.length >= 2) {
      pushRecentSearch(trimmed);
    }
    setSearchFocused(false);
    navigate(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : '/search');
    setMobileMenuOpen(false);
  };

  const handleSignOut = async () => {
    await logoutMutation.mutateAsync();
    setMobileMenuOpen(false);
    toast.success(t('auth.logoutSuccess'));
    navigate('/');
  };

  const suggestions = suggestionsQuery.data;
  const hasSuggestions =
    debouncedQuery.length >= 2 &&
    suggestions &&
    (suggestions.products.length > 0 ||
      suggestions.categories.length > 0 ||
      suggestions.brands.length > 0);
  const showRecentDropdown =
    searchFocused && debouncedQuery.length < 2 && recentSearches.length > 0;
  const showSuggestionsDropdown = searchFocused && hasSuggestions;

  return (
    <header
      className={cn(
        'no-print sticky top-0 z-40 transition-shadow duration-200',
        scrolled && 'shadow-1',
      )}
    >
      {/* Slim muted announcement bar */}
      <div className="border-b border-border-subtle bg-surface-muted text-ink-muted">
        <div className="mx-auto flex h-9 max-w-[1320px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3 text-caption">
            <a
              href={telHref}
              className="inline-flex items-center gap-1.5 font-sans text-xs font-semibold text-ink tabular-nums transition-colors hover:text-emerald-700 whitespace-nowrap"
            >
              <Phone className="size-3.5 text-emerald-600" aria-hidden="true" />
              <span>{formattedPhone}</span>
            </a>
            <span aria-hidden="true" className="hidden h-3.5 w-px bg-border-strong sm:inline-block" />
            <span className="hidden truncate text-xs text-ink-muted sm:inline">
              {t('nav.deliveryNote')}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-4">
            <Link
              to="/faq"
              className="hidden text-xs font-medium text-ink-muted transition-colors hover:text-ink whitespace-nowrap md:inline-flex"
            >
              {t('trust.faqNav')}
            </Link>
            <Link
              to="/track-order"
              className="hidden text-xs font-medium text-ink-muted transition-colors hover:text-ink whitespace-nowrap md:inline-flex"
            >
              {t('nav.trackOrder')}
            </Link>
            <LanguageSwitch tone="light" />
          </div>
        </div>
      </div>

      {/* Main sticky white SaaS bar */}
      <div
        className={cn(
          'border-b border-border-subtle bg-surface/88 backdrop-blur-xl transition-colors duration-200',
          scrolled && 'bg-surface/96',
        )}
      >
        <div className="mx-auto flex h-16 max-w-[1320px] items-center justify-between gap-3 px-4 sm:px-6 md:h-[68px] lg:gap-6">
          <Link
            to="/"
            className="flex shrink-0 items-center rounded-control transition-opacity duration-200 hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            <Logo size="md" />
          </Link>

          <nav className="hidden shrink-0 items-center gap-1 md:flex">
            {navItems.map((item) => {
              const active = isNavActive(item.to, item.end);
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={cn(
                    'relative flex shrink-0 items-center rounded-full px-3.5 py-1.5 text-small font-medium whitespace-nowrap transition-colors',
                    active
                      ? 'font-semibold text-emerald-800'
                      : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="header-nav-pill"
                      transition={
                        prefersReduced
                          ? { duration: 0 }
                          : { duration: MOTION_DURATION.micro, ease: LUMEX_EASE }
                      }
                      className="absolute inset-0 -z-10 rounded-full bg-emerald-50"
                    />
                  )}
                  {item.label}
                </NavLink>
              );
            })}
          </nav>

          {/* Centered Pill Search bar */}
          <div ref={searchBoxRef} className="relative hidden flex-1 max-w-md lg:block">
            <form onSubmit={handleSearch} className="relative flex items-center">
              <Search
                className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
              <Input
                ref={searchInputRef}
                value={searchTerm}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setSearchFocused(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setSearchFocused(false);
                }}
                placeholder={t('nav.searchPlaceholder')}
                className="h-10 rounded-full border-border-subtle bg-surface-muted pr-20 pl-10 text-small shadow-none hover:border-border-strong focus-visible:bg-surface"
                aria-label={t('nav.searchButton')}
              />
              <div className="absolute right-1.5 flex items-center gap-1.5">
                {!searchTerm && (
                  <kbd className="pointer-events-none hidden items-center rounded-full border border-border-subtle bg-surface px-2 py-0.5 font-mono text-[10px] font-semibold text-ink-muted xl:inline-flex">
                    ⌘K
                  </kbd>
                )}
                <button
                  type="submit"
                  aria-label={t('nav.searchButton')}
                  className="inline-flex size-7 items-center justify-center rounded-full bg-emerald-600 text-white shadow-1 transition-colors hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                >
                  <Search className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            </form>

            {(showRecentDropdown || showSuggestionsDropdown) && (
              <div className="absolute top-full right-0 left-0 z-50 mt-2 max-h-[75vh] overflow-y-auto rounded-card border border-border-subtle bg-surface p-3 shadow-3">
                {showRecentDropdown && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-overline uppercase text-ink-muted">
                        {t('searchExtra.recentSearches')}
                      </span>
                      <button
                        type="button"
                        onClick={clearRecentSearches}
                        className="text-caption font-medium text-ink-muted hover:text-ink"
                      >
                        {t('searchExtra.clearRecent')}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {recentSearches.map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => {
                            setSearchTerm(q);
                            setSearchFocused(false);
                            navigate(`/search?q=${encodeURIComponent(q)}`);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface-muted px-3 py-1 text-caption font-medium text-ink hover:border-emerald-600/45 hover:bg-emerald-50"
                        >
                          <Clock className="size-3 text-ink-muted" />
                          <span>{q}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {showSuggestionsDropdown && suggestions && (
                  <div className="space-y-3">
                    {suggestions.products.length > 0 && (
                      <div className="space-y-1">
                        <p className="px-1 text-overline uppercase text-ink-muted">
                          {t('searchExtra.suggestionsProducts')}
                        </p>
                        {suggestions.products.map((prod) => (
                          <Link
                            key={prod.id}
                            to={`/product/${prod.slug}`}
                            onClick={() => setSearchFocused(false)}
                            className="flex items-center gap-3 rounded-control px-2.5 py-2 transition-colors hover:bg-surface-muted"
                          >
                            <div className="size-10 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface-muted">
                              <LumexImage
                                src={prod.images[0] ?? ''}
                                alt={getLocalized(prod.name, lang)}
                                className="size-full"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-small font-semibold text-ink">
                                {getLocalized(prod.name, lang)}
                              </p>
                              <p className="font-mono text-[11px] text-ink-muted">
                                {prod.sku}
                              </p>
                            </div>
                            <Money
                              amount={prod.price}
                              className="shrink-0 text-small font-bold text-ink"
                            />
                          </Link>
                        ))}
                      </div>
                    )}

                    {suggestions.categories.length > 0 && (
                      <div className="space-y-1 border-t border-border-subtle pt-2.5">
                        <p className="px-1 text-overline uppercase text-ink-muted">
                          {t('searchExtra.suggestionsCategories')}
                        </p>
                        <div className="flex flex-wrap gap-1.5 px-1">
                          {suggestions.categories.map((cat) => (
                            <Link
                              key={cat.id}
                              to={`/category/${cat.slug}`}
                              onClick={() => setSearchFocused(false)}
                              className="rounded-full border border-border-subtle bg-surface-muted px-3 py-1 text-caption font-medium text-ink hover:border-emerald-600/45 hover:bg-emerald-50"
                            >
                              {getLocalized(cat.name, lang)}
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}

                    {suggestions.brands.length > 0 && (
                      <div className="space-y-1 border-t border-border-subtle pt-2.5">
                        <p className="px-1 text-overline uppercase text-ink-muted">
                          {t('searchExtra.suggestionsBrands')}
                        </p>
                        <div className="flex flex-wrap gap-1.5 px-1">
                          {suggestions.brands.map((b) => (
                            <Link
                              key={b.id}
                              to={`/brand/${b.slug}`}
                              onClick={() => setSearchFocused(false)}
                              className="rounded-full border border-border-subtle bg-surface-muted px-3 py-1 font-sans text-caption font-semibold text-ink hover:border-emerald-600/45 hover:bg-emerald-50"
                            >
                              {b.name}
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Link
              to="/compare"
              aria-label={t('compare.title')}
              className="relative hidden size-10 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink sm:inline-flex"
            >
              <GitCompareArrows className="size-4" />
              {compareIds.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 inline-flex min-w-4 items-center justify-center rounded-full bg-obsidian-900 px-1 font-sans text-[10px] font-bold text-white tabular-nums">
                  {compareIds.length}
                </span>
              )}
            </Link>

            <Link
              to="/wishlist"
              aria-label={t('wishlist.title')}
              className="relative inline-flex size-10 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink"
            >
              <Heart className="size-4" />
              {wishlistItems.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 inline-flex min-w-4 items-center justify-center rounded-full bg-emerald-600 px-1 font-sans text-[10px] font-bold text-white tabular-nums">
                  {wishlistItems.length}
                </span>
              )}
            </Link>

            {user ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-10 gap-1.5 rounded-full px-3 text-ink whitespace-nowrap shrink-0"
                      aria-label={t('nav.account')}
                    />
                  }
                >
                  <User className="size-4 text-ink-muted" />
                  <span className="hidden xl:inline font-semibold">
                    {user.name.split(' ')[0]}
                  </span>
                  <ChevronDown className="size-3.5 text-ink-muted" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel className="space-y-0.5">
                      <p className="truncate font-semibold text-ink">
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
                    <DropdownMenuItem onClick={() => navigate('/wishlist')}>
                      <Heart className="size-4" />
                      <span>{t('wishlist.title')}</span>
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
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-small font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink whitespace-nowrap"
              >
                <User className="size-4" />
                <span className="hidden xl:inline">{t('nav.login')}</span>
              </Link>
            )}

            <Link
              to="/cart"
              aria-label={t('nav.cart')}
              className={cn(
                'relative inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-border-subtle bg-surface px-3.5 text-small font-semibold text-ink shadow-1 transition-all duration-200 hover:border-border-strong hover:bg-surface-muted whitespace-nowrap',
                cartBump && 'border-emerald-600 bg-emerald-50',
              )}
            >
              <ShoppingCart className="size-4 text-ink" strokeWidth={1.75} />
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
                className="inline-flex min-w-5 items-center justify-center rounded-full bg-emerald-600 px-1.5 py-0.5 font-sans text-[11px] font-bold text-white tabular-nums"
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
                    className="rounded-full md:hidden"
                    aria-label={t('common.openMenu')}
                  />
                }
              >
                <Menu className="size-5" />
              </SheetTrigger>
              <SheetContent side="right" className="w-[310px] p-0">
                <SheetHeader className="border-b border-border-subtle px-5 py-4">
                  <SheetTitle>
                    <Logo size="sm" />
                  </SheetTitle>
                </SheetHeader>
                <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-5">
                  <form onSubmit={handleSearch} className="flex gap-2">
                    <Input
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder={t('nav.searchPlaceholder')}
                      aria-label={t('nav.searchButton')}
                      className="h-11 rounded-full"
                    />
                    <Button type="submit" size="icon" variant="secondary" className="rounded-full">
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
                            'flex items-center rounded-control px-3.5 py-2.5 text-small font-medium transition-colors',
                            isActive
                              ? 'bg-emerald-50 font-semibold text-emerald-800'
                              : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
                          )
                        }
                      >
                        {item.label}
                      </NavLink>
                    ))}
                    <NavLink
                      to="/wishlist"
                      onClick={() => setMobileMenuOpen(false)}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center justify-between rounded-control px-3.5 py-2.5 text-small font-medium transition-colors',
                          isActive
                            ? 'bg-emerald-50 font-semibold text-emerald-800'
                            : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
                        )
                      }
                    >
                      <span>{t('wishlist.title')}</span>
                      {wishlistItems.length > 0 && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800 tabular-nums">
                          {wishlistItems.length}
                        </span>
                      )}
                    </NavLink>
                    <NavLink
                      to="/compare"
                      onClick={() => setMobileMenuOpen(false)}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center justify-between rounded-control px-3.5 py-2.5 text-small font-medium transition-colors',
                          isActive
                            ? 'bg-emerald-50 font-semibold text-emerald-800'
                            : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
                        )
                      }
                    >
                      <span>{t('compare.title')}</span>
                      {compareIds.length > 0 && (
                        <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs font-semibold text-ink-muted tabular-nums">
                          {compareIds.length}
                        </span>
                      )}
                    </NavLink>
                    <NavLink
                      to="/faq"
                      onClick={() => setMobileMenuOpen(false)}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center rounded-control px-3.5 py-2.5 text-small font-medium transition-colors',
                          isActive
                            ? 'bg-emerald-50 font-semibold text-emerald-800'
                            : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
                        )
                      }
                    >
                      {t('trust.faqTitle')}
                    </NavLink>
                    <NavLink
                      to="/track-order"
                      onClick={() => setMobileMenuOpen(false)}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center rounded-control px-3.5 py-2.5 text-small font-medium transition-colors',
                          isActive
                            ? 'bg-emerald-50 font-semibold text-emerald-800'
                            : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
                        )
                      }
                    >
                      {t('nav.trackOrder')}
                    </NavLink>
                  </nav>

                  <div className="flex flex-col gap-3 border-t border-border-subtle pt-4">
                    <LanguageSwitch />
                    {user ? (
                      <div className="flex flex-col gap-1.5">
                        <div className="px-3 py-1">
                          <p className="truncate text-small font-semibold text-ink">
                            {user.name}
                          </p>
                          <p className="truncate text-caption text-ink-muted">
                            {user.email}
                          </p>
                        </div>
                        <Link
                          to="/account"
                          onClick={() => setMobileMenuOpen(false)}
                          className="rounded-control px-3.5 py-2 text-small font-medium text-ink hover:bg-surface-muted"
                        >
                          {t('account.sidebar.profile')}
                        </Link>
                        <Link
                          to="/account/orders"
                          onClick={() => setMobileMenuOpen(false)}
                          className="rounded-control px-3.5 py-2 text-small font-medium text-ink hover:bg-surface-muted"
                        >
                          {t('account.sidebar.orders')}
                        </Link>
                        {(role === 'admin' || role === 'manager') && (
                          <Link
                            to="/admin"
                            onClick={() => setMobileMenuOpen(false)}
                            className="rounded-control px-3.5 py-2 text-small font-semibold text-emerald-700 hover:bg-emerald-50"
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
                        className="rounded-control px-3.5 py-2 text-small font-medium text-ink hover:bg-surface-muted"
                      >
                        {t('nav.login')}
                      </Link>
                    )}
                  </div>

                  <div className="mt-auto space-y-1 border-t border-border-subtle pt-4 text-caption text-ink-muted">
                    <p className="font-semibold text-ink tabular-nums">{formattedPhone}</p>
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
