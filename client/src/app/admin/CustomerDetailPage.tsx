import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ArrowLeft, MessageSquare, Phone, Save } from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
import { OperationRecovery, retailSelectClass } from '../../components/admin/RetailFormGuard';
import { InlineProgressTrack, PresenceFade } from '../../components/common/MotionPrimitives';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { Skeleton } from '../../components/ui/skeleton';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import {
  useAdminAssignCustomerGroup,
  useAdminCustomer,
  useAdminSaveCustomer,
} from '../../features/admin';
import { useRetailOperation } from '../../hooks/admin/useRetailOperation';
import { formatAmd, formatShortDate } from '../../lib/utils';
import { formatTelHref } from '../../lib/contact';
import { api } from '../../services/apiClient';
import { useUiStore } from '../../store/uiStore';
import type { CustomerGroup, Locale } from '../../services/types';
import type { CustomerProfile } from '../../services/apiClient';
import {
  CustomerClassificationCard,
  CustomerNotesCard,
  CustomerTagsCard,
} from './crm/CustomerCrmPanels';

const GROUP_KEYS: CustomerGroup[] = ['new', 'returning', 'wholesale', 'vip'];

export function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = !id || id === 'new';
  const effectiveId = isNew ? '' : id!;

  if (isNew) {
    return <CustomerCreatePage />;
  }

  return <CustomerViewPage id={effectiveId} />;
}

/* ─── Create ───────────────────────────────────────────────────────────── */

function CustomerCreatePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const saveMutation = useAdminSaveCustomer();
  const operation = useRetailOperation('create-customer', ['customerChanged']);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [group, setGroup] = useState<'' | CustomerGroup>('');

  const canSubmit = name.trim().length >= 2 && !operation.busy;

  const handleSave = async () => {
    if (!canSubmit) return;
    const customer = {
      name: name.trim(), phone: phone.trim(), email: email.trim(),
      notes: notes.trim(), group: group || undefined,
    };
    const created = await operation.execute('customer_save', { customer }, (operationId) =>
      saveMutation.mutateAsync({ operationId, customer }),
    );
    if (created) {
      toast.success(t('crm.customerSavedToast'));
      navigate(`/admin/customers/${created.id}`);
    }
  };

  return (
    <AdminPage title={t('crm.createCustomer')} subtitle={t('crm.createHint')}>
      <div className="mb-4">
        <Button variant="secondary" nativeButton={false} render={<Link to="/admin/customers" />} size="sm">
          <ArrowLeft className="size-4 mr-1" />{t('crm.backToCustomers')}
        </Button>
      </div>
      <Card className="max-w-lg">
        <CardContent className="space-y-4 pt-4">
          <OperationRecovery pending={!!operation.pending} busy={operation.busy} onRecover={() => void operation.recover()} />
          <FieldWrapper htmlFor="customer-name" label={t('crm.name')} required>
            <Input id="customer-name" value={name} onChange={(e) => setName(e.target.value)} />
          </FieldWrapper>
          <FieldWrapper htmlFor="customer-phone" label={t('crm.phone')}>
            <Input id="customer-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </FieldWrapper>
          <FieldWrapper htmlFor="customer-email" label={t('crm.email')}>
            <Input id="customer-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </FieldWrapper>
          <FieldWrapper htmlFor="customer-group" label={t('crm.group')}>
            <select
              id="customer-group"
              className={retailSelectClass}
              value={group}
              onChange={(e) => setGroup(e.target.value as '' | CustomerGroup)}
            >
              <option value="">{t('crm.groupNone')}</option>
              {GROUP_KEYS.map((g) => (
                <option key={g} value={g}>{t(`crm.groupMap.${g}`)}</option>
              ))}
            </select>
          </FieldWrapper>
          <FieldWrapper htmlFor="customer-notes" label={t('crm.notes')}>
            <Textarea id="customer-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FieldWrapper>
          <Button type="button" size="sm" loading={operation.busy} onClick={() => void handleSave()} disabled={!canSubmit || operation.busy}>
            <Save className="size-4 mr-1" />
            <span>{t('crm.saveCustomer')}</span>
          </Button>
        </CardContent>
      </Card>
    </AdminPage>
  );
}

/* ─── View / Edit existing ─────────────────────────────────────────────── */

function CustomerViewPage({ id }: { id: string }) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const query = useAdminCustomer(id);

  if (query.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64 rounded-control" />
        <Skeleton className="h-60 rounded-card" />
      </div>
    );
  }
  if (query.isError || !query.data) {
    return <ErrorState onRetry={() => void query.refetch()} />;
  }

  const profile = query.data;

  // V8.3.3 §5 — the server CRM surface keys off the linked account id, so it only
  // exists for a customer backed by a real `users` row in backend transport.
  const crmCustomerId = api.crmApi.isBackend() && profile.userId && /^\d+$/.test(profile.userId)
    ? Number(profile.userId)
    : null;

  return (
    <AdminPage title={profile.name} subtitle={t(`crm.sourceMap.${profile.source}`)}>
      <InlineProgressTrack active={query.isFetching && !query.isLoading} />
      <div className="mb-4">
        <Button variant="secondary" nativeButton={false} render={<Link to="/admin/customers" />} size="sm">
          <ArrowLeft className="size-4 mr-1" />{t('crm.backToCustomers')}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-6">
          <ContactCard profile={profile} />
          {profile.linked ? (
            <GroupEditor profile={profile} />
          ) : (
            <PromoteNotice profile={profile} />
          )}
          {crmCustomerId !== null && <CustomerNotesCard customerId={crmCustomerId} lang={lang} />}
          <OrderHistory profile={profile} lang={lang} />
          {profile.addresses.length > 0 && <AddressList profile={profile} />}
          {profile.returns.length > 0 && <ReturnHistory profile={profile} lang={lang} />}
          {profile.conversations.length > 0 && <CommunicationList profile={profile} lang={lang} />}
        </div>
        <div className="space-y-6">
          <SummaryCard profile={profile} lang={lang} />
          {crmCustomerId !== null && <CustomerTagsCard customerId={crmCustomerId} />}
          {crmCustomerId !== null && <CustomerClassificationCard customerId={crmCustomerId} lang={lang} />}
        </div>
      </div>
    </AdminPage>
  );
}

/* ─── Contact card (editable for crm records) ──────────────────────────── */

function ContactCard({ profile }: { profile: CustomerProfile }) {
  const { t } = useTranslation();
  const saveMutation = useAdminSaveCustomer();
  const operation = useRetailOperation(`edit-customer:${profile.id}`, ['customerChanged']);

  const [name, setName] = useState(profile.name);
  const [phone, setPhone] = useState(profile.phone);
  const [email, setEmail] = useState(profile.email ?? '');
  const [notes, setNotes] = useState(profile.notes ?? '');

  useEffect(() => {
    setName(profile.name);
    setPhone(profile.phone);
    setEmail(profile.email ?? '');
    setNotes(profile.notes ?? '');
  }, [profile]);

  const dirty =
    name !== profile.name || phone !== profile.phone || email !== (profile.email ?? '') || notes !== (profile.notes ?? '');
  const canSave = profile.linked && dirty && name.trim().length >= 2 && !operation.busy;

  const handleSave = async () => {
    if (!canSave) return;
    const customer = {
      id: profile.id,
      userId: profile.userId,
      name: name.trim(), phone: phone.trim(), email: email.trim(),
      notes: notes.trim(), group: profile.group,
    };
    const saved = await operation.execute('customer_save', { id: profile.id, customer }, (operationId) =>
      saveMutation.mutateAsync({ operationId, id: profile.id, expectedVersion: profile.version, customer }),
    );
    if (saved) {
      toast.success(t('crm.customerSavedToast'));
    }
  };

  return (
    <Card className="rounded-card border-border-subtle bg-surface shadow-1">
      <CardHeader className="border-b border-border-subtle pb-3">
        <CardTitle>{t('crm.contact')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 pt-4">
        <OperationRecovery pending={!!operation.pending} busy={operation.busy} onRecover={() => void operation.recover()} />
        {!profile.linked && (
          <p className="text-micro text-ink-muted">{t('crm.previewOnlyHint')}</p>
        )}
        <FieldWrapper htmlFor="edit-customer-name" label={t('crm.name')} required={profile.linked}>
          <Input id="edit-customer-name" value={name} disabled={!profile.linked} onChange={(e) => setName(e.target.value)} />
        </FieldWrapper>
        <FieldWrapper htmlFor="edit-customer-phone" label={t('crm.phone')}>
          <div className="flex items-center gap-2">
            <Input id="edit-customer-phone" value={phone} disabled={!profile.linked} onChange={(e) => setPhone(e.target.value)} />
            {phone && (
              <a href={formatTelHref(phone)} className="shrink-0 text-lime-700" aria-label={t('crm.call')}>
                <Phone className="size-4" />
              </a>
            )}
          </div>
        </FieldWrapper>
        <FieldWrapper htmlFor="edit-customer-email" label={t('crm.email')}>
          <Input id="edit-customer-email" type="email" value={email} disabled={!profile.linked} onChange={(e) => setEmail(e.target.value)} />
        </FieldWrapper>
        <FieldWrapper htmlFor="edit-customer-notes" label={t('crm.notes')}>
          <Textarea id="edit-customer-notes" rows={3} value={notes} disabled={!profile.linked} onChange={(e) => setNotes(e.target.value)} />
        </FieldWrapper>
        {profile.linked && (
          <Button type="button" size="sm" loading={operation.busy} onClick={() => void handleSave()} disabled={!canSave}>
            <Save className="size-4 mr-1" />
            <span>{t('crm.saveCustomer')}</span>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

/* ─── Group editor ─────────────────────────────────────────────────────── */

function GroupEditor({ profile }: { profile: CustomerProfile }) {
  const { t } = useTranslation();
  const groupMutation = useAdminAssignCustomerGroup();
  const operation = useRetailOperation(`group-customer:${profile.id}`, ['customerChanged']);
  const currentGroup = profile.group ?? '';

  const assign = async (group: CustomerGroup) => {
    const saved = await operation.execute('customer_group', { customerId: profile.id, group, expectedVersion: profile.version }, (operationId) =>
      groupMutation.mutateAsync({ customerId: profile.id, group, expectedVersion: profile.version, operationId }),
    );
    if (saved) {
      toast.success(t('crm.groupUpdatedToast'));
    }
  };

  return (
    <Card className="rounded-card border-border-subtle bg-surface shadow-1">
      <CardHeader className="border-b border-border-subtle pb-3">
        <CardTitle>{t('crm.group')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 pt-4">
        <OperationRecovery pending={!!operation.pending} busy={operation.busy} onRecover={() => void operation.recover()} />
        <p className="text-micro text-ink-muted">{t('crm.groupHint')}</p>
        <PresenceFade show={currentGroup === 'wholesale' || currentGroup === 'vip'}>
          <div
            data-testid="customer-wholesale-banner"
            className="flex items-start gap-2 rounded-control border border-lime-200 bg-lime-50 px-3 py-2 text-small text-lime-800"
          >
            <span>{t('adminExtra.wholesaleTierBanner')}</span>
          </div>
        </PresenceFade>
        <div className="flex flex-wrap gap-2">
          {GROUP_KEYS.map((g) => (
            <Button
              key={g}
              type="button"
              size="sm"
              variant={currentGroup === g ? 'default' : 'secondary'}
              disabled={operation.busy}
              onClick={() => void assign(g)}
            >
              {t(`crm.groupMap.${g}`)}
            </Button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

/* ─── Promote notice for unlinked (account/guest) records ──────────────── */

function PromoteNotice({ profile }: { profile: CustomerProfile }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const saveMutation = useAdminSaveCustomer();
  const operation = useRetailOperation(`promote-customer:${profile.id}`, ['customerChanged']);

  const handleCreate = async () => {
    const customer = {
      name: profile.name, phone: profile.phone, email: profile.email ?? '', notes: '',
      group: profile.group, userId: profile.userId,
    };
    const created = await operation.execute('customer_save', { customer }, (operationId) =>
      saveMutation.mutateAsync({ operationId, customer }),
    );
    if (created) {
      toast.success(t('crm.customerSavedToast'));
      navigate(`/admin/customers/${created.id}`);
    }
  };

  return (
    <Card className="rounded-card border-border-subtle bg-surface shadow-1">
      <CardContent className="space-y-3 pt-4">
        <OperationRecovery pending={!!operation.pending} busy={operation.busy} onRecover={() => void operation.recover()} />
        <p className="text-small text-ink-muted">{t('crm.promoteHint')}</p>
        <Button type="button" size="sm" loading={operation.busy} onClick={() => void handleCreate()} disabled={operation.busy}>
          <Save className="size-4 mr-1" />
          <span>{t('crm.promoteAction')}</span>
        </Button>
      </CardContent>
    </Card>
  );
}

/* ─── Summary card ─────────────────────────────────────────────────────── */

function SummaryCard({ profile, lang }: { profile: CustomerProfile; lang: Locale }) {
  const { t } = useTranslation();
  return (
    <Card className="rounded-card border-border-subtle bg-surface shadow-1">
      <CardHeader className="border-b border-border-subtle pb-3">
        <CardTitle>{t('crm.summary')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 pt-4 text-small">
        <SummaryRow label={t('crm.deliveredCount')} value={String(profile.deliveredCount)} />
        <SummaryRow label={t('crm.completedPurchaseCount')} value={String(profile.completedPurchaseCount)} />
        <SummaryRow label={t('crm.netCompletedTotal')} value={formatAmd(profile.netCompletedTotal)} />
        <SummaryRow label={t('crm.aov')} value={`${formatAmd(profile.aov)} · ${t('crm.aovDenominator', { count: profile.aovDenominator })}`} />
        {profile.lastOrderAt && (
          <SummaryRow label={t('crm.lastOrder')} value={formatShortDate(profile.lastOrderAt, lang)} />
        )}
      </CardContent>
    </Card>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="font-medium text-ink">{value}</dd>
    </div>
  );
}

/* ─── Order history ────────────────────────────────────────────────────── */

function OrderHistory({ profile, lang }: { profile: CustomerProfile; lang: Locale }) {
  const { t } = useTranslation();
  return (
    <Card className="rounded-card border-border-subtle bg-surface shadow-1">
      <CardHeader className="border-b border-border-subtle pb-3">
        <CardTitle>{t('crm.orderHistory')}</CardTitle>
      </CardHeader>
      <CardContent className="pt-4">
        {profile.orders.length === 0 ? (
          <p className="text-small text-ink-muted">{t('crm.noOrders')}</p>
        ) : (
          <table className="w-full text-small">
            <thead>
              <tr className="text-left text-micro text-ink-muted">
                <th className="py-1">{t('retail.orderId')}</th>
                <th className="py-1">{t('crm.orderStatus')}</th>
                <th className="py-1 text-right">{t('crm.orderTotal')}</th>
                <th className="py-1 text-right">{t('retail.date')}</th>
              </tr>
            </thead>
            <tbody>
              {profile.orders.map((o) => (
                <tr key={o.id} className="border-t border-border-subtle transition-colors duration-(--motion-button) hover:bg-surface-muted/40">
                  <td className="py-1">
                    <Link to={`/admin/orders/${o.id}`} className="text-lime-700 underline">{o.id}</Link>
                  </td>
                  <td className="py-1">{t(`order.status.${o.status}`)}</td>
                  <td className="py-1 text-right">{formatAmd(o.total)}</td>
                  <td className="py-1 text-right">{formatShortDate(o.createdAt, lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}

/* ─── Addresses ────────────────────────────────────────────────────────── */

function AddressList({ profile }: { profile: CustomerProfile }) {
  const { t } = useTranslation();
  return (
    <Card className="rounded-card border-border-subtle bg-surface shadow-1">
      <CardHeader className="border-b border-border-subtle pb-3">
        <CardTitle>{t('crm.savedAddresses')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 pt-4 text-small">
        {profile.addresses.map((a) => (
          <div key={a.id} className="rounded-control border border-border-subtle p-2">
            <p className="font-medium">{a.label} {a.isDefault && <Badge variant="secondary" className="ml-1">{t('crm.defaultAddress')}</Badge>}</p>
            <p className="text-ink-muted">{a.recipientName} · {a.phone}</p>
            <p className="text-ink-muted">{a.address}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/* ─── Return history ───────────────────────────────────────────────────── */

function ReturnHistory({ profile, lang }: { profile: CustomerProfile; lang: Locale }) {
  const { t } = useTranslation();
  return (
    <Card className="rounded-card border-border-subtle bg-surface shadow-1">
      <CardHeader className="border-b border-border-subtle pb-3">
        <CardTitle>{t('retail.returnHistory')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 pt-4 text-small">
        {profile.returns.map((r) => (
          <div key={r.id} className="flex items-center justify-between gap-2">
            <Link to={`/admin/returns/${r.id}`} className="text-lime-700 underline">{r.id}</Link>
            <span className="text-ink-muted">
              {formatShortDate(r.createdAt, lang)} · {t(`retail.returnStatusMap.${r.status}`)}
            </span>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/* ─── Communication ────────────────────────────────────────────────────── */

function CommunicationList({ profile, lang }: { profile: CustomerProfile; lang: Locale }) {
  const { t } = useTranslation();
  const conversations = useMemo(() => profile.conversations, [profile.conversations]);
  return (
    <Card className="rounded-card border-border-subtle bg-surface shadow-1">
      <CardHeader className="border-b border-border-subtle pb-3">
        <CardTitle>{t('crm.communication')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 pt-4 text-small">
        {conversations.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1 truncate">
              <MessageSquare className="size-3.5 shrink-0 text-ink-muted" />
              {c.visitorName}
            </span>
            <span className="text-ink-muted">
              {formatShortDate(c.lastMessageAt, lang)} · {t(`crm.conversationStatus.${c.status}`)}
            </span>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
