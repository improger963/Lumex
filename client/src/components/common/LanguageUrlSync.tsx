import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useUiStore } from '../../store/uiStore';

/**
 * Keeps the crawlable language URL in sync with the active language:
 * Russian pages carry `?lang=ru`, Armenian pages use the clean URL. Uses a
 * history replace so switching language never adds back-navigation entries and
 * never reloads the SPA.
 */
export function LanguageUrlSync() {
  const location = useLocation();
  const navigate = useNavigate();
  const lang = useUiStore((state) => state.lang);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const urlLang = params.get('lang');

    if (lang === 'ru') {
      if (urlLang === 'ru') return;
      params.set('lang', 'ru');
    } else if (urlLang !== null) {
      params.delete('lang');
    } else {
      return;
    }

    const search = params.toString();
    navigate(
      {
        pathname: location.pathname,
        search: search ? `?${search}` : '',
        hash: location.hash,
      },
      { replace: true, preventScrollReset: true },
    );
  }, [lang, location.pathname, location.search, location.hash, navigate]);

  return null;
}
