import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/utils';
import { useUiStore } from '../../store/uiStore';

type LanguageSwitchProps = {
  tone?: 'light' | 'dark';
};

export function LanguageSwitch({ tone = 'light' }: LanguageSwitchProps) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang);
  const setLang = useUiStore((s) => s.setLang);

  const isDark = tone === 'dark';

  return (
    <div
      className={cn(
        'inline-flex items-center rounded-xs border p-0.5',
        isDark
          ? 'border-obsidian-700 bg-obsidian-900'
          : 'border-alabaster-200 bg-alabaster-100',
      )}
      role="group"
      aria-label={t('common.language')}
    >
      <button
        type="button"
        onClick={() => setLang('hy')}
        className={cn(
          'rounded-xs px-2.5 py-0.5 font-mono text-[11px] font-semibold tracking-wider whitespace-nowrap transition-colors',
          lang === 'hy'
            ? isDark
              ? 'bg-emerald-600 text-alabaster-50 shadow-1'
              : 'bg-obsidian-950 text-alabaster-50 shadow-1'
            : isDark
              ? 'text-ink-subtle hover:text-alabaster-50'
              : 'text-ink-muted hover:text-ink',
        )}
      >
        ՀԱՅ
      </button>
      <button
        type="button"
        onClick={() => setLang('ru')}
        className={cn(
          'rounded-xs px-2.5 py-0.5 font-mono text-[11px] font-semibold tracking-wider whitespace-nowrap transition-colors',
          lang === 'ru'
            ? isDark
              ? 'bg-emerald-600 text-alabaster-50 shadow-1'
              : 'bg-obsidian-950 text-alabaster-50 shadow-1'
            : isDark
              ? 'text-ink-subtle hover:text-alabaster-50'
              : 'text-ink-muted hover:text-ink',
        )}
      >
        РУС
      </button>
    </div>
  );
}
