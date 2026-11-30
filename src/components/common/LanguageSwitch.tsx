import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/utils';
import { useUiStore } from '../../store/uiStore';

export function LanguageSwitch() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang);
  const setLang = useUiStore((s) => s.setLang);

  return (
    <div
      className="inline-flex items-center rounded-md border border-lumex-mist bg-lumex-sand p-0.5"
      role="group"
      aria-label={t('common.language')}
    >
      <button
        type="button"
        onClick={() => setLang('hy')}
        className={cn(
          'rounded-sm px-2.5 py-1 text-caption font-semibold whitespace-nowrap transition-colors',
          lang === 'hy'
            ? 'bg-white text-lumex-graphite shadow-soft'
            : 'text-lumex-stone hover:text-lumex-graphite',
        )}
      >
        ՀԱՅ
      </button>
      <button
        type="button"
        onClick={() => setLang('ru')}
        className={cn(
          'rounded-sm px-2.5 py-1 text-caption font-semibold whitespace-nowrap transition-colors',
          lang === 'ru'
            ? 'bg-white text-lumex-graphite shadow-soft'
            : 'text-lumex-stone hover:text-lumex-graphite',
        )}
      >
        РУС
      </button>
    </div>
  );
}
