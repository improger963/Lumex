import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import {
  MessagesSquare,
  Phone,
  PhoneCall,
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
import {
  LUMEX_EASE,
  MOTION_DURATION,
  useLumexReducedMotion,
} from '../../lib/motion';
import { formatPhone } from '../../lib/utils';
import type { Locale, MessengerChannelId } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { LiveChatWidget } from './LiveChatWidget';
import { ChannelIcon } from './MessengerLinks';

export function FloatingContactWidget() {
  const { t } = useTranslation();
  const location = useLocation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const contactContext = useUiStore((s) => s.contactContext);
  const { data: settings } = useStoreSettings();
  const prefersReduced = useLumexReducedMotion();

  const visitorId = getOrCreateVisitorId();
  const { data: visitorChat } = useVisitorChat(visitorId);
  const unreadChat = visitorChat?.conversation?.unreadByVisitor ?? 0;

  const [menuOpen, setMenuOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const dockRef = useRef<HTMLDivElement | null>(null);

  const channels = getActiveMessengerChannels(settings, contactContext, lang);
  const rawPhone = settings?.contactPhone?.trim() || '';

  useEffect(() => {
    if (!menuOpen) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !dockRef.current?.contains(event.target)) setMenuOpen(false);
    };
    const frame = window.requestAnimationFrame(() => dockRef.current?.querySelector<HTMLAnchorElement>('#floating-contact-menu a')?.focus({ preventScroll: true }));
    document.addEventListener('pointerdown', dismissOutside);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', dismissOutside);
    };
  }, [menuOpen]);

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
      if (navigator.clipboard) {
        void navigator.clipboard.writeText(rawValue)
          .then(() => toast.success(t('comm.messengers.viberDesktopCopied', { number: displayValue || rawValue })))
          .catch(() => toast.error(t('common.error')));
      } else {
        toast.error(t('common.error'));
      }
    }
    setMenuOpen(false);
  };

  return (
    <>
      <div
          ref={dockRef}
          data-testid="floating-contact-dock"
          data-fixed-layer="support"
          style={{
            bottom: 'max(var(--lumex-floating-bottom, 16px), calc(env(safe-area-inset-bottom, 0px) + 12px))',
            display: keyboardOpen || chatOpen ? 'none' : undefined,
          }}
          className="no-print fixed right-4 z-40 flex max-w-[calc(100vw-2rem)] flex-col items-end gap-2"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && menuOpen) {
              event.preventDefault();
              setMenuOpen(false);
              dockRef.current?.querySelector<HTMLButtonElement>('[data-testid="floating-contact-trigger"]')?.focus();
            }
          }}
        >
          <AnimatePresence>
            {menuOpen && (
              <motion.div
                id="floating-contact-menu"
                data-testid="floating-contact-menu"
                initial={prefersReduced ? false : { opacity: 0, y: 8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
                transition={{
                  duration: prefersReduced ? 0 : MOTION_DURATION.standard,
                  ease: LUMEX_EASE,
                }}
                style={{ maxHeight: 'max(44px, calc(100dvh - var(--lumex-floating-bottom, 16px) - 208px))' }}
                className="flex w-64 max-w-full origin-bottom-right flex-col gap-1 overflow-y-auto overscroll-contain rounded-card border border-border-subtle bg-surface p-2 shadow-3"
                aria-label={t('comm.messengers.floatingLabel')}
              >
                <p className="px-3 py-2 text-small font-semibold text-ink">{t('comm.messengers.floatingLabel')}</p>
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
                    className="inline-flex min-h-11 items-center gap-3 rounded-control px-3 py-3 text-small font-medium text-ink transition-colors duration-(--motion-button) hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                  >
                    <span className="text-emerald-800"><ChannelIcon id={ch.id} /></span>
                    <span>{t(`comm.messengers.${ch.id}`)}</span>
                  </a>
                ))}

                {rawPhone && (
                  <a
                    href={formatTelHref(rawPhone)}
                    data-testid="floating-messenger-phone"
                    onClick={() => setMenuOpen(false)}
                    className="inline-flex min-h-11 items-center gap-3 rounded-control px-3 py-3 text-small font-medium text-ink transition-colors duration-(--motion-button) hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                  >
                    <Phone className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />
                    <span className="tabular-nums">
                      {t('comm.messengers.callUs')} · {formatPhone(rawPhone)}
                    </span>
                  </a>
                )}
                <Link to="/contact" onClick={() => setMenuOpen(false)} className="inline-flex min-h-11 items-center gap-3 rounded-control border-t border-border-subtle px-3 py-3 text-small font-semibold text-emerald-800 transition-colors duration-(--motion-button) hover:bg-emerald-50">
                  <PhoneCall className="size-4 shrink-0" aria-hidden="true" />
                  <span>{t('trust.callbackTitle')}</span>
                </Link>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="flex items-center gap-2 sm:flex-col">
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
                className="inline-flex size-11 items-center justify-center rounded-full border border-border-subtle bg-surface text-small font-semibold text-ink shadow-2 transition-all duration-(--motion-hover) hover:border-emerald-600 hover:bg-emerald-50 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 motion-reduce:active:scale-100"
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

            <button
              type="button"
              data-testid="floating-chat-trigger"
              aria-expanded={chatOpen}
              aria-label={t('comm.chat.openButton')}
              title={t('comm.chat.openButton')}
              onClick={() => {
                setMenuOpen(false);
                setChatOpen((prev) => !prev);
              }}
              className="relative inline-flex size-11 items-center justify-center rounded-full bg-emerald-700 text-small font-semibold text-white shadow-2 transition-all duration-(--motion-hover) hover:bg-emerald-800 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 motion-reduce:active:scale-100"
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

      <LiveChatWidget
        open={chatOpen}
        onOpenChange={(open) => {
          setChatOpen(open);
          if (!open) {
            setKeyboardOpen(false);
            window.requestAnimationFrame(() => dockRef.current?.querySelector<HTMLButtonElement>('[data-testid="floating-chat-trigger"]')?.focus());
          }
        }}
        bottomOffsetPx={16}
      />
    </>
  );
}
