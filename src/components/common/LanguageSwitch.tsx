import type { MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { buildLanguageHref } from '../../lib/seoConfig';
import { cn } from '../../lib/utils';
import type { Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

type LanguageSwitchProps = {
  tone?: 'light' | 'dark';
  compact?: boolean;
};

const LANGUAGES: { code: Locale; label: string }[] = [
  { code: 'hy', label: 'ՀԱՅ' },
  { code: 'ru', label: 'РУС' },
];

export function LanguageSwitch({ tone = 'light', compact = false }: LanguageSwitchProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const lang = useUiStore((s) => s.lang);
  const setLang = useUiStore((s) => s.setLang);

  const isDark = tone === 'dark';

  const handleSelect = (target: Locale) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    setLang(target);
  };

  if (compact) {
    return (
      <select
        value={lang}
        onChange={(event) => setLang(event.target.value === 'ru' ? 'ru' : 'hy')}
        aria-label={t('common.language')}
        className="h-11 w-20 rounded-control border border-border-subtle bg-surface px-2 font-sans text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
      >
        {LANGUAGES.map((language) => (
          <option key={language.code} value={language.code} lang={language.code}>
            {language.label}
          </option>
        ))}
      </select>
    );
  }

  return (
    <div
      className={cn(
        'inline-flex items-center rounded-control border',
        isDark
          ? 'border-obsidian-700 bg-obsidian-800'
          : 'border-border-subtle bg-surface-muted',
      )}
      role="group"
      aria-label={t('common.language')}
    >
      {LANGUAGES.map((language) => (
        <a
          key={language.code}
          href={buildLanguageHref(location.pathname, location.search, language.code)}
          hrefLang={language.code}
          lang={language.code}
          onClick={handleSelect(language.code)}
          aria-current={lang === language.code ? 'true' : undefined}
          className={cn(
            'inline-flex min-h-11 min-w-11 items-center justify-center rounded-control px-2 py-2 text-center font-sans text-caption font-semibold whitespace-nowrap transition-colors duration-(--motion-button) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-1',
            lang === language.code
              ? isDark
                ? 'bg-emerald-700 text-white shadow-1 hover:bg-emerald-600'
                : 'bg-surface text-ink shadow-1 hover:bg-emerald-50'
              : isDark
                ? 'text-white/70 hover:bg-obsidian-700 hover:text-white'
                : 'text-ink-muted hover:bg-surface/80 hover:text-ink',
          )}
        >
          {language.label}
        </a>
      ))}
    </div>
  );
}
