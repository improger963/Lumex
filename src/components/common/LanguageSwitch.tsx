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
        'inline-flex items-center gap-1 rounded-full border p-1',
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
        className={cn(
          'rounded-full px-3 py-1 font-sans text-caption font-semibold whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-1',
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
        className={cn(
          'rounded-full px-3 py-1 font-sans text-caption font-semibold whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-1',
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
