import { forwardRef, useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Input } from '../ui/input';

type PasswordInputProps = Omit<ComponentProps<typeof Input>, 'type'>;

export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  ({ className, ...props }, ref) => {
    const { t } = useTranslation();
    const [visible, setVisible] = useState(false);

    return (
      <div className="relative">
        <Input
          ref={ref}
          type={visible ? 'text' : 'password'}
          className={cn('min-h-11 pr-12', className)}
          {...props}
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? t('auth.hidePassword') : t('auth.showPassword')}
          aria-pressed={visible}
          aria-controls={props.id}
          disabled={props.disabled}
          className="absolute inset-y-0 right-0 flex min-h-11 w-11 items-center justify-center rounded-r-control text-ink-muted transition-colors duration-(--motion-button) hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:pointer-events-none disabled:opacity-50"
        >
          {visible ? <EyeOff className="size-5" aria-hidden="true" strokeWidth={1.75} /> : <Eye className="size-5" aria-hidden="true" strokeWidth={1.75} />}
        </button>
      </div>
    );
  },
);

PasswordInput.displayName = 'PasswordInput';
