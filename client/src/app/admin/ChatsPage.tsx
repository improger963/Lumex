import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCheck,
  CheckCircle2,
  MessagesSquare,
  Package,
  RotateCcw,
  Save,
  Search,
  Send,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { getChatStatusTone, StatusPill } from '../../components/admin/StatusPill';
import { EmptyState } from '../../components/common/EmptyState';
import { ErrorState } from '../../components/common/ErrorState';
import {
  InlineProgressTrack,
  PresenceFade,
  SelectionIndicator,
} from '../../components/common/MotionPrimitives';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Skeleton } from '../../components/ui/skeleton';
import { Textarea } from '../../components/ui/textarea';
import { enterExitFade, useLumexVariants } from '../../lib/motion';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import {
  isChatOrderLinkSupported,
  useAdminChatConversations,
  useAdminChatMessages,
  useAdminReplyChatMessage,
  useAdminStaffUsers,
  useAdminUpdateChatConversation,
  useCommunicationSync,
} from '../../hooks/useCommunication';
import { queryKeys } from '../../lib/queryKeys';
import { cn, formatDateTime, formatTime } from '../../lib/utils';
import { api } from '../../services/apiClient';
import type { BackendOrder } from '../../services/http/orders';
import {
  getRealtimeClient,
  useRealtimeEvent,
  useTopic,
} from '../../services/realtime';
import type { ChatConversationStatus, Locale } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';

type LocalPendingReply = {
  localId: string;
  text: string;
  status: 'sending' | 'failed';
};

/** Orders the thread picker offers per search; the server paginates the rest. */
const ORDER_PICKER_SIZE = 8;

export function ChatsPanel() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const user = useAuthStore((s) => s.user);
  const msgVariants = useLumexVariants(enterExitFade);

  useCommunicationSync();

  const [searchParams, setSearchParams] = useSearchParams();
  const unreadOnly = searchParams.get('unread') === '1';
  const [statusFilter, setStatusFilter] = useState<ChatConversationStatus | 'all'>('all');
  const [searchQ, setSearchQ] = useState('');
  // Phase 04 §7 — the selected conversation lives in the URL so switching
  // workspace tabs and reloading never loses the open thread.
  const selectedId = searchParams.get('conv') ?? '';
  const setSelectedId = useCallback(
    (id: string) => {
      setSearchParams((previous) => {
        const next = new URLSearchParams(previous);
        if (id) next.set('conv', id);
        else next.delete('conv');
        return next;
      });
    },
    [setSearchParams],
  );
  const [replyText, setReplyText] = useState('');
  const [notesDraft, setNotesDraft] = useState('');
  const [visitorTypingName, setVisitorTypingName] = useState<string | null>(null);
  const [visitorReadMap, setVisitorReadMap] = useState<Record<string, string>>({});
  const [pendingReplies, setPendingReplies] = useState<LocalPendingReply[]>([]);

  const lastTypingEmitRef = useRef(0);
  const typingExpireRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useTopic(selectedId ? `chat:${selectedId}` : null, Boolean(selectedId));

  const convsQuery = useAdminChatConversations({
    ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
    ...(searchQ.trim() ? { q: searchQ.trim() } : {}),
  });
  const staffQuery = useAdminStaffUsers();
  const messagesQuery = useAdminChatMessages(selectedId);
  const replyMutation = useAdminReplyChatMessage();
  const updateConvMutation = useAdminUpdateChatConversation();

  const conversations = (convsQuery.data ?? []).filter((conversation) => !unreadOnly || conversation.unreadByAdmin > 0);
  const selectedConversation =
    convsQuery.data?.find((c) => c.id === selectedId) ?? null;

  useEffect(() => {
    if (selectedConversation) {
      setNotesDraft(selectedConversation.internalNotes ?? '');
    } else {
      setNotesDraft('');
    }
    setVisitorTypingName(null);
    setPendingReplies([]);
  }, [selectedConversation?.id, selectedConversation?.internalNotes]);

  useEffect(() => {
    return () => {
      if (typingExpireRef.current) {
        clearTimeout(typingExpireRef.current);
      }
    };
  }, []);

  const emitStaffTyping = useCallback(
    (isTyping: boolean) => {
      if (!selectedConversation?.id) return;
      const now = Date.now();
      if (isTyping && now - lastTypingEmitRef.current < 1500) return;
      lastTypingEmitRef.current = isTyping ? now : 0;
      const client = getRealtimeClient();
      const staffName = user?.name || t('comm.chat.operatorLabel');
      const actor = client.buildActor({ name: staffName });
      const topic = `chat:${selectedConversation.id}` as const;
      void client.publish({
        id: crypto.randomUUID(),
        type: 'chat.typing',
        topic,
        ts: now,
        actor,
        seq: client.nextSeq(topic),
        payload: {
          conversationId: selectedConversation.id,
          senderRole: 'staff',
          senderName: staffName,
          isTyping,
        },
      });
    },
    [selectedConversation?.id, user?.name, t],
  );

  useRealtimeEvent('chat.typing', (event) => {
    if (!selectedId || event.payload.conversationId !== selectedId) return;
    if (event.payload.senderRole !== 'visitor') return;
    if (typingExpireRef.current) {
      clearTimeout(typingExpireRef.current);
      typingExpireRef.current = null;
    }
    if (!event.payload.isTyping) {
      setVisitorTypingName(null);
      return;
    }
    setVisitorTypingName(event.payload.senderName || t('comm.chat.customerLabel'));
    typingExpireRef.current = setTimeout(() => {
      setVisitorTypingName(null);
      typingExpireRef.current = null;
    }, 4000);
  });

  useRealtimeEvent('chat.read', (event) => {
    if (event.payload.readerRole === 'visitor') {
      setVisitorReadMap((prev) => ({
        ...prev,
        [event.payload.conversationId]: event.payload.readAt,
      }));
    }
  });

  const submitReplyText = async (text: string, existingLocalId?: string) => {
    const clean = text.trim();
    if (!selectedConversation || !clean) return;
    emitStaffTyping(false);

    const localId = existingLocalId ?? `adm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    if (existingLocalId) {
      setPendingReplies((prev) =>
        prev.map((p) => (p.localId === existingLocalId ? { ...p, status: 'sending' } : p)),
      );
    } else {
      setPendingReplies((prev) => [...prev, { localId, text: clean, status: 'sending' }]);
      setReplyText('');
    }

    try {
      await replyMutation.mutateAsync({
        conversationId: selectedConversation.id,
        text: clean,
      });
      setPendingReplies((prev) => prev.filter((p) => p.localId !== localId));
    } catch {
      setPendingReplies((prev) =>
        prev.map((p) => (p.localId === localId ? { ...p, status: 'failed' } : p)),
      );
      toast.error(t('common.errorDescription'));
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConversation || !replyText.trim()) return;
    await submitReplyText(replyText);
  };

  const handleStatusToggle = async () => {
    if (!selectedConversation) return;
    const nextStatus: ChatConversationStatus =
      selectedConversation.status === 'open' ? 'closed' : 'open';
    try {
      await updateConvMutation.mutateAsync({
        conversationId: selectedConversation.id,
        patch: { status: nextStatus },
      });
      toast.success(t('comm.chatsAdmin.updatedToast'));
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  const handleAssignManager = async (managerId: string) => {
    if (!selectedConversation) return;
    try {
      await updateConvMutation.mutateAsync({
        conversationId: selectedConversation.id,
        patch: { assignedManagerId: managerId || null },
      });
      toast.success(t('comm.chatsAdmin.updatedToast'));
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  const handleSaveNotes = async () => {
    if (!selectedConversation) return;
    try {
      await updateConvMutation.mutateAsync({
        conversationId: selectedConversation.id,
        patch: { internalNotes: notesDraft },
      });
      toast.success(t('comm.chatsAdmin.updatedToast'));
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  // §3 order-related conversations. The thread carries a *link* to an order and
  // never writes order state — OrderEngine stays the owner. Staff search by order
  // number and the server rejects an id it cannot find, so the picker can only
  // offer orders that really exist.
  const [orderPickerOpen, setOrderPickerOpen] = useState(false);
  const [orderNeedle, setOrderNeedle] = useState('');
  const trimmedNeedle = orderNeedle.trim();
  const orderLinkSupported = isChatOrderLinkSupported();
  const orderSearch = useQuery({
    // Raw backend projection: the link column stores the server's numeric order id,
    // while `adminGetOrders` normalizes it away into the display number.
    queryKey: queryKeys.admin.commerceOps.orderDirectory({
      ...(trimmedNeedle ? { q: trimmedNeedle } : {}),
      pageSize: ORDER_PICKER_SIZE,
    }),
    queryFn: () =>
      api.commerceApi.rawAdminListOrders({
        ...(trimmedNeedle ? { q: trimmedNeedle } : {}),
        pageSize: ORDER_PICKER_SIZE,
      }),
    enabled: orderLinkSupported && orderPickerOpen && trimmedNeedle.length >= 2,
    staleTime: 15_000,
  });

  const handleLinkOrder = async (order: BackendOrder) => {
    if (!selectedConversation) return;
    try {
      await updateConvMutation.mutateAsync({
        conversationId: selectedConversation.id,
        patch: { orderId: order.id },
      });
      setOrderPickerOpen(false);
      setOrderNeedle('');
      toast.success(t('comm.chatsAdmin.orderLinkedToast'));
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  const handleUnlinkOrder = async () => {
    if (!selectedConversation) return;
    try {
      await updateConvMutation.mutateAsync({
        conversationId: selectedConversation.id,
        patch: { orderId: null },
      });
      toast.success(t('comm.chatsAdmin.updatedToast'));
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  const staff = staffQuery.data ?? [];
  const orderResults = orderSearch.data?.items ?? [];
  const messages = messagesQuery.data?.messages ?? [];
  const latestStaffMsg = [...messages].reverse().find((m) => m.senderRole === 'admin');
  const latestStaffMsgId = latestStaffMsg?.id;
  const visitorReadAt = selectedConversation ? visitorReadMap[selectedConversation.id] : undefined;
  const isLatestStaffMsgRead = Boolean(
    latestStaffMsg &&
      selectedConversation &&
      (selectedConversation.unreadByVisitor === 0 ||
        (visitorReadAt && Date.parse(visitorReadAt) >= Date.parse(latestStaffMsg.createdAt))),
  );

  return (
    <>
      <InlineProgressTrack
        active={
          (convsQuery.isFetching && !convsQuery.isLoading) ||
          (messagesQuery.isFetching && !messagesQuery.isLoading)
        }
      />
      <div className="grid min-w-0 grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        {/* Conversation list */}
        <Card
          className={cn(
            'flex min-w-0 flex-col gap-0 overflow-hidden py-0',
            selectedConversation ? 'hidden lg:flex' : 'flex',
          )}
        >
          <div className="space-y-3 border-b border-border-subtle p-4">
            <label className="flex min-h-11 items-center gap-2 text-small">
              <input type="checkbox" checked={unreadOnly} onChange={(event) => setSearchParams((previous) => {
                const next = new URLSearchParams(previous);
                if (event.target.checked) next.set('unread', '1'); else next.delete('unread');
                return next;
              })} />
              {t('adminV7.unreadOnly')}
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" />
              <Input
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                aria-label={t('comm.chatsAdmin.searchPlaceholder')}
                placeholder={t('comm.chatsAdmin.searchPlaceholder')}
                className="pl-9"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('comm.chatsAdmin.title')}>
              {(['all', 'open', 'closed'] as const).map((status) => {
                const isActive = statusFilter === status;
                return (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setStatusFilter(status)}
                    aria-pressed={isActive}
                    className={cn(
                      'relative flex min-h-11 flex-1 items-center justify-center overflow-hidden rounded-control px-3 py-2 text-caption font-semibold transition-colors duration-(--motion-button) active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none',
                      isActive
                        ? 'text-lime-800'
                        : 'bg-surface-muted text-ink-muted hover:text-ink',
                    )}
                  >
                    {isActive && (
                      <SelectionIndicator
                        layoutId="chats-status-filter"
                        className="absolute inset-0 rounded-control bg-lime-100"
                      />
                    )}
                    <span className="relative z-10">
                      {status === 'all'
                        ? t('comm.chatsAdmin.filterAll')
                        : status === 'open'
                          ? t('comm.chatsAdmin.filterOpen')
                          : t('comm.chatsAdmin.filterClosed')}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="max-h-[70dvh] flex-1 divide-y divide-border-subtle overflow-y-auto overscroll-contain lg:max-h-[680px]">
            {convsQuery.isLoading ? (
              <div className="space-y-2 p-3">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : convsQuery.isError ? (
              <div className="p-4">
                <ErrorState onRetry={() => void convsQuery.refetch()} />
              </div>
            ) : conversations.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  title={t('comm.chatsAdmin.emptyList')}
                  description={t('comm.chatsAdmin.subtitle')}
                />
              </div>
            ) : (
              conversations.map((conv) => {
                const active = conv.id === selectedConversation?.id;
                const assigned = staff.find(
                  (s) => s.id === conv.assignedManagerId,
                );
                return (
                  <button
                    key={conv.id}
                    type="button"
                    data-testid={`admin-chat-item-${conv.id}`}
                    onClick={() => setSelectedId(conv.id)}
                    aria-pressed={active}
                    className={cn(
                      'flex w-full flex-col gap-2 p-4 text-left transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-surface-muted/60 active:scale-[0.99] motion-reduce:transition-none motion-reduce:transform-none',
                      active && 'bg-lime-50/70',
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0 break-words font-semibold text-ink">
                        {conv.visitorName}
                      </span>
                      <div className="flex items-center gap-2">
                        {conv.unreadByAdmin > 0 && (
                          <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-lime-400 px-2 py-1 text-caption font-bold text-graphite-900 tabular-nums">
                            {conv.unreadByAdmin}
                          </span>
                        )}
                        <StatusPill tone={getChatStatusTone(conv.status)} dot>
                          {conv.status === 'open'
                            ? t('comm.chatsAdmin.statusOpen')
                            : t('comm.chatsAdmin.statusClosed')}
                        </StatusPill>
                      </div>
                    </div>
                    <p className="break-all text-caption text-ink-muted">
                      {conv.visitorContact}
                    </p>
                    {conv.lastMessagePreview && (
                      <p className="line-clamp-1 text-caption text-ink-muted">
                        {conv.lastMessagePreview}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-ink-muted tabular-nums">
                      <span>{formatDateTime(conv.lastMessageAt, lang)}</span>
                      {assigned && (
                        <span className="truncate">{assigned.name}</span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </Card>

        {/* Thread & controls */}
        <Card
          className={cn(
            'flex min-w-0 flex-col gap-0 overflow-hidden py-0',
            !selectedConversation ? 'hidden lg:flex' : 'flex',
          )}
        >
          {!selectedConversation ? (
            <div className="flex min-h-[420px] flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-ink-muted">
              <MessagesSquare className="size-8 text-ink-subtle" aria-hidden="true" />
              <p className="text-small">
                {t('comm.chatsAdmin.selectConversation')}
              </p>
            </div>
          ) : (
            <>
              {/* Thread header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle p-4">
                <div className="flex min-w-0 items-center gap-3">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setSelectedId('')}
                    aria-label={t('comm.chatsAdmin.backToList')}
                    className="size-11 shrink-0 lg:hidden"
                  >
                    <ArrowLeft className="size-4" aria-hidden="true" />
                  </Button>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="break-words font-heading text-h4 text-ink">
                        {selectedConversation.visitorName}
                      </p>
                      <StatusPill tone={getChatStatusTone(selectedConversation.status)} dot>
                        {selectedConversation.status === 'open'
                          ? t('comm.chatsAdmin.statusOpen')
                          : t('comm.chatsAdmin.statusClosed')}
                      </StatusPill>
                    </div>
                    <p className="break-all text-caption text-ink-muted">
                      {selectedConversation.visitorContact}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {orderLinkSupported &&
                    (selectedConversation.orderId ? (
                      <span
                        data-testid="admin-chat-order-link"
                        className="inline-flex h-9 items-center gap-1 rounded-control border border-border-subtle bg-surface-muted px-2 text-caption text-ink"
                      >
                        <Package className="size-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
                        <Link
                          to={`/admin/orders/${selectedConversation.orderId}`}
                          className="max-w-[10rem] truncate hover:underline"
                        >
                          {selectedConversation.orderNumber ?? selectedConversation.orderId}
                        </Link>
                        <button
                          type="button"
                          onClick={() => void handleUnlinkOrder()}
                          disabled={updateConvMutation.isPending}
                          aria-label={t('comm.chatsAdmin.orderUnlink')}
                          className="rounded-full p-0.5 text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20 disabled:opacity-50"
                        >
                          <X className="size-3.5" aria-hidden="true" />
                        </button>
                      </span>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        data-testid="admin-chat-order-link"
                        disabled={updateConvMutation.isPending}
                        onClick={() => {
                          setOrderNeedle('');
                          setOrderPickerOpen(true);
                        }}
                      >
                        <Package className="size-4" aria-hidden="true" />
                        <span>{t('comm.chatsAdmin.orderLink')}</span>
                      </Button>
                    ))}

                  <select
                    aria-label={t('comm.chatsAdmin.assignTo')}
                    value={selectedConversation.assignedManagerId ?? ''}
                    onChange={(e) => void handleAssignManager(e.target.value)}
                    disabled={updateConvMutation.isPending || !staffQuery.isSuccess}
                    className="h-11 sm:h-9 rounded-control border border-border-strong bg-surface px-3 text-base sm:text-caption text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20"
                  >
                    <option value="">{t('comm.chatsAdmin.unassigned')}</option>
                    {staff.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name} ({member.role})
                      </option>
                    ))}
                  </select>

                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    data-testid="admin-chat-status-toggle"
                    onClick={() => void handleStatusToggle()}
                    disabled={updateConvMutation.isPending}
                  >
                    {selectedConversation.status === 'open' ? (
                      <>
                        <CheckCircle2 className="size-4" aria-hidden="true" />
                        <span>{t('comm.chatsAdmin.closeChat')}</span>
                      </>
                    ) : (
                      <>
                        <RotateCcw className="size-4" aria-hidden="true" />
                        <span>{t('comm.chatsAdmin.reopenChat')}</span>
                      </>
                    )}
                  </Button>
                </div>
              </div>

              {/* Messages */}
              <div
                data-testid="admin-chat-messages"
                role="region"
                aria-label={t('comm.chatsAdmin.title')}
                aria-busy={messagesQuery.isLoading}
                tabIndex={0}
                className="min-h-40 max-h-[55dvh] flex-1 space-y-4 overflow-y-auto overscroll-contain bg-bg-page/60 p-3 sm:p-4 lg:max-h-[480px]"
              >
                {messagesQuery.isLoading ? (
                  <Skeleton className="h-24 w-full" />
                ) : messagesQuery.isError ? (
                  <ErrorState onRetry={() => void messagesQuery.refetch()} />
                ) : messages.length === 0 ? (
                  <p className="py-6 text-center text-small text-ink-muted">{t('admin.common.noResults')}</p>
                ) : null}
                <AnimatePresence initial={false}>
                  {messagesQuery.isSuccess && messages.map((msg) => {
                    const isStaff = msg.senderRole === 'admin';
                    const showRead =
                      isStaff && msg.id === latestStaffMsgId && isLatestStaffMsgRead;
                    return (
                      <motion.div
                        key={msg.id}
                        variants={msgVariants}
                        initial="hidden"
                        animate="visible"
                        data-message-status="persisted"
                        className={cn(
                          'flex flex-col gap-1',
                          isStaff ? 'items-end' : 'items-start',
                        )}
                      >
                        <div
                          className={cn(
                            'min-w-0 max-w-[92%] rounded-card px-4 py-3 text-small shadow-1 sm:max-w-[85%]',
                            isStaff
                              ? 'bg-lime-400 text-graphite-900'
                              : msg.senderRole === 'system'
                                ? 'border border-border-subtle bg-surface-muted text-ink-muted'
                                : 'border border-border-subtle bg-surface text-ink',
                          )}
                        >
                          <p className="whitespace-pre-wrap break-words">
                            {msg.text}
                          </p>
                        </div>
                        <span className="inline-flex max-w-full flex-wrap items-center gap-2 break-words px-1 text-caption text-ink-muted tabular-nums">
                          <span>
                            {msg.senderRole === 'system'
                              ? t('comm.chatsAdmin.systemLabel')
                              : msg.senderName}{' '}
                            · {formatTime(msg.createdAt, lang)}
                          </span>
                          {showRead && (
                            <span
                              data-testid="admin-chat-read-receipt"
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

                  {pendingReplies.map((pm) => (
                    <motion.div
                      key={pm.localId}
                      variants={msgVariants}
                      initial="hidden"
                      animate="visible"
                      exit="exit"
                      data-message-status={pm.status}
                      className="flex flex-col items-end gap-1"
                    >
                      <div
                        className={cn(
                          'min-w-0 max-w-[92%] rounded-card px-4 py-3 text-small shadow-1 sm:max-w-[85%]',
                          pm.status === 'failed'
                            ? 'border border-status-danger/40 bg-status-danger/10 text-ink'
                            : 'border border-lime-200 bg-lime-50 text-lime-800',
                        )}
                      >
                        <p className="whitespace-pre-wrap break-words">{pm.text}</p>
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
                            onClick={() => void submitReplyText(pm.text, pm.localId)}
                            disabled={replyMutation.isPending}
                            className="inline-flex min-h-11 items-center gap-1 font-semibold text-lime-700 hover:underline disabled:opacity-50"
                          >
                            <RotateCcw className="size-3" aria-hidden="true" />
                            <span>{t('comm.chat.retrySend')}</span>
                          </button>
                        )}
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>

                <PresenceFade show={Boolean(visitorTypingName)} itemKey="visitor-typing">
                  {visitorTypingName && (
                    <div
                      role="status"
                      aria-live="polite"
                      data-testid="admin-chat-typing-indicator"
                      className="flex items-center gap-2 px-1 text-caption italic text-ink-muted"
                    >
                      <span>
                        {t('comm.chat.typingIndicator', { name: visitorTypingName })}
                      </span>
                    </div>
                  )}
                </PresenceFade>
              </div>

              {/* Reply Box */}
              <form
                onSubmit={(e) => void handleSendReply(e)}
                className="flex flex-wrap items-end gap-3 border-t border-border-subtle p-3 sm:p-4"
              >
                <Textarea
                  rows={2}
                  maxLength={2000}
                  value={replyText}
                  onChange={(e) => {
                    const next = e.target.value;
                    setReplyText(next);
                    if (next.trim().length > 0) emitStaffTyping(true);
                    else emitStaffTyping(false);
                  }}
                  onBlur={() => emitStaffTyping(false)}
                  aria-label={t('comm.chatsAdmin.replyPlaceholder')}
                  placeholder={t('comm.chatsAdmin.replyPlaceholder')}
                  data-testid="admin-chat-reply-input"
                  className="min-w-0 flex-1 basis-56 resize-none"
                />
                <Button
                  type="submit"
                  size="sm"
                  data-testid="admin-chat-reply-send"
                  loading={replyMutation.isPending}
                  disabled={!replyText.trim()}
                  className="min-h-11 shrink-0"
                >
                  <Send className="size-4" aria-hidden="true" />
                  <span>{t('comm.chatsAdmin.sendReply')}</span>
                </Button>
              </form>

              {/* Internal Notes */}
              <div className="space-y-2 border-t border-border-subtle bg-surface-muted/40 p-4">
                <p className="text-caption font-semibold text-ink-muted">
                  {t('comm.chatsAdmin.internalNotes')}
                </p>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <Textarea
                    rows={2}
                    maxLength={1000}
                    aria-label={t('comm.chatsAdmin.internalNotes')}
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    className="flex-1 resize-none bg-surface"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleSaveNotes()}
                    loading={updateConvMutation.isPending}
                    disabled={notesDraft === (selectedConversation.internalNotes ?? '')}
                  >
                    <Save className="size-4" aria-hidden="true" />
                    <span>{t('comm.chatsAdmin.saveNotes')}</span>
                  </Button>
                </div>
              </div>
            </>
          )}
        </Card>
      </div>

      {/* Order picker (§3). Server-backed search only: in the demo there is no
          authoritative order store to validate against, so the control is absent
          rather than wired to a list the server would reject. */}
      {orderLinkSupported && (
        <Dialog open={orderPickerOpen} onOpenChange={setOrderPickerOpen}>
          <DialogContent width="xl">
            <DialogHeader>
              <DialogTitle>{t('comm.chatsAdmin.orderPickerTitle')}</DialogTitle>
              <DialogDescription>
                {t('comm.chatsAdmin.orderPickerDescription')}
              </DialogDescription>
            </DialogHeader>

            <DialogBody className="overflow-y-hidden pt-0">
              <div className="relative shrink-0">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-subtle"
                  aria-hidden="true"
                />
                <Input
                  value={orderNeedle}
                  onChange={(e) => setOrderNeedle(e.target.value)}
                  placeholder={t('comm.chatsAdmin.orderPickerSearch')}
                  aria-label={t('comm.chatsAdmin.orderPickerSearch')}
                  data-testid="admin-chat-order-search"
                  className="pl-9"
                />
              </div>

              {trimmedNeedle.length < 2 ? (
                <p className="py-6 text-center text-small text-ink-muted">
                  {t('comm.chatsAdmin.orderPickerHint')}
                </p>
              ) : orderSearch.isLoading ? (
                <div className="space-y-2 py-2" aria-busy="true">
                  {[0, 1, 2].map((row) => (
                    <div key={row} className="h-14 animate-pulse rounded-control bg-surface-muted" />
                  ))}
                </div>
              ) : orderSearch.isError ? (
                <ErrorState onRetry={() => void orderSearch.refetch()} />
              ) : orderResults.length === 0 ? (
                <p className="py-6 text-center text-small text-ink-muted">
                  {t('comm.chatsAdmin.orderPickerEmpty')}
                </p>
              ) : (
                <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain py-2">
                  {orderResults.map((order) => (
                    <li key={order.id}>
                      <button
                        type="button"
                        data-testid={`admin-chat-order-pick-${order.id}`}
                        disabled={updateConvMutation.isPending}
                        onClick={() => void handleLinkOrder(order)}
                        className="flex w-full flex-col gap-1 rounded-control border border-border-subtle bg-surface px-3 py-2 text-left transition-colors hover:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20 disabled:opacity-50"
                      >
                        <span className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-ink tabular-nums">
                            {order.orderNumber}
                          </span>
                          <span className="truncate text-caption text-ink-muted">
                            {order.status}
                          </span>
                        </span>
                        {/* The list projection carries no address, so the date is the
                            only disambiguator left next to the number. */}
                        <span className="text-caption text-ink-muted tabular-nums">
                          {order.placedAt ? formatDateTime(order.placedAt, lang) : order.id}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </DialogBody>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
