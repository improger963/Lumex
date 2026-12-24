import { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  Download,
  Eye,
  Mail,
  MessageSquare,
  RefreshCw,
  Save,
  Search,
} from 'lucide-react';
import { toast } from 'sonner';
import { BilingualInput } from '../../components/admin/BilingualInput';
import { StatusPill } from '../../components/admin/StatusPill';
import { EmptyState } from '../../components/common/EmptyState';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { InlineProgressTrack, PresenceFade } from '../../components/common/MotionPrimitives';
import { Pagination } from '../../components/common/Pagination';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Skeleton } from '../../components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { Textarea } from '../../components/ui/textarea';
import {
  useAdminNotificationTemplates,
  useAdminOutbox,
  useAdminResendOutboxMessage,
  useAdminUpdateNotificationTemplate,
} from '../../hooks/useCommunication';
import {
  renderNotificationTemplate,
  TEMPLATE_VARIABLES_BY_KEY,
} from '../../lib/notifications';
import { cn, formatDateTime, maskRecipient } from '../../lib/utils';
import { escapeCsvCell as sharedEscapeCsvCell } from '../../lib/csv';
import {
  notificationTemplateSchema,
  type NotificationTemplateValues,
} from '../../lib/validation';
import { api } from '../../services/apiClient';
import type {
  Locale,
  NotificationChannel,
  NotificationTemplate,
  NotificationTemplateKey,
  OutboxMessage,
  OutboxStatus,
} from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';

const ALL_TEMPLATE_KEYS: NotificationTemplateKey[] = [
  'order_new',
  'order_confirmed',
  'order_packed',
  'order_shipped',
  'order_delivered',
  'order_cancelled',
  'order_returned',
  'payment_received',
  'payment_refunded',
  'back_in_stock',
  'callback_received',
  'password_reset',
];

/** Outbox rows are flattened to one line, then escaped like every other admin export. */
function escapeCsvCell(value: string): string {
  return sharedEscapeCsvCell(value.replace(/\r?\n/g, ' '));
}

export function OutboxPanel() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const role = useAuthStore((s) => s.role);
  const isAdmin = role === 'admin';

  // Filters
  const [channelFilter, setChannelFilter] = useState<NotificationChannel | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<OutboxStatus | 'all'>('all');
  const [templateFilter, setTemplateFilter] = useState<NotificationTemplateKey | 'all'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);

  const [previewItem, setPreviewItem] = useState<OutboxMessage | null>(null);
  const [selectedTemplateKey, setSelectedTemplateKey] =
    useState<NotificationTemplateKey>('order_new');

  const queryParams = {
    ...(channelFilter !== 'all' ? { channel: channelFilter } : {}),
    ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
    ...(templateFilter !== 'all' ? { templateKey: templateFilter } : {}),
    ...(fromDate ? { from: fromDate } : {}),
    ...(toDate ? { to: toDate } : {}),
    ...(searchQ.trim() ? { q: searchQ.trim() } : {}),
    page,
    pageSize: 20,
  };

  const outboxQuery = useAdminOutbox(queryParams);
  const resendMutation = useAdminResendOutboxMessage();
  const templatesQuery = useAdminNotificationTemplates();
  const updateTemplateMutation = useAdminUpdateNotificationTemplate();

  const templates = templatesQuery.data ?? [];
  const activeTemplate: NotificationTemplate | undefined =
    templates.find((tpl) => tpl.key === selectedTemplateKey) ?? templates[0];

  const tplForm = useForm<NotificationTemplateValues>({
    resolver: zodResolver(notificationTemplateSchema),
    defaultValues: {
      emailSubject: { hy: '', ru: '' },
      emailBody: { hy: '', ru: '' },
      smsBody: { hy: '', ru: '' },
    },
  });

  useEffect(() => {
    if (activeTemplate) {
      tplForm.reset({
        emailSubject: activeTemplate.emailSubject,
        emailBody: activeTemplate.emailBody,
        smsBody: activeTemplate.smsBody,
      });
    }
  }, [activeTemplate, tplForm]);

  const watchedTpl = tplForm.watch();

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const allRows = await api.adminExportOutbox({
        ...(channelFilter !== 'all' ? { channel: channelFilter } : {}),
        ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
        ...(templateFilter !== 'all' ? { templateKey: templateFilter } : {}),
        ...(fromDate ? { from: fromDate } : {}),
        ...(toDate ? { to: toDate } : {}),
        ...(searchQ.trim() ? { q: searchQ.trim() } : {}),
      });

      const headers = [
        'id',
        'createdAt',
        'channel',
        'recipient',
        'templateKey',
        'locale',
        'status',
        'subject',
        'body',
        'relatedEntityType',
        'relatedEntityId',
      ];
      const csvLines = [
        headers.join(','),
        ...allRows.map((row) =>
          [
            row.id,
            row.createdAt,
            row.channel,
            row.recipient,
            row.templateKey,
            row.locale,
            row.status,
            row.subject ?? '',
            row.body,
            row.relatedEntityType ?? '',
            row.relatedEntityId ?? '',
          ]
            .map(escapeCsvCell)
            .join(','),
        ),
      ];

      const blob = new Blob([`\uFEFF${csvLines.join('\n')}`], {
        type: 'text/csv;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `lumex-outbox-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      toast.error(t('common.errorDescription'));
    } finally {
      setExporting(false);
    }
  };

  const handleResend = async (id: string) => {
    try {
      await resendMutation.mutateAsync(id);
      toast.success(t('comm.outbox.resendSuccess'));
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  const handleSaveTemplate = async (values: NotificationTemplateValues) => {
    if (!isAdmin || !activeTemplate) return;
    try {
      await updateTemplateMutation.mutateAsync({
        key: activeTemplate.key,
        payload: values,
      });
      toast.success(t('comm.outbox.templateSavedToast'));
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  const sampleVars = {
    customerName: t('adminWorkspace.templateSampleName'),
    orderId: 'ORD-10025',
    total: 124500,
    orderStatus: 'shipped' as const,
    trackingUrl: 'https://lumex.am/track-order?orderId=ORD-10025',
    productName: t('adminWorkspace.templateSampleProduct'),
    sku: 'BSH-226-PRO',
    productUrl: 'https://lumex.am/product/bosch-gbh-2-26',
  };

  const livePreviewTemplate: NotificationTemplate | null = activeTemplate
    ? {
        ...activeTemplate,
        emailSubject: watchedTpl.emailSubject,
        emailBody: watchedTpl.emailBody,
        smsBody: watchedTpl.smsBody,
      }
    : null;

  const liveEmailPreview = livePreviewTemplate
    ? renderNotificationTemplate(livePreviewTemplate, 'email', lang, sampleVars)
    : null;
  const liveSmsPreview = livePreviewTemplate
    ? renderNotificationTemplate(livePreviewTemplate, 'sms', lang, sampleVars)
    : null;

  const outboxRows = outboxQuery.data?.items ?? [];
  const totalPages = outboxQuery.data?.totalPages ?? 1;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="rounded-control border border-lime-200 bg-lime-50 px-4 py-3 text-small text-lime-800">{t('customerSpace.simulatedDelivery')}</p>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          data-testid="outbox-export-csv-btn"
          loading={exporting}
          onClick={() => void handleExportCsv()}
        >
          <Download className="size-4" aria-hidden="true" />
          <span>{t('comm.outbox.exportCsv')}</span>
        </Button>
      </div>
      <Tabs defaultValue="log" className="space-y-5">
        <TabsList>
          <TabsTrigger value="log" data-testid="outbox-tab-log">
            {t('comm.outbox.tabLog')}
          </TabsTrigger>
          <TabsTrigger value="templates" data-testid="outbox-tab-templates">
            {t('comm.outbox.tabTemplates')}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="log" className="space-y-4">
          {/* Filter controls */}
          <Card className="rounded-card border-border-subtle bg-surface shadow-1">
            <CardContent className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
              <div className="relative min-w-0 sm:col-span-2">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" />
                <Input
                  value={searchQ}
                  onChange={(e) => {
                    setSearchQ(e.target.value);
                    setPage(1);
                  }}
                  placeholder={t('comm.outbox.filterSearch')}
                  aria-label={t('comm.outbox.filterSearch')}
                  data-testid="outbox-search-input"
                  className="pl-9"
                />
              </div>

              <select
                value={channelFilter}
                onChange={(e) => {
                  setChannelFilter(e.target.value as NotificationChannel | 'all');
                  setPage(1);
                }}
                aria-label={t('comm.outbox.filterChannel')}
                data-testid="outbox-channel-select"
                className="h-11 sm:h-10 rounded-control border border-border-strong bg-surface px-3 text-base sm:text-small text-ink"
              >
                <option value="all">{t('comm.outbox.allChannels')}</option>
                <option value="email">{t('comm.account.channelEmail')}</option>
                <option value="sms">{t('comm.account.channelSms')}</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as OutboxStatus | 'all');
                  setPage(1);
                }}
                aria-label={t('comm.outbox.filterStatus')}
                className="h-11 sm:h-10 rounded-control border border-border-strong bg-surface px-3 text-base sm:text-small text-ink"
              >
                <option value="all">{t('comm.outbox.allStatuses')}</option>
                <option value="queued">{t('comm.outbox.statusQueued')}</option>
                <option value="sent">{t('comm.outbox.statusSent')}</option>
                <option value="failed">{t('comm.outbox.statusFailed')}</option>
              </select>

              <select
                value={templateFilter}
                onChange={(e) => {
                  setTemplateFilter(
                    e.target.value as NotificationTemplateKey | 'all',
                  );
                  setPage(1);
                }}
                aria-label={t('comm.outbox.filterTemplate')}
                className="h-11 sm:h-10 rounded-control border border-border-strong bg-surface px-3 text-base sm:text-small text-ink"
              >
                <option value="all">{t('comm.outbox.allTemplates')}</option>
                {ALL_TEMPLATE_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {t(`comm.outbox.templates.${key}`)}
                  </option>
                ))}
              </select>

              <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 sm:col-span-2">
                <Input
                  type="date"
                  value={fromDate}
                  onChange={(e) => {
                    setFromDate(e.target.value);
                    setPage(1);
                  }}
                  aria-label={t('comm.outbox.filterFrom')}
                />
                <Input
                  type="date"
                  value={toDate}
                  onChange={(e) => {
                    setToDate(e.target.value);
                    setPage(1);
                  }}
                  aria-label={t('comm.outbox.filterTo')}
                />
              </div>
            </CardContent>
          </Card>

          {/* Outbox list */}
          {outboxQuery.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : outboxQuery.isError ? (
            <ErrorState onRetry={() => void outboxQuery.refetch()} />
          ) : outboxRows.length === 0 ? (
            <EmptyState
              title={t('comm.outbox.empty')}
              description={t('comm.outbox.subtitle')}
            />
          ) : (
            <Card className="overflow-hidden rounded-card border-border-subtle bg-surface shadow-1">
              <InlineProgressTrack active={outboxQuery.isFetching && !outboxQuery.isLoading} />
              <div className="overflow-x-auto overscroll-contain" role="region" aria-label={t('adminWorkspace.tableRegion')} tabIndex={0}>
                <table className="w-full min-w-[760px] border-collapse text-left text-small">
                  <thead className="border-b border-border-subtle bg-surface-muted/70 text-caption font-semibold text-ink-muted">
                    <tr>
                      <th className="px-4 py-3">{t('comm.outbox.colTime')}</th>
                      <th className="px-4 py-3">{t('comm.outbox.colChannel')}</th>
                      <th className="px-4 py-3">{t('comm.outbox.colRecipient')}</th>
                      <th className="px-4 py-3">{t('comm.outbox.colTemplate')}</th>
                      <th className="px-4 py-3">{t('comm.outbox.colStatus')}</th>
                      <th className="px-4 py-3 text-right">
                        {t('comm.outbox.colActions')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {outboxRows.map((row) => (
                      <tr
                        key={row.id}
                        data-testid={`outbox-row-${row.id}`}
                        className="transition-colors duration-(--motion-button) hover:bg-surface-muted/40"
                      >
                        <td className="whitespace-nowrap px-4 py-3 text-caption text-ink-muted tabular-nums">
                          {formatDateTime(row.createdAt, lang)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant="secondary" className="gap-1 uppercase">
                            {row.channel === 'email' ? (
                              <Mail className="size-3" aria-hidden="true" />
                            ) : (
                              <MessageSquare className="size-3" aria-hidden="true" />
                            )}
                            <span>{row.channel}</span>
                          </Badge>
                        </td>
                        <td className="max-w-[220px] break-all px-4 py-3 text-small text-ink">
                          {/* §9 — the history masks recipients by default; the full
                              address stays in the authorized detail preview. */}
                          {maskRecipient(row.recipient)}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-ink">
                            {t(`comm.outbox.templates.${row.templateKey}`)}
                          </p>
                          <p className="max-w-[260px] truncate text-caption text-ink-muted">
                            {row.subject || row.body}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <StatusPill
                            tone={
                              row.status === 'sent'
                                ? 'success'
                                : row.status === 'failed'
                                  ? 'danger'
                                  : 'neutral'
                            }
                            dot
                          >
                            {t(
                              row.status === 'sent'
                                ? 'comm.outbox.statusSent'
                                : row.status === 'failed'
                                  ? 'comm.outbox.statusFailed'
                                  : 'comm.outbox.statusQueued',
                            )}
                          </StatusPill>
                          {/* §9 — a parked row states the real transport failure
                              and how often it was tried, instead of an unexplained
                              "failed". */}
                          {row.status === 'failed' && row.error && (
                            <p className="mt-1 max-w-[220px] break-words text-caption text-ink-muted">
                              {row.error}
                              {typeof row.attempts === 'number' && row.attempts > 1
                                ? ` · ${row.attempts}×`
                                : ''}
                            </p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="[@media(pointer:coarse)]:min-h-11"
                              onClick={() => setPreviewItem(row)}
                            >
                              <Eye className="size-4" aria-hidden="true" />
                              <span>{t('comm.outbox.preview')}</span>
                            </Button>
                            {/* §9 — retry is offered only where it is supported:
                                a row that never reached the provider. */}
                            {row.status !== 'sent' && (
                              <Button
                                type="button"
                                variant="secondary"
                                size="xs"
                                className="[@media(pointer:coarse)]:min-h-11"
                                onClick={() => void handleResend(row.id)}
                                loading={resendMutation.isPending && resendMutation.variables === row.id}
                                disabled={resendMutation.isPending}
                              >
                                <RefreshCw className="size-4" aria-hidden="true" />
                                <span>{t('comm.outbox.resend')}</span>
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 && (
                <div className="border-t border-border-subtle px-4 py-3">
                  <Pagination
                    page={page}
                    totalPages={totalPages}
                    onPageChange={setPage}
                  />
                </div>
              )}
            </Card>
          )}
        </TabsContent>

        <TabsContent value="templates" className="space-y-4">
          {!isAdmin && (
            <div
              data-testid="templates-manager-readonly-notice"
              className="flex items-center gap-3 rounded-card border border-status-warning/30 bg-status-warning-soft px-4 py-3 text-small text-ink"
            >
              <AlertCircle className="size-4 shrink-0 text-status-warning" aria-hidden="true" />
              <span>{t('comm.outbox.templateReadOnlyNotice')}</span>
            </div>
          )}

          {templatesQuery.isLoading ? (
            <Skeleton className="h-72 w-full" />
          ) : templatesQuery.isError ? (
            <ErrorState onRetry={() => void templatesQuery.refetch()} />
          ) : (
            <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
              {/* Template selector rail */}
              <Card className="min-w-0 p-2">
                <div className="space-y-1">
                  {templates.map((tpl) => {
                    const active = activeTemplate?.key === tpl.key;
                    return (
                      <button
                        key={tpl.key}
                        type="button"
                        data-testid={`template-select-${tpl.key}`}
                        onClick={() => setSelectedTemplateKey(tpl.key)}
                        aria-pressed={active}
                        disabled={updateTemplateMutation.isPending}
                        className={cn(
                          'flex min-h-11 w-full flex-wrap items-center justify-between gap-2 rounded-control px-3 py-3 text-left text-small transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) active:scale-[0.99] motion-reduce:transform-none',
                          active
                            ? 'bg-lime-50 font-semibold text-lime-700'
                            : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
                        )}
                      >
                        <span className="min-w-0 break-words">
                          {t(`comm.outbox.templates.${tpl.key}`)}
                        </span>
                        <span className="font-mono text-micro text-ink-muted">
                          {tpl.key}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </Card>

              {/* Editor & live preview */}
              <div className="min-w-0 space-y-4">
                {activeTemplate && (
                  <Card className="rounded-card border-border-subtle bg-surface shadow-1">
                    <CardHeader className="border-b border-border-subtle pb-4">
                      <CardTitle>
                        {t(`comm.outbox.templates.${activeTemplate.key}`)}
                      </CardTitle>
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-caption text-ink-muted">
                        <span>{t('comm.outbox.variablesHint')}</span>
                        {(TEMPLATE_VARIABLES_BY_KEY[activeTemplate.key] ?? []).map(
                          (v) => (
                            <code
                              key={v}
                              className="rounded-full border border-border-subtle bg-surface-muted px-2 py-1 font-mono text-micro text-ink"
                            >
                              {`{{${v}}}`}
                            </code>
                          ),
                        )}
                      </div>
                    </CardHeader>

                    <CardContent className="pt-5">
                      <form
                        onSubmit={tplForm.handleSubmit(handleSaveTemplate)}
                        className="space-y-5"
                        noValidate
                      >
                        <BilingualInput
                          idPrefix="tpl-subject"
                          labelHy={t('comm.outbox.emailSubjectHy')}
                          labelRu={t('comm.outbox.emailSubjectRu')}
                          registerHy={tplForm.register('emailSubject.hy')}
                          registerRu={tplForm.register('emailSubject.ru')}
                          errorHy={tplForm.formState.errors.emailSubject?.hy?.message ? t(tplForm.formState.errors.emailSubject.hy.message) : undefined}
                          errorRu={tplForm.formState.errors.emailSubject?.ru?.message ? t(tplForm.formState.errors.emailSubject.ru.message) : undefined}
                          disabled={!isAdmin || updateTemplateMutation.isPending}
                          required
                        />

                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          <FieldWrapper
                            htmlFor="tpl-email-body-hy"
                            label={t('comm.outbox.emailBodyHy')}
                            error={tplForm.formState.errors.emailBody?.hy?.message ? t(tplForm.formState.errors.emailBody.hy.message) : undefined}
                            required
                          >
                            <Textarea
                              id="tpl-email-body-hy"
                              lang="hy"
                              rows={4}
                              disabled={!isAdmin || updateTemplateMutation.isPending}
                              {...tplForm.register('emailBody.hy')}
                            />
                          </FieldWrapper>
                          <FieldWrapper
                            htmlFor="tpl-email-body-ru"
                            label={t('comm.outbox.emailBodyRu')}
                            error={tplForm.formState.errors.emailBody?.ru?.message ? t(tplForm.formState.errors.emailBody.ru.message) : undefined}
                            required
                          >
                            <Textarea
                              id="tpl-email-body-ru"
                              lang="ru"
                              rows={4}
                              disabled={!isAdmin || updateTemplateMutation.isPending}
                              {...tplForm.register('emailBody.ru')}
                            />
                          </FieldWrapper>
                        </div>

                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          <FieldWrapper
                            htmlFor="tpl-sms-body-hy"
                            label={t('comm.outbox.smsBodyHy')}
                            error={tplForm.formState.errors.smsBody?.hy?.message ? t(tplForm.formState.errors.smsBody.hy.message) : undefined}
                            required
                          >
                            <Textarea
                              id="tpl-sms-body-hy"
                              lang="hy"
                              rows={3}
                              disabled={!isAdmin || updateTemplateMutation.isPending}
                              {...tplForm.register('smsBody.hy')}
                            />
                          </FieldWrapper>
                          <FieldWrapper
                            htmlFor="tpl-sms-body-ru"
                            label={t('comm.outbox.smsBodyRu')}
                            error={tplForm.formState.errors.smsBody?.ru?.message ? t(tplForm.formState.errors.smsBody.ru.message) : undefined}
                            required
                          >
                            <Textarea
                              id="tpl-sms-body-ru"
                              lang="ru"
                              rows={3}
                              disabled={!isAdmin || updateTemplateMutation.isPending}
                              {...tplForm.register('smsBody.ru')}
                            />
                          </FieldWrapper>
                        </div>

                        {/* Live Preview */}
                        {liveEmailPreview && liveSmsPreview && (
                          <div className="space-y-3 rounded-card border border-border-subtle bg-surface-muted/50 p-4">
                            <p className="text-overline uppercase text-ink-muted">
                              {t('comm.outbox.livePreview')} ({lang.toUpperCase()})
                            </p>
                            <div className="space-y-1 rounded-control border border-border-subtle bg-surface p-3 text-caption">
                              <p className="font-semibold text-ink">
                                {t('comm.account.channelEmail')}: {liveEmailPreview.subject}
                              </p>
                              <p className="whitespace-pre-wrap break-words text-ink-muted">
                                {liveEmailPreview.body}
                              </p>
                            </div>
                            <div className="space-y-1 rounded-control border border-border-subtle bg-surface p-3 text-caption">
                              <p className="font-semibold text-ink">{t('comm.account.channelSms')}:</p>
                              <p className="whitespace-pre-wrap break-words text-ink-muted">
                                {liveSmsPreview.body}
                              </p>
                            </div>
                          </div>
                        )}

                        {isAdmin && (
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <PresenceFade show={tplForm.formState.isDirty} itemKey="template-dirty">
                              <p role="status" className="text-caption font-medium text-lumex-warning-text">
                                {t('admin.cms.unsaved')}
                              </p>
                            </PresenceFade>
                            <Button
                              type="submit"
                              data-testid="save-template-btn"
                              loading={updateTemplateMutation.isPending}
                            >
                              <Save className="size-4" aria-hidden="true" />
                              <span>{t('comm.outbox.saveTemplate')}</span>
                            </Button>
                          </div>
                        )}
                      </form>
                    </CardContent>
                  </Card>
                )}
              </div>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Preview Dialog */}
      <Dialog
        open={Boolean(previewItem)}
        onOpenChange={(open) => {
          if (!open) setPreviewItem(null);
        }}
      >
        <DialogContent width="xl" className="lumex-admin-surface">
          <DialogHeader>
            <DialogTitle>{t('comm.outbox.previewTitle')}</DialogTitle>
            <DialogDescription className="font-mono text-caption">
              {previewItem?.id}
            </DialogDescription>
          </DialogHeader>
          {previewItem && (
            <DialogBody className="pt-0">
              <div className="grid grid-cols-1 gap-3 rounded-control border border-border-subtle bg-surface-muted/50 p-3 text-caption sm:grid-cols-2">
                <div>
                  <span className="text-ink-muted">
                    {t('comm.outbox.recipientLabel')}:
                  </span>
                  <p className="break-all font-semibold text-ink">
                    {previewItem.recipient}
                  </p>
                </div>
                <div>
                  <span className="text-ink-muted">
                    {t('comm.outbox.colTemplate')}:
                  </span>
                  <p className="font-semibold text-ink">
                    {t(`comm.outbox.templates.${previewItem.templateKey}`)}
                  </p>
                </div>
              </div>
              {previewItem.subject && (
                <div>
                  <p className="text-caption font-semibold text-ink-muted">
                    {t('comm.outbox.subjectLabel')}
                  </p>
                  <p className="font-semibold text-ink">{previewItem.subject}</p>
                </div>
              )}
              <div>
                <p className="text-caption font-semibold text-ink-muted">
                  {t('comm.outbox.bodyLabel')}
                </p>
                <div className="mt-1 rounded-control border border-border-subtle bg-surface-muted/40 p-3 whitespace-pre-wrap break-words text-small text-ink">
                  {previewItem.body}
                </div>
              </div>
            </DialogBody>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
