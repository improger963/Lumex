import { useTranslation } from 'react-i18next';
import { Check, Circle } from 'lucide-react';
import { cn } from '../../lib/utils';

type PasswordStrengthHintProps = {
  password: string;
  id?: string;
};

export function PasswordStrengthHint({
  password,
  id,
}: PasswordStrengthHintProps) {
  const { t } = useTranslation();

  const hasLength = password.length >= 8;
  const hasLetter = /[A-Za-zԱ-Ֆա-ֆА-Яа-яЁё]/.test(password);
  const hasNumber = /\d/.test(password);
  const score = [hasLength, hasLetter, hasNumber].filter(Boolean).length;

  const rules = [
    { ok: hasLength, label: t('auth.register.passwordHintLength') },
    { ok: hasLetter, label: t('auth.register.passwordHintLetter') },
    { ok: hasNumber, label: t('auth.register.passwordHintNumber') },
  ];

  return (
    <div id={id} className="space-y-2 pt-1">
      <div
        className="grid grid-cols-3 gap-2"
        aria-label={t('auth.register.passwordHint')}
      >
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className={cn(
              'h-1.5 rounded-full transition-colors duration-(--motion-standard)',
              idx < score
                ? score === 3
                  ? 'bg-emerald-700'
                  : 'bg-emerald-500'
                : 'bg-border-subtle',
            )}
          />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-caption">
        {rules.map((rule) => (
          <li
            key={rule.label}
            className={cn(
              'inline-flex items-center gap-1 transition-colors duration-(--motion-micro)',
              rule.ok ? 'font-medium text-ink' : 'text-ink-muted',
            )}
          >
            {rule.ok ? (
              <Check className="size-3 shrink-0 text-emerald-700" />
            ) : (
              <Circle className="size-3 shrink-0" />
            )}
            <span>{rule.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
