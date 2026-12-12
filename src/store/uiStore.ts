import { create } from 'zustand';
import type { ContactContext } from '../lib/contact';
import i18n, { LANG_STORAGE_KEY, persistLanguage } from '../lib/i18n';
import { getLanguageFromSearch } from '../lib/seoConfig';
import type { Locale } from '../services/types';

/**
 * A crawlable `?lang=` value on the current URL is authoritative, so a shared
 * or indexed Russian link always opens in Russian. The stored preference is
 * only a fallback for clean URLs.
 */
function getInitialLang(): Locale {
  if (typeof window === 'undefined') return 'hy';
  const fromUrl = getLanguageFromSearch(window.location.search);
  if (fromUrl) return fromUrl;
  const stored = window.localStorage.getItem(LANG_STORAGE_KEY);
  return stored === 'ru' ? 'ru' : 'hy';
}

type UiState = {
  lang: Locale;
  cartOpen: boolean;
  mobileMenuOpen: boolean;
  contactContext: ContactContext;
  setLang: (lang: Locale) => void;
  setCartOpen: (open: boolean) => void;
  setMobileMenuOpen: (open: boolean) => void;
  setContactContext: (contactContext: ContactContext) => void;
};

export const useUiStore = create<UiState>((set) => ({
  lang: getInitialLang(),
  cartOpen: false,
  mobileMenuOpen: false,
  contactContext: { type: 'generic' },
  setLang: (lang) => {
    persistLanguage(lang);
    void i18n.changeLanguage(lang);
    set({ lang });
  },
  setCartOpen: (cartOpen) => set({ cartOpen }),
  setMobileMenuOpen: (mobileMenuOpen) => set({ mobileMenuOpen }),
  setContactContext: (contactContext) => set({ contactContext }),
}));

