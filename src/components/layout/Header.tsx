import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  GitCompareArrows,
  Heart,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  PackageSearch,
  Search,
  ShoppingBag,
  ShoppingCart,
  User,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLogout } from '../../hooks/useAuth';
import { useBrands } from '../../hooks/useBrands';
import { useCategories } from '../../hooks/useCategories';
import { useNavigation, useContentTranslator } from '../../hooks/useContent';
import { useSearchSuggestions, useWishlist } from '../../hooks/useCommerce';
import { useProducts } from '../../hooks/useProducts';
import { useScrollThreshold } from '../../hooks/useScrollThreshold';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import { getCategoryStudioImage } from '../../lib/studioImages';
import { cn, formatPhone, getLocalized } from '../../lib/utils';
import type { Category, Locale } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useCartStore } from '../../store/cartStore';
import { useCompareStore } from '../../store/compareStore';
import { useRecentSearchesStore } from '../../store/recentSearchesStore';
import { useUiStore } from '../../store/uiStore';
import { LanguageSwitch } from '../common/LanguageSwitch';
import { LumexImage } from '../common/LumexImage';
import { Money } from '../common/Money';
import { NotificationBell } from '../communication/NotificationBell';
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
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '../ui/sheet';
import { Skeleton } from '../ui/skeleton';
import { Logo } from './Logo';

function highlightMatch(text: string, query: string) {
  const q = query.trim();
  if (q.length < 2) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-emerald-100 px-1 font-bold text-emerald-900">
        {text.slice(idx, idx + q.length)}
      </mark>
      {text.slice(idx + q.length)}
    </>
  );
}

/** A CMS-managed header link (internal route or external URL). */
function CmsNavItem({
  label,
  url,
  className,
  onNavigate,
}: {
  label: string;
  url: string;
  className: string;
  onNavigate?: () => void;
}) {
  if (/^https?:\/\//i.test(url)) {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" onClick={onNavigate} className={className}>
        {label}
      </a>
    );
  }
  return (
    <Link to={url} onClick={onNavigate} className={className}>
      {label}
    </Link>
  );
}

export function Header() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(-1);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [megaOpen, setMegaOpen] = useState(false);
  const [activeParentId, setActiveParentId] = useState<string | null>(null);
  const [mobileOpenCatId, setMobileOpenCatId] = useState<string | null>(null);
  // Compact chrome enters once the first screenful is clearly behind the user
  // (72px) and only releases after scrolling back near the top (24px); the 48px
  // hysteresis band absorbs elastic/rubber-band scrolling instead of flickering
  // the header height on every wobble. One rAF-coalesced listener, no per-pixel
  // rerenders.
  const scrolled = useScrollThreshold({ enter: 72, exit: 24 });
  const [cartBump, setCartBump] = useState(false);
  const [bumpSeq, setBumpSeq] = useState(0);
  const [wishlistBump, setWishlistBump] = useState(false);
  const [compareBump, setCompareBump] = useState(false);
  const prefersReduced = useLumexReducedMotion();
  const isMacPlatform = useMemo(
    () =>
      typeof navigator !== 'undefined' &&
      /Mac|iPhone|iPad|iPod/.test(navigator.platform),
    [],
  );
  const headerBarRef = useRef<HTMLDivElement | null>(null);
  const megaTriggerRef = useRef<HTMLButtonElement | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement | null>(null);
  const mobileSearchTriggerRef = useRef<HTMLButtonElement | null>(null);
  const mobileMenuCloseRef = useRef<HTMLButtonElement | null>(null);
  const mobileDrawerBodyRef = useRef<HTMLDivElement | null>(null);

  const { data: settings } = useStoreSettings();
  const { navigation } = useNavigation();
  const tr = useContentTranslator();
  const categoriesQuery = useCategories();
  const brandsQuery = useBrands();
  const cartCount = useCartStore((s) => s.count);
  const { items: wishlistItems } = useWishlist();
  const compareIds = useCompareStore((s) => s.ids);
  const recentSearches = useRecentSearchesStore((s) => s.queries);
  const pushRecentSearch = useRecentSearchesStore((s) => s.push);
  const clearRecentSearches = useRecentSearchesStore((s) => s.clear);
  const prevCountRef = useRef(cartCount);
  const prevWishlistCountRef = useRef(wishlistItems.length);
  const prevCompareCountRef = useRef(compareIds.length);

  const user = useAuthStore((s) => s.user);
  const role = useAuthStore((s) => s.role);
  const mobileMenuOpen = useUiStore((s) => s.mobileMenuOpen);
  const setMobileMenuOpen = useUiStore((s) => s.setMobileMenuOpen);
  const logoutMutation = useLogout();

  const rawPhone = settings?.contactPhone || t('footer.phone');
  const formattedPhone = formatPhone(rawPhone);
  const isTrackActive = location.pathname.startsWith('/track-order');

  const allCategories = categoriesQuery.data ?? [];
  const parentCategories = useMemo(
    () => allCategories.filter((c) => !c.parentId),
    [allCategories],
  );
  const subcategoriesByParent = useMemo(() => {
    const map: Record<string, Category[]> = {};
    for (const cat of allCategories) {
      if (cat.parentId) {
        if (!map[cat.parentId]) map[cat.parentId] = [];
        map[cat.parentId].push(cat);
      }
    }
    return map;
  }, [allCategories]);

  const activeParent =
    parentCategories.find((c) => c.id === activeParentId) ?? parentCategories[0] ?? null;
  const activeSubcategories = activeParent
    ? subcategoriesByParent[activeParent.id] ?? []
    : [];
  const megaProductsQuery = useProducts(
    {
      categoryId: activeParent?.id,
      page: 1,
      pageSize: 4,
      sort: 'featured',
      activeOnly: true,
    },
    megaOpen && Boolean(activeParent?.id),
  );
  const megaProducts = megaProductsQuery.data?.items ?? [];

  const activeMobileCat =
    mobileOpenCatId
      ? parentCategories.find((c) => c.id === mobileOpenCatId) ?? null
      : null;
  const activeMobileSubs = activeMobileCat
    ? subcategoriesByParent[activeMobileCat.id] ?? []
    : [];

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchTerm.trim());
    }, 180);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const suggestionsQuery = useSearchSuggestions(debouncedQuery);

  useEffect(() => {
    setSearchFocused(false);
    setActiveSuggestionIdx(-1);
    setMobileSearchOpen(false);
    setMegaOpen(false);
    setMobileOpenCatId(null);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (mobileMenuOpen) {
      setMobileOpenCatId(null);
    }
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (mobileDrawerBodyRef.current) {
      mobileDrawerBodyRef.current.scrollTop = 0;
    }
  }, [mobileOpenCatId]);

  useEffect(() => {
    setActiveSuggestionIdx(-1);
  }, [searchTerm, debouncedQuery, searchFocused, mobileSearchOpen]);

  useEffect(() => {
    if (mobileSearchOpen) {
      mobileSearchInputRef.current?.focus();
    }
  }, [mobileSearchOpen]);

  useEffect(() => {
    const onOpenSearch = () => {
      setMobileMenuOpen(false);
      setMegaOpen(false);
      setMobileSearchOpen(true);
    };
    window.addEventListener('lumex:open-search', onOpenSearch);
    return () => window.removeEventListener('lumex:open-search', onOpenSearch);
  }, [setMobileMenuOpen]);

  useEffect(() => {
    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setMegaOpen(false);
        setMobileMenuOpen(false);
        if (window.matchMedia('(min-width: 768px)').matches) {
          searchInputRef.current?.focus();
          setSearchFocused(true);
        } else {
          setMobileSearchOpen(true);
        }
      } else if (e.key === 'Escape') {
        const panel = document.getElementById('header-catalog-panel');
        const mobilePanel = document.getElementById('mobile-search-panel');
        const active = document.activeElement;
        const shouldRestoreMega = Boolean(panel && (panel.contains(active) || megaOpen));
        const shouldRestoreMobileSearch = Boolean(
          mobilePanel && (mobilePanel.contains(active) || mobileSearchOpen),
        );
        setMegaOpen(false);
        setSearchFocused(false);
        setMobileSearchOpen(false);
        if (shouldRestoreMega) {
          window.requestAnimationFrame(() => megaTriggerRef.current?.focus());
        } else if (shouldRestoreMobileSearch) {
          window.requestAnimationFrame(() => mobileSearchTriggerRef.current?.focus());
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [setMobileMenuOpen, megaOpen, mobileSearchOpen]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target as Node)
      ) {
        setSearchFocused(false);
      }
      if (
        headerBarRef.current &&
        !headerBarRef.current.contains(e.target as Node)
      ) {
        setMegaOpen(false);
        setMobileSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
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

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (wishlistItems.length > prevWishlistCountRef.current) {
      setWishlistBump(true);
      timer = setTimeout(() => setWishlistBump(false), 260);
    }
    prevWishlistCountRef.current = wishlistItems.length;
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [wishlistItems.length]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (compareIds.length > prevCompareCountRef.current) {
      setCompareBump(true);
      timer = setTimeout(() => setCompareBump(false), 260);
    }
    prevCompareCountRef.current = compareIds.length;
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [compareIds.length]);

  // Header search routes directly to /catalog?q=...
  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = searchTerm.trim();
    if (trimmed.length >= 2) {
      pushRecentSearch(trimmed);
    }
    setSearchFocused(false);
    setMobileSearchOpen(false);
    setMegaOpen(false);
    navigate(trimmed ? `/catalog?q=${encodeURIComponent(trimmed)}` : '/catalog');
    setMobileMenuOpen(false);
  };

  const handleClearSearch = () => {
    setSearchTerm('');
    setDebouncedQuery('');
    searchInputRef.current?.focus();
    setSearchFocused(true);
  };

  const handleSignOut = async () => {
    await logoutMutation.mutateAsync();
    setMobileMenuOpen(false);
    toast.success(t('auth.logoutSuccess'));
    navigate('/');
  };

  const topCategories = parentCategories.slice(0, 6);
  const popularSearchTerms = useMemo(
    () => (brandsQuery.data ?? []).slice(0, 4).map((b) => b.name),
    [brandsQuery.data],
  );
  const cmsHeaderLinks = (navigation?.header ?? []).filter(
    (link) => link.enabled && link.url,
  );
  const cmsMegaFeatured = (navigation?.megaMenuFeatured ?? []).filter(
    (link) => link.enabled && link.url,
  );
  const suggestions = suggestionsQuery.data;
  const hasSuggestions = Boolean(
    debouncedQuery.length >= 2 &&
      suggestions &&
      (suggestions.products.length > 0 ||
        suggestions.categories.length > 0 ||
        suggestions.brands.length > 0),
  );
  const keyboardNavItems = useMemo(() => {
    if (!hasSuggestions || !suggestions) return [];
    const items: { url: string; pushRecent?: boolean }[] = [];
    for (const p of suggestions.products) {
      items.push({ url: `/product/${p.slug}` });
    }
    for (const c of suggestions.categories) {
      items.push({ url: `/catalog?category=${c.slug}` });
    }
    for (const b of suggestions.brands) {
      items.push({ url: `/catalog?brand=${b.slug}` });
    }
    items.push({
      url: `/catalog?q=${encodeURIComponent(debouncedQuery)}`,
      pushRecent: true,
    });
    return items;
  }, [hasSuggestions, suggestions, debouncedQuery]);
  const showIdleDropdown =
    searchFocused &&
    debouncedQuery.length < 2 &&
    (recentSearches.length > 0 || topCategories.length > 0);
  const showQueryDropdown = searchFocused && debouncedQuery.length >= 2;
  const showSearchDropdown = showIdleDropdown || showQueryDropdown;

  const handleSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setSearchFocused(false);
      setMobileSearchOpen(false);
      if (mobileSearchOpen) mobileSearchTriggerRef.current?.focus();
      setActiveSuggestionIdx(-1);
      return;
    }
    if (!showSearchDropdown && !mobileSearchOpen) return;
    if (!keyboardNavItems.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveSuggestionIdx((prev) =>
        e.key === 'ArrowDown'
          ? (prev + 1) % keyboardNavItems.length
          : prev <= 0 ? keyboardNavItems.length - 1 : prev - 1,
      );
    } else if (e.key === 'Enter' && activeSuggestionIdx >= 0) {
      const picked = keyboardNavItems[activeSuggestionIdx];
      if (!picked) return;
      e.preventDefault();
      if (picked.pushRecent) pushRecentSearch(debouncedQuery);
      setSearchFocused(false);
      setMobileSearchOpen(false);
      setActiveSuggestionIdx(-1);
      navigate(picked.url);
    }
  };

  return (
    <header
      data-sticky-header
      className={cn(
        'no-print sticky top-0 z-[45] transition-shadow duration-(--motion-hover) motion-reduce:transition-none',
        scrolled && 'shadow-1',
      )}
    >
      {/* Main sticky bar with Catalog Mega-Menu */}
      <div
        ref={headerBarRef}
        className={cn(
          'relative border-b transition-colors duration-(--motion-hover) motion-reduce:transition-none',
          scrolled
            ? 'border-border-subtle bg-surface/95 supports-backdrop-filter:backdrop-blur-md'
            : 'border-border-default bg-surface',
        )}
      >
        <div
          className={cn(
            'lumex-container lumex-header-bar flex items-center justify-between gap-2 lg:gap-5 md:transition-[height] md:duration-(--motion-hover) motion-reduce:transition-none',
            scrolled ? 'h-14 md:h-[68px]' : 'h-14 md:h-20',
          )}
        >
          <div className="flex shrink-0 items-center gap-2 sm:gap-3 lg:gap-4">
            <Link
              to="/"
              className="flex min-h-11 shrink-0 items-center rounded-control transition-opacity duration-(--motion-standard) hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              <Logo size="sm" className="md:hidden" />
              <Logo size="md" className="hidden md:inline-flex" />
            </Link>

            {/* Catalog Mega-Menu Trigger */}
            <button
              ref={megaTriggerRef}
              type="button"
              onClick={() => {
                setSearchFocused(false);
                setMegaOpen((prev) => !prev);
              }}
              aria-expanded={megaOpen}
              aria-controls={megaOpen ? 'header-catalog-panel' : undefined}
              className={cn(
                'hidden h-11 shrink-0 items-center gap-2 rounded-control px-3 lg:px-4 text-small font-semibold shadow-1 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) whitespace-nowrap md:inline-flex focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-1',
                megaOpen
                  ? 'bg-emerald-900 text-white'
                  : 'bg-emerald-800 text-white hover:bg-emerald-900 hover:shadow-2',
              )}
            >
              <LayoutGrid className="size-5 shrink-0" aria-hidden="true" />
              <span className="sr-only lg:not-sr-only">{t('nav.catalog')}</span>
              <ChevronDown
                className={cn(
                  'hidden size-4 shrink-0 transition-transform duration-(--motion-button) lg:block',
                  megaOpen && 'rotate-180',
                )}
                aria-hidden="true"
              />
            </button>
          </div>

          {/* Prominent SaaS Command-Style Search Bar (routes to /catalog?q=...) */}
          <div ref={searchBoxRef} className="relative hidden min-w-0 max-w-3xl flex-1 md:block">
            <form onSubmit={handleSearch} className="group relative flex items-center">
              <Search
                className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-ink-muted transition-colors group-focus-within:text-emerald-600"
                aria-hidden="true"
              />
              <Input
                ref={searchInputRef}
                value={searchTerm}
                onFocus={() => {
                  setMegaOpen(false);
                  setSearchFocused(true);
                }}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setSearchFocused(true);
                }}
                onKeyDown={handleSearchKeyDown}
                role="combobox"
                aria-expanded={showSearchDropdown}
                aria-autocomplete="list"
                aria-controls={showSearchDropdown ? 'header-search-listbox' : undefined}
                aria-activedescendant={showQueryDropdown && hasSuggestions && activeSuggestionIdx >= 0 ? `header-search-option-${activeSuggestionIdx}` : undefined}
                placeholder={t('nav.searchPlaceholder')}
                className={cn('h-12 rounded-control border-border-default bg-surface-soft pl-11 text-base transition-colors duration-(--motion-button) hover:border-border-strong focus-visible:bg-surface focus-visible:ring-2 focus-visible:ring-brand-600/20', searchTerm ? 'pr-24' : 'pr-12 xl:pr-28')}
                aria-label={t('nav.searchButton')}
              />
              <div className="absolute inset-y-0 right-0 flex items-center">
                {searchTerm.length > 0 ? (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    aria-label={t('searchExtra.clearQuery')}
                    className="inline-flex size-11 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                ) : (
                  <kbd className="pointer-events-none mr-2 hidden items-center rounded-control border border-border-subtle bg-surface px-2 font-sans text-micro text-ink-muted xl:inline-flex">
                    {isMacPlatform ? '⌘K' : 'Ctrl K'}
                  </kbd>
                )}
                <button
                  type="submit"
                  aria-label={t('nav.searchButton')}
                                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-control bg-emerald-800 text-white transition-colors hover:bg-emerald-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                >
                  <Search className="size-5" aria-hidden="true" />
                </button>
              </div>
            </form>

            <AnimatePresence initial={false}>
              {showSearchDropdown && (
                <motion.div
                  key="header-search-listbox"
                  id="header-search-listbox"
                  role={showQueryDropdown && hasSuggestions ? 'listbox' : undefined}
                  aria-label={t('nav.searchButton')}
                  aria-busy={suggestionsQuery.isFetching}
                  initial={prefersReduced ? false : { opacity: 0, y: -6, scale: 0.99 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={prefersReduced ? undefined : { opacity: 0, y: -4, scale: 0.99 }}
                  transition={{
                    duration: prefersReduced ? 0 : MOTION_DURATION.micro,
                    ease: LUMEX_EASE,
                  }}
                  className="absolute top-full left-1/2 z-50 mt-2 w-[min(32rem,calc(100vw-2rem))] max-h-[calc(100dvh-144px)] -translate-x-1/2 overflow-y-auto overscroll-contain rounded-card border border-border-subtle bg-surface p-3 shadow-3"
                >
                {showIdleDropdown && (
                  <div className="space-y-4">
                    {recentSearches.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between px-1">
                          <span className="text-overline uppercase text-ink-muted">
                            {t('searchExtra.recentSearches')}
                          </span>
                          <button
                            type="button"
                            onClick={clearRecentSearches}
                            className="min-h-11 px-2 text-caption font-medium text-ink-muted transition-colors hover:text-ink"
                          >
                            {t('searchExtra.clearRecent')}
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {recentSearches.map((q) => (
                            <button
                              key={q}
                              type="button"
                              onClick={() => {
                                setSearchTerm(q);
                                setSearchFocused(false);
                                navigate(`/catalog?q=${encodeURIComponent(q)}`);
                              }}
                              className="inline-flex min-h-11 items-center gap-2 rounded-control border border-border-subtle bg-surface-muted px-3 py-2 text-caption font-medium text-ink transition-colors hover:border-emerald-600/45 hover:bg-emerald-50"
                            >
                              <Clock className="size-3 text-ink-muted" />
                              <span>{q}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {topCategories.length > 0 && (
                      <div
                        className={cn(
                          'space-y-2',
                          recentSearches.length > 0 && 'border-t border-border-subtle pt-3',
                        )}
                      >
                        <p className="px-1 text-overline uppercase text-ink-muted">
                          {t('searchExtra.popularCategories')}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {topCategories.map((cat) => (
                            <Link
                              key={cat.id}
                              to={`/catalog?category=${cat.slug}`}
                              onClick={() => setSearchFocused(false)}
                              className="inline-flex min-h-11 items-center rounded-control border border-border-subtle bg-surface-muted px-3 py-2 text-caption font-medium text-ink transition-colors hover:border-emerald-600/45 hover:bg-emerald-50 hover:text-emerald-800"
                            >
                              {getLocalized(cat.name, lang)}
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {showQueryDropdown && (
                  <div className="space-y-3">
                    {suggestionsQuery.isFetching && !suggestions && (
                      <div className="space-y-2 p-1">
                        {Array.from({ length: 3 }).map((_, idx) => (
                          <div key={idx} className="flex items-center gap-3">
                            <Skeleton className="size-10 shrink-0 rounded-control lumex-shimmer" />
                            <div className="flex-1 space-y-2">
                              <Skeleton className="h-4 w-2/3 lumex-shimmer" />
                              <Skeleton className="h-3 w-1/3 lumex-shimmer" />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {hasSuggestions && suggestions && (
                      <>
                        {suggestions.products.length > 0 && (
                          <div role="group" aria-label={t('searchExtra.suggestionsProducts')} className="space-y-1">
                            <p role="presentation" className="px-1 text-overline uppercase text-ink-muted">
                              {t('searchExtra.suggestionsProducts')}
                            </p>
                            {suggestions.products.map((prod, idx) => {
                              const isSelected = activeSuggestionIdx === idx;
                              const prodName = getLocalized(prod.name, lang);
                              return (
                                <Link
                                  key={prod.id}
                                  id={`header-search-option-${idx}`}
                                  role="option"
                                  to={`/product/${prod.slug}`}
                                  aria-selected={isSelected}
                                  onClick={() => setSearchFocused(false)}
                                  className={cn(
                                    'flex items-center gap-3 rounded-control px-3 py-2 transition-colors hover:bg-surface-muted',
                                    isSelected && 'bg-emerald-50 ring-1 ring-emerald-600/50',
                                  )}
                                >
                                  <div className="size-10 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface">
                                    <LumexImage
                                      src={prod.images[0] ?? ''}
                                      alt={prodName}
                                      fit="contain"
                                      sizes="40px"
                                      imgClassName="p-0.5 sm:p-0.5"
                                      className="size-full"
                                    />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className="line-clamp-2 break-words text-small font-semibold text-ink">
                                      {highlightMatch(prodName, debouncedQuery)}
                                    </p>
                                    <p className="font-mono text-micro text-ink-muted">
                                      {highlightMatch(prod.sku, debouncedQuery)}
                                    </p>
                                  </div>
                                  <Money
                                    amount={prod.price}
                                    className="shrink-0 text-small font-bold text-ink"
                                  />
                                </Link>
                              );
                            })}
                          </div>
                        )}

                        {suggestions.categories.length > 0 && (
                          <div role="group" aria-label={t('searchExtra.suggestionsCategories')} className="space-y-1 border-t border-border-subtle pt-3">
                            <p role="presentation" className="px-1 text-overline uppercase text-ink-muted">
                              {t('searchExtra.suggestionsCategories')}
                            </p>
                            <div className="flex flex-wrap gap-2 px-1">
                              {suggestions.categories.map((cat, cIdx) => {
                                const navIdx = suggestions.products.length + cIdx;
                                const isSelected = activeSuggestionIdx === navIdx;
                                return (
                                  <Link
                                    key={cat.id}
                                    id={`header-search-option-${navIdx}`}
                                    role="option"
                                    to={`/catalog?category=${cat.slug}`}
                                    aria-selected={isSelected}
                                    onClick={() => setSearchFocused(false)}
                                    className={cn(
                                      'min-h-11 inline-flex items-center rounded-control border border-border-subtle bg-surface-muted px-3 py-2 text-caption font-medium text-ink transition-colors hover:border-emerald-600/45 hover:bg-emerald-50',
                                      isSelected && 'border-emerald-600 bg-emerald-50 text-emerald-800',
                                    )}
                                  >
                                    {highlightMatch(getLocalized(cat.name, lang), debouncedQuery)}
                                  </Link>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {suggestions.brands.length > 0 && (
                          <div role="group" aria-label={t('searchExtra.suggestionsBrands')} className="space-y-1 border-t border-border-subtle pt-3">
                            <p role="presentation" className="px-1 text-overline uppercase text-ink-muted">
                              {t('searchExtra.suggestionsBrands')}
                            </p>
                            <div className="flex flex-wrap gap-2 px-1">
                              {suggestions.brands.map((b, bIdx) => {
                                const navIdx =
                                  suggestions.products.length +
                                  suggestions.categories.length +
                                  bIdx;
                                const isSelected = activeSuggestionIdx === navIdx;
                                return (
                                  <Link
                                    key={b.id}
                                    id={`header-search-option-${navIdx}`}
                                    role="option"
                                    to={`/catalog?brand=${b.slug}`}
                                    aria-selected={isSelected}
                                    onClick={() => setSearchFocused(false)}
                                    className={cn(
                                      'min-h-11 inline-flex items-center rounded-control border border-border-subtle bg-surface-muted px-3 py-2 font-sans text-caption font-semibold text-ink transition-colors hover:border-emerald-600/45 hover:bg-emerald-50',
                                      isSelected && 'border-emerald-600 bg-emerald-50 text-emerald-800',
                                    )}
                                  >
                                    {highlightMatch(b.name, debouncedQuery)}
                                  </Link>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div className="border-t border-border-subtle pt-3">
                          <Link
                            id={`header-search-option-${keyboardNavItems.length - 1}`}
                            role="option"
                            to={`/catalog?q=${encodeURIComponent(debouncedQuery)}`}
                            aria-selected={activeSuggestionIdx === keyboardNavItems.length - 1}
                            onClick={() => {
                              pushRecentSearch(debouncedQuery);
                              setSearchFocused(false);
                            }}
                            className={cn(
                              'flex min-h-11 items-center justify-between rounded-control bg-emerald-50 px-3 py-2 text-small font-semibold text-emerald-800 transition-colors hover:bg-emerald-100',
                              activeSuggestionIdx === keyboardNavItems.length - 1 &&
                                'ring-2 ring-emerald-600',
                            )}
                          >
                            <span className="truncate">
                              {t('searchExtra.viewAllResults', { query: debouncedQuery })}
                            </span>
                            <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                          </Link>
                        </div>
                      </>
                    )}

                    {!hasSuggestions && suggestionsQuery.isFetched && (
                      <div className="space-y-3 py-2">
                        <div className="text-center">
                          <p className="text-small font-medium text-ink">
                            {t(suggestionsQuery.isError ? 'common.errorDescription' : 'searchExtra.noSuggestions')}
                          </p>
                          <p className="mt-1 text-caption text-ink-muted">
                            {t('searchExtra.tryPopularCategories')}
                          </p>
                        </div>
                        <div className="space-y-2 border-t border-border-subtle pt-3">
                          <p className="px-1 text-overline uppercase text-ink-muted">
                            {t('searchExtra.popularQueriesLabel')}
                          </p>
                          <div className="flex flex-wrap gap-2 px-1">
                            {popularSearchTerms.map((term) => (
                              <button
                                key={term}
                                type="button"
                                onClick={() => {
                                  setSearchTerm(term);
                                  setDebouncedQuery(term);
                                }}
                                className="min-h-11 inline-flex items-center rounded-control border border-border-subtle bg-surface-muted px-3 py-2 text-caption font-medium text-ink transition-colors hover:border-emerald-600/45 hover:bg-emerald-50"
                              >
                                {term}
                              </button>
                            ))}
                            {topCategories.slice(0, 3).map((cat) => (
                              <Link
                                key={cat.id}
                                to={`/catalog?category=${cat.slug}`}
                                onClick={() => setSearchFocused(false)}
                                className="inline-flex min-h-11 items-center rounded-control border border-emerald-200 bg-emerald-50 px-3 py-2 text-caption font-medium text-emerald-800 transition-colors hover:bg-emerald-100"
                              >
                                {getLocalized(cat.name, lang)}
                              </Link>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1.5 xl:gap-2">
            {/* Mobile quick search trigger inside header */}
            <button
              type="button"
              ref={mobileSearchTriggerRef}
              onClick={() => {
                setMobileSearchOpen((prev) => {
                  const next = !prev;
                  if (next) {
                    setMegaOpen(false);
                    setMobileMenuOpen(false);
                  }
                  return next;
                });
              }}
              aria-expanded={mobileSearchOpen}
              aria-controls={mobileSearchOpen ? 'mobile-search-panel' : undefined}
              aria-label={t('nav.searchButton')}
              className={cn(
                'inline-flex size-11 items-center justify-center rounded-full transition-colors md:hidden',
                mobileSearchOpen
                  ? 'bg-emerald-50 text-emerald-800'
                  : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
              )}
            >
              {mobileSearchOpen ? (
                <X className="size-5" aria-hidden="true" />
              ) : (
                <Search className="size-5" aria-hidden="true" />
              )}
            </button>

            <div className="hidden shrink-0 md:block xl:hidden">
              <LanguageSwitch compact />
            </div>
            <div className="hidden shrink-0 xl:block">
              <LanguageSwitch tone="light" />
            </div>

            <Link
              to="/compare"
              className="relative hidden size-11 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink lg:inline-flex"
            >
              <GitCompareArrows className="size-5" aria-hidden="true" />
              {/* Icon-only link: the name comes from content (sr-only) instead of an
                  aria-label so the visible badge count stays part of the name. */}
              <span className="sr-only">
                {compareIds.length > 0
                  ? `${t('compare.title')} (${compareIds.length})`
                  : t('compare.title')}
              </span>
              <AnimatePresence initial={false}>
                {compareIds.length > 0 && (
                  <motion.span
                    key="compare-badge"
                    aria-hidden="true"
                    initial={prefersReduced ? false : { scale: 0.75, opacity: 0 }}
                    animate={
                      compareBump && !prefersReduced
                        ? { scale: 1.18, opacity: 1 }
                        : { scale: 1, opacity: 1 }
                    }
                    exit={prefersReduced ? undefined : { scale: 0.75, opacity: 0 }}
                    transition={{
                      duration: prefersReduced ? 0 : MOTION_DURATION.micro,
                      ease: LUMEX_EASE,
                    }}
                    className="absolute top-0 right-0 inline-flex min-w-4 items-center justify-center rounded-full bg-emerald-700 px-1 font-sans text-micro font-bold text-white tabular-nums"
                  >
                    {compareIds.length}
                  </motion.span>
                )}
              </AnimatePresence>
            </Link>

            <Link
              to="/wishlist"
              className="relative hidden size-11 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink active:scale-95 sm:inline-flex motion-reduce:transform-none"
            >
              <Heart className="size-5" aria-hidden="true" />
              {/* Icon-only link: the name comes from content (sr-only) instead of an
                  aria-label so the visible badge count stays part of the name. */}
              <span className="sr-only">
                {wishlistItems.length > 0
                  ? `${t('wishlist.title')} (${wishlistItems.length})`
                  : t('wishlist.title')}
              </span>
              <AnimatePresence initial={false}>
                {wishlistItems.length > 0 && (
                  <motion.span
                    key="wishlist-badge"
                    aria-hidden="true"
                    initial={prefersReduced ? false : { scale: 0.75, opacity: 0 }}
                    animate={
                      wishlistBump && !prefersReduced
                        ? { scale: 1.18, opacity: 1 }
                        : { scale: 1, opacity: 1 }
                    }
                    exit={prefersReduced ? undefined : { scale: 0.75, opacity: 0 }}
                    transition={{
                      duration: prefersReduced ? 0 : MOTION_DURATION.micro,
                      ease: LUMEX_EASE,
                    }}
                    className="absolute top-0 right-0 inline-flex min-w-4 items-center justify-center rounded-full bg-emerald-700 px-1 font-sans text-micro font-bold text-white tabular-nums"
                  >
                    {wishlistItems.length}
                  </motion.span>
                )}
              </AnimatePresence>
            </Link>

            <NotificationBell />

            {user ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="sm"
                      className="hidden h-11 min-w-11 gap-2 rounded-control px-2 text-ink whitespace-nowrap shrink-0 sm:inline-flex"
                    />
                  }
                >
                  <User className="size-5 text-ink-muted" />
                  <span className="sr-only xl:hidden">{t('nav.account')}</span>
                  <span className="hidden max-w-24 truncate xl:inline font-semibold">
                    {user.name.split(' ')[0]}
                  </span>
                  <ChevronDown className="size-3.5 text-ink-muted" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel className="space-y-1">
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
                    <DropdownMenuItem onClick={() => navigate('/account/notifications')}>
                      <Bell className="size-4" />
                      <span>{t('account.sidebar.notifications')}</span>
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
                className="hidden h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-control px-2 text-small font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink whitespace-nowrap sm:inline-flex"
              >
                <User className="size-5" />
                <span className="sr-only xl:not-sr-only">{t('nav.login')}</span>
              </Link>
            )}

            <Link
              to="/cart"
              className={cn(
                'relative inline-flex h-11 w-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-control border border-brand-800 bg-brand-800 text-small font-semibold text-white transition-colors duration-(--motion-button) hover:bg-brand-900 md:w-auto md:px-3',
                cartBump && 'ring-2 ring-brand-400 ring-offset-2',
              )}
            >
              <ShoppingCart className="size-5" strokeWidth={1.75} />
              <span className="sr-only xl:not-sr-only">{t('nav.cart')}</span>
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
                className="absolute top-0.5 right-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-champagne-100 px-1 font-sans text-micro font-bold text-ink tabular-nums md:static"
              >
                {cartCount}
              </motion.span>
            </Link>

            <Sheet
              open={mobileMenuOpen}
              onOpenChange={(open) => {
                setMobileMenuOpen(open);
                if (open) {
                  setMobileSearchOpen(false);
                }
              }}
            >
              <SheetTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-11 rounded-full md:hidden"
                    aria-label={t('common.openMenu')}
                  />
                }
              >
                <Menu className="size-5" />
              </SheetTrigger>
              <SheetContent
                side="right"
                showCloseButton={false}
                initialFocus={mobileMenuCloseRef}
                className="gap-0 overflow-hidden p-0"
              >
                <SheetHeader className="flex min-h-14 shrink-0 flex-row items-center justify-between gap-2 border-b border-border-subtle px-3 py-3 sm:px-4">
                  <SheetTitle className="min-w-0">
                    <Logo size="sm" />
                  </SheetTitle>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <LanguageSwitch compact />
                    <SheetClose
                      render={
                        <Button
                          ref={mobileMenuCloseRef}
                          variant="ghost"
                          size="icon"
                          className="size-11 shrink-0"
                          aria-label={t('common.close')}
                        />
                      }
                    >
                      <X className="size-5" aria-hidden="true" />
                    </SheetClose>
                  </div>
                </SheetHeader>
                <div
                  ref={mobileDrawerBodyRef}
                  className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain p-4"
                >
                  <AnimatePresence mode="wait" initial={false}>
                    {activeMobileCat ? (
                      <motion.div
                        key={`mobile-menu-cat-${activeMobileCat.id}`}
                        id={`mobile-category-${activeMobileCat.id}`}
                        initial={prefersReduced ? false : { opacity: 0, x: 20 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={prefersReduced ? undefined : { opacity: 0, x: 20 }}
                        transition={{
                          duration: prefersReduced ? 0 : MOTION_DURATION.micro,
                          ease: LUMEX_EASE,
                        }}
                        className="flex flex-col gap-4"
                      >
                        <button
                          type="button"
                          onClick={() => setMobileOpenCatId(null)}
                          className="inline-flex min-h-11 items-center gap-2 self-start rounded-control px-2 text-small font-semibold text-emerald-800 transition-colors hover:bg-emerald-50"
                        >
                          <ChevronLeft className="size-4 shrink-0" aria-hidden="true" />
                          <span>{t('common.back')}</span>
                        </button>

                        <div className="flex items-center gap-3 rounded-card border border-border-subtle bg-surface-muted/60 p-3">
                          <span className="size-12 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface">
                            <LumexImage
                              src={activeMobileCat.image || getCategoryStudioImage(activeMobileCat.slug)}
                              alt={getLocalized(activeMobileCat.name, lang)}
                              missingKind="category"
                              width={96}
                              height={96}
                              className="size-full"
                            />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="break-words text-small font-bold text-ink">
                              {getLocalized(activeMobileCat.name, lang)}
                            </p>
                            {activeMobileSubs.length > 0 && (
                              <p className="text-caption text-ink-muted">
                                {t('nav.subcategoriesCount', { count: activeMobileSubs.length })}
                              </p>
                            )}
                          </div>
                        </div>

                        <Link
                          to={`/catalog?category=${activeMobileCat.slug}`}
                          onClick={() => setMobileMenuOpen(false)}
                          className="flex min-h-11 items-center justify-between rounded-card bg-emerald-700 px-4 py-3 text-small font-semibold text-white shadow-1 transition-colors hover:bg-emerald-800"
                        >
                          <span>{t('nav.openCategory')}</span>
                          <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                        </Link>

                        {activeMobileSubs.length > 0 && (
                          <div className="space-y-1">
                            {activeMobileSubs.map((sub) => {
                              const subName = getLocalized(sub.name, lang);
                              return (
                                <Link
                                  key={sub.id}
                                  to={`/catalog?category=${sub.slug}`}
                                  onClick={() => setMobileMenuOpen(false)}
                                  className="flex min-h-11 items-center justify-between gap-3 rounded-control border border-border-subtle bg-surface px-3 py-2.5 text-small font-medium text-ink transition-colors hover:border-emerald-600/40 hover:bg-surface-muted"
                                >
                                  <span className="flex min-w-0 items-center gap-3">
                                    <span className="size-8 shrink-0 overflow-hidden rounded-small border border-border-subtle bg-surface-muted">
                                      <LumexImage
                                        src={sub.image || getCategoryStudioImage(sub.slug)}
                                        alt={subName}
                                        missingKind="category"
                                        width={64}
                                        height={64}
                                        className="size-full"
                                      />
                                    </span>
                                    <span className="min-w-0 break-words">{subName}</span>
                                  </span>
                                  <ChevronRight className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
                                </Link>
                              );
                            })}
                          </div>
                        )}

                        <div className="grid grid-cols-1 gap-2 border-t border-border-subtle pt-3">
                          <Link
                            to={`/catalog?category=${activeMobileCat.slug}&inStock=true`}
                            onClick={() => setMobileMenuOpen(false)}
                            className="flex min-h-11 items-center justify-between rounded-control border border-border-subtle bg-bg-page px-3 py-2 text-caption font-semibold text-ink transition-colors hover:bg-surface-muted"
                          >
                            <span>{t('catalog.filters.inStockOnly')}</span>
                            <ArrowRight className="size-3.5 text-emerald-600" aria-hidden="true" />
                          </Link>
                          <Link
                            to={`/catalog?category=${activeMobileCat.slug}&discounted=true`}
                            onClick={() => setMobileMenuOpen(false)}
                            className="flex min-h-11 items-center justify-between rounded-control border border-border-subtle bg-bg-page px-3 py-2 text-caption font-semibold text-ink transition-colors hover:bg-surface-muted"
                          >
                            <span>{t('catalog.filterDiscounted')}</span>
                            <ArrowRight className="size-3.5 text-emerald-600" aria-hidden="true" />
                          </Link>
                          <Link
                            to={`/catalog?category=${activeMobileCat.slug}&sort=new`}
                            onClick={() => setMobileMenuOpen(false)}
                            className="flex min-h-11 items-center justify-between rounded-control border border-border-subtle bg-bg-page px-3 py-2 text-caption font-semibold text-ink transition-colors hover:bg-surface-muted"
                          >
                            <span>{t('home.featured.tabNew')}</span>
                            <ArrowRight className="size-3.5 text-emerald-600" aria-hidden="true" />
                          </Link>
                        </div>
                      </motion.div>
                    ) : (
                      <motion.div
                        key="mobile-menu-root"
                        initial={prefersReduced ? false : { opacity: 0, x: -16 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={prefersReduced ? undefined : { opacity: 0, x: -16 }}
                        transition={{
                          duration: prefersReduced ? 0 : MOTION_DURATION.micro,
                          ease: LUMEX_EASE,
                        }}
                        className="flex min-h-full flex-col gap-5"
                      >
                        <form onSubmit={handleSearch} className="flex gap-2">
                          <Input
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            placeholder={t('nav.searchPlaceholder')}
                            aria-label={t('nav.searchButton')}
                            className="h-11 min-w-0 rounded-control text-base md:text-base"
                          />
                          <Button type="submit" size="icon" variant="secondary" className="size-11 shrink-0" aria-label={t('nav.searchButton')}>
                            <Search className="size-4" />
                          </Button>
                        </form>

                        {/* All Products + Categories with drill-down into subcategories */}
                        <div className="space-y-2">
                          <Link
                            to="/catalog"
                            onClick={() => setMobileMenuOpen(false)}
                            className="flex min-h-11 items-center justify-between rounded-card bg-emerald-700 px-4 py-3 text-small font-semibold text-white shadow-1 transition-colors hover:bg-emerald-800"
                          >
                            <span className="inline-flex items-center gap-3">
                              <LayoutGrid className="size-4" aria-hidden="true" />
                              <span>{t('nav.allProducts')}</span>
                            </span>
                            <ArrowRight className="size-4" aria-hidden="true" />
                          </Link>

                          <div className="space-y-1.5 pt-1">
                            {parentCategories.map((cat) => {
                              const subs = subcategoriesByParent[cat.id] ?? [];
                              const catName = getLocalized(cat.name, lang);
                              return (
                                <div
                                  key={cat.id}
                                  className="flex items-center justify-between gap-2 rounded-control border border-border-subtle bg-surface p-1.5 transition-colors hover:border-border-strong"
                                >
                                  <Link
                                    to={`/catalog?category=${cat.slug}`}
                                    onClick={() => setMobileMenuOpen(false)}
                                    className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-small px-1.5"
                                  >
                                    <span className="size-8 shrink-0 overflow-hidden rounded-control bg-surface-muted">
                                      <LumexImage
                                        src={cat.image || getCategoryStudioImage(cat.slug)}
                                        alt={catName}
                                        missingKind="category"
                                        width={64}
                                        height={64}
                                        className="size-full"
                                      />
                                    </span>
                                    <span className="line-clamp-2 break-words text-small font-semibold text-ink">
                                      {catName}
                                    </span>
                                  </Link>
                                  {subs.length > 0 && (
                                    <button
                                      type="button"
                                      aria-expanded={false}
                                      aria-label={catName}
                                      onClick={() => setMobileOpenCatId(cat.id)}
                                      className="inline-flex size-11 shrink-0 items-center justify-center rounded-control bg-surface-soft text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink"
                                    >
                                      <ChevronRight className="size-4" aria-hidden="true" />
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Highlighted Track Order card in mobile drawer */}
                        <Link
                          to="/track-order"
                          onClick={() => setMobileMenuOpen(false)}
                          className={cn(
                            'flex min-h-11 items-center justify-between rounded-card border px-4 py-3 text-small font-semibold shadow-1 transition-colors',
                            isTrackActive
                              ? 'border-emerald-700 bg-emerald-700 text-white'
                              : 'border-emerald-100 bg-emerald-50 text-emerald-800 hover:bg-emerald-100',
                          )}
                        >
                          <span className="inline-flex items-center gap-3">
                            <PackageSearch
                              className={cn('size-4', isTrackActive ? 'text-white' : 'text-emerald-600')}
                              aria-hidden="true"
                            />
                            <span>{t('nav.trackOrder')}</span>
                          </span>
                          <ArrowRight className="size-4" aria-hidden="true" />
                        </Link>

                        {cmsHeaderLinks.length > 0 && (
                          <nav
                            aria-label={t('nav.secondaryNav')}
                            className="flex flex-col gap-1"
                          >
                            {cmsHeaderLinks.map((item) => (
                              <CmsNavItem
                                key={item.id}
                                label={tr(item.label)}
                                url={item.url}
                                onNavigate={() => setMobileMenuOpen(false)}
                                className="flex min-h-11 items-center rounded-control px-4 py-2 text-small font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink"
                              />
                            ))}
                          </nav>
                        )}

                        <nav className="flex flex-col gap-1">
                          <NavLink
                            to="/wishlist"
                            onClick={() => setMobileMenuOpen(false)}
                            className={({ isActive }) =>
                              cn(
                                'flex min-h-11 items-center justify-between rounded-control px-4 py-2.5 text-small font-medium transition-colors',
                                isActive
                                  ? 'bg-emerald-50 font-semibold text-emerald-800'
                                  : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
                              )
                            }
                          >
                            <span>{t('wishlist.title')}</span>
                            {wishlistItems.length > 0 && (
                              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-100 px-2 text-caption font-bold text-emerald-800 tabular-nums">
                                {wishlistItems.length}
                              </span>
                            )}
                          </NavLink>
                          <NavLink
                            to="/compare"
                            onClick={() => setMobileMenuOpen(false)}
                            className={({ isActive }) =>
                              cn(
                                'flex min-h-11 items-center justify-between rounded-control px-4 py-2.5 text-small font-medium transition-colors',
                                isActive
                                  ? 'bg-emerald-50 font-semibold text-emerald-800'
                                  : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
                              )
                            }
                          >
                            <span>{t('compare.title')}</span>
                            {compareIds.length > 0 && (
                              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-surface-muted px-2 text-caption font-semibold text-ink-muted tabular-nums">
                                {compareIds.length}
                              </span>
                            )}
                          </NavLink>
                        </nav>

                        <div className="flex flex-col gap-3 border-t border-border-subtle pt-4">
                          {user ? (
                            <div className="flex flex-col gap-2">
                              <div className="px-3 py-1">
                                <p className="line-clamp-2 break-words text-small font-semibold text-ink">
                                  {user.name}
                                </p>
                                <p className="truncate text-caption text-ink-muted">
                                  {user.email}
                                </p>
                              </div>
                              <Link
                                to="/account"
                                onClick={() => setMobileMenuOpen(false)}
                                className="flex min-h-11 items-center rounded-control px-4 py-2 text-small font-medium text-ink hover:bg-surface-muted"
                              >
                                {t('account.sidebar.profile')}
                              </Link>
                              <Link
                                to="/account/orders"
                                onClick={() => setMobileMenuOpen(false)}
                                className="flex min-h-11 items-center rounded-control px-4 py-2 text-small font-medium text-ink hover:bg-surface-muted"
                              >
                                {t('account.sidebar.orders')}
                              </Link>
                              <Link
                                to="/account/notifications"
                                onClick={() => setMobileMenuOpen(false)}
                                className="flex min-h-11 items-center rounded-control px-4 py-2 text-small font-medium text-ink hover:bg-surface-muted"
                              >
                                {t('account.sidebar.notifications')}
                              </Link>
                              {(role === 'admin' || role === 'manager') && (
                                <Link
                                  to="/admin"
                                  onClick={() => setMobileMenuOpen(false)}
                                  className="flex min-h-11 items-center rounded-control px-4 py-2 text-small font-semibold text-emerald-800 hover:bg-emerald-50"
                                >
                                  {t('admin.panelTitle')}
                                </Link>
                              )}
                              <Button
                                variant="outline"
                                size="sm"
                                className="mt-1 min-h-11 justify-start text-status-danger hover:text-status-danger"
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
                              className="flex min-h-11 items-center rounded-control px-4 py-2 text-small font-medium text-ink hover:bg-surface-muted"
                            >
                              {t('nav.login')}
                            </Link>
                          )}
                        </div>

                        <div className="mt-auto space-y-1 border-t border-border-subtle pt-4 text-caption text-ink-muted">
                          <p className="font-semibold text-ink tabular-nums">{formattedPhone}</p>
                          <p>
                            {settings
                              ? getLocalized(settings.workingHours, lang)
                              : t('footer.hours')}
                          </p>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </div>

        {/* CMS-managed secondary navigation (hidden until links are added) */}
        {cmsHeaderLinks.length > 0 && (
          <div className="hidden border-b border-border-subtle bg-surface/90 backdrop-blur-xl md:block">
            <nav
              aria-label={t('nav.secondaryNav')}
              className="lumex-container flex min-h-11 items-center gap-6 overflow-x-auto"
            >
              {cmsHeaderLinks.map((item) => (
                <CmsNavItem
                  key={item.id}
                  label={tr(item.label)}
                  url={item.url}
                  onNavigate={() => setMegaOpen(false)}
                  className="inline-flex min-h-11 shrink-0 items-center text-caption font-semibold whitespace-nowrap text-ink-muted transition-colors hover:text-ink"
                />
              ))}
            </nav>
          </div>
        )}

        {/* Desktop Catalog Mega-Menu */}
        <AnimatePresence>
          {megaOpen && (
            <motion.div
              id="header-catalog-panel"
              initial={prefersReduced ? false : { opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? undefined : { opacity: 0, y: -8 }}
              transition={{
                duration: prefersReduced ? 0 : MOTION_DURATION.micro,
                ease: LUMEX_EASE,
              }}
              className="absolute top-full right-0 left-0 z-50 hidden pt-2 md:block"
            >
            <div className="lumex-container">
              <div className="flex max-h-[calc(100dvh-160px)] flex-col overflow-hidden rounded-card border border-border-subtle bg-surface shadow-3">
                {/* Mega-Menu Top Action Strip with "All Products" */}
                <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border-subtle bg-surface-muted/60 px-4 py-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <Link
                      to="/catalog"
                      onClick={() => setMegaOpen(false)}
                      className="inline-flex min-h-11 items-center gap-2 rounded-control bg-emerald-700 px-4 py-2 text-small font-semibold text-white shadow-1 transition-colors hover:bg-emerald-800"
                    >
                      <LayoutGrid className="size-3.5" aria-hidden="true" />
                      <span>{t('nav.allProducts')}</span>
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </Link>
                    <Link
                      to="/catalog?sort=new"
                      onClick={() => setMegaOpen(false)}
                      className="inline-flex min-h-11 items-center rounded-control border border-border-subtle bg-surface px-4 py-2 text-caption font-semibold text-ink transition-colors hover:border-emerald-600/40 hover:bg-emerald-50 hover:text-emerald-800"
                    >
                      {t('home.featured.tabNew')}
                    </Link>
                    <Link
                      to="/catalog?discounted=true"
                      onClick={() => setMegaOpen(false)}
                      className="inline-flex min-h-11 items-center rounded-control border border-border-subtle bg-surface px-4 py-2 text-caption font-semibold text-ink transition-colors hover:border-emerald-600/40 hover:bg-emerald-50 hover:text-emerald-800"
                    >
                      {t('home.featured.tabDiscounts')}
                    </Link>
                    {cmsMegaFeatured.map((item) => (
                      <CmsNavItem
                        key={item.id}
                        label={tr(item.label)}
                        url={item.url}
                        onNavigate={() => setMegaOpen(false)}
                        className="inline-flex min-h-11 items-center rounded-control border border-border-subtle bg-surface px-4 py-2 text-caption font-semibold text-ink transition-colors hover:border-emerald-600/40 hover:bg-emerald-50 hover:text-emerald-800"
                      />
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setMegaOpen(false);
                      window.requestAnimationFrame(() => megaTriggerRef.current?.focus());
                    }}
                    aria-label={t('common.close')}
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-surface hover:text-ink"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </div>

                {/* Two-Pane Category & Subcategory Explorer */}
                <div className="grid min-h-0 grid-cols-12">
                  {/* Left Parent Categories Rail */}
                  <div className="col-span-4 space-y-1 overflow-y-auto border-r border-border-subtle bg-surface-muted/35 p-3 lg:col-span-3">
                    {parentCategories.map((cat) => {
                      const isActive = activeParent?.id === cat.id;
                      const catName = getLocalized(cat.name, lang);
                      return (
                        <Link
                          key={cat.id}
                          to={`/catalog?category=${cat.slug}`}
                          onMouseEnter={() => setActiveParentId(cat.id)}
                          onFocus={() => setActiveParentId(cat.id)}
                          onClick={() => setMegaOpen(false)}
                          className={cn(
                            'relative flex items-center justify-between gap-3 rounded-control px-3 py-2.5 text-small font-medium transition-colors',
                            isActive
                              ? 'font-semibold text-emerald-800'
                              : 'text-ink hover:bg-surface',
                          )}
                        >
                          {isActive && (
                            <motion.span
                              layoutId="header-mega-parent-active"
                              aria-hidden="true"
                              transition={{
                                duration: prefersReduced ? 0 : MOTION_DURATION.micro,
                                ease: LUMEX_EASE,
                              }}
                              className="absolute inset-0 rounded-control bg-emerald-50"
                            />
                          )}
                          <span className="relative z-10 flex min-w-0 items-center gap-3">
                            <span className="size-8 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface">
                              <LumexImage
                                src={cat.image || getCategoryStudioImage(cat.slug)}
                                alt={catName}
                                missingKind="category"
                                width={64}
                                height={64}
                                className="size-full"
                              />
                            </span>
                            <span className="break-words">{catName}</span>
                          </span>
                          <ChevronRight
                            className={cn(
                              'relative z-10 size-4 shrink-0 transition-transform duration-(--motion-micro)',
                              isActive ? 'translate-x-0.5 text-emerald-600' : 'text-ink-subtle',
                            )}
                            aria-hidden="true"
                          />
                        </Link>
                      );
                    })}
                  </div>

                  {/* Right Subcategories + Visual Preview Panel */}
                  <div className="col-span-8 overflow-y-auto p-5 lg:col-span-9 lg:p-6">
                    {activeParent && (
                      <motion.div
                        key={activeParent.id}
                        initial={prefersReduced ? false : { opacity: 0, x: 6 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{
                          duration: prefersReduced ? 0 : MOTION_DURATION.micro,
                          ease: LUMEX_EASE,
                        }}
                        className="space-y-5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border-subtle pb-4">
                          <div className="flex items-center gap-4">
                            <div className="size-14 shrink-0 overflow-hidden rounded-card border border-border-subtle bg-surface-muted">
                              <LumexImage
                                src={activeParent.image || getCategoryStudioImage(activeParent.slug)}
                                alt={getLocalized(activeParent.name, lang)}
                                missingKind="category"
                                width={120}
                                height={120}
                                className="size-full"
                              />
                            </div>
                            <div>
                              <h3 className="font-heading text-h4 font-bold text-ink">
                                {getLocalized(activeParent.name, lang)}
                              </h3>
                              {activeSubcategories.length > 0 && (
                                <p className="text-caption text-ink-muted">
                                  {t('nav.subcategoriesCount', {
                                    count: activeSubcategories.length,
                                  })}
                                </p>
                              )}
                            </div>
                          </div>

                          <Link
                            to={`/catalog?category=${activeParent.slug}`}
                            onClick={() => setMegaOpen(false)}
                            className="inline-flex min-h-11 items-center gap-2 rounded-control border border-border-subtle bg-surface-muted px-4 py-2 text-small font-semibold text-ink transition-colors hover:border-emerald-600/40 hover:bg-emerald-50 hover:text-emerald-800"
                          >
                            <span>{t('nav.openCategory')}</span>
                            <ArrowRight className="size-4 text-emerald-600" aria-hidden="true" />
                          </Link>
                        </div>

                        {activeSubcategories.length > 0 && (
                          <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
                            {activeSubcategories.map((sub) => {
                              const subName = getLocalized(sub.name, lang);
                              return (
                                <Link
                                  key={sub.id}
                                  to={`/catalog?category=${sub.slug}`}
                                  onClick={() => setMegaOpen(false)}
                                  className="group/sub flex items-center justify-between gap-3 rounded-card border border-border-subtle bg-bg-page p-3 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:border-emerald-600/40 hover:bg-surface hover:shadow-1"
                                >
                                  <span className="flex min-w-0 items-center gap-3">
                                    <span className="size-11 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface">
                                      <LumexImage
                                        src={sub.image || getCategoryStudioImage(sub.slug)}
                                        alt={subName}
                                        missingKind="category"
                                        width={88}
                                        height={88}
                                        className="size-full"
                                      />
                                    </span>
                                    <span className="break-words text-small font-semibold text-ink group-hover/sub:text-emerald-700">
                                      {subName}
                                    </span>
                                  </span>
                                  <ArrowRight
                                    className="size-4 shrink-0 text-ink-subtle transition-colors group-hover/sub:text-emerald-600"
                                    aria-hidden="true"
                                  />
                                </Link>
                              );
                            })}
                          </div>
                        )}

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <Link
                            to={`/catalog?category=${activeParent.slug}&inStock=true`}
                            onClick={() => setMegaOpen(false)}
                            className="flex items-center justify-between rounded-card border border-border-subtle bg-bg-page px-4 py-3 text-small font-semibold text-ink transition-colors hover:border-emerald-600/40 hover:bg-surface"
                          >
                            <span>{t('catalog.filters.inStockOnly')}</span>
                            <ArrowRight className="size-4 text-emerald-600" aria-hidden="true" />
                          </Link>
                          <Link
                            to={`/catalog?category=${activeParent.slug}&discounted=true`}
                            onClick={() => setMegaOpen(false)}
                            className="flex items-center justify-between rounded-card border border-border-subtle bg-bg-page px-4 py-3 text-small font-semibold text-ink transition-colors hover:border-emerald-600/40 hover:bg-surface"
                          >
                            <span>{t('catalog.filterDiscounted')}</span>
                            <ArrowRight className="size-4 text-emerald-600" aria-hidden="true" />
                          </Link>
                          <Link
                            to={`/catalog?category=${activeParent.slug}&sort=new`}
                            onClick={() => setMegaOpen(false)}
                            className="flex items-center justify-between rounded-card border border-border-subtle bg-bg-page px-4 py-3 text-small font-semibold text-ink transition-colors hover:border-emerald-600/40 hover:bg-surface"
                          >
                            <span>{t('home.featured.tabNew')}</span>
                            <ArrowRight className="size-4 text-emerald-600" aria-hidden="true" />
                          </Link>
                        </div>

                        {megaProducts.length > 0 && (
                          <div className="space-y-3 border-t border-border-subtle pt-4">
                            <p className="text-overline uppercase text-ink-muted">
                              {t('searchExtra.suggestionsProducts')}
                            </p>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              {megaProducts.map((prod) => {
                                const prodName = getLocalized(prod.name, lang);
                                return (
                                  <Link
                                    key={prod.id}
                                    to={`/product/${prod.slug}`}
                                    onClick={() => setMegaOpen(false)}
                                    className="group/prod flex items-center gap-3 rounded-card border border-border-subtle bg-bg-page p-3 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:border-emerald-600/40 hover:bg-surface hover:shadow-1"
                                  >
                                    <span className="size-14 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface">
                                      <LumexImage
                                        src={prod.images[0] ?? ''}
                                        alt={prodName}
                                        fit="contain"
                                        sizes="56px"
                                        imgClassName="p-1 sm:p-1"
                                        width={112}
                                        height={112}
                                        className="size-full"
                                      />
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <p className="line-clamp-1 text-small font-semibold text-ink transition-colors group-hover/prod:text-emerald-700">
                                        {prodName}
                                      </p>
                                      <div className="mt-1 flex flex-wrap items-center gap-2">
                                        <Money
                                          amount={prod.price}
                                          className="text-small font-bold text-ink"
                                        />
                                        {prod.originalPrice && prod.originalPrice > prod.price && (
                                          <Money
                                            amount={prod.originalPrice}
                                            className="text-caption text-ink-muted line-through"
                                          />
                                        )}
                                      </div>
                                    </div>
                                    <ArrowRight
                                      className="size-4 shrink-0 text-ink-subtle transition-colors group-hover/prod:text-emerald-600"
                                      aria-hidden="true"
                                    />
                                  </Link>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </motion.div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
          )}
        </AnimatePresence>

        {/* Full-width mobile search sheet with scrim backdrop & live autocomplete */}
        <AnimatePresence>
          {mobileSearchOpen && (
            <>
              <motion.div
                key="mobile-search-backdrop"
                aria-hidden="true"
                initial={prefersReduced ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={prefersReduced ? undefined : { opacity: 0 }}
                transition={{
                  duration: prefersReduced ? 0 : MOTION_DURATION.micro,
                  ease: LUMEX_EASE,
                }}
                onClick={() => setMobileSearchOpen(false)}
                className="absolute inset-x-0 top-full z-40 h-dvh bg-obsidian-900/35 md:hidden"
              />
              <motion.div
                key="mobile-search-panel"
                id="mobile-search-panel"
                initial={prefersReduced ? false : { opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReduced ? undefined : { opacity: 0, y: -10 }}
                transition={{
                  duration: prefersReduced ? 0 : MOTION_DURATION.micro,
                  ease: LUMEX_EASE,
                }}
                className="absolute top-full right-0 left-0 z-50 max-h-[calc(100dvh-60px)] overflow-y-auto overscroll-contain border-t border-b border-border-subtle bg-surface px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-3 md:hidden"
              >
            <form onSubmit={handleSearch} className="relative flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-emerald-600"
                  aria-hidden="true"
                />
                <Input
                  ref={mobileSearchInputRef}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  role="combobox"
                  aria-autocomplete="list"
                  aria-expanded={hasSuggestions}
                  aria-controls={hasSuggestions ? 'mobile-search-listbox' : undefined}
                  aria-activedescendant={hasSuggestions && activeSuggestionIdx >= 0 ? `mobile-search-option-${activeSuggestionIdx}` : undefined}
                  placeholder={t('nav.searchPlaceholder')}
                  aria-label={t('nav.searchButton')}
                  className="h-11 min-w-0 rounded-control border-border-strong bg-surface-muted pr-11 pl-10 text-base focus-visible:bg-surface"
                />
                {searchTerm.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm('');
                      mobileSearchInputRef.current?.focus();
                    }}
                    aria-label={t('searchExtra.clearQuery')}
                    className="absolute top-1/2 right-0 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-control text-ink-muted hover:text-ink"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                )}
              </div>
              <Button type="submit" size="sm" className="h-11 min-h-11 shrink-0 rounded-control px-3">
                {t('nav.searchButton')}
              </Button>
            </form>

            {debouncedQuery.length < 2 ? (
              <div className="mt-3 space-y-3 border-t border-border-subtle pt-3">
                {recentSearches.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {recentSearches.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => {
                          setSearchTerm(q);
                          setMobileSearchOpen(false);
                          navigate(`/catalog?q=${encodeURIComponent(q)}`);
                        }}
                        className="inline-flex min-h-11 items-center gap-2 rounded-control border border-border-subtle bg-surface-muted px-3 py-2 text-caption font-medium text-ink transition-colors hover:bg-emerald-50"
                      >
                        <Clock className="size-3.5 text-ink-muted" />
                        <span>{q}</span>
                      </button>
                    ))}
                  </div>
                )}
                {topCategories.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {topCategories.map((cat) => (
                      <Link
                        key={cat.id}
                        to={`/catalog?category=${cat.slug}`}
                        onClick={() => setMobileSearchOpen(false)}
                        className="inline-flex min-h-11 items-center rounded-control border border-border-subtle bg-surface-muted px-3 py-2 text-caption font-medium text-ink transition-colors hover:bg-emerald-50"
                      >
                        {getLocalized(cat.name, lang)}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-3 space-y-2 border-t border-border-subtle pt-3">
                {suggestionsQuery.isFetching && !suggestions && (
                  <div role="status" className="space-y-2">
                    <span className="sr-only">{t('common.loading')}</span>
                    {[0, 1, 2].map((idx) => <Skeleton key={idx} className="h-14 w-full rounded-control lumex-shimmer" />)}
                  </div>
                )}
                {!hasSuggestions && suggestionsQuery.isFetched && (
                  <p role="status" className="py-4 text-small text-ink-muted">{t(suggestionsQuery.isError ? 'common.errorDescription' : 'searchExtra.noSuggestions')}</p>
                )}
                {hasSuggestions && suggestions && (
                <div id="mobile-search-listbox" role="listbox" aria-label={t('nav.searchButton')} className="space-y-2">
                  {suggestions.products.map((prod, idx) => (
                    <Link
                      key={prod.id}
                      id={`mobile-search-option-${idx}`}
                      role="option"
                      aria-selected={activeSuggestionIdx === idx}
                      to={`/product/${prod.slug}`}
                      onClick={() => setMobileSearchOpen(false)}
                      className={cn('flex min-h-11 items-center gap-3 rounded-control px-2 py-2 hover:bg-surface-muted', activeSuggestionIdx === idx && 'bg-emerald-50 ring-1 ring-emerald-600')}
                    >
                      <div className="size-10 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface">
                        <LumexImage
                          src={prod.images[0] ?? ''}
                          alt={getLocalized(prod.name, lang)}
                          fit="contain"
                          sizes="40px"
                          imgClassName="p-0.5 sm:p-0.5"
                          className="size-full"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 break-words text-small font-semibold text-ink">
                          {getLocalized(prod.name, lang)}
                        </p>
                      </div>
                      <Money amount={prod.price} className="shrink-0 text-small font-bold text-ink" />
                    </Link>
                  ))}
                  {suggestions.categories.map((cat, idx) => (
                    <Link
                      key={cat.id}
                      id={`mobile-search-option-${suggestions.products.length + idx}`}
                      role="option"
                      aria-selected={activeSuggestionIdx === suggestions.products.length + idx}
                      to={`/catalog?category=${cat.slug}`}
                      onClick={() => setMobileSearchOpen(false)}
                      className="flex min-h-11 items-center rounded-control px-3 py-2 text-small text-ink hover:bg-surface-muted aria-selected:bg-emerald-50"
                    >
                      {getLocalized(cat.name, lang)}
                    </Link>
                  ))}
                  {suggestions.brands.map((brand, idx) => (
                    <Link
                      key={brand.id}
                      id={`mobile-search-option-${suggestions.products.length + suggestions.categories.length + idx}`}
                      role="option"
                      aria-selected={activeSuggestionIdx === suggestions.products.length + suggestions.categories.length + idx}
                      to={`/catalog?brand=${brand.slug}`}
                      onClick={() => setMobileSearchOpen(false)}
                      className="flex min-h-11 items-center rounded-control px-3 py-2 text-small text-ink hover:bg-surface-muted aria-selected:bg-emerald-50"
                    >
                      {brand.name}
                    </Link>
                  ))}
                  <Link
                    id={`mobile-search-option-${keyboardNavItems.length - 1}`}
                    role="option"
                    aria-selected={activeSuggestionIdx === keyboardNavItems.length - 1}
                    to={`/catalog?q=${encodeURIComponent(debouncedQuery)}`}
                    onClick={() => {
                      pushRecentSearch(debouncedQuery);
                      setMobileSearchOpen(false);
                    }}
                    className="flex min-h-11 items-center justify-between rounded-control bg-emerald-50 px-3 py-2 text-small font-semibold text-emerald-800 aria-selected:ring-2 aria-selected:ring-emerald-600"
                  >
                    <span className="truncate">
                      {t('searchExtra.viewAllResults', { query: debouncedQuery })}
                    </span>
                    <ArrowRight className="size-4 shrink-0" />
                  </Link>
                </div>
                )}
              </div>
            )}
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
}
