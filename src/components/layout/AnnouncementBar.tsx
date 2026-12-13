import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, X } from 'lucide-react';
import {
  useAnnouncement,
  useContentTranslator,
} from '../../hooks/useContent';
import { cn } from '../../lib/utils';
import type { AnnouncementContent } from '../../services/types';

function isLive(announcement: AnnouncementContent, now = Date.now()): boolean {
  if (!announcement.enabled) return false;
  const start = announcement.startsAt ? new Date(announcement.startsAt).getTime() : null;
  const end = announcement.endsAt ? new Date(announcement.endsAt).getTime() : null;
  if (start !== null && !Number.isNaN(start) && now < start) return false;
  if (end !== null && !Number.isNaN(end) && now >= end) return false;
  return true;
}

const TONE_CLASSES: Record<NonNullable<AnnouncementContent['tone']>, string> = {
  info: 'border-border-subtle bg-surface-muted text-ink',
  success: 'border-lime-700 bg-lime-400 text-graphite-900',
  warning: 'border-status-warning/35 bg-status-warning/15 text-ink',
};

/**
 * CMS-driven announcement strip. Rendered only while the announcement is
 * enabled and inside its schedule window, so the default storefront (disabled
 * announcement) stays pixel-identical.
 */
export function AnnouncementBar() {
  const { t } = useTranslation();
  const { announcement } = useAnnouncement();
  const tr = useContentTranslator();
  const [dismissed, setDismissed] = useState(false);

  if (!announcement || !isLive(announcement) || dismissed) return null;

  const text = tr(announcement.text, '');
  if (!text) return null;

  const tone = TONE_CLASSES[announcement.tone ?? 'info'];
  const link = announcement.link?.trim();
  const isExternal = Boolean(link && /^https?:\/\//i.test(link));
  const isDark = (announcement.tone ?? 'info') === 'success';

  return (
    <div
      role="region"
      aria-label={text}
      className={cn('lumex-announcement-bar no-print border-b', tone)}
    >
      <div className="lumex-container flex min-h-10 items-center justify-center gap-3 py-1.5">
        <p className="min-w-0 text-center text-caption font-medium leading-snug">
          {link ? (
            isExternal ? (
              <a
                href={link}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 underline decoration-current/40 underline-offset-4 hover:decoration-current"
              >
                <span>{text}</span>
                <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
              </a>
            ) : (
              <Link
                to={link}
                className="inline-flex items-center gap-1.5 underline decoration-current/40 underline-offset-4 hover:decoration-current"
              >
                <span>{text}</span>
                <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
              </Link>
            )
          ) : (
            text
          )}
        </p>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label={t('common.close')}
          className={cn(
            'inline-flex size-7 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700',
            // The success tone paints a lime plate, so its controls must stay on
            // graphite: white on lime-400 is 1.7:1 and never a valid pair.
            isDark
              ? 'text-graphite-900/80 hover:bg-graphite-900/10 hover:text-graphite-900'
              : 'text-ink-muted hover:bg-surface hover:text-ink',
          )}
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
