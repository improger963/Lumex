import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  CheckCheck,
  CheckCircle2,
  MessagesSquare,
  RotateCcw,
  Save,
  Search,
  Send,
} from 'lucide-react';
import { toast } from 'sonner';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { EmptyState } from '../../components/common/EmptyState';
import { ErrorState } from '../../components/common/ErrorState';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Skeleton } from '../../components/ui/skeleton';
import { Textarea } from '../../components/ui/textarea';
import {
  useAdminChatConversations,
  useAdminChatMessages,
  useAdminReplyChatMessage,
  useAdminStaffUsers,
  useAdminUpdateChatConversation,
  useCommunicationSync,
} from '../../hooks/useCommunication';
import { cn, formatDateTime, formatTime } from '../../lib/utils';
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

export function ChatsPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const user = useAuthStore((s) => s.user);

  useCommunicationSync();

  const [statusFilter, setStatusFilter] = useState<ChatConversationStatus | 'all'>('all');
  const [searchQ, setSearchQ] = useState('');
  const [selectedId, setSelectedId] = useState<string>('');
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

  const conversations = convsQuery.data ?? [];
  const selectedConversation =
    conversations.find((c) => c.id === selectedId) ?? null;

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

  const staff = staffQuery.data ?? [];
  const messages = messagesQuery.data?.messages ?? [];
  const latestStaffMsgId = [...messages]
    .reverse()
    .find((m) => m.senderRole === 'admin')?.id;
  const isLatestStaffMsgRead = Boolean(
    latestStaffMsgId &&
      selectedConversation &&
      (selectedConversation.unreadByVisitor === 0 ||
        Boolean(visitorReadMap[selectedConversation.id])),
  );

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={t('comm.chatsAdmin.title')}
        subtitle={t('comm.chatsAdmin.subtitle')}
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Conversation list */}
        <Card
          className={cn(
            'flex flex-col overflow-hidden rounded-card border-border-subtle bg-surface shadow-1 lg:col-span-4',
            selectedConversation ? 'hidden lg:flex' : 'flex',
          )}
        >
          <div className="space-y-3 border-b border-border-subtle p-3.5">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" />
              <Input
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder={t('comm.chatsAdmin.searchPlaceholder')}
                className="pl-9"
              />
            </div>

            <div className="flex items-center gap-1.5">
              {(['all', 'open', 'closed'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={cn(
                    'flex-1 rounded-full px-3 py-1.5 text-caption font-semibold transition-colors',
                    statusFilter === status
                      ? 'bg-emerald-600 text-white'
                      : 'bg-surface-muted text-ink-muted hover:text-ink',
                  )}
                >
                  {status === 'all'
                    ? t('comm.chatsAdmin.filterAll')
                    : status === 'open'
                      ? t('comm.chatsAdmin.filterOpen')
                      : t('comm.chatsAdmin.filterClosed')}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-[560px] flex-1 divide-y divide-border-subtle overflow-y-auto">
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
                    className={cn(
                      'flex w-full flex-col gap-1.5 p-3.5 text-left transition-colors hover:bg-surface-muted/60',
                      active && 'bg-emerald-50/70',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-ink">
                        {conv.visitorName}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {conv.unreadByAdmin > 0 && (
                          <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                            {conv.unreadByAdmin}
                          </span>
                        )}
                        <Badge
                          variant={
                            conv.status === 'open' ? 'default' : 'secondary'
                          }
                        >
                          {conv.status === 'open'
                            ? t('comm.chatsAdmin.statusOpen')
                            : t('comm.chatsAdmin.statusClosed')}
                        </Badge>
                      </div>
                    </div>
                    <p className="truncate font-mono text-[11px] text-ink-muted">
                      {conv.visitorContact}
                    </p>
                    {conv.lastMessagePreview && (
                      <p className="line-clamp-1 text-caption text-ink-muted">
                        {conv.lastMessagePreview}
                      </p>
                    )}
                    <div className="flex items-center justify-between text-[11px] text-ink-subtle tabular-nums">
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
            'flex flex-col overflow-hidden rounded-card border-border-subtle bg-surface shadow-1 lg:col-span-8',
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
              <div className="flex flex-col gap-3 border-b border-border-subtle p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setSelectedId('')}
                    aria-label={t('comm.chatsAdmin.backToList')}
                    className="size-10 shrink-0 lg:hidden"
                  >
                    <ArrowLeft className="size-4" aria-hidden="true" />
                  </Button>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="truncate font-heading text-base font-bold text-ink">
                        {selectedConversation.visitorName}
                      </p>
                      <Badge
                        variant={
                          selectedConversation.status === 'open'
                            ? 'default'
                            : 'secondary'
                        }
                      >
                        {selectedConversation.status === 'open'
                          ? t('comm.chatsAdmin.statusOpen')
                          : t('comm.chatsAdmin.statusClosed')}
                      </Badge>
                    </div>
                    <p className="truncate font-mono text-caption text-ink-muted">
                      {selectedConversation.visitorContact}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={t('comm.chatsAdmin.assignTo')}
                    value={selectedConversation.assignedManagerId ?? ''}
                    onChange={(e) => void handleAssignManager(e.target.value)}
                    className="h-9 rounded-control border border-border-strong bg-surface px-2.5 text-caption text-ink"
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
                className="min-h-[280px] max-h-[380px] flex-1 space-y-3 overflow-y-auto bg-bg-page/60 p-4"
              >
                {messages.map((msg) => {
                  const isStaff = msg.senderRole === 'admin';
                  const showRead =
                    isStaff && msg.id === latestStaffMsgId && isLatestStaffMsgRead;
                  return (
                    <div
                      key={msg.id}
                      data-message-status="persisted"
                      className={cn(
                        'flex flex-col gap-1',
                        isStaff ? 'items-end' : 'items-start',
                      )}
                    >
                      <div
                        className={cn(
                          'max-w-[80%] rounded-card px-3.5 py-2.5 text-small shadow-1',
                          isStaff
                            ? 'bg-emerald-600 text-white'
                            : msg.senderRole === 'system'
                              ? 'border border-border-subtle bg-surface-muted text-ink-muted'
                              : 'border border-border-subtle bg-surface text-ink',
                        )}
                      >
                        <p className="whitespace-pre-wrap break-words">
                          {msg.text}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1.5 px-1 text-[11px] text-ink-subtle tabular-nums">
                        <span>
                          {msg.senderRole === 'system'
                            ? t('comm.chatsAdmin.systemLabel')
                            : msg.senderName}{' '}
                          · {formatTime(msg.createdAt, lang)}
                        </span>
                        {showRead && (
                          <span
                            data-testid="admin-chat-read-receipt"
                            className="inline-flex items-center gap-0.5 font-medium text-emerald-700"
                          >
                            <CheckCheck className="size-3" aria-hidden="true" />
                            <span>{t('comm.chat.readStatus')}</span>
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })}

                {pendingReplies.map((pm) => (
                  <div key={pm.localId} data-message-status={pm.status} className="flex flex-col items-end gap-1">
                    <div
                      className={cn(
                        'max-w-[80%] rounded-card px-3.5 py-2.5 text-small shadow-1',
                        pm.status === 'failed'
                          ? 'border border-status-danger/40 bg-status-danger/10 text-ink'
                          : 'bg-emerald-600/80 text-white',
                      )}
                    >
                      <p className="whitespace-pre-wrap break-words">{pm.text}</p>
                    </div>
                    <div className="flex items-center gap-2 px-1 text-[11px] text-ink-subtle">
                      <span>
                        {pm.status === 'sending'
                          ? t('comm.chat.sendingStatus')
                          : t('comm.chat.failedStatus')}
                      </span>
                      {pm.status === 'failed' && (
                        <button
                          type="button"
                          onClick={() => void submitReplyText(pm.text, pm.localId)}
                          className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
                        >
                          <RotateCcw className="size-3" aria-hidden="true" />
                          <span>{t('comm.chat.retrySend')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}

                {visitorTypingName && (
                  <div
                    data-testid="admin-chat-typing-indicator"
                    className="flex items-center gap-2 px-1 text-caption italic text-ink-muted"
                  >
                    <span>
                      {t('comm.chat.typingIndicator', { name: visitorTypingName })}
                    </span>
                  </div>
                )}
              </div>

              {/* Reply Box */}
              <form
                onSubmit={(e) => void handleSendReply(e)}
                className="flex items-end gap-2 border-t border-border-subtle p-3.5"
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
                  placeholder={t('comm.chatsAdmin.replyPlaceholder')}
                  data-testid="admin-chat-reply-input"
                  className="flex-1 resize-none"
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
              <div className="space-y-2 border-t border-border-subtle bg-surface-muted/40 p-3.5">
                <p className="text-caption font-semibold text-ink-muted">
                  {t('comm.chatsAdmin.internalNotes')}
                </p>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <Textarea
                    rows={2}
                    maxLength={1000}
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    className="flex-1 resize-none bg-surface"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleSaveNotes()}
                    disabled={updateConvMutation.isPending}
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
    </div>
  );
}
