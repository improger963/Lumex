import { MessageCircle, Phone, PhoneCall, Send } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import {
  formatTelHref,
  getActiveMessengerChannels,
  isLikelyDesktop,
  type ContactContext,
} from '../../lib/contact';
import { cn, formatPhone } from '../../lib/utils';
import type { Locale, MessengerChannelId } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

type MessengerLinksProps = {
  context: ContactContext;
  title?: string;
  showCallUs?: boolean;
  variant?: 'pills' | 'row' | 'compact' | 'footer';
  className?: string;
};

function ChannelIcon({ id }: { id: MessengerChannelId }) {
  if (id === 'telegram') {
    return <Send className="size-4 shrink-0" aria-hidden="true" />;
  }
  if (id === 'viber') {
    return <PhoneCall className="size-4 shrink-0" aria-hidden="true" />;
  }
  return <MessageCircle className="size-4 shrink-0" aria-hidden="true" />;
}

export function MessengerLinks({
  context,
  title,
  showCallUs = false,
  variant = 'pills',
  className,
}: MessengerLinksProps) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const { data: settings } = useStoreSettings();

  const channels = getActiveMessengerChannels(settings, context, lang);
  const rawPhone = settings?.contactPhone?.trim() || '';
  const hasPhone = showCallUs && rawPhone.length > 0;

  if (channels.length === 0 && !hasPhone) {
    return null;
  }

  const handleChannelClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    id: MessengerChannelId,
    rawValue: string,
    displayValue: string,
  ) => {
    if (id === 'viber' && isLikelyDesktop()) {
      e.preventDefault();
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        void navigator.clipboard.writeText(rawValue).catch(() => {});
      }
      toast.success(
        t('comm.messengers.viberDesktopCopied', {
          number: displayValue || rawValue,
        }),
      );
    }
  };

  const buttonClass = (id: MessengerChannelId | 'phone') => {
    if (variant === 'footer') {
      return 'inline-flex min-h-11 md:min-h-9 items-center gap-2 rounded-full border border-obsidian-700 bg-obsidian-800 px-3.5 py-1.5 text-caption font-semibold text-white transition-colors hover:border-emerald-500 hover:bg-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500';
    }
    if (variant === 'compact') {
      return 'inline-flex min-h-11 sm:min-h-8 items-center gap-1.5 rounded-full border border-border-subtle bg-surface px-3 py-1 text-caption font-semibold text-ink transition-colors hover:border-emerald-600/50 hover:bg-emerald-50 hover:text-emerald-800';
    }
    const accent =
      id === 'whatsapp'
        ? 'hover:border-emerald-600/50 hover:bg-emerald-50 hover:text-emerald-800'
        : 'hover:border-emerald-600/50 hover:bg-emerald-50 hover:text-emerald-800';
    return cn(
      'inline-flex min-h-11 items-center gap-2 rounded-full border border-border-subtle bg-surface px-4 py-2 text-small font-semibold text-ink shadow-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500',
      accent,
    );
  };

  return (
    <div className={cn('space-y-2.5', className)}>
      {title && (
        <p
          className={cn(
            'text-caption font-semibold',
            variant === 'footer' ? 'text-ink-subtle' : 'text-ink-muted',
          )}
        >
          {title}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {channels.map((ch) => (
          <a
            key={ch.id}
            href={ch.href}
            target="_blank"
            rel="noopener noreferrer"
            data-testid={`messenger-link-${ch.id}`}
            onClick={(e) =>
              handleChannelClick(e, ch.id, ch.rawValue, ch.displayValue)
            }
            className={buttonClass(ch.id)}
          >
            <ChannelIcon id={ch.id} />
            <span>{t(`comm.messengers.${ch.id}`)}</span>
          </a>
        ))}
        {hasPhone && (
          <a
            href={formatTelHref(rawPhone)}
            data-testid="messenger-link-phone"
            className={buttonClass('phone')}
          >
            <Phone className="size-4 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">
              {t('comm.messengers.callUs')} ({formatPhone(rawPhone)})
            </span>
          </a>
        )}
      </div>
    </div>
  );
}
