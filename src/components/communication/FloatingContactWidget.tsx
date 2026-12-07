import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  MessageCircle,
  MessagesSquare,
  Phone,
  PhoneCall,
  Send,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useVisitorChat } from '../../hooks/useCommunication';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import {
  formatTelHref,
  getActiveMessengerChannels,
  isLikelyDesktop,
} from '../../lib/contact';
import { getOrCreateVisitorId } from '../../lib/notifications';
import { formatPhone } from '../../lib/utils';
import type { Locale, MessengerChannelId } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { LiveChatWidget } from './LiveChatWidget';

type FloatingContactWidgetProps = {
  cookieBannerEl: HTMLElement | null;
};

function ChannelMiniIcon({ id }: { id: MessengerChannelId }) {
  if (id === 'telegram') {
    return <Send className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />;
  }
  if (id === 'viber') {
    return <PhoneCall className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />;
  }
  return <MessageCircle className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />;
}

export function FloatingContactWidget({
  cookieBannerEl,
}: FloatingContactWidgetProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const contactContext = useUiStore((s) => s.contactContext);
  const { data: settings } = useStoreSettings();

  const visitorId = getOrCreateVisitorId();
  const { data: visitorChat } = useVisitorChat(visitorId);
  const unreadChat = visitorChat?.conversation?.unreadByVisitor ?? 0;

  const [menuOpen, setMenuOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [bottomPx, setBottomPx] = useState(80);
  const [launcherHeight, setLauncherHeight] = useState(44);
  const dockRef = useRef<HTMLDivElement | null>(null);

  const channels = getActiveMessengerChannels(settings, contactContext, lang);
  const rawPhone = settings?.contactPhone?.trim() || '';

  // Close contact speed-dial on route change
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // Listen for NotificationBell -> '#open-chat' event
  useEffect(() => {
    const onOpenChat = () => {
      setMenuOpen(false);
      setChatOpen(true);
    };
    window.addEventListener('lumex:open-chat', onOpenChat);
    return () => {
      window.removeEventListener('lumex:open-chat', onOpenChat);
    };
  }, []);

  // Track mobile virtual keyboard so floating buttons don't crowd typing
  useEffect(() => {
    const isTextField = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (tag === 'INPUT') {
        const type = (el as HTMLInputElement).type;
        return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file'].includes(type);
      }
      return el.isContentEditable;
    };

    const onFocusIn = (e: FocusEvent) => {
      if (isTextField(e.target)) setKeyboardOpen(true);
    };
    const onFocusOut = () => {
      setTimeout(() => {
        if (!isTextField(document.activeElement)) setKeyboardOpen(false);
      }, 60);
    };

    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  // Compute safe bottom offset clearing MobileBottomNav, sticky bars, BackToTopButton, and Cookie banner
  useLayoutEffect(() => {
    if (typeof window === 'undefined') return;

    const recompute = () => {
      const vw = window.innerWidth;
      const path = location.pathname;
      const hideBottomNav =
        path.startsWith('/checkout') ||
        path.startsWith('/payment-simulator') ||
        path.startsWith('/invoice');
      const hasStickyBar =
        path.startsWith('/product/') ||
        path === '/cart' ||
        path === '/checkout';

      let base = 76;
      if (vw < 768) {
        const navOffset = hideBottomNav || keyboardOpen ? 16 : 74;
        const stickyOffset = hasStickyBar && !keyboardOpen ? 74 : 0;
        base = navOffset + stickyOffset;
      } else if (vw < 1024) {
        base = hasStickyBar ? 82 : 76;
      } else {
        base = 76; // Clears BackToTopButton at bottom-5 (20..60px)
      }

      if (cookieBannerEl) {
        const rect = cookieBannerEl.getBoundingClientRect();
        const dockWidth = dockRef.current?.offsetWidth || 260;
        if (rect.height > 0 && (rect.right > vw - dockWidth - 28 || vw < 1024)) {
          const cookieClearance = Math.ceil(window.innerHeight - rect.top) + 12;
          base = Math.max(base, cookieClearance);
        }
      }

      setBottomPx(base);
      setLauncherHeight(vw >= 768 && (channels.length > 0 || Boolean(rawPhone)) ? 96 : 44);
    };

    recompute();
    window.addEventListener('resize', recompute);
    let ro: ResizeObserver | undefined;
    if (cookieBannerEl && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(recompute);
      ro.observe(cookieBannerEl);
    }

    return () => {
      window.removeEventListener('resize', recompute);
      ro?.disconnect();
    };
  }, [location.pathname, keyboardOpen, cookieBannerEl, channels.length, rawPhone]);

  // The funnel steps and the invoice view either own the bottom-right corner
  // with a sticky primary CTA or are deliberately support-free, so the dock
  // never competes with the action the customer is about to take.
  if (
    location.pathname.startsWith('/invoice') ||
    location.pathname.startsWith('/payment-simulator') ||
    location.pathname === '/cart' ||
    location.pathname === '/checkout'
  ) {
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
    setMenuOpen(false);
  };

  return (
    <>
      {!(keyboardOpen && !chatOpen) && (
        <div
          ref={dockRef}
          data-testid="floating-contact-dock"
          style={{ bottom: `calc(${bottomPx}px + env(safe-area-inset-bottom, 0px))` }}
          className="no-print fixed right-4 z-40 flex max-w-[calc(100vw-2rem)] flex-col items-end gap-2"
          onKeyDown={(event) => {
            if (event.key === 'Escape' && menuOpen) {
              setMenuOpen(false);
              dockRef.current?.querySelector<HTMLButtonElement>('[data-testid="floating-contact-trigger"]')?.focus();
            }
          }}
        >
          {menuOpen && (
            <div
              id="floating-contact-menu"
              data-testid="floating-contact-menu"
              style={{ maxHeight: `calc(100dvh - ${bottomPx + launcherHeight + 112}px - env(safe-area-inset-bottom, 0px))` }}
              className="flex max-w-full flex-col items-end gap-2 overflow-y-auto overscroll-contain rounded-card p-1"
            >
              {channels.map((ch) => (
                <a
                  key={ch.id}
                  href={ch.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid={`floating-messenger-${ch.id}`}
                  onClick={(e) =>
                    handleChannelClick(e, ch.id, ch.rawValue, ch.displayValue)
                  }
                  className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border-subtle bg-surface px-4 py-2 text-small font-semibold text-ink shadow-2 transition-colors hover:border-emerald-600/50 hover:bg-emerald-50"
                >
                  <ChannelMiniIcon id={ch.id} />
                  <span>{t(`comm.messengers.${ch.id}`)}</span>
                </a>
              ))}

              {rawPhone && (
                <a
                  href={formatTelHref(rawPhone)}
                  data-testid="floating-messenger-phone"
                  onClick={() => setMenuOpen(false)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border-subtle bg-surface px-4 py-2 text-small font-semibold text-ink shadow-2 transition-colors hover:border-emerald-600/50 hover:bg-emerald-50"
                >
                  <Phone className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />
                  <span className="tabular-nums">
                    {t('comm.messengers.callUs')} · {formatPhone(rawPhone)}
                  </span>
                </a>
              )}
            </div>
          )}

          <div className="flex items-center gap-2 md:flex-col">
            {(channels.length > 0 || Boolean(rawPhone)) && (
              <button
                type="button"
                data-testid="floating-contact-trigger"
                aria-expanded={menuOpen}
                aria-controls={menuOpen ? 'floating-contact-menu' : undefined}
                aria-label={
                  menuOpen
                    ? t('comm.messengers.closeFloatingLabel')
                    : t('comm.messengers.floatingLabel')
                }
                title={t('comm.messengers.floatingLabel')}
                onClick={() => {
                  setChatOpen(false);
                  setMenuOpen((prev) => !prev);
                }}
                className="inline-flex size-11 items-center justify-center rounded-full border border-border-subtle bg-surface text-small font-semibold text-ink shadow-2 transition-colors duration-200 hover:border-emerald-600 hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
              >
                {menuOpen ? (
                  <X className="size-5 text-ink" aria-hidden="true" />
                ) : (
                  <PhoneCall className="size-5 text-emerald-700" aria-hidden="true" />
                )}
                <span className="sr-only">
                  {t('comm.messengers.floatingLabel')}
                </span>
              </button>
            )}

            <button
              type="button"
              data-testid="floating-chat-trigger"
              aria-expanded={chatOpen}
              title={t('comm.chat.openButton')}
              onClick={() => {
                setMenuOpen(false);
                setChatOpen((prev) => !prev);
              }}
              className="relative inline-flex size-11 items-center justify-center rounded-full bg-emerald-700 text-small font-semibold text-white shadow-2 transition-colors duration-200 hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              <MessagesSquare className="size-5 shrink-0" aria-hidden="true" />
              <span className="sr-only">{t('comm.chat.openButton')}</span>
              {unreadChat > 0 && (
                <span
                  data-testid="floating-chat-unread-badge"
                  className="absolute -top-1 -right-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-status-danger px-1 text-micro font-bold text-white tabular-nums"
                >
                  {unreadChat}
                </span>
              )}
            </button>
          </div>
        </div>
      )}

      <LiveChatWidget
        open={chatOpen}
        onOpenChange={setChatOpen}
        bottomOffsetPx={bottomPx + launcherHeight + 12}
      />
    </>
  );
}
