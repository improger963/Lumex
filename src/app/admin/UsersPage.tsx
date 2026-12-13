import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import { Ban, CheckCircle2, Search, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPage } from '../../components/admin/AdminPage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { DataTable } from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { StatusPill } from '../../components/admin/StatusPill';
import { TablePagination } from '../../components/admin/TablePagination';
import { ErrorState } from '../../components/common/ErrorState';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import {
  useAdminDeleteUser,
  useAdminToggleUserBlock,
  useAdminUpdateUserRole,
  useAdminUserOrderCounts,
  useAdminUserOrderStats,
  useAdminUsers,
} from '../../features/admin';
import { formatAmd, formatPhone, formatShortDate } from '../../lib/utils';
import { isBackendAuthMode } from '../../services/http/client';
import { ApiError, type Locale, type User, type UserRole } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

export function UsersPage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const lang = useUiStore((s) => s.lang) as Locale;
  const currentUser = useAuthStore((s) => s.user);
  // Account deletion has no backend endpoint yet; the action stays hidden in
  // backend mode instead of writing into the local mock identity store.
  const backendAuth = isBackendAuthMode();

  const qParam = searchParams.get('q') ?? '';
  const roleParam = (searchParams.get('role') ?? '') as UserRole | '';
  const statusParam = (searchParams.get('status') ?? 'all') as
    | 'all'
    | 'active'
    | 'blocked';
  const page = Math.max(1, Number(searchParams.get('page') ?? 1) || 1);
  const pageSize = Math.min(50, Math.max(20, Number(searchParams.get('pageSize') ?? 20) || 20));

  const [searchInput, setSearchInput] = useState(qParam);
  const prevQRef = useRef(qParam);
  const [blockTarget, setBlockTarget] = useState<User | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
  const [roleTarget, setRoleTarget] = useState<{
    user: User;
    role: UserRole;
  } | null>(null);

  useEffect(() => {
    if (prevQRef.current !== qParam) {
      prevQRef.current = qParam;
      setSearchInput(qParam);
    }
  }, [qParam]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const trimmed = searchInput.trim();
      if (trimmed === qParam) return;
      prevQRef.current = trimmed;
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (trimmed) next.set('q', trimmed);
          else next.delete('q');
          next.set('page', '1');
          return next;
        },
        { replace: true },
      );
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, qParam, setSearchParams]);

  const updateParam = (key: string, value: string, resetPage = true) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === 'all') next.delete(key);
    else next.set(key, value);
    if (resetPage) next.set('page', '1');
    setSearchParams(next);
  };

  const resetFilters = () => {
    setSearchInput('');
    setSearchParams(new URLSearchParams());
  };

  const usersQuery = useAdminUsers({
    q: qParam || undefined,
    role: roleParam || undefined,
    status: statusParam,
    page,
    pageSize,
  });
  const orderCountsQuery = useAdminUserOrderCounts();
  const orderStatsQuery = useAdminUserOrderStats();
  const updateRoleMutation = useAdminUpdateUserRole();
  const toggleBlockMutation = useAdminToggleUserBlock();
  const deleteUserMutation = useAdminDeleteUser();
  const mutationPending = updateRoleMutation.isPending ||
    toggleBlockMutation.isPending || deleteUserMutation.isPending;

  const orderCounts = orderCountsQuery.data ?? {};
  const orderStats = orderStatsQuery.data ?? {};

  const handleApiError = (err: unknown) => {
    if (err instanceof ApiError) {
      if (err.code === 'LAST_ADMIN') {
        toast.error(t('admin.users.errors.lastAdmin'));
        return;
      }
      if (err.code === 'SELF_ACTION') {
        toast.error(t('admin.users.errors.self'));
        return;
      }
    }
    toast.error(t('common.error'));
  };

  const handleRoleChange = async (user: User, nextRole: UserRole) => {
    if (user.role === nextRole) return;
    try {
      await updateRoleMutation.mutateAsync({ id: user.id, role: nextRole });
      toast.success(t('admin.users.roleUpdatedToast'));
      setRoleTarget(null);
    } catch (err) {
      handleApiError(err);
    }
  };

  const handleConfirmBlock = async () => {
    if (!blockTarget) return;
    try {
      await toggleBlockMutation.mutateAsync({
        id: blockTarget.id,
        blocked: !blockTarget.blocked,
      });
      toast.success(
        blockTarget.blocked
          ? t('admin.users.unblockedToast')
          : t('admin.users.blockedToast'),
      );
      setBlockTarget(null);
    } catch (err) {
      handleApiError(err);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteUserMutation.mutateAsync(deleteTarget.id);
      toast.success(t('admin.users.deletedToast'));
      setDeleteTarget(null);
    } catch (err) {
      handleApiError(err);
    }
  };

  const columns = useMemo<ColumnDef<User, unknown>[]>(
    () => [
      {
        id: 'user',
        header: t('admin.users.columns.user'),
        cell: ({ row }) => {
          const u = row.original;
          return (
            <div className="flex min-w-[200px] items-center gap-3">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-50 font-sans text-caption font-bold text-emerald-800">
                {getInitials(u.name)}
              </div>
              <div className="min-w-0">
                <p className="break-words font-medium text-ink">{u.name}</p>
                <p className="break-all text-caption text-ink-muted">{u.email}</p>
              </div>
            </div>
          );
        },
      },
      {
        id: 'phone',
        header: t('admin.users.columns.phone'),
        cell: ({ row }) => (
          <span className="font-sans text-caption whitespace-nowrap text-ink-muted tabular-nums">
            {formatPhone(row.original.phone)}
          </span>
        ),
      },
      {
        id: 'role',
        header: t('admin.users.columns.role'),
        cell: ({ row }) => {
          const u = row.original;
          const isSelf = u.id === currentUser?.id;
          return (
            <select
              value={u.role}
              disabled={isSelf || mutationPending}
              onChange={(e) => {
                const role = e.target.value as UserRole;
                if (role !== u.role) setRoleTarget({ user: u, role });
              }}
              aria-label={`${t('admin.users.changeRole')}: ${u.name}`}
              className="h-11 sm:h-9 rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-caption font-medium text-ink transition-colors focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20 disabled:opacity-60"
            >
              <option value="customer">{t('admin.roleCustomer')}</option>
              <option value="manager">{t('admin.roleManager')}</option>
              <option value="admin">{t('admin.roleAdmin')}</option>
            </select>
          );
        },
      },
      {
        id: 'status',
        header: t('admin.users.columns.status'),
        cell: ({ row }) =>
          row.original.blocked ? (
            <StatusPill tone="danger" dot>{t('admin.common.blocked')}</StatusPill>
          ) : (
            <StatusPill tone="success" dot>{t('admin.common.active')}</StatusPill>
          ),
      },
      {
        id: 'orders',
        header: t('admin.users.columns.orders'),
        meta: { align: 'right' },
        cell: ({ row }) => (
          orderStatsQuery.isSuccess || orderCountsQuery.isSuccess ? (
            <span className="font-sans font-medium tabular-nums">
              {orderStatsQuery.isSuccess
                ? orderStats[row.original.id]?.count ?? 0
                : orderCounts[row.original.id] ?? 0}
            </span>
          ) : (
            <span className="text-caption text-ink-muted">
              {t('customerSpace.dataUnavailable')}
            </span>
          )
        ),
      },
      {
        id: 'ltv',
        header: t('adminExtra.customerLtv'),
        meta: { align: 'right' },
        cell: ({ row }) => (
          orderStatsQuery.isSuccess ? (
            <span className="font-sans font-semibold tabular-nums whitespace-nowrap">
              {formatAmd(orderStats[row.original.id]?.ltv ?? 0)}
            </span>
          ) : (
            <span className="text-caption text-ink-muted">
              {t('customerSpace.dataUnavailable')}
            </span>
          )
        ),
      },
      {
        id: 'joined',
        header: t('admin.users.columns.joined'),
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-ink-muted">
            {formatShortDate(row.original.createdAt, lang)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: t('admin.users.columns.actions'),
        meta: { align: 'right' },
        cell: ({ row }) => {
          const u = row.original;
          const isSelf = u.id === currentUser?.id;
          return (
            <div className="flex items-center justify-end gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="[@media(pointer:coarse)]:size-11"
                disabled={isSelf || mutationPending}
                onClick={() => setBlockTarget(u)}
                title={
                  u.blocked ? t('admin.users.unblock') : t('admin.users.block')
                }
                aria-label={
                  u.blocked ? t('admin.users.unblock') : t('admin.users.block')
                }
              >
                {u.blocked ? (
                  <CheckCircle2 className="size-4 text-status-success" />
                ) : (
                  <Ban className="size-4 text-status-warning" />
                )}
              </Button>
              {!backendAuth && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={isSelf || mutationPending}
                  onClick={() => setDeleteTarget(u)}
                  aria-label={t('admin.common.delete')}
                  className="[@media(pointer:coarse)]:size-11 text-ink-muted hover:bg-status-danger/10 hover:text-status-danger"
                >
                  <Trash2 className="size-4" />
                </Button>
              )}
            </div>
          );
        },
      },
    ],
    [t, lang, currentUser?.id, orderCounts, orderStats, backendAuth,
      orderCountsQuery.isSuccess, orderStatsQuery.isSuccess, mutationPending],
  );

  const hasFilters = Boolean(qParam || roleParam || statusParam !== 'all');

  if (usersQuery.isError) {
    return <ErrorState onRetry={() => void usersQuery.refetch()} />;
  }

  return (
    <AdminPage
      title={t('admin.users.title')}
      subtitle={t('admin.users.subtitle')}
    >
      <div className="grid min-w-0 grid-cols-1 gap-3 rounded-card border border-border-subtle bg-surface p-4 shadow-1 sm:grid-cols-2 xl:grid-cols-4">
        <div className="relative min-w-0 sm:col-span-2">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t('admin.users.searchPlaceholder')}
            aria-label={t('admin.users.searchPlaceholder')}
            type="search"
            className="h-11 sm:h-10 pl-9"
          />
        </div>

        <select
          value={roleParam}
          onChange={(e) => updateParam('role', e.target.value)}
          aria-label={t('admin.users.columns.role')}
          className="h-11 sm:h-10 rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20"
        >
          <option value="">
            {t('admin.users.columns.role')}: {t('admin.common.all')}
          </option>
          <option value="customer">{t('admin.roleCustomer')}</option>
          <option value="manager">{t('admin.roleManager')}</option>
          <option value="admin">{t('admin.roleAdmin')}</option>
        </select>

        <div className="flex min-w-0 gap-2">
          <select
            value={statusParam}
            onChange={(e) => updateParam('status', e.target.value)}
            aria-label={t('admin.users.columns.status')}
            className="h-11 sm:h-10 min-w-0 flex-1 rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20"
          >
            <option value="all">{t('admin.common.all')}</option>
            <option value="active">{t('admin.common.active')}</option>
            <option value="blocked">{t('admin.common.blocked')}</option>
          </select>

          {hasFilters && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={resetFilters}
              aria-label={t('admin.common.reset')}
            >
              <X className="size-4" />
            </Button>
          )}
        </div>
      </div>

      <DataTable
        data={usersQuery.data?.items ?? []}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={usersQuery.isLoading}
        isFetching={usersQuery.isFetching}
        emptyState={
          <EmptyStateAdmin
            title={t('admin.common.noResults')}
            description={t('admin.common.noResultsDesc')}
            action={
              hasFilters ? (
                <Button variant="secondary" size="sm" onClick={resetFilters}>
                  {t('admin.common.reset')}
                </Button>
              ) : undefined
            }
          />
        }
      />

      {usersQuery.data && (
        <TablePagination
          page={usersQuery.data.page}
          pageSize={usersQuery.data.pageSize}
          total={usersQuery.data.total}
          totalPages={usersQuery.data.totalPages}
          pageSizeOptions={[20, 50]}
          onPageChange={(p) => updateParam('page', String(p), false)}
          onPageSizeChange={(ps) => {
            const next = new URLSearchParams(searchParams);
            next.set('pageSize', String(ps));
            next.set('page', '1');
            setSearchParams(next);
          }}
        />
      )}

      <ConfirmDialog
        open={roleTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRoleTarget(null);
        }}
        title={t('admin.users.changeRole')}
        description={roleTarget ? t('adminWorkspace.roleChangeDescription', {
          name: roleTarget.user.name,
          role: t(roleTarget.role === 'admin'
            ? 'admin.roleAdmin'
            : roleTarget.role === 'manager' ? 'admin.roleManager' : 'admin.roleCustomer'),
        }) : undefined}
        loading={updateRoleMutation.isPending}
        onConfirm={() => {
          if (roleTarget) void handleRoleChange(roleTarget.user, roleTarget.role);
        }}
      />

      <ConfirmDialog
        open={Boolean(blockTarget)}
        onOpenChange={(open) => {
          if (!open) setBlockTarget(null);
        }}
        title={
          blockTarget?.blocked
            ? t('admin.users.unblockConfirmTitle')
            : t('admin.users.blockConfirmTitle')
        }
        description={
          blockTarget
            ? blockTarget.blocked
              ? t('admin.users.unblockConfirmDesc', { name: blockTarget.name })
              : t('admin.users.blockConfirmDesc', { name: blockTarget.name })
            : undefined
        }
        variant={blockTarget?.blocked ? 'default' : 'destructive'}
        loading={toggleBlockMutation.isPending}
        onConfirm={() => void handleConfirmBlock()}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={t('admin.users.deleteConfirmTitle')}
        description={
          deleteTarget
            ? t('admin.users.deleteConfirmDesc', { name: deleteTarget.name })
            : undefined
        }
        variant="destructive"
        confirmLabel={t('admin.common.delete')}
        loading={deleteUserMutation.isPending}
        onConfirm={() => void handleConfirmDelete()}
      />
    </AdminPage>
  );
}
