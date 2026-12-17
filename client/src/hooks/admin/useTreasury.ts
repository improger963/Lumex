import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import type {
  BackendFinancialAccount,
  BackendFinancialCategory,
  BackendFinancialMovement,
  BackendFinancialTransfer,
  BackendTreasuryBalance,
  Paginated,
  Query,
} from '../../services/http/finance';

/**
 * V8.3.3 §5 — treasury hooks (income / expense, internal transfers, categories).
 *
 * Backend-only by construction: every query is disabled outside http transport
 * and every mutation busts the `treasuryChanged` domain, which re-reads the
 * movements, the transfers and every §4 report that consumes them. The client
 * never computes a balance — cash & bank positions come from the server.
 */

const isBackend = () => api.financeV83Api.isBackend();

// -----------------------------------------------------------------------------
// Reads
// -----------------------------------------------------------------------------

export function useTreasuryMovements(params: Query = {}) {
  return useQuery<Paginated<BackendFinancialMovement>>({
    queryKey: queryKeys.admin.treasury.movements(params),
    queryFn: () => api.financeV83Api.listMovements(params),
    enabled: isBackend(),
    staleTime: 20_000,
  });
}

export function useTreasuryTransfers(params: Query = {}) {
  return useQuery<Paginated<BackendFinancialTransfer>>({
    queryKey: queryKeys.admin.treasury.transfers(params),
    queryFn: () => api.financeV83Api.listTransfers(params),
    enabled: isBackend(),
    staleTime: 20_000,
  });
}

/** Income/expense category chart. Inactive rows stay hidden server-side. */
export function useTreasuryCategories(params: Query = {}) {
  return useQuery<{ items: BackendFinancialCategory[]; total: number }>({
    queryKey: queryKeys.admin.treasury.categories(params),
    queryFn: () => api.financeV83Api.listCategories(params),
    enabled: isBackend(),
    staleTime: 5 * 60_000,
  });
}

/** Cash registers and bank accounts the operator may move money through. */
export function useSettlementAccounts() {
  return useQuery<{ items: BackendFinancialAccount[] }>({
    queryKey: queryKeys.admin.treasury.accounts(),
    queryFn: () => api.financeV83Api.listFinancialAccounts(),
    enabled: isBackend(),
    staleTime: 5 * 60_000,
  });
}

/**
 * Recorded-row treasury positions per account (income − expense ± posted
 * transfers). The journal stays authoritative; this is the operator's index.
 */
export function useTreasuryBalances() {
  return useQuery<{ items: BackendTreasuryBalance[]; note: string }>({
    queryKey: queryKeys.admin.treasury.balances,
    queryFn: () => api.financeV83Api.listBalances(),
    enabled: isBackend(),
    staleTime: 30_000,
  });
}

// -----------------------------------------------------------------------------
// Writes
// -----------------------------------------------------------------------------

type MovementPayload = Parameters<typeof api.financeV83Api.createMovement>[0];
type TransferPayload = Parameters<typeof api.financeV83Api.createTransfer>[0];
type CategoryPayload = Parameters<typeof api.financeV83Api.createCategory>[0];
type CategoryPatch = Partial<Omit<CategoryPayload, 'code' | 'kind'>>;

function useTreasuryMutation<TVars, TRes>(
  fn: (vars: TVars) => Promise<TRes>,
  invalidate = true,
) {
  const queryClient = useQueryClient();
  return useMutation<TRes, unknown, TVars>({
    mutationFn: fn,
    onSuccess: () => {
      if (invalidate) invalidateDomain(queryClient, 'treasuryChanged');
    },
  });
}

/** Books an income/expense movement; the server posts the journal synchronously. */
export function useCreateTreasuryMovement() {
  return useTreasuryMutation<MovementPayload, BackendFinancialMovement>((payload) =>
    api.financeV83Api.createMovement(payload),
  );
}

/** Voiding is a compensating entry — the original row stays in the books. */
export function useVoidTreasuryMovement() {
  return useTreasuryMutation<{ id: number; reason: string }, BackendFinancialMovement>(({ id, reason }) =>
    api.financeV83Api.voidMovement(id, reason),
  );
}

export function useCreateTreasuryTransfer() {
  return useTreasuryMutation<TransferPayload, BackendFinancialTransfer>((payload) =>
    api.financeV83Api.createTransfer(payload),
  );
}

export function usePostTreasuryTransfer() {
  return useTreasuryMutation<number, BackendFinancialTransfer>((id) => api.financeV83Api.postTransfer(id));
}

export function useCancelTreasuryTransfer() {
  return useTreasuryMutation<number, BackendFinancialTransfer>((id) => api.financeV83Api.cancelTransfer(id));
}

export function useCreateTreasuryCategory() {
  return useTreasuryMutation<CategoryPayload, BackendFinancialCategory>((payload) =>
    api.financeV83Api.createCategory(payload),
  );
}

export function useUpdateTreasuryCategory() {
  return useTreasuryMutation<{ id: number; payload: CategoryPatch }, BackendFinancialCategory>(
    ({ id, payload }) => api.financeV83Api.updateCategory(id, payload),
  );
}
