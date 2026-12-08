import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import { DataTable } from './DataTable';
import { ErrorState } from '../common/ErrorState';
import { FieldWrapper } from '../common/FieldWrapper';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { queryKeys } from '../../lib/queryKeys';
import { getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import type { Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

type Row = Awaited<ReturnType<typeof api.adminGetInventoryPlanning>>[number];
export function InventoryPlanning({ incomingOnly }: { incomingOnly: boolean }) {
  const { t } = useTranslation();
  const lang = useUiStore((state) => state.lang) as Locale;
  const [search, setSearch] = useState('');
  const [assumptions, setAssumptions] = useState({ lookbackDays: 30, coverDays: 14, safetyUnits: 0 });
  const [draft, setDraft] = useState({ lookbackDays: '30', coverDays: '14', safetyUnits: '0' });
  const query = useQuery({ queryKey: queryKeys.admin.inventoryPlanningFor(assumptions), queryFn: () => api.adminGetInventoryPlanning(assumptions) });
  const columns: ColumnDef<Row, unknown>[] = [
    { id: 'product', header: t('retail.product'), cell: ({ row }) => <Link className="inline-flex min-h-11 items-center text-emerald-700" to={`/admin/products/${row.original.productId}/edit`}>{getLocalized(row.original.name, lang)} · {row.original.sku}</Link> },
    { accessorKey: 'available', header: t('admin.products.columns.stock') },
    { accessorKey: 'incoming', header: t('retail.incoming') },
    ...(incomingOnly ? [{ id: 'purchases', header: t('retail.purchases'), cell: ({ row }) => <div>{row.original.purchases.map((purchase) => <Link key={purchase.id} to={`/admin/purchases/${purchase.id}`} className="flex min-h-11 items-center text-emerald-700">{purchase.supplierName} · {purchase.id}</Link>)}</div> } satisfies ColumnDef<Row, unknown>] : [
      { accessorKey: 'sold', header: t('retail.sold') },
      { accessorKey: 'leadDays', header: t('retail.leadDays') },
      { accessorKey: 'threshold', header: t('adminExtra.inventoryThresholdLabel') },
      { id: 'suggested', header: t('retail.suggested'), cell: ({ row }) => <div>{row.original.suggested}{row.original.insufficientHistory && <p className="text-caption text-ink-muted">{t('retail.insufficientHistory')}</p>}</div> } satisfies ColumnDef<Row, unknown>,
    ]),
  ];
  if (query.isError) return <ErrorState onRetry={() => void query.refetch()} />;
  return <div className="space-y-4">
    {!incomingOnly && <form className="space-y-3 rounded-card border border-border-subtle bg-surface p-4" onSubmit={(event) => {
      event.preventDefault();
      const next = { lookbackDays: Number(draft.lookbackDays), coverDays: Number(draft.coverDays), safetyUnits: Number(draft.safetyUnits) };
      if (Object.values(next).every(Number.isSafeInteger)) setAssumptions(next);
    }}>
      <p className="text-small text-ink-muted">{t('retail.estimateHint')}</p>
      <div className="grid items-end gap-3 sm:grid-cols-4">{(['lookbackDays', 'coverDays', 'safetyUnits'] as const).map((field) => <FieldWrapper key={field} htmlFor={`estimate-${field}`} label={t(`retail.${field}`)}>
        <Input id={`estimate-${field}`} type="number" required step="1" min={field === 'safetyUnits' ? 0 : 1} max={field === 'safetyUnits' ? 10000 : field === 'lookbackDays' ? 366 : 365}
          value={draft[field]} onChange={(event) => setDraft({ ...draft, [field]: event.target.value })} />
      </FieldWrapper>)}<Button type="submit">{t('retail.apply')}</Button></div>
    </form>}
    <Input className="sm:max-w-sm" aria-label={t('retail.search')} placeholder={t('retail.search')} value={search} onChange={(event) => setSearch(event.target.value)} />
    <DataTable data={(query.data ?? []).filter((row) => (!incomingOnly || row.incoming > 0) && `${row.sku} ${getLocalized(row.name, lang)}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()))}
      columns={columns} getRowId={(row) => row.productId} isLoading={query.isLoading} virtualize maxHeightClassName="max-h-[640px]" />
  </div>;
}
