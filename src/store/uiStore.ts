import { create } from 'zustand';
import i18n, { LANG_STORAGE_KEY, persistLanguage } from '../lib/i18n';
import type { Locale } from '../services/types';

function getInitialLang(): Locale {
  if (typeof window === 'undefined') return 'hy';
  const stored = window.localStorage.getItem(LANG_STORAGE_KEY);
  return stored === 'ru' ? 'ru' : 'hy';
}

type UiState = {
  lang: Locale;
  cartOpen: boolean;
  mobileMenuOpen: boolean;
  setLang: (lang: Locale) => void;
  setCartOpen: (open: boolean) => void;
  setMobileMenuOpen: (open: boolean) => void;
};

export const useUiStore = create<UiState>((set) => ({
  lang: getInitialLang(),
  cartOpen: false,
  mobileMenuOpen: false,
  setLang: (lang) => {
    persistLanguage(lang);
    void i18n.changeLanguage(lang);
    set({ lang });
  },
  setCartOpen: (cartOpen) => set({ cartOpen }),
  setMobileMenuOpen: (mobileMenuOpen) => set({ mobileMenuOpen }),
}));
