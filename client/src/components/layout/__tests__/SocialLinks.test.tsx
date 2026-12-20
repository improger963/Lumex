import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PublicStoreSettings } from '../../../services/types';
import {
  SocialLinks,
  getSocialLinkEntries,
  type SocialPlatformId,
} from '../SocialLinks';

/**
 * BUG-010: the footer social row is driven purely by the admin-managed
 * `socialLinks` block. These assertions pin the two halves of that contract:
 * an entry renders exactly when the saved URL is a safe absolute http(s) link,
 * and every rendered link is a hardened new-tab anchor.
 */

function settingsWith(socialLinks: PublicStoreSettings['socialLinks']): PublicStoreSettings {
  return {
    storeName: { hy: 'Lumex', ru: 'Lumex' },
    tagline: { hy: '', ru: '' },
    contactPhone: '+37400000000',
    contactEmail: 'store@lumex.am',
    address: { hy: '', ru: '' },
    workingHours: { hy: '', ru: '' },
    regions: [],
    socialLinks,
    updatedAt: '2026-01-01T00:00:00',
  };
}

describe('getSocialLinkEntries', () => {
  it('drops empty, missing and unsafe URLs and keeps valid http(s) profiles', () => {
    const entries = getSocialLinkEntries({
      instagram: 'https://instagram.com/lumex.armenia',
      facebook: '',
      telegram: 'javascript:alert(1)',
    } as PublicStoreSettings['socialLinks']);

    expect(entries.map((entry) => entry.id)).toEqual<SocialPlatformId[]>(['instagram']);
  });

  it('rejects protocol-relative and bare-hostname values', () => {
    expect(
      getSocialLinkEntries({ instagram: '//evil.example.com', facebook: 'facebook.com/x' }),
    ).toEqual([]);
  });

  it('returns nothing for an undefined block', () => {
    expect(getSocialLinkEntries(undefined)).toEqual([]);
  });
});

describe('<SocialLinks />', () => {
  it('renders nothing when no profile is configured', () => {
    const { container } = render(<SocialLinks settings={settingsWith({})} />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('renders one hardened anchor per configured profile and hides the empty ones', () => {
    render(
      <SocialLinks
        settings={settingsWith({
          instagram: 'https://instagram.com/lumex.armenia',
          telegram: 'https://t.me/lumex_am',
        })}
      />,
    );

    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(2);

    expect(screen.getByLabelText('Instagram').getAttribute('href')).toBe(
      'https://instagram.com/lumex.armenia',
    );
    expect(screen.getByLabelText('Telegram').getAttribute('href')).toBe(
      'https://t.me/lumex_am',
    );
    // Facebook was left blank by the owner — no dead icon.
    expect(screen.queryByLabelText('Facebook')).toBeNull();

    for (const link of links) {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }
  });
});