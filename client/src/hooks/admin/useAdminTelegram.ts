import {
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  disconnectTelegramCredentials,
  getMyTelegramBinding,
  getTelegramBindings,
  getTelegramDeliveries,
  getTelegramSettings,
  getTelegramTemplates,
  issueTelegramCode,
  reconnectTelegramWebhook,
  revokeMyTelegramBinding,
  revokeTelegramBinding,
  saveTelegramCredentials,
  sendTelegramTest,
  updateMyTelegramBinding,
  updateTelegramSettings,
  updateTelegramTemplate,
  verifyTelegramCredentials,
  type TelegramMyPreferencesPayload,
  type TelegramSettingsUpdatePayload,
  type TelegramTemplatePayload,
} from '../../services/http/telegram';

/**
 * React Query hooks for the Telegram integration screen (Telegram Business
 * Notification Center §5).
 *
 * Keys are scoped per surface so one mutation only refreshes what it can
 * actually change: saving installation settings does not refetch the template
 * list, and unlinking a chat refreshes both the staff list and the caller's
 * own binding view.
 */

export const telegramQueryKeys = {
  settings: ['admin', 'telegram', 'settings'] as const,
  templates: ['admin', 'telegram', 'templates'] as const,
  bindings: ['admin', 'telegram', 'bindings'] as const,
  myBinding: ['admin', 'telegram', 'my-binding'] as const,
  deliveries: (params: { page?: number; pageSize?: number }) => ['admin', 'telegram', 'deliveries', params] as const,
};

export function useAdminTelegramSettings() {
  return useQuery({
    queryKey: telegramQueryKeys.settings,
    queryFn: getTelegramSettings,
    staleTime: 30_000,
  });
}

export function useAdminUpdateTelegramSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: TelegramSettingsUpdatePayload) => updateTelegramSettings(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: telegramQueryKeys.settings });
    },
  });
}

/**
 * Credential mutations (§ dynamic admin configuration): every response is the
 * fresh server state, so the settings query is always invalidated — a failed
 * or partial setup must never leave a stale "connected" pill on screen.
 */
export function useAdminSaveTelegramCredentials() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (token: string) => saveTelegramCredentials(token),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: telegramQueryKeys.settings });
    },
  });
}

export function useAdminVerifyTelegramCredentials() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: verifyTelegramCredentials,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: telegramQueryKeys.settings });
    },
  });
}

export function useAdminReconnectTelegramWebhook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: reconnectTelegramWebhook,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: telegramQueryKeys.settings });
    },
  });
}

export function useAdminDisconnectTelegramCredentials() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: disconnectTelegramCredentials,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: telegramQueryKeys.settings });
      // Disconnect revokes every staff binding — the staff lists and the
      // caller's own chat view must reflect that immediately.
      queryClient.invalidateQueries({ queryKey: telegramQueryKeys.bindings });
      queryClient.invalidateQueries({ queryKey: telegramQueryKeys.myBinding });
    },
  });
}

export function useAdminTelegramTemplates() {
  return useQuery({
    queryKey: telegramQueryKeys.templates,
    queryFn: getTelegramTemplates,
    staleTime: 60_000,
  });
}

export function useAdminUpdateTelegramTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ key, payload }: { key: string; payload: TelegramTemplatePayload }) =>
      updateTelegramTemplate(key, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: telegramQueryKeys.templates });
    },
  });
}

export function useAdminTelegramBindings(page = 1) {
  return useQuery({
    queryKey: [...telegramQueryKeys.bindings, page],
    queryFn: () => getTelegramBindings(page),
    staleTime: 30_000,
  });
}

export function useAdminRevokeTelegramBinding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => revokeTelegramBinding(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: telegramQueryKeys.bindings });
      queryClient.invalidateQueries({ queryKey: telegramQueryKeys.myBinding });
    },
  });
}

export function useAdminIssueTelegramCode() {
  return useMutation({
    mutationFn: issueTelegramCode,
  });
}

export function useMyTelegramBinding() {
  return useQuery({
    queryKey: telegramQueryKeys.myBinding,
    queryFn: getMyTelegramBinding,
    staleTime: 30_000,
  });
}

export function useUpdateMyTelegramBinding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: TelegramMyPreferencesPayload) => updateMyTelegramBinding(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: telegramQueryKeys.myBinding });
      queryClient.invalidateQueries({ queryKey: telegramQueryKeys.bindings });
    },
  });
}

export function useRevokeMyTelegramBinding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: revokeMyTelegramBinding,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: telegramQueryKeys.myBinding });
      queryClient.invalidateQueries({ queryKey: telegramQueryKeys.bindings });
    },
  });
}

export function useAdminSendTelegramTest() {
  return useMutation({
    mutationFn: sendTelegramTest,
  });
}

/** The telegram slice of the shared delivery ledger — same rows, same resend. */
export function useAdminTelegramDeliveries(params: { page?: number; pageSize?: number } = {}) {
  return useQuery({
    queryKey: telegramQueryKeys.deliveries(params),
    queryFn: () => getTelegramDeliveries(params),
    staleTime: 15_000,
  });
}