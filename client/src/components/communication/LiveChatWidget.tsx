import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { ArrowDown, CheckCheck, MessagesSquare, Minus, RotateCcw, Send, X } from 'lucide-react';
import {
  useMarkVisitorChatRead,
  useSendVisitorChatMessage,
  useStartVisitorChat,
  useVisitorChat,
} from '../../hooks/useCommunication';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import {
  getOrCreateVisitorId,
  isWithinWorkingHours,
} from '../../lib/notifications';
import {
  LUMEX_EASE,
  LUMEX_EASE_EXIT,
  MOTION_DURATION,
  useLumexReducedMotion,
} from '../../lib/motion';
import { cn, formatTime } from '../../lib/utils';
import {
  chatMessageSchema,
  chatVisitorStartSchema,
  type ChatMessageValues,
  type ChatVisitorStartValues,
} from '../../lib/validation';
import {
  getRealtimeClient,
  useRealtimeEvent,
  useTopic,
} from '../../services/realtime';
import { ApiError, type Locale } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { FieldWrapper } from '../common/FieldWrapper';
import { EmptyState } from '../common/EmptyState';
import { PresenceFade } from '../common/MotionPrimitives';
import { Skeleton } from '../ui/skeleton';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { MessengerLinks } from './MessengerLinks';

type LiveChatWidgetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bottomOffsetPx: number;
};

type LocalPendingMessage = {
  localId: string;
  text: string;
  createdAt: string;
  status: 'sending' | 'failed';
};

export function LiveChatWidget({
  open,
  onOpenChange,
  bottomOffsetPx,
}: LiveChatWidgetProps) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const user = useAuthStore((s) => s.user);
  const { data: settings } = useStoreSettings();
  const prefersReduced = useLumexReducedMotion();

  const visitorId = useMemo(() => getOrCreateVisitorId(), []);
  const chatQuery = useVisitorChat(visitorId);
  const chatData = chatQuery.data;
  const startChat = useStartVisitorChat();
  const sendMessage = useSendVisitorChatMessage();
  const markRead = useMarkVisitorChatRead();

  const conversation = chatData?.conversation ?? null;
  const messages = chatData?.messages ?? [];
  const withinHours = isWithinWorkingHours(settings);

  useTopic(conversation?.id ? `chat:${conversation.id}` : null, Boolean(conversation?.id));

  const listRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const lastTypingEmitRef = useRef(0);
  const startPendingRef = useRef(false);
  const sendingRef = useRef(false);
  const typingExpireTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [rateLimitMessage, setRateLimitMessage] = useState<string | null>(null);
  const [remoteTypingName, setRemoteTypingName] = useState<string | null>(null);
  const [staffReadAt, setStaffReadAt] = useState<string | null>(null);
  const [pendingMessages, setPendingMessages] = useState<LocalPendingMessage[]>([]);

  const startForm = useForm<ChatVisitorStartValues>({
    resolver: zodResolver(chatVisitorStartSchema),
    defaultValues: {
      name: user?.name ?? '',
      contact: user?.email || user?.phone || '',
    },
  });

  useEffect(() => {
    if (user && !conversation) {
      if (!startForm.getValues('name')) {
        startForm.setValue('name', user.name);
      }
      if (!startForm.getValues('contact')) {
        startForm.setValue('contact', user.email || user.phone || '');
      }
    }
  }, [user, conversation, startForm]);

  const msgForm = useForm<ChatMessageValues>({
    resolver: zodResolver(chatMessageSchema),
    defaultValues: { text: '' },
  });

  const currentText = msgForm.watch('text') ?? '';

  const emitTyping = useCallback(
    (isTyping: boolean) => {
      if (!conversation?.id) return;
      const now = Date.now();
      if (isTyping && now - lastTypingEmitRef.current < 1500) {
        return;
      }
      lastTypingEmitRef.current = isTyping ? now : 0;
      const client = getRealtimeClient();
      client.registerOwnedChatConversation(conversation.id);
      const actor = client.buildActor({ name: conversation.visitorName });
      const baseEvent = {
        type: 'chat.typing' as const,
        ts: now,
        actor,
        payload: {
          conversationId: conversation.id,
          senderRole: 'visitor' as const,
          senderName: conversation.visitorName,
          isTyping,
        },
      };
      void client.publish({
        ...baseEvent,
        id: crypto.randomUUID(),
        topic: `chat:${conversation.id}`,
        seq: client.nextSeq(`chat:${conversation.id}`),
      });
      void client.publish({
        ...baseEvent,
        id: crypto.randomUUID(),
        topic: 'admin',
        seq: client.nextSeq('admin'),
      });
    },
    [conversation?.id, conversation?.visitorName],
  );

  useRealtimeEvent('chat.typing', (event) => {
    if (!conversation?.id || event.payload.conversationId !== conversation.id) {
      return;
    }
    if (event.payload.senderRole !== 'staff') return;
    if (typingExpireTimerRef.current) {
      clearTimeout(typingExpireTimerRef.current);
      typingExpireTimerRef.current = null;
    }
    if (!event.payload.isTyping) {
      setRemoteTypingName(null);
      return;
    }
    setRemoteTypingName(event.payload.senderName || t('comm.chat.operatorLabel'));
    typingExpireTimerRef.current = setTimeout(() => {
      setRemoteTypingName(null);
      typingExpireTimerRef.current = null;
    }, 4000);
  });

  useRealtimeEvent('chat.read', (event) => {
    if (!conversation?.id || event.payload.conversationId !== conversation.id) {
      return;
    }
    if (event.payload.readerRole === 'staff') {
      setStaffReadAt(event.payload.readAt);
    }
  });

  useEffect(() => {
    return () => {
      if (typingExpireTimerRef.current) {
        clearTimeout(typingExpireTimerRef.current);
      }
    };
  }, []);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto',
    });
    setShowScrollBtn(false);
  }, []);

  useEffect(() => {
    if (open) {
      if ((conversation?.unreadByVisitor ?? 0) > 0) {
        markRead.mutate(visitorId);
      }
    }
  }, [open, conversation?.unreadByVisitor, visitorId, markRead.mutate]);

  useEffect(() => {
    if (open && !showScrollBtn && (messages.length > 0 || pendingMessages.length > 0)) {
      scrollToBottom(true);
    }
  }, [messages.length, pendingMessages.length, open, showScrollBtn, scrollToBottom]);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLButtonElement>('[data-testid="live-chat-close"]')?.focus({ preventScroll: true });
    scrollToBottom(false);
    const viewport = window.visualViewport;
    const updateViewport = () => {
      const panel = panelRef.current;
      if (!panel) return;
      const height = viewport?.height ?? window.innerHeight;
      const top = viewport?.offsetTop ?? 0;
      panel.style.setProperty('--lumex-chat-viewport-height', `${height}px`);
      panel.style.setProperty('--lumex-chat-viewport-top', `${top}px`);
      const keyboardBottom = Math.max(0, window.innerHeight - height - top);
      panel.style.setProperty('--lumex-chat-keyboard-bottom', `${keyboardBottom}px`);
      panel.dataset.keyboardOpen = String(keyboardBottom > 100);
    };
    updateViewport();
    viewport?.addEventListener('resize', updateViewport);
    viewport?.addEventListener('scroll', updateViewport);
    window.addEventListener('resize', updateViewport);
    return () => {
      viewport?.removeEventListener('resize', updateViewport);
      viewport?.removeEventListener('scroll', updateViewport);
      window.removeEventListener('resize', updateViewport);
    };
  }, [open, scrollToBottom]);

  const handleListScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBtn(distanceFromBottom > 80);
  };

  const handleStartSubmit = async (values: ChatVisitorStartValues) => {
    if (startPendingRef.current) return;
    startPendingRef.current = true;
    try {
      await startChat.mutateAsync({ visitorId, name: values.name, contact: values.contact, locale: lang });
    } catch (err) {
      // Audit S02: a browser that lost its binding may never re-attach to an
      // existing transcript by knowing the contact it was opened with. The
      // server answers 403 CHAT_ACCESS_DENIED; say so instead of a generic failure.
      const denied = err instanceof ApiError && err.code === 'CHAT_ACCESS_DENIED';
      startForm.setError('root', {
        message: denied ? 'comm.chat.chatAccessDenied' : 'common.errorDescription',
      });
    } finally {
      startPendingRef.current = false;
    }
  };

  const sendPlainText = async (text: string, existingLocalId?: string) => {
    const clean = text.trim();
    if (!clean || sendingRef.current) return;
    sendingRef.current = true;
    setRateLimitMessage(null);
    emitTyping(false);

    const localId = existingLocalId ?? `pending-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    if (existingLocalId) {
      setPendingMessages((prev) =>
        prev.map((m) => (m.localId === existingLocalId ? { ...m, status: 'sending' } : m)),
      );
    } else {
      setPendingMessages((prev) => [
        ...prev,
        {
          localId,
          text: clean,
          createdAt: new Date().toISOString(),
          status: 'sending',
        },
      ]);
      msgForm.reset({ text: '' });
    }

    try {
      await sendMessage.mutateAsync({
        visitorId,
        text: clean,
        locale: lang,
      });
      setPendingMessages((prev) => prev.filter((m) => m.localId !== localId));
      scrollToBottom(true);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'RATE_LIMITED') {
        setPendingMessages((prev) => prev.filter((m) => m.localId !== localId));
        const seconds =
          typeof err.details?.retryAfterSeconds === 'number'
            ? err.details.retryAfterSeconds
            : 60;
        setRateLimitMessage(t('comm.chat.rateLimitError', { seconds }));
        return;
      }
      if (err instanceof ApiError && err.code === 'CHAT_ACCESS_DENIED') {
        // Audit S02: the binding is gone and the thread has content — the
        // message cannot ride a claim of the visitor id alone.
        setPendingMessages((prev) =>
          prev.map((m) => (m.localId === localId ? { ...m, status: 'failed' } : m)),
        );
        setRateLimitMessage(t('comm.chat.chatAccessDenied'));
        return;
      }
      setPendingMessages((prev) =>
        prev.map((m) => (m.localId === localId ? { ...m, status: 'failed' } : m)),
      );
      setRateLimitMessage(t('common.errorDescription'));
    } finally {
      sendingRef.current = false;
    }
  };

  const handleSendSubmit = async (values: ChatMessageValues) => {
    await sendPlainText(values.text);
  };

  const quickReplies = [
    t('comm.chat.quickReplies.delivery'),
    t('comm.chat.quickReplies.payment'),
    t('comm.chat.quickReplies.warranty'),
    t('comm.chat.quickReplies.orderStatus'),
  ];

  const lastVisitorMessage = [...messages].reverse().find((m) => m.senderRole === 'visitor');
  const lastVisitorMsgId = lastVisitorMessage?.id;
  const isLatestVisitorMsgRead = Boolean(
    lastVisitorMessage && conversation &&
      (conversation.unreadByAdmin === 0 ||
        (staffReadAt && Date.parse(staffReadAt) >= Date.parse(lastVisitorMessage.createdAt))),
  );

  const textFieldReg = msgForm.register('text');

  return (
    <AnimatePresence>
      {open && (
        <motion.section
          key="live-chat-panel"
          ref={panelRef}
          data-fixed-layer="chat"
          initial={prefersReduced ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 12 }}
          transition={{
            duration: prefersReduced ? 0 : MOTION_DURATION.drawer,
            ease: prefersReduced ? LUMEX_EASE_EXIT : LUMEX_EASE,
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              onOpenChange(false);
            }
            if (event.key === 'Tab') {
              const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]')].filter((element) => element.getClientRects().length > 0);
              const first = controls[0];
              const last = controls[controls.length - 1];
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last?.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
              }
            }
          }}
          role="dialog"
          aria-label={t('comm.chat.panelTitle')}
          data-testid="live-chat-panel"
          style={{ '--lumex-chat-bottom': `max(var(--lumex-floating-bottom, ${bottomOffsetPx}px), env(safe-area-inset-bottom, 0px), calc(var(--lumex-chat-keyboard-bottom, 0px) + 12px))` } as React.CSSProperties}
          className={cn(
            'lumex-customer-surface lumex-chat-panel no-print fixed inset-0 z-[60] flex min-h-0 flex-col bg-surface text-ink safe-top safe-bottom',
            'md:inset-auto md:right-4 md:bottom-[var(--lumex-chat-bottom)] md:h-[min(600px,calc(100dvh-var(--lumex-chat-bottom)-var(--lumex-chat-viewport-top,0px)-16px))] md:w-[380px] md:max-w-[calc(100vw-2rem)] md:rounded-hero md:border md:border-border-subtle md:shadow-3 md:pb-0',
          )}
        >
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border-subtle px-3 py-3 text-ink md:rounded-t-hero">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-lime-50 text-lime-700">
            <MessagesSquare className="size-5" aria-hidden="true" strokeWidth={1.75} />
          </span>
          <div className="min-w-0">
            <p className="break-words font-heading text-small font-bold">
              {t('comm.chat.panelTitle')}
            </p>
            <p className="text-caption text-ink-muted">
              {!settings ? t('comm.chat.operatorLabel') : t(withinHours ? 'customerSpace.workingHours' : 'comm.chat.offlineStatus')}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center">
          <button type="button" onClick={() => onOpenChange(false)} aria-label={t('customerSpace.minimizeChat')}
            className="inline-flex size-11 items-center justify-center rounded-control text-ink-muted transition-colors duration-(--motion-button) hover:bg-surface-muted motion-reduce:transition-none">
            <Minus className="size-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label={t('comm.chat.close')}
            data-testid="live-chat-close"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink-muted transition-colors duration-(--motion-button) hover:bg-lime-50 hover:text-ink motion-reduce:transition-none"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Outside working hours messenger fallback bar */}
      {settings && !withinHours && (
        <div data-chat-secondary className="max-h-40 shrink-0 space-y-2 overflow-y-auto overscroll-contain border-b border-border-subtle bg-status-warning-soft/70 px-4 py-3 text-caption text-ink">
          <p className="font-medium">{t('comm.chat.outsideHoursBanner')}</p>
          <MessengerLinks
            context={{ type: 'generic' }}
            variant="compact"
            showCallUs={false}
          />
        </div>
      )}

      {chatQuery.isLoading ? (
        <div role="status" aria-label={t('common.loading')} className="flex-1 space-y-4 p-5"><Skeleton className="h-20 w-4/5" /><Skeleton className="ml-auto h-16 w-3/4" /></div>
      ) : chatQuery.isError ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto p-5 text-center">
          <p role="alert" className="text-small text-ink-muted">{t('common.errorDescription')}</p>
          <Button variant="outline" onClick={() => void chatQuery.refetch()}>{t('common.retry')}</Button>
        </div>
      ) : !conversation ? (
        <form
          onSubmit={startForm.handleSubmit(handleStartSubmit)}
          className="flex min-h-0 flex-1 flex-col justify-between overflow-y-auto overscroll-contain p-4 sm:p-5"
          noValidate
        >
          <div className="space-y-4">
            {startForm.formState.errors.root?.message && <p role="alert" className="rounded-control bg-status-danger-soft p-3 text-small text-status-danger">{t(startForm.formState.errors.root.message)}</p>}
            <div className="space-y-1">
              <h2 className="font-heading text-h4 font-bold text-ink">
                {t('comm.chat.introTitle')}
              </h2>
              <p className="text-small text-ink-muted">
                {t('comm.chat.introSubtitle')}
              </p>
            </div>

            <FieldWrapper
              htmlFor="chat-visitor-name"
              label={t('comm.chat.nameLabel')}
              error={
                startForm.formState.errors.name?.message
                  ? t(startForm.formState.errors.name.message)
                  : undefined
              }
              required
            >
              <Input
                id="chat-visitor-name"
                autoComplete="name"
                aria-describedby={startForm.formState.errors.name ? 'chat-visitor-name-error' : undefined}
                placeholder={t('comm.chat.namePlaceholder')}
                aria-invalid={Boolean(startForm.formState.errors.name)}
                {...startForm.register('name')}
              />
            </FieldWrapper>

            <FieldWrapper
              htmlFor="chat-visitor-contact"
              label={t('comm.chat.contactLabel')}
              error={
                startForm.formState.errors.contact?.message
                  ? t(startForm.formState.errors.contact.message)
                  : undefined
              }
              required
            >
              <Input
                id="chat-visitor-contact"
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby={startForm.formState.errors.contact ? 'chat-visitor-contact-error' : undefined}
                placeholder={t('comm.chat.contactPlaceholder')}
                aria-invalid={Boolean(startForm.formState.errors.contact)}
                {...startForm.register('contact')}
              />
            </FieldWrapper>
          </div>

          <div className="pt-4">
            <Button
              type="submit"
              className="min-h-12 w-full py-3"
              loading={startChat.isPending || startForm.formState.isSubmitting}
              data-testid="live-chat-start-btn"
            >
              {t('comm.chat.startChat')}
            </Button>
          </div>
        </form>
      ) : (
        <>
          {/* Message history */}
          <div className="relative min-h-0 flex-1 overflow-hidden">
            <div
              ref={listRef}
              onScroll={handleListScroll}
              data-testid="chat-messages-list"
              role="log"
              aria-label={t('comm.chat.panelTitle')}
              aria-live="polite"
              aria-relevant="additions"
              className="h-full space-y-3 overflow-y-auto overscroll-contain bg-bg-page/60 p-4"
            >
              {conversation.status === 'closed' && (
                <div className="rounded-control border border-border-subtle bg-surface-muted px-3 py-2 text-center text-caption text-ink-muted">
                  {t('comm.chat.closedBanner')}
                </div>
              )}

              {messages.map((msg) => {
                const isVisitor = msg.senderRole === 'visitor';
                const showRead = isVisitor && msg.id === lastVisitorMsgId && isLatestVisitorMsgRead;
                return (
                  <motion.div
                    key={msg.id}
                    initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: prefersReduced ? 0 : MOTION_DURATION.micro,
                      ease: LUMEX_EASE,
                    }}
                    data-message-status="persisted"
                    className={cn(
                      'flex flex-col gap-1',
                      isVisitor ? 'items-end' : 'items-start',
                    )}
                  >
                    <div
                      className={cn(
                        'max-w-[85%] rounded-card px-4 py-3 text-small shadow-1',
                        isVisitor
                          ? 'bg-lime-400 text-graphite-900'
                          : 'border border-border-subtle bg-surface text-ink',
                      )}
                    >
                      <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                        {msg.text}
                      </p>
                    </div>
                    <span className="inline-flex max-w-full flex-wrap items-center gap-x-2 px-1 text-caption text-ink-muted tabular-nums [overflow-wrap:anywhere]">
                      <span>
                        {msg.senderName} · {formatTime(msg.createdAt, lang)}
                      </span>
                      {showRead && (
                        <span
                          data-testid="chat-read-receipt"
                          className="inline-flex items-center gap-1 font-medium text-lime-700"
                        >
                          <CheckCheck className="size-3" aria-hidden="true" />
                          <span>{t('comm.chat.readStatus')}</span>
                        </span>
                      )}
                    </span>
                  </motion.div>
                );
              })}

              {pendingMessages.map((pm) => (
                <motion.div
                  key={pm.localId}
                  initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: prefersReduced ? 0 : MOTION_DURATION.micro,
                    ease: LUMEX_EASE,
                  }}
                  data-message-status={pm.status}
                  className="flex flex-col items-end gap-1"
                >
                  <div
                    className={cn(
                      'max-w-[85%] rounded-card px-4 py-3 text-small shadow-1',
                      pm.status === 'failed'
                        ? 'border border-status-danger/40 bg-status-danger/10 text-ink'
                        : 'bg-lime-400/85 text-graphite-900',
                    )}
                  >
                    <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{pm.text}</p>
                  </div>
                  <div className="flex items-center gap-2 px-1 text-micro text-ink-muted">
                    <span>
                      {pm.status === 'sending'
                        ? t('comm.chat.sendingStatus')
                        : t('comm.chat.failedStatus')}
                    </span>
                    {pm.status === 'failed' && (
                      <button
                        type="button"
                        data-testid="chat-retry-btn"
                        onClick={() => void sendPlainText(pm.text, pm.localId)}
                        className="inline-flex min-h-11 items-center gap-1 font-semibold text-lime-700 hover:underline"
                        disabled={sendMessage.isPending}
                      >
                        <RotateCcw className="size-3" aria-hidden="true" />
                        <span>{t('comm.chat.retrySend')}</span>
                      </button>
                    )}
                  </div>
                </motion.div>
              ))}

              {remoteTypingName && (
                <div
                  role="status"
                  aria-live="polite"
                  data-testid="chat-typing-indicator"
                  className="inline-flex items-center gap-2 rounded-full border border-border-subtle bg-surface px-3 py-2 text-caption text-ink-muted shadow-1"
                >
                  <span className="inline-flex items-center gap-1" aria-hidden="true">
                    <span className="size-2 animate-bounce rounded-full bg-lime-600 [animation-delay:0ms] motion-reduce:animate-none" />
                    <span className="size-2 animate-bounce rounded-full bg-lime-600 [animation-delay:150ms] motion-reduce:animate-none" />
                    <span className="size-2 animate-bounce rounded-full bg-lime-600 [animation-delay:300ms] motion-reduce:animate-none" />
                  </span>
                  <span className="italic">
                    {t('comm.chat.typingIndicator', { name: remoteTypingName })}
                  </span>
                </div>
              )}

              {messages.length === 0 && pendingMessages.length === 0 && (
                <EmptyState compact icon={<MessagesSquare className="size-8" aria-hidden="true" strokeWidth={1.75} />}
                  title={t('comm.chat.introTitle')} description={t('customerSpace.chatEmpty')} />
              )}
            </div>

            <PresenceFade show={showScrollBtn} itemKey="chat-scroll-btn" className="absolute right-3 bottom-3">
              <button
                type="button"
                onClick={() => scrollToBottom(true)}
                aria-label={t('comm.chat.scrollToLatest')}
                className="inline-flex size-11 items-center justify-center rounded-full border border-border-strong bg-surface text-caption font-semibold text-ink shadow-2 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:border-lime-600 hover:bg-lime-50 hover:text-lime-700 active:scale-95 motion-reduce:active:scale-100"
              >
                <ArrowDown className="size-4" aria-hidden="true" />
              </button>
            </PresenceFade>
          </div>

          {/* Quick-reply chips + Composer */}
          <div className="shrink-0 space-y-2 border-t border-border-subtle bg-surface p-3 md:rounded-b-hero">
            <div data-chat-secondary className="grid max-h-28 grid-cols-2 gap-2 overflow-y-auto overscroll-contain">
              {quickReplies.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={sendMessage.isPending}
                  onClick={() => void sendPlainText(chip)}
                  className="min-h-11 rounded-control border border-border-subtle bg-surface-muted px-3 py-2 text-caption font-medium text-ink transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:border-lime-600 hover:bg-lime-50 hover:text-lime-700 active:scale-[0.98] disabled:opacity-50 motion-reduce:active:scale-100"
                >
                  {chip}
                </button>
              ))}
            </div>

            {rateLimitMessage && (
              <p
                role="alert"
                data-testid="chat-rate-limit-error"
                className="text-caption font-medium text-status-danger"
              >
                {rateLimitMessage}
              </p>
            )}

            {msgForm.formState.errors.text?.message && (
              <p id="chat-text-error" role="alert" className="text-caption text-status-danger">
                {t(msgForm.formState.errors.text.message)}
              </p>
            )}

            <form
              onSubmit={msgForm.handleSubmit(handleSendSubmit)}
              className="flex items-end gap-2"
              noValidate
            >
              <div className="relative min-w-0 flex-1">
                <textarea
                  rows={2}
                  maxLength={2000}
                  placeholder={t('comm.chat.inputPlaceholder')}
                  aria-label={t('comm.chat.inputPlaceholder')}
                  data-testid="live-chat-input"
                  aria-invalid={Boolean(msgForm.formState.errors.text)}
                  aria-describedby={msgForm.formState.errors.text ? 'chat-text-error' : undefined}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void msgForm.handleSubmit(handleSendSubmit)();
                    }
                  }}
                  className="w-full resize-none rounded-control border border-border-strong bg-surface-muted px-3 py-2 text-base text-ink placeholder:text-ink-subtle focus-visible:border-lime-700 focus-visible:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20"
                  {...textFieldReg}
                  onChange={(e) => {
                    void textFieldReg.onChange(e);
                    if (e.target.value.trim().length > 0) {
                      emitTyping(true);
                    } else {
                      emitTyping(false);
                    }
                  }}
                  onBlur={(e) => {
                    void textFieldReg.onBlur(e);
                    emitTyping(false);
                  }}
                />
                <span className="block pt-1 text-right text-micro text-ink-muted tabular-nums">
                  {t('comm.chat.charsCount', { count: currentText.length })}
                </span>
              </div>
              <Button
                type="submit"
                size="icon"
                aria-label={t('comm.chat.send')}
                loading={sendMessage.isPending}
                data-testid="live-chat-send-btn"
                className="mb-4 size-11 shrink-0 rounded-full sm:size-11 [&_svg]:size-5"
                disabled={!currentText.trim()}
              >
                <Send className="size-4" aria-hidden="true" />
              </Button>
            </form>
          </div>
        </>
      )}
        </motion.section>
      )}
    </AnimatePresence>
  );
}
