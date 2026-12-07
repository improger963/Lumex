import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/utils';
import { useUiStore } from '../../store/uiStore';

type LanguageSwitchProps = {
  tone?: 'light' | 'dark';
  compact?: boolean;
};

export function LanguageSwitch({ tone = 'light', compact = false }: LanguageSwitchProps) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang);
  const setLang = useUiStore((s) => s.setLang);

  const isDark = tone === 'dark';

  if (compact) {
    return (
      <select
        value={lang}
        onChange={(event) => setLang(event.target.value === 'ru' ? 'ru' : 'hy')}
        aria-label={t('common.language')}
        className="h-11 w-20 rounded-control border border-border-subtle bg-surface px-2 font-sans text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
      >
        <option value="hy" lang="hy">ՀԱՅ</option>
        <option value="ru" lang="ru">РУС</option>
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
      <button
        type="button"
        onClick={() => setLang('hy')}
        aria-pressed={lang === 'hy'}
        lang="hy"
        className={cn(
          'min-h-11 min-w-11 rounded-control px-2 py-2 font-sans text-caption font-semibold whitespace-nowrap transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-1',
          lang === 'hy'
            ? isDark
              ? 'bg-emerald-700 text-white shadow-1 hover:bg-emerald-600'
              : 'bg-surface text-ink shadow-1 hover:bg-emerald-50'
            : isDark
              ? 'text-white/70 hover:bg-obsidian-700 hover:text-white'
              : 'text-ink-muted hover:bg-surface/80 hover:text-ink',
        )}
      >
        ՀԱՅ
      </button>
      <button
        type="button"
        onClick={() => setLang('ru')}
        aria-pressed={lang === 'ru'}
        lang="ru"
        className={cn(
          'min-h-11 min-w-11 rounded-control px-2 py-2 font-sans text-caption font-semibold whitespace-nowrap transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-1',
          lang === 'ru'
            ? isDark
              ? 'bg-emerald-700 text-white shadow-1 hover:bg-emerald-600'
              : 'bg-surface text-ink shadow-1 hover:bg-emerald-50'
            : isDark
              ? 'text-white/70 hover:bg-obsidian-700 hover:text-white'
              : 'text-ink-muted hover:bg-surface/80 hover:text-ink',
        )}
      >
        РУС
      </button>
    </div>
  );
}
