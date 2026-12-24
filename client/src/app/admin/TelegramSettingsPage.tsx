import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  Bot,
  Copy,
  FileText,
  History,
  Link2,
  Link2Off,
  RefreshCw,
  Send,
  ShieldCheck,
  Unplug,
} from 'lucide-react';
import { toast } from 'sonner';
import { AdminPage } from '../../components/admin/AdminPage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { StatusPill, type StatusPillTone } from '../../components/admin/StatusPill';
import { EmptyState } from '../../components/common/EmptyState';
import { ErrorState } from '../../components/common/ErrorState';
import { Pagination } from '../../components/common/Pagination';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select';
import { Switch } from '../../components/ui/switch';
import { Textarea } from '../../components/ui/textarea';
import { useAdminResendOutboxMessage } from '../../hooks/useCommunication';
import {
  useAdminDisconnectTelegramCredentials,
  useAdminIssueTelegramCode,
  useAdminReconnectTelegramWebhook,
  useAdminRevokeTelegramBinding,
  useAdminSaveTelegramCredentials,
  useAdminSendTelegramTest,
  useAdminTelegramBindings,
  useAdminTelegramDeliveries,
  useAdminTelegramSettings,
  useAdminTelegramTemplates,
  useAdminUpdateTelegramSettings,
  useAdminUpdateTelegramTemplate,
  useAdminVerifyTelegramCredentials,
  useMyTelegramBinding,
  useRevokeMyTelegramBinding,
  useUpdateMyTelegramBinding,
} from '../../hooks/admin/useAdminTelegram';
import { can } from '../../lib/permissions';
import { formatDateTime } from '../../lib/utils';
import { ApiError, type Locale } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import type {
  TelegramCategoryKey,
  TelegramIntegrationState,
  TelegramLocale,
  TelegramValidationStatus,
  TelegramWebhookStatus,
} from '../../services/http/telegram';

/**
 * Admin Settings > Integrations > Telegram (Telegram Business Notification
 * Center §5).
 *
 * Every fact on this screen comes from the server: integration status, the
 * linked staff accounts, the hy/ru copy and the delivery ledger. Nothing is
 * simulated — the test button sends a REAL message through the Bot API, and a
 * failed delivery stays failed here until an authorized operator resends it.
 *
 * The screen degrades honestly per role: a manager without the `settings`
 * capability reads the ledger and manages their OWN chat (link, preferences,
 * test, unlink); only an admin can flip the installation switches, edit copy
 * or unlink another staff member. Bot credentials (token save/verify/reconnect/
 * disconnect) are gated on the admin-only `telegram.credentials` capability —
 * the server validates every token with a real getMe before storing it, and no
 * credential value ever reaches this page.
 */

const CATEGORY_KEYS: TelegramCategoryKey[] = [
  'orders',
  'payments',
  'returns',
  'chat',
  'inventory',
  'operations',
  'summary',
];

function categoryTone(enabled: boolean): 'success' | 'neutral' {
  return enabled ? 'success' : 'neutral';
}

function deliveryTone(status: string): 'success' | 'danger' | 'neutral' {
  if (status === 'sent') return 'success';
  if (status === 'failed') return 'danger';
  return 'neutral';
}

/** Ledger status copy for the telegram slice of the delivery history. */
function deliveryStatusLabel(status: string): string {
  if (status === 'sent') return 'admin.telegram.deliveries.statusSent';
  if (status === 'failed') return 'admin.telegram.deliveries.statusFailed';
  return 'admin.telegram.deliveries.statusQueued';
}

/** The server-computed posture never claims more than it observed (§ states). */
const INTEGRATION_STATE_TONES: Record<TelegramIntegrationState, StatusPillTone> = {
  notConfigured: 'neutral',
  invalidCredentials: 'danger',
  tokenValidated: 'info',
  awaitingPublicHttpsUrl: 'warning',
  webhookRegistrationFailed: 'danger',
  connected: 'success',
  disabled: 'neutral',
};

const VALIDATION_TONES: Record<TelegramValidationStatus, StatusPillTone> = {
  valid: 'success',
  invalid: 'danger',
  unvalidated: 'neutral',
};

const WEBHOOK_TONES: Record<TelegramWebhookStatus, StatusPillTone> = {
  none: 'neutral',
  registered: 'success',
  failed: 'danger',
  awaiting_url: 'warning',
};

function validationStatusLabel(status: TelegramValidationStatus): string {
  if (status === 'valid') return 'admin.telegram.credentials.validation.valid';
  if (status === 'invalid') return 'admin.telegram.credentials.validation.invalid';
  return 'admin.telegram.credentials.validation.unvalidated';
}

function webhookStatusLabel(status: TelegramWebhookStatus): string {
  switch (status) {
    case 'registered':
      return 'admin.telegram.credentials.webhook.statusRegistered';
    case 'failed':
      return 'admin.telegram.credentials.webhook.statusFailed';
    case 'awaiting_url':
      return 'admin.telegram.credentials.webhook.statusAwaitingUrl';
    default:
      return 'admin.telegram.credentials.webhook.statusNone';
  }
}

/**
 * Named credential errors mapped to actionable copy. The server messages are
 * sanitized (no secrets), but the localized keys keep the guidance consistent;
 * unknown codes fall through to the server's own message.
 */
const CREDENTIAL_ERROR_KEYS: Record<string, string> = {
  INVALID_TOKEN: 'admin.telegram.credentials.errors.invalidToken',
  INVALID_TOKEN_FORMAT: 'admin.telegram.credentials.errors.invalidTokenFormat',
  TELEGRAM_UNREACHABLE: 'admin.telegram.credentials.errors.unreachable',
  NO_PUBLIC_URL: 'admin.telegram.credentials.errors.noPublicUrl',
  TELEGRAM_ERROR: 'admin.telegram.credentials.errors.telegramError',
  // BUG-006: the server's raw message follows ITS locale, not the UI's — map
  // the stable code so hy/ru operators get copy in their own language.
  FORBIDDEN: 'admin.telegram.credentials.errors.forbidden',
  UNAUTHENTICATED: 'admin.telegram.credentials.errors.unauthenticated',
};

/**
 * Phase 05 §8 — the Telegram integration itself. Rendered both as the
 * `integrations` tab of the settings workspace and as the standalone
 * `/admin/settings/telegram` route, which deliberately stays reachable for
 * managers who may link their own chat without settings access.
 */
export function TelegramPanel() {
  const { t } = useTranslation();
  const role = useAuthStore((s) => s.role);
  const lang = useUiStore((s) => s.lang) as Locale;
  const isAdmin = role === 'admin';

  const [deliveriesPage, setDeliveriesPage] = useState(1);
  const [selectedTemplateKey, setSelectedTemplateKey] = useState<string | null>(null);
  const [templateDraft, setTemplateDraft] = useState<{
    title: { hy: string; ru: string };
    body: { hy: string; ru: string };
    version: number;
  } | null>(null);
  const [issuedCode, setIssuedCode] = useState<{ code: string; expiresAt: string; botUsername: string } | null>(null);
  const [revokeConfirmId, setRevokeConfirmId] = useState<string | null>(null);
  const [tokenDraft, setTokenDraft] = useState('');
  const [disconnectOpen, setDisconnectOpen] = useState(false);

  const settingsQuery = useAdminTelegramSettings();
  const updateSettings = useAdminUpdateTelegramSettings();
  const templatesQuery = useAdminTelegramTemplates();
  const updateTemplate = useAdminUpdateTelegramTemplate();
  const bindingsQuery = useAdminTelegramBindings();
  const revokeBinding = useAdminRevokeTelegramBinding();
  const issueCode = useAdminIssueTelegramCode();
  const myBindingQuery = useMyTelegramBinding();
  const updateMyBinding = useUpdateMyTelegramBinding();
  const revokeMyBinding = useRevokeMyTelegramBinding();
  const sendTest = useAdminSendTelegramTest();
  const saveCredentials = useAdminSaveTelegramCredentials();
  const verifyCredentials = useAdminVerifyTelegramCredentials();
  const reconnectWebhook = useAdminReconnectTelegramWebhook();
  const disconnectCredentials = useAdminDisconnectTelegramCredentials();
  const deliveriesQuery = useAdminTelegramDeliveries({ page: deliveriesPage, pageSize: 20 });
  const resend = useAdminResendOutboxMessage();

  const settings = settingsQuery.data;
  const templates = templatesQuery.data ?? [];
  const bindings = bindingsQuery.data?.items ?? [];
  const deliveries = deliveriesQuery.data?.items ?? [];
  const myBinding = myBindingQuery.data;
  const activeTemplate = templates.find((tpl) => tpl.key === selectedTemplateKey) ?? null;

  // The draft follows the selected template; a stale draft from another row
  // would silently save the wrong copy over the wrong version.
  useEffect(() => {
    if (activeTemplate) {
      setTemplateDraft({
        title: { ...activeTemplate.title },
        body: { ...activeTemplate.body },
        version: activeTemplate.version,
      });
    } else {
      setTemplateDraft(null);
    }
  }, [activeTemplate]);

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t('admin.telegram.copied'));
    } catch {
      toast.error(t('admin.telegram.copyFailed'));
    }
  };

  const credentialErrorToast = (error: unknown) => {
    const key = error instanceof ApiError ? CREDENTIAL_ERROR_KEYS[error.code] : undefined;
    toast.error(key ? t(key) : (error as Error).message);
  };

  const handleSaveCredentials = () => {
    const token = tokenDraft.trim();
    if (token === '') return;

    saveCredentials.mutate(token, {
      onSuccess: () => {
        setTokenDraft('');
        toast.success(t('admin.telegram.credentials.saved'));
      },
      onError: credentialErrorToast,
    });
  };

  const handleVerifyCredentials = () => {
    verifyCredentials.mutate(undefined, {
      onSuccess: () => toast.success(t('admin.telegram.credentials.verified')),
      // A failed verification is RECORDED server-side — refetch so the screen
      // shows the honest "invalid credentials" posture, never a stale success.
      onError: (error: unknown) => {
        credentialErrorToast(error);
        void settingsQuery.refetch();
      },
    });
  };

  const handleReconnectWebhook = () => {
    reconnectWebhook.mutate(undefined, {
      onSuccess: () => toast.success(t('admin.telegram.credentials.reconnected')),
      onError: (error: unknown) => {
        credentialErrorToast(error);
        void settingsQuery.refetch();
      },
    });
  };

  const handleDisconnect = () => {
    disconnectCredentials.mutate(undefined, {
      onSuccess: () => {
        setDisconnectOpen(false);
        setTokenDraft('');
        toast.success(t('admin.telegram.credentials.disconnected'));
      },
      onError: credentialErrorToast,
    });
  };

  const handleResend = (id: string) => {
    resend.mutate(id, {
      onSuccess: () => {
        toast.success(t('admin.telegram.deliveries.resentToast'));
        void deliveriesQuery.refetch();
      },
      onError: (error: Error) => toast.error(error.message),
    });
  };

  const saveTemplate = () => {
    if (!activeTemplate || !templateDraft) return;

    updateTemplate.mutate(
      {
        key: activeTemplate.key,
        payload: {
          title: templateDraft.title,
          body: templateDraft.body,
          expectedVersion: templateDraft.version,
        },
      },
      {
        onSuccess: () => {
          toast.success(t('admin.telegram.templateSaved'));
          setTemplateDraft(null);
        },
        onError: (error: Error & { errorCode?: string }) => {
          if (error.errorCode === 'VERSION_CONFLICT') {
            toast.error(t('admin.telegram.versionConflict'));
          } else {
            toast.error(error.message);
          }
        },
      },
    );
  };

  return (
    // The workspace tab names this area; the standalone route adds the heading.
    // A failed load already offers its own retry through ErrorState below.
    <section aria-label={t('admin.telegram.title')} className="min-w-0 space-y-4">
      {settingsQuery.isError ? (
        <ErrorState
          title={t('admin.telegram.loadFailed')}
          description={(settingsQuery.error as Error)?.message}
          onRetry={() => settingsQuery.refetch()}
        />
      ) : (
        <div className="space-y-6">
          {/* ------------------------------------------------ INSTALLATION */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="size-5" />
                {t('admin.telegram.status.title')}
              </CardTitle>
              <CardDescription>{t('admin.telegram.status.description')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {settingsQuery.isPending ? (
                <p className="text-small text-ink-muted">{t('common.loading')}</p>
              ) : settings ? (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill
                      tone={settings.live ? 'success' : 'neutral'}
                      dot
                    >
                      {settings.live ? t('admin.telegram.status.live') : t('admin.telegram.status.inactive')}
                    </StatusPill>
                    {!settings.credentialsPresent && (
                      <Badge variant="outline" className="border-status-warning/40 text-lumex-warning-text">
                        {t('admin.telegram.status.noCredentials')}
                      </Badge>
                    )}
                    {settings.botUsername !== '' && (
                      <span className="text-small text-ink-muted">
                        @{settings.botUsername}
                      </span>
                    )}
                  </div>

                  {!settings.credentialsPresent && (
                    <p className="rounded-control border border-status-warning/30 bg-status-warning-soft px-3 py-2 text-small text-lumex-warning-text">
                      {t('admin.telegram.status.noCredentialsHint')}
                    </p>
                  )}

                  {isAdmin && (
                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="flex items-center justify-between gap-3 rounded-control border border-border-subtle px-3 py-2">
                        <Label htmlFor="tg-enabled" className="text-small font-semibold">
                          {t('admin.telegram.status.enabled')}
                        </Label>
                        <Switch
                          id="tg-enabled"
                          checked={settings.enabled}
                          onCheckedChange={(val) =>
                            updateSettings.mutate(
                              { enabled: Boolean(val) },
                              {
                                onSuccess: () => toast.success(t('admin.telegram.settingsSaved')),
                                onError: (error: Error) => toast.error(error.message),
                              },
                            )
                          }
                        />
                      </div>
                      <div className="flex items-center justify-between gap-3 rounded-control border border-border-subtle px-3 py-2">
                        <Label htmlFor="tg-summary" className="text-small font-semibold">
                          {t('admin.telegram.summary.enabled')}
                        </Label>
                        <Switch
                          id="tg-summary"
                          checked={settings.summaryEnabled}
                          onCheckedChange={(val) =>
                            updateSettings.mutate(
                              { summary_enabled: Boolean(val) },
                              {
                                onSuccess: () => toast.success(t('admin.telegram.settingsSaved')),
                                onError: (error: Error) => toast.error(error.message),
                              },
                            )
                          }
                        />
                      </div>
                    </div>
                  )}

                  {isAdmin && (
                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="tg-summary-time" className="text-small font-semibold">
                          {t('admin.telegram.summary.time')}
                        </Label>
                        <Input
                          id="tg-summary-time"
                          type="time"
                          defaultValue={settings.summaryTime}
                          className="max-w-40 font-sans tabular-nums"
                          onBlur={(event) => {
                            const value = event.target.value;
                            if (value && value !== settings.summaryTime) {
                              updateSettings.mutate(
                                { summary_time: value },
                                {
                                  onSuccess: () => toast.success(t('admin.telegram.settingsSaved')),
                                  onError: (error: Error) => toast.error(error.message),
                                },
                              );
                            }
                          }}
                        />
                        <p className="text-caption text-ink-muted">
                          {t('admin.telegram.summary.timeHint', {
                            timezone: t('admin.telegram.summary.timezone'),
                          })}
                        </p>
                      </div>
                    </div>
                  )}

                  {isAdmin && (
                    <div className="space-y-2">
                      <p className="text-small font-semibold">{t('admin.telegram.categories.title')}</p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {(settings.categoryCatalog.length > 0 ? settings.categoryCatalog : CATEGORY_KEYS).map(
                          (category) => {
                            const enabled = settings.categories[category] ?? true;
                            return (
                              <button
                                key={category}
                                type="button"
                                onClick={() =>
                                  updateSettings.mutate(
                                    { categories: { ...settings.categories, [category]: !enabled } },
                                    {
                                      onSuccess: () => toast.success(t('admin.telegram.settingsSaved')),
                                      onError: (error: Error) => toast.error(error.message),
                                    },
                                  )
                                }
                                className="flex items-center justify-between gap-2 rounded-control border border-border-subtle px-3 py-2 text-left text-small hover:bg-surface-muted"
                              >
                                <span>{t(`admin.telegram.categories.${category}`)}</span>
                                <StatusPill tone={categoryTone(enabled)}>
                                  {enabled ? t('admin.telegram.on') : t('admin.telegram.off')}
                                </StatusPill>
                              </button>
                            );
                          },
                        )}
                      </div>
                    </div>
                  )}
                </>
              ) : null}
            </CardContent>
          </Card>

          {/* ---------------------------------------------- BOT CREDENTIALS */}
          {can(role, 'telegram.credentials') && settings && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Bot className="size-5" />
                  {t('admin.telegram.credentials.title')}
                </CardTitle>
                <CardDescription>{t('admin.telegram.credentials.description')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill tone={INTEGRATION_STATE_TONES[settings.state]} dot>
                    {t(`admin.telegram.credentials.states.${settings.state}`)}
                  </StatusPill>
                  {settings.botUsername !== '' && (
                    <span className="text-small text-ink-muted">@{settings.botUsername}</span>
                  )}
                  {settings.botName !== null && (
                    <span className="text-caption text-ink-muted">{settings.botName}</span>
                  )}
                  {settings.botId !== null && (
                    <span className="text-caption text-ink-muted tabular-nums">
                      {t('admin.telegram.credentials.botId', { id: settings.botId })}
                    </span>
                  )}
                  {settings.credentialsPresent && (
                    <span className="text-caption text-ink-muted">
                      {t(`admin.telegram.credentials.sources.${settings.credentialsSource}`)}
                    </span>
                  )}
                </div>

                {settings.state === 'awaitingPublicHttpsUrl' && (
                  <p className="rounded-control border border-status-warning/30 bg-status-warning-soft px-3 py-2 text-small text-lumex-warning-text">
                    {t('admin.telegram.credentials.webhook.awaitingHint')}
                  </p>
                )}

                <div className="space-y-2">
                  <Label htmlFor="tg-bot-token" className="text-small font-semibold">
                    {t('admin.telegram.credentials.tokenLabel')}
                  </Label>
                  <div className="flex flex-wrap gap-2">
                    <Input
                      id="tg-bot-token"
                      type="password"
                      autoComplete="off"
                      spellCheck={false}
                      value={tokenDraft}
                      onChange={(event) => setTokenDraft(event.target.value)}
                      placeholder={t('admin.telegram.credentials.tokenPlaceholder')}
                      className="max-w-sm font-mono"
                      disabled={saveCredentials.isPending}
                    />
                    <Button
                      onClick={handleSaveCredentials}
                      disabled={tokenDraft.trim() === '' || saveCredentials.isPending}
                      loading={saveCredentials.isPending}
                    >
                      {settings.credentialsPresent
                        ? t('admin.telegram.credentials.replace')
                        : t('admin.telegram.credentials.save')}
                    </Button>
                  </div>
                  <p className="text-caption text-ink-muted">
                    {t('admin.telegram.credentials.tokenHint')}
                  </p>
                  {settings.credentialsPresent && (
                    <p className="text-caption text-ink-muted">
                      {t('admin.telegram.credentials.replaceHint')}
                    </p>
                  )}
                </div>

                {settings.credentialsPresent && (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleVerifyCredentials}
                        disabled={verifyCredentials.isPending}
                        loading={verifyCredentials.isPending}
                      >
                        <ShieldCheck className="size-4" />
                        {t('admin.telegram.credentials.verify')}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleReconnectWebhook}
                        disabled={reconnectWebhook.isPending}
                        loading={reconnectWebhook.isPending}
                      >
                        <RefreshCw className="size-4" />
                        {t('admin.telegram.credentials.reconnect')}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setDisconnectOpen(true)}
                        disabled={disconnectCredentials.isPending}
                      >
                        <Unplug className="size-4" />
                        {t('admin.telegram.credentials.disconnect')}
                      </Button>
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="space-y-2 rounded-control border border-border-subtle px-3 py-2">
                        <p className="text-small font-semibold">
                          {t('admin.telegram.credentials.validation.title')}
                        </p>
                        <StatusPill tone={VALIDATION_TONES[settings.validationStatus]}>
                          {t(validationStatusLabel(settings.validationStatus))}
                        </StatusPill>
                        {settings.validatedAt !== null && (
                          <p className="text-caption text-ink-muted">
                            {t('admin.telegram.credentials.validation.validatedAt', {
                              time: formatDateTime(settings.validatedAt, lang),
                            })}
                          </p>
                        )}
                        {settings.lastValidationError !== null && (
                          <p className="text-caption text-lumex-error-text">
                            {settings.lastValidationError}
                          </p>
                        )}
                      </div>
                      <div className="space-y-2 rounded-control border border-border-subtle px-3 py-2">
                        <p className="text-small font-semibold">
                          {t('admin.telegram.credentials.webhook.title')}
                        </p>
                        <StatusPill tone={WEBHOOK_TONES[settings.webhookStatus]}>
                          {t(webhookStatusLabel(settings.webhookStatus))}
                        </StatusPill>
                        {settings.webhookUrl !== null && (
                          <p className="break-all font-mono text-caption text-ink-muted">
                            {settings.webhookUrl}
                          </p>
                        )}
                        {settings.webhookVerifiedAt !== null && (
                          <p className="text-caption text-ink-muted">
                            {t('admin.telegram.credentials.webhook.verifiedAt', {
                              time: formatDateTime(settings.webhookVerifiedAt, lang),
                            })}
                          </p>
                        )}
                        {settings.webhookLastError !== null && (
                          <p className="text-caption text-lumex-error-text">
                            {settings.webhookLastError}
                          </p>
                        )}
                      </div>
                    </div>

                    <p className="text-caption text-ink-muted">
                      {t('admin.telegram.credentials.relinkNotice')}
                    </p>
                  </>
                )}

                <ConfirmDialog
                  open={disconnectOpen}
                  onOpenChange={setDisconnectOpen}
                  title={t('admin.telegram.credentials.disconnectTitle')}
                  description={t('admin.telegram.credentials.disconnectDescription')}
                  variant="destructive"
                  loading={disconnectCredentials.isPending}
                  confirmLabel={t('admin.telegram.credentials.disconnect')}
                  onConfirm={handleDisconnect}
                />
              </CardContent>
            </Card>
          )}

          {/* ---------------------------------------------------- MY CHAT */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Link2 className="size-5" />
                {t('admin.telegram.myChat.title')}
              </CardTitle>
              <CardDescription>{t('admin.telegram.myChat.description')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {myBindingQuery.isPending ? (
                <p className="text-small text-ink-muted">{t('common.loading')}</p>
              ) : !myBinding || myBinding.status !== 'active' ? (
                <div className="space-y-3">
                  <p className="text-small text-ink">
                    {t('admin.telegram.myChat.notLinked')}
                  </p>
                  {issuedCode ? (
                    <div className="space-y-2 rounded-control border border-border-subtle bg-surface-muted p-3">
                      <p className="text-caption text-ink-muted">
                        {t('admin.telegram.myChat.codeHint', {
                          minutes: '',
                        })}
                      </p>
                      <div className="flex items-center gap-2">
                        <code className="rounded-control border border-border-subtle bg-surface px-3 py-1.5 font-mono text-caption font-semibold tracking-widest">
                          {issuedCode.code}
                        </code>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => copy(issuedCode.code)}
                        >
                          <Copy className="size-4" />
                          {t('admin.telegram.copy')}
                        </Button>
                      </div>
                      <p className="text-caption text-ink-muted">
                        {t('admin.telegram.myChat.codeInstructions', {
                          bot: issuedCode.botUsername !== '' ? `@${issuedCode.botUsername}` : t('admin.telegram.myChat.botFallback'),
                          expires: formatDateTime(issuedCode.expiresAt, lang),
                        })}
                      </p>
                    </div>
                  ) : null}
                  <Button
                    onClick={() =>
                      issueCode.mutate(undefined, {
                        onSuccess: (issued) => setIssuedCode(issued),
                        onError: (error: Error) => toast.error(error.message),
                      })
                    }
                    disabled={issueCode.isPending}
                  >
                    {issuedCode ? t('admin.telegram.myChat.reissue') : t('admin.telegram.myChat.issueCode')}
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill tone="success" dot>
                      {t('admin.telegram.myChat.linked')}
                    </StatusPill>
                    {myBinding.username !== null && (
                      <span className="text-small text-ink-muted">@{myBinding.username}</span>
                    )}
                    <span className="text-caption text-ink-muted">
                      {t('admin.telegram.myChat.linkedAt', {
                        date: formatDateTime(myBinding.linkedAt ?? '', lang),
                      })}
                    </span>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label className="text-small font-semibold">
                        {t('admin.telegram.myChat.locale')}
                      </Label>
                      <Select
                        value={myBinding.locale}
                        onValueChange={(value) =>
                          updateMyBinding.mutate(
                            { locale: value as TelegramLocale },
                            {
                              onSuccess: () => toast.success(t('admin.telegram.preferencesSaved')),
                              onError: (error: Error) => toast.error(error.message),
                            },
                          )
                        }
                      >
                        <SelectTrigger className="w-full sm:w-44">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="hy">{t('admin.telegram.locale.hy')}</SelectItem>
                          <SelectItem value="ru">{t('admin.telegram.locale.ru')}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-center justify-between gap-3 rounded-control border border-border-subtle px-3 py-2">
                      <Label className="text-small font-semibold">
                        {t('admin.telegram.summary.enabled')}
                      </Label>
                      <Switch
                        checked={myBinding.summaryEnabled}
                        onCheckedChange={(val) =>
                          updateMyBinding.mutate(
                            { summary_enabled: Boolean(val) },
                            {
                              onSuccess: () => toast.success(t('admin.telegram.preferencesSaved')),
                              onError: (error: Error) => toast.error(error.message),
                            },
                          )
                        }
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <p className="text-small font-semibold">
                      {t('admin.telegram.myChat.categories')}
                    </p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {CATEGORY_KEYS.map((category) => {
                        const enabled = myBinding.categories[category] ?? true;
                        return (
                          <button
                            key={category}
                            type="button"
                            onClick={() =>
                              updateMyBinding.mutate(
                                { categories: { ...myBinding.categories, [category]: !enabled } },
                                {
                                  onSuccess: () => toast.success(t('admin.telegram.preferencesSaved')),
                                  onError: (error: Error) => toast.error(error.message),
                                },
                              )
                            }
                            className="flex items-center justify-between gap-2 rounded-control border border-border-subtle px-3 py-2 text-left text-small hover:bg-surface-muted"
                          >
                            <span>{t(`admin.telegram.categories.${category}`)}</span>
                            <StatusPill tone={categoryTone(enabled)}>
                              {enabled ? t('admin.telegram.on') : t('admin.telegram.off')}
                            </StatusPill>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      onClick={() =>
                        sendTest.mutate(undefined, {
                          onSuccess: () => toast.success(t('admin.telegram.myChat.testSent')),
                          onError: (error: Error) => toast.error(error.message),
                        })
                      }
                      disabled={sendTest.isPending}
                    >
                      <Send className="size-4" />
                      {t('admin.telegram.myChat.test')}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() =>
                        revokeMyBinding.mutate(undefined, {
                          onSuccess: () => {
                            setIssuedCode(null);
                            toast.success(t('admin.telegram.myChat.unlinked'));
                          },
                          onError: (error: Error) => toast.error(error.message),
                        })
                      }
                      disabled={revokeMyBinding.isPending}
                    >
                      <Unplug className="size-4" />
                      {t('admin.telegram.myChat.unlink')}
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* ------------------------------------------- STAFF ACCOUNTS */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Link2Off className="size-5" />
                {t('admin.telegram.staff.title')}
              </CardTitle>
              <CardDescription>{t('admin.telegram.staff.description')}</CardDescription>
            </CardHeader>
            <CardContent>
              {bindingsQuery.isError ? (
                <ErrorState
                  title={t('admin.telegram.loadFailed')}
                  description={(bindingsQuery.error as Error)?.message}
                  onRetry={() => bindingsQuery.refetch()}
                />
              ) : bindings.length === 0 ? (
                <EmptyState
                  title={t('admin.telegram.staff.empty')}
                  description={t('admin.telegram.staff.emptyHint')}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-small">
                    <thead>
                      <tr className="border-b border-border-subtle text-caption text-ink-muted">
                        <th className="py-2 pr-3 font-semibold">{t('admin.telegram.staff.account')}</th>
                        <th className="py-2 pr-3 font-semibold">{t('admin.telegram.staff.chat')}</th>
                        <th className="py-2 pr-3 font-semibold">{t('admin.telegram.staff.status')}</th>
                        <th className="py-2 pr-3 font-semibold">{t('admin.telegram.staff.linked')}</th>
                        <th className="py-2 pr-3 font-semibold">{t('admin.telegram.staff.lastInbound')}</th>
                        {isAdmin && <th className="py-2 font-semibold">{t('admin.telegram.staff.actions')}</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {bindings.map((binding) => (
                        <tr key={binding.id} className="border-b border-border-subtle/60 last:border-0">
                          <td className="py-2 pr-3">
                            <span className="block font-semibold">{binding.userName ?? '—'}</span>
                            <span className="block text-caption text-ink-muted">{binding.userEmail ?? ''}</span>
                          </td>
                          <td className="py-2 pr-3 text-ink-muted">
                            {binding.username !== null ? `@${binding.username}` : `··${binding.chatIdHint}`}
                          </td>
                          <td className="py-2 pr-3">
                            <StatusPill
                              tone={binding.status === 'active' ? 'success' : 'neutral'}
                              dot={binding.status === 'active'}
                            >
                              {binding.status === 'active'
                                ? t('admin.telegram.staff.active')
                                : t('admin.telegram.staff.revoked')}
                            </StatusPill>
                          </td>
                          <td className="py-2 pr-3 text-caption text-ink-muted">
                            {binding.linkedAt ? formatDateTime(binding.linkedAt, lang) : '—'}
                          </td>
                          <td className="py-2 pr-3 text-caption text-ink-muted">
                            {binding.lastInboundAt ? formatDateTime(binding.lastInboundAt, lang) : '—'}
                          </td>
                          {isAdmin && (
                            <td className="py-2">
                              {binding.status === 'active' &&
                                (revokeConfirmId === binding.id ? (
                                  <span className="flex items-center gap-1">
                                    <Button
                                      variant="destructive"
                                      size="sm"
                                      onClick={() =>
                                        revokeBinding.mutate(binding.id, {
                                          onSuccess: () => {
                                            setRevokeConfirmId(null);
                                            toast.success(t('admin.telegram.staff.revokedToast'));
                                          },
                                          onError: (error: Error) => toast.error(error.message),
                                        })
                                      }
                                      disabled={revokeBinding.isPending}
                                    >
                                      {t('admin.telegram.staff.confirmRevoke')}
                                    </Button>
                                    <Button variant="ghost" size="sm" onClick={() => setRevokeConfirmId(null)}>
                                      {t('admin.telegram.cancel')}
                                    </Button>
                                  </span>
                                ) : (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setRevokeConfirmId(binding.id)}
                                  >
                                    <Unplug className="size-4" />
                                    {t('admin.telegram.staff.revoke')}
                                  </Button>
                                ))}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* ---------------------------------------------------- TEMPLATES */}
          {isAdmin && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FileText className="size-5" />
                  {t('admin.telegram.templates.title')}
                </CardTitle>
                <CardDescription>{t('admin.telegram.templates.description')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {templatesQuery.isError ? (
                  <ErrorState
                    title={t('admin.telegram.loadFailed')}
                    description={(templatesQuery.error as Error)?.message}
                    onRetry={() => templatesQuery.refetch()}
                  />
                ) : templatesQuery.isPending ? (
                  <p className="text-small text-ink-muted">{t('common.loading')}</p>
                ) : templates.length === 0 ? (
                  <EmptyState
                    title={t('admin.telegram.templates.empty')}
                    description={t('admin.telegram.templates.emptyHint')}
                  />
                ) : (
                  <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                    <div className="space-y-3">
                      <Label className="text-small font-semibold">
                        {t('admin.telegram.templates.select')}
                      </Label>
                      <Select
                        value={selectedTemplateKey ?? undefined}
                        onValueChange={setSelectedTemplateKey}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue
                            placeholder={t('admin.telegram.templates.selectPlaceholder')}
                          />
                        </SelectTrigger>
                        <SelectContent>
                          {templates.map((tpl) => (
                            <SelectItem key={tpl.key} value={tpl.key}>
                              {tpl.key}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {activeTemplate && (
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="outline">
                            {t('admin.telegram.templates.versionValue', {
                              version: activeTemplate.version,
                            })}
                          </Badge>
                          {activeTemplate.isDefault && (
                            <Badge variant="outline">
                              {t('admin.telegram.templates.defaultBadge')}
                            </Badge>
                          )}
                          <span className="text-caption text-ink-muted">
                            {activeTemplate.updatedBy !== null
                              ? t('admin.telegram.templates.updatedBy', {
                                  by: activeTemplate.updatedBy,
                                })
                              : t('admin.telegram.templates.updatedByUnknown')}
                          </span>
                        </div>
                      )}
                    </div>
                    {activeTemplate && templateDraft && (
                      <div className="space-y-3">
                        <div className="grid gap-3 md:grid-cols-2">
                          <div className="space-y-2">
                            <Label htmlFor="tg-tpl-title-hy" className="text-small font-semibold">
                              {t('admin.telegram.templates.titleHy')}
                            </Label>
                            <Input
                              id="tg-tpl-title-hy"
                              value={templateDraft.title.hy}
                              onChange={(event) =>
                                setTemplateDraft((draft) =>
                                  draft
                                    ? {
                                        ...draft,
                                        title: { ...draft.title, hy: event.target.value },
                                      }
                                    : draft,
                                )
                              }
                            />
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="tg-tpl-title-ru" className="text-small font-semibold">
                              {t('admin.telegram.templates.titleRu')}
                            </Label>
                            <Input
                              id="tg-tpl-title-ru"
                              value={templateDraft.title.ru}
                              onChange={(event) =>
                                setTemplateDraft((draft) =>
                                  draft
                                    ? {
                                        ...draft,
                                        title: { ...draft.title, ru: event.target.value },
                                      }
                                    : draft,
                                )
                              }
                            />
                          </div>
                        </div>
                        <div className="grid gap-3 md:grid-cols-2">
                          <div className="space-y-2">
                            <Label htmlFor="tg-tpl-body-hy" className="text-small font-semibold">
                              {t('admin.telegram.templates.bodyHy')}
                            </Label>
                            <Textarea
                              id="tg-tpl-body-hy"
                              rows={5}
                              value={templateDraft.body.hy}
                              onChange={(event) =>
                                setTemplateDraft((draft) =>
                                  draft
                                    ? {
                                        ...draft,
                                        body: { ...draft.body, hy: event.target.value },
                                      }
                                    : draft,
                                )
                              }
                            />
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="tg-tpl-body-ru" className="text-small font-semibold">
                              {t('admin.telegram.templates.bodyRu')}
                            </Label>
                            <Textarea
                              id="tg-tpl-body-ru"
                              rows={5}
                              value={templateDraft.body.ru}
                              onChange={(event) =>
                                setTemplateDraft((draft) =>
                                  draft
                                    ? {
                                        ...draft,
                                        body: { ...draft.body, ru: event.target.value },
                                      }
                                    : draft,
                                )
                              }
                            />
                          </div>
                        </div>
                        {activeTemplate.variables.length > 0 && (
                          <div className="space-y-2">
                            <p className="text-caption text-ink-muted">
                              {t('admin.telegram.templates.variablesHint')}
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {activeTemplate.variables.map((variable) => (
                                <Badge
                                  key={variable}
                                  variant="outline"
                                  className="font-mono text-caption"
                                >
                                  {`{{${variable}}}`}
                                </Badge>
                              ))}
                            </div>
                          </div>
                        )}
                        <Button onClick={saveTemplate} disabled={updateTemplate.isPending}>
                          {t('admin.telegram.templates.save')}
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* ------------------------------------------ DELIVERY HISTORY */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <History className="size-5" />
                {t('admin.telegram.deliveries.title')}
              </CardTitle>
              <CardDescription>{t('admin.telegram.deliveries.description')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {deliveriesQuery.isError ? (
                <ErrorState
                  title={t('admin.telegram.loadFailed')}
                  description={(deliveriesQuery.error as Error)?.message}
                  onRetry={() => deliveriesQuery.refetch()}
                />
              ) : deliveriesQuery.isPending ? (
                <p className="text-small text-ink-muted">{t('common.loading')}</p>
              ) : deliveries.length === 0 ? (
                <EmptyState
                  title={t('admin.telegram.deliveries.empty')}
                  description={t('admin.telegram.deliveries.emptyHint')}
                />
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[760px] text-left text-small">
                      <thead>
                        <tr className="border-b border-border-subtle text-caption text-ink-muted">
                          <th className="py-2 pr-3 font-semibold">{t('admin.telegram.deliveries.status')}</th>
                          <th className="py-2 pr-3 font-semibold">{t('admin.telegram.deliveries.template')}</th>
                          <th className="py-2 pr-3 font-semibold">{t('admin.telegram.deliveries.recipient')}</th>
                          <th className="py-2 pr-3 font-semibold">{t('admin.telegram.deliveries.created')}</th>
                          <th className="py-2 pr-3 font-semibold">{t('admin.telegram.deliveries.attempts')}</th>
                          <th className="py-2 pr-3 font-semibold">{t('admin.telegram.deliveries.error')}</th>
                          <th className="py-2 font-semibold">{t('admin.telegram.staff.actions')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {deliveries.map((delivery) => (
                          <tr key={delivery.id} className="border-b border-border-subtle/60 last:border-0">
                            <td className="py-2 pr-3">
                              <StatusPill tone={deliveryTone(delivery.status)} dot={delivery.status === 'sent'}>
                                {t(deliveryStatusLabel(delivery.status))}
                              </StatusPill>
                            </td>
                            <td className="py-2 pr-3">
                              <code className="font-mono text-caption">{delivery.templateKey}</code>
                            </td>
                            <td className="py-2 pr-3 text-caption text-ink-muted">{delivery.recipient}</td>
                            <td className="py-2 pr-3 text-caption text-ink-muted">
                              {formatDateTime(delivery.createdAt, lang)}
                            </td>
                            <td className="py-2 pr-3 text-caption tabular-nums">
                              {delivery.attempts ?? 0}
                            </td>
                            <td className="py-2 pr-3 text-caption">
                              {delivery.error ? (
                                <span
                                  className="flex max-w-64 items-center gap-1 text-status-danger"
                                  title={delivery.error}
                                >
                                  <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                                  <span className="truncate">{delivery.error}</span>
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="py-2">
                              {delivery.status === 'failed' && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleResend(delivery.id)}
                                  disabled={resend.isPending}
                                >
                                  <RefreshCw className="size-4" />
                                  {t('admin.telegram.deliveries.resend')}
                                </Button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {(deliveriesQuery.data?.totalPages ?? 1) > 1 && (
                    <Pagination
                      page={deliveriesPage}
                      totalPages={deliveriesQuery.data?.totalPages ?? 1}
                      onPageChange={setDeliveriesPage}
                    />
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </section>
  );
}

/**
 * Standalone route shell. Only the page chrome: same panel, so there is never
 * a second source of truth for the Telegram installation or per-user binding.
 */
export function TelegramSettingsPage() {
  const { t } = useTranslation();

  return (
    <AdminPage
      title={t('admin.telegram.title')}
      subtitle={t('admin.telegram.subtitle')}
    >
      <TelegramPanel />
    </AdminPage>
  );
}