import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { requestDigest } from '../../lib/operationIdentity';
import { invalidateDomain, type DomainEvent } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import { ApiError, type OperationResult } from '../../services/types';
import { useAuthStore } from '../../store/authStore';

type Action = Parameters<typeof api.adminGetOperationReceipt>[0];
type Identity = { operationId: string; fingerprint: string; action: Action };
const memory = new Map<string, Identity>();
function readIdentity(key: string): Identity | null {
  if (memory.has(key)) return memory.get(key)!;
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (value && typeof value === 'object' && 'operationId' in value && 'fingerprint' in value && 'action' in value &&
      typeof value.operationId === 'string' && typeof value.fingerprint === 'string' && typeof value.action === 'string') {
      return value as Identity;
    }
  } catch { /* An unavailable session store does not prevent in-memory retries. */ }
  return null;
}

export function useRetailOperation(scope: string, domains: DomainEvent[]) {
  const actorId = useAuthStore((state) => state.user?.id);
  const key = `lumex-operation:${actorId ?? 'none'}:${scope}`;
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const pending = readIdentity(key);
  const refresh = () => domains.forEach((domain) => invalidateDomain(queryClient, domain));
  const save = (identity: Identity | null) => {
    if (identity) memory.set(key, identity); else memory.delete(key);
    try {
      if (identity) sessionStorage.setItem(key, JSON.stringify(identity)); else sessionStorage.removeItem(key);
    } catch { /* The current tab retains identity if browser storage is unavailable. */ }
    setRevision(revision + 1);
  };
  const report = (error: unknown) => {
    const code = error instanceof ApiError ? error.code : 'UNCERTAIN';
    toast.error(t(`retail.errors.${code}`, { defaultValue: t('retail.errors.generic') }));
  };
  async function execute<T>(action: Action, payload: unknown, mutation: (operationId: string) => Promise<OperationResult<T>>): Promise<T | undefined> {
    if (lock.current || !actorId) return;
    lock.current = true; setBusy(true);
    try {
      const fingerprint = await requestDigest({ action, payload });
      let identity = readIdentity(key);
      if (identity && (identity.fingerprint !== fingerprint || identity.action !== action)) {
        throw new ApiError(409, 'RECOVERY_REQUIRED', 'Check the previous operation before changing the request');
      }
      identity ??= { operationId: crypto.randomUUID(), fingerprint, action };
      save(identity);
      const result = await mutation(identity.operationId);
      save(null); refresh();
      toast.success(t(result.replayed ? 'retail.replayed' : 'retail.saved'));
      return result.value;
    } catch (error) {
      if (error instanceof ApiError && error.status < 500 && !['RECOVERY_REQUIRED', 'OPERATION_REUSED'].includes(error.code)) save(null);
      report(error);
      return undefined;
    } finally { lock.current = false; setBusy(false); }
  }
  async function recover(): Promise<string | null | undefined> {
    if (lock.current) return;
    const identity = readIdentity(key);
    if (!identity) return;
    lock.current = true; setBusy(true);
    try {
      const receipt = await api.adminGetOperationReceipt(identity.action, identity.operationId);
      save(null); refresh();
      toast.info(t(receipt ? 'retail.recovered' : 'retail.notCommitted'));
      return receipt?.entityId ?? null;
    } catch (error) { report(error); return undefined; }
    finally { lock.current = false; setBusy(false); }
  }
  return { execute, recover, busy, pending };
}
