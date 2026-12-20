import { Facebook, Instagram, Send } from 'lucide-react';
import { isAllowedUrl } from '../../lib/richText';
import { cn } from '../../lib/utils';
import type { PublicStoreSettings } from '../../services/types';

/**
 * BUG-010: the storefront half of the admin-managed `socialLinks` block.
 *
 * The settings document already carries the three profiles end to end (admin
 * form → StoreSettingsService → publicView → this component); what was missing
 * was any consumer that rendered them. Every icon is driven purely by the
 * saved URL — nothing is hardcoded — and an entry with an empty or unsafe URL
 * is dropped, so one blank platform never leaves a dead icon behind.
 *
 * URL safety mirrors the rich-text allowlist: the value must parse as a real
 * URL over http(s). `javascript:`/`data:`/`tel:` payloads are refused before
 * they ever reach an anchor, and every link opens in a new tab with
 * `noopener noreferrer` so the opened page cannot reach `window.opener`.
 */

export type SocialPlatformId = 'instagram' | 'facebook' | 'telegram';

export type SocialLinkEntry = {
  id: SocialPlatformId;
  label: string;
  href: string;
  Icon: typeof Instagram;
};

const SOCIAL_PLATFORMS: Array<{ id: SocialPlatformId; label: string; Icon: typeof Instagram }> = [
  { id: 'instagram', label: 'Instagram', Icon: Instagram },
  { id: 'facebook', label: 'Facebook', Icon: Facebook },
  // The codebase renders Telegram with lucide's Send mark (see ChannelIcon in
  // MessengerLinks) — same brand vocabulary on every surface.
  { id: 'telegram', label: 'Telegram', Icon: Send },
];

/** Absolute http(s) social profile URLs only — never internal paths, tel: or mailto:. */
function isSafeSocialUrl(raw: string): boolean {
  if (!/^https?:\/\//i.test(raw)) return false;
  return isAllowedUrl(raw);
}

export function getSocialLinkEntries(
  socialLinks: PublicStoreSettings['socialLinks'] | undefined,
): SocialLinkEntry[] {
  const entries: SocialLinkEntry[] = [];

  for (const platform of SOCIAL_PLATFORMS) {
    const raw = socialLinks?.[platform.id]?.trim() ?? '';
    if (raw === '' || !isSafeSocialUrl(raw)) continue;
    entries.push({ ...platform, href: raw });
  }

  return entries;
}

type SocialLinksProps = {
  settings?: PublicStoreSettings;
  className?: string;
};

export function SocialLinks({ settings, className }: SocialLinksProps) {
  const entries = getSocialLinkEntries(settings?.socialLinks);

  if (entries.length === 0) {
    return null;
  }

  return (
    <ul className={cn('flex items-center gap-2', className)}>
      {entries.map(({ id, label, href, Icon }) => (
        <li key={id}>
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={label}
            title={label}
            className="inline-flex size-11 items-center justify-center rounded-control border border-graphite-600 bg-graphite-800 text-ink-inverse-secondary transition-colors hover:border-lime-400 hover:text-lime-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-600"
          >
            <Icon className="size-5" aria-hidden="true" />
          </a>
        </li>
      ))}
    </ul>
  );
}