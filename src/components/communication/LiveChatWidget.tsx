import { useEffect, useMemo, useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ArrowDown, MessagesSquare, Send, X } from 'lucide-react';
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
import { cn, formatTime } from '../../lib/utils';
import {
  chatMessageSchema,
  chatVisitorStartSchema,
  type ChatMessageValues,
  type ChatVisitorStartValues,
} from '../../lib/validation';
import { ApiError, type Locale } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { FieldWrapper } from '../common/FieldWrapper';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { MessengerLinks } from './MessengerLinks';

type LiveChatWidgetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bottomOffsetPx: number;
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

  const visitorId = useMemo(() => getOrCreateVisitorId(), []);
  const { data: chatData } = useVisitorChat(visitorId);
  const startChat = useStartVisitorChat();
  const sendMessage = useSendVisitorChatMessage();
  const markRead = useMarkVisitorChatRead();

  const conversation = chatData?.conversation ?? null;
  const messages = chatData?.messages ?? [];
  const withinHours = isWithinWorkingHours(settings);

  const listRef = useRef<HTMLDivElement | null>(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [rateLimitMessage, setRateLimitMessage] = useState<string | null>(null);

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

  const scrollToBottom = (smooth = true) => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    });
    setShowScrollBtn(false);
  };

  useEffect(() => {
    if (open) {
      scrollToBottom(false);
      if ((conversation?.unreadByVisitor ?? 0) > 0) {
        markRead.mutate(visitorId);
      }
    }
  }, [open, conversation?.unreadByVisitor, visitorId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (open && messages.length > 0) {
      scrollToBottom(true);
    }
  }, [messages.length, open]);

  if (!open) {
    return null;
  }

  const handleListScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBtn(distanceFromBottom > 80);
  };

  const handleStartSubmit = async (values: ChatVisitorStartValues) => {
    await startChat.mutateAsync({
      visitorId,
      name: values.name,
      contact: values.contact,
      locale: lang,
    });
  };

  const sendPlainText = async (text: string) => {
    setRateLimitMessage(null);
    try {
      await sendMessage.mutateAsync({
        visitorId,
        text,
        locale: lang,
      });
      msgForm.reset({ text: '' });
      scrollToBottom(true);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'RATE_LIMITED') {
        const seconds =
          typeof err.details?.retryAfterSeconds === 'number'
            ? err.details.retryAfterSeconds
            : 60;
        setRateLimitMessage(t('comm.chat.rateLimitError', { seconds }));
        return;
      }
      setRateLimitMessage(t('common.errorDescription'));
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

  return (
    <section
      role="dialog"
      aria-label={t('comm.chat.panelTitle')}
      data-testid="live-chat-panel"
      style={{ '--lumex-chat-bottom': `${bottomOffsetPx}px` } as React.CSSProperties}
      className={cn(
        'no-print fixed inset-0 z-[60] flex h-dvh flex-col bg-surface text-ink safe-bottom',
        'md:inset-auto md:right-4 md:bottom-[var(--lumex-chat-bottom)] md:h-[min(560px,calc(100dvh-110px))] md:w-[380px] md:max-w-[calc(100vw-2rem)] md:rounded-hero md:border md:border-border-subtle md:shadow-3 md:pb-0',
      )}
    >
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-obsidian-900 px-4 py-3 text-white md:rounded-t-hero">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
            <MessagesSquare className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate font-heading text-small font-bold">
              {t('comm.chat.panelTitle')}
            </p>
            <p className="flex items-center gap-1.5 text-[11px] text-ink-subtle">
              <span
                className={cn(
                  'size-2 rounded-full',
                  withinHours ? 'bg-emerald-500' : 'bg-status-warning',
                )}
              />
              <span className="truncate">
                {withinHours
                  ? t('comm.chat.onlineStatus')
                  : t('comm.chat.offlineStatus')}
              </span>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          aria-label={t('comm.chat.close')}
          data-testid="live-chat-close"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-ink-subtle transition-colors hover:bg-obsidian-800 hover:text-white md:size-9"
        >
          <X className="size-5 md:size-4" aria-hidden="true" />
        </button>
      </div>

      {/* Outside working hours messenger fallback bar */}
      {!withinHours && (
        <div className="shrink-0 space-y-2 border-b border-border-subtle bg-status-warning-soft/70 px-4 py-2.5 text-caption text-ink">
          <p className="font-medium">{t('comm.chat.outsideHoursBanner')}</p>
          <MessengerLinks
            context={{ type: 'generic' }}
            variant="compact"
            showCallUs={false}
          />
        </div>
      )}

      {!conversation ? (
        <form
          onSubmit={startForm.handleSubmit(handleStartSubmit)}
          className="flex flex-1 flex-col justify-between overflow-y-auto p-4 sm:p-5"
          noValidate
        >
          <div className="space-y-4">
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
                placeholder={t('comm.chat.contactPlaceholder')}
                aria-invalid={Boolean(startForm.formState.errors.contact)}
                {...startForm.register('contact')}
              />
            </FieldWrapper>
          </div>

          <div className="pt-4">
            <Button
              type="submit"
              className="min-h-11 w-full"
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
          <div className="relative flex-1 overflow-hidden">
            <div
              ref={listRef}
              onScroll={handleListScroll}
              data-testid="chat-messages-list"
              className="h-full space-y-3 overflow-y-auto overscroll-contain bg-bg-page/60 p-4"
            >
              {conversation.status === 'closed' && (
                <div className="rounded-control border border-border-subtle bg-surface-muted px-3 py-2 text-center text-caption text-ink-muted">
                  {t('comm.chat.closedBanner')}
                </div>
              )}

              {messages.map((msg) => {
                const isVisitor = msg.senderRole === 'visitor';
                return (
                  <div
                    key={msg.id}
                    className={cn(
                      'flex flex-col gap-1',
                      isVisitor ? 'items-end' : 'items-start',
                    )}
                  >
                    <div
                      className={cn(
                        'max-w-[85%] rounded-card px-3.5 py-2.5 text-small shadow-1',
                        isVisitor
                          ? 'bg-emerald-600 text-white'
                          : 'border border-border-subtle bg-surface text-ink',
                      )}
                    >
                      <p className="whitespace-pre-wrap break-words">
                        {msg.text}
                      </p>
                    </div>
                    <span className="px-1 text-[11px] text-ink-subtle tabular-nums">
                      {msg.senderName} · {formatTime(msg.createdAt, lang)}
                    </span>
                  </div>
                );
              })}

              {messages.length === 0 && (
                <p className="py-8 text-center text-caption text-ink-muted">
                  {t('comm.chat.typingHint')}
                </p>
              )}
            </div>

            {showScrollBtn && (
              <button
                type="button"
                onClick={() => scrollToBottom(true)}
                aria-label={t('comm.chat.scrollToLatest')}
                className="absolute right-3 bottom-3 inline-flex size-9 items-center justify-center rounded-full border border-border-subtle bg-surface text-ink shadow-2 hover:bg-emerald-50 hover:text-emerald-700"
              >
                <ArrowDown className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Quick-reply chips + Composer */}
          <div className="shrink-0 space-y-2 border-t border-border-subtle bg-surface p-3 md:rounded-b-hero">
            <div className="lumex-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {quickReplies.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={sendMessage.isPending}
                  onClick={() => void sendPlainText(chip)}
                  className="shrink-0 rounded-full border border-border-subtle bg-surface-muted px-3 py-1.5 text-caption font-medium text-ink transition-colors hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-800 disabled:opacity-50"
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
              <p className="text-caption text-status-danger">
                {t(msgForm.formState.errors.text.message)}
              </p>
            )}

            <form
              onSubmit={msgForm.handleSubmit(handleSendSubmit)}
              className="flex items-end gap-2"
              noValidate
            >
              <div className="relative flex-1">
                <textarea
                  rows={2}
                  maxLength={2000}
                  placeholder={t('comm.chat.inputPlaceholder')}
                  aria-label={t('comm.chat.inputPlaceholder')}
                  data-testid="live-chat-input"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void msgForm.handleSubmit(handleSendSubmit)();
                    }
                  }}
                  className="w-full resize-none rounded-control border border-border-strong bg-surface-muted px-3 py-2 text-small text-ink placeholder:text-ink-subtle focus-visible:border-emerald-600 focus-visible:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20"
                  {...msgForm.register('text')}
                />
                <span className="block pt-0.5 text-right text-[10px] text-ink-subtle tabular-nums">
                  {t('comm.chat.charsCount', { count: currentText.length })}
                </span>
              </div>
              <Button
                type="submit"
                size="icon"
                aria-label={t('comm.chat.send')}
                loading={sendMessage.isPending}
                data-testid="live-chat-send-btn"
                className="mb-4 size-11 shrink-0 rounded-full"
              >
                <Send className="size-4" aria-hidden="true" />
              </Button>
            </form>
          </div>
        </>
      )}
    </section>
  );
}
