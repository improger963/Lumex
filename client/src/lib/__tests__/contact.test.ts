import { describe, expect, it } from 'vitest';
import {
  buildContactContextMessage,
  buildTelegramUrl,
  buildViberUrl,
  buildWhatsAppUrl,
  formatTelHref,
  getActiveMessengerChannels,
} from '../contact';
import {
  checkChatRateLimit,
  isWithinWorkingHours,
  renderNotificationTemplate,
  sanitizePlainText,
} from '../notifications';
import type { NotificationTemplate, StoreSettings } from '../../services/types';

function makeSettings(
  overrides: Partial<StoreSettings['communication']> = {},
): StoreSettings {
  return {
    storeName: { hy: 'LUMEX', ru: 'LUMEX' },
    tagline: { hy: 'Տաղլայն', ru: 'Слоган' },
    contactPhone: '+374 10 55 44 33',
    contactEmail: 'info@lumex.am',
    address: { hy: 'Երևան', ru: 'Ереван' },
    workingHours: { hy: 'Երկ–Շբթ 09:00–19:00', ru: 'Пн–Сб 09:00–19:00' },
    regions: [{ id: 'yerevan', name: { hy: 'Երևան', ru: 'Ереван' }, shippingCost: 0 }],
    socialLinks: {},
    defaultMarkupPercent: 50,
    communication: {
      telegram: { enabled: true, username: '@lumex_am' },
      viber: { enabled: true, number: '+374 91 55 44 33' },
      whatsapp: { enabled: true, number: '091 55 44 33' },
      defaultGreeting: {
        hy: 'Բարև LUMEX թիմ',
        ru: 'Привет команде LUMEX',
      },
      businessHours: {
        start: '09:00',
        end: '19:00',
        workDays: [1, 2, 3, 4, 5, 6],
        timezone: 'Asia/Yerevan',
      },
      ...overrides,
    },
    updatedAt: new Date().toISOString(),
  };
}

describe('contact helpers', () => {
  it('builds encoded Telegram, Viber, WhatsApp, and tel deep links', () => {
    const text = 'Hello & Կապ #1';
    expect(buildTelegramUrl('@lumex_am', text)).toBe(
      `https://t.me/lumex_am?text=${encodeURIComponent(text)}`,
    );
    expect(buildViberUrl('+374 91 11-22-33')).toBe(
      `viber://chat?number=${encodeURIComponent('+37491112233')}`,
    );
    expect(buildWhatsAppUrl('091 11 22 33', text)).toBe(
      `https://wa.me/37491112233?text=${encodeURIComponent(text)}`,
    );
    expect(formatTelHref('+374 (10) 55-44-33')).toBe('tel:+37410554433');
  });

  it('builds context-aware messages in hy and ru', () => {
    const settings = makeSettings();

    const prodHy = buildContactContextMessage(
      {
        type: 'product',
        productName: 'Bosch GBH 2-26',
        sku: 'LX-1001',
        url: 'https://lumex.am/product/bosch',
      },
      settings,
      'hy',
    );
    expect(prodHy).toContain('Bosch GBH 2-26');
    expect(prodHy).toContain('LX-1001');
    expect(prodHy).toContain('https://lumex.am/product/bosch');

    const orderRu = buildContactContextMessage(
      { type: 'order', orderId: 'ORD-10055' },
      settings,
      'ru',
    );
    expect(orderRu).toContain('ORD-10055');
    expect(orderRu).toContain('заказу');

    expect(
      buildContactContextMessage({ type: 'generic' }, settings, 'hy'),
    ).toBe('Բարև LUMEX թիմ');
    expect(
      buildContactContextMessage({ type: 'generic' }, settings, 'ru'),
    ).toBe('Привет команде LUMEX');
  });

  it('hides disabled or empty channels', () => {
    const settings = makeSettings({
      telegram: { enabled: false, username: 'lumex_am' },
      viber: { enabled: true, number: '   ' },
      whatsapp: { enabled: true, number: '+37491000111' },
    });

    const active = getActiveMessengerChannels(
      settings,
      { type: 'generic' },
      'hy',
    );
    expect(active).toHaveLength(1);
    expect(active[0].id).toBe('whatsapp');
    expect(active[0].href).toContain('https://wa.me/37491000111?text=');
  });
});

describe('notifications helpers', () => {
  it('checks working hours accurately in Asia/Yerevan (UTC+4)', () => {
    const settings = makeSettings();
    // Monday 2025-05-05 10:30 Yerevan == 06:30 UTC
    expect(
      isWithinWorkingHours(settings, new Date('2025-05-05T06:30:00Z')),
    ).toBe(true);
    // Monday 2025-05-05 21:00 Yerevan == 17:00 UTC (after 19:00)
    expect(
      isWithinWorkingHours(settings, new Date('2025-05-05T17:00:00Z')),
    ).toBe(false);
    // Sunday 2025-05-04 12:00 Yerevan == 08:00 UTC (Sunday off)
    expect(
      isWithinWorkingHours(settings, new Date('2025-05-04T08:00:00Z')),
    ).toBe(false);
  });

  it('enforces chat rate limit of 10 messages per minute', () => {
    const now = 1_000_000;
    let stamps: number[] = [];
    for (let i = 0; i < 10; i++) {
      const res = checkChatRateLimit(stamps, now + i * 100);
      expect(res.allowed).toBe(true);
      stamps = res.recentTimestamps;
    }
    const blocked = checkChatRateLimit(stamps, now + 2000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // After 61 seconds window clears
    const afterWindow = checkChatRateLimit(stamps, now + 61_000);
    expect(afterWindow.allowed).toBe(true);
  });

  it('sanitizes plain text and caps at 2000 characters', () => {
    const long = 'a'.repeat(2500);
    expect(sanitizePlainText(long, 2000)).toHaveLength(2000);
    expect(sanitizePlainText('<script>alert(1)</script>')).toBe(
      '<script>alert(1)</script>',
    );
  });

  it('renders email and SMS templates with AMD formatting', () => {
    const tpl: NotificationTemplate = {
      key: 'order_new',
      eventGroup: 'orders',
      emailSubject: {
        hy: 'Պատվեր {{orderId}}',
        ru: 'Заказ {{orderId}}',
      },
      emailBody: {
        hy: 'Բարև {{customerName}}, գումարը՝ {{total}}, հղում՝ {{trackingUrl}}',
        ru: 'Здравствуйте, {{customerName}}, сумма {{total}}, ссылка {{trackingUrl}}',
      },
      smsBody: {
        hy: 'LUMEX {{orderId}} ({{status}}): {{total}}',
        ru: 'LUMEX {{orderId}} ({{status}}): {{total}}',
      },
      updatedAt: new Date().toISOString(),
    };

    const rendered = renderNotificationTemplate(tpl, 'email', 'ru', {
      customerName: 'Иван',
      orderId: 'ORD-10099',
      total: 45000,
      trackingUrl: 'https://lumex.am/track-order',
    });

    expect(rendered.subject).toBe('Заказ ORD-10099');
    expect(rendered.body).toContain('Иван');
    expect(rendered.body).toContain('֏');
    expect(rendered.body).toContain('https://lumex.am/track-order');
  });
});
