import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ArrowLeft, MessageSquare, Phone, Save, ShoppingBag, Users } from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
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
import { formatAmd, formatShortDate } from '../../lib/utils';
import { formatTelHref } from '../../lib/contact';
import { can } from '../../lib/permissions';
import { api } from '../../services/apiClient';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import type { CustomerGroup, Locale } from '../../services/types';
import type { CustomerProfile } from '../../services/apiClient';
import {
  CustomerNotesCard,
  useFail,
} from './crm/CustomerCrmPanels';

// Phase 04 §4 — the simple pricing-group model: Regular (no live tier),
// Wholesale and VIP. `new`/`returning` are history-derived labels for Regular.
const GROUP_KEYS = ['regular', 'wholesale', 'vip'] as const;

/**
 * The customer record behind one directory row.
 *
 * The route param is the directory's own key (`acc:<userId>` / `guest:<digits>`).
 * There is no "create a customer" form here any more: every CRM fact is anchored to a
 * `users` row, so opening an account is a users-console action (§6 — the console never
 * invents a contact the database cannot back).
 */
export function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  return <CustomerViewPage id={id ?? ''} />;
}

/* ─── View / Edit existing ─────────────────────────────────────────────── */

function CustomerViewPage({ id }: { id: string }) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const role = useAuthStore((state) => state.role);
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

  // V8.3.3 §5 — the server CRM surface keys off the linked account id, so it
  // only exists for a customer backed by a real `users` row.
  const crmCustomerId = profile.userId && /^\d+$/.test(profile.userId)
    ? Number(profile.userId)
    : null;

  return (
    <AdminPage title={profile.name} subtitle={t(`crm.sourceMap.${profile.source}`)}>
      <InlineProgressTrack active={query.isFetching && !query.isLoading} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="secondary" nativeButton={false} render={<Link to="/admin/customers" />} size="sm">
          <ArrowLeft className="size-4 mr-1" />{t('crm.backToCustomers')}
        </Button>
        {/* Phase 04 §3 — direct access to creating a manual order for this
            contact; the manual-order workspace itself stays the single entry. */}
        {can(role, 'orders') && (
          <Button variant="secondary" nativeButton={false} render={<Link to="/admin/orders/new" />} size="sm">
            <ShoppingBag className="size-4 mr-1" />{t('retail.manualOrderTitle')}
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-6">
          <ContactCard profile={profile} />
          {profile.userId ? (
            <GroupEditor profile={profile} />
          ) : (
            <PromoteNotice />
          )}
          {crmCustomerId !== null && <CustomerNotesCard customerId={crmCustomerId} lang={lang} />}
          <OrderHistory profile={profile} lang={lang} />
          {profile.addresses.length > 0 && <AddressList profile={profile} />}
          {profile.returns.length > 0 && <ReturnHistory profile={profile} lang={lang} />}
          {profile.conversations.length > 0 && <CommunicationList profile={profile} lang={lang} />}
        </div>
        <div className="space-y-6">
          <SummaryCard profile={profile} lang={lang} />
        </div>
      </div>
    </AdminPage>
  );
}

/* ─── Contact card (editable for crm records) ──────────────────────────── */

function ContactCard({ profile }: { profile: CustomerProfile }) {
  const { t } = useTranslation();
  const fail = useFail();
  const saveMutation = useAdminSaveCustomer();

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
  const canSave = profile.linked && !!profile.userId && dirty && name.trim().length >= 2 && !saveMutation.isPending;

  const handleSave = () => {
    if (!canSave) return;
    // The directory keys an account as `acc:<userId>`; the PATCH takes the plain id.
    saveMutation.mutate(
      { id: profile.userId as string, name, phone, email, notes },
      { onSuccess: () => toast.success(t('crm.customerSavedToast')), onError: fail },
    );
  };

  return (
    <Card className="rounded-card border-border-subtle bg-surface shadow-1">
      <CardHeader className="border-b border-border-subtle pb-3">
        <CardTitle>{t('crm.contact')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 pt-4">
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
          <Button type="button" size="sm" loading={saveMutation.isPending} onClick={handleSave} disabled={!canSave}>
            <Save className="size-4 mr-1" />
            <span>{t('crm.saveCustomer')}</span>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

/* ─── Group editor ─────────────────────────────────────────────────────── */

/**
 * Commercial tier editor.
 *
 * `wholesale`/`vip` map onto a live per-customer pricing assignment (the row the
 * pricing engine itself resolves), while "Regular" means "no live tier": the
 * history-derived `new`/`returning` labels both drop back to it. The browser
 * labels; Laravel prices (§4).
 */
function GroupEditor({ profile }: { profile: CustomerProfile }) {
  const { t } = useTranslation();
  const fail = useFail();
  const role = useAuthStore((state) => state.role);
  const groupMutation = useAdminAssignCustomerGroup();
  const isRegular = profile.group === 'new' || profile.group === 'returning';
  const userId = profile.userId;
  // Reading the directory needs `customers`; moving a tier needs the `customerPricing`
  // grant the server enforces on the pricing route, which managers do not hold.
  const canPrice = can(role, 'customerPricing');

  const assign = (group: (typeof GROUP_KEYS)[number]) => {
    if (!userId || !canPrice || groupMutation.isPending) return;
    // "Regular" assigns `new`, which revokes the live tier server-side.
    const target: CustomerGroup = group === 'regular' ? 'new' : group;
    groupMutation.mutate(
      { userId, group: target },
      { onSuccess: () => toast.success(t('crm.groupUpdatedToast')), onError: fail },
    );
  };

  return (
    <Card className="rounded-card border-border-subtle bg-surface shadow-1">
      <CardHeader className="border-b border-border-subtle pb-3">
        <CardTitle>{t('crm.group')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 pt-4">
        <p className="text-micro text-ink-muted">{t(canPrice ? 'crm.groupHint' : 'crm.previewOnlyHint')}</p>
        <PresenceFade show={profile.group === 'wholesale' || profile.group === 'vip'}>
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
              variant={
                (g === 'regular' && isRegular) || (!isRegular && profile.group === g)
                  ? 'default'
                  : 'secondary'
              }
              disabled={!canPrice || groupMutation.isPending}
              onClick={() => assign(g)}
            >
              {t(`crm.groupMap.${g}`)}
            </Button>
          ))}
        </div>
        {/* Phase 04 §4 — the effective pricing source, as a server fact: an
            individually assigned commercial price list outranks the tier. */}
        <p className="text-micro text-ink-muted">
          {t('crm.pricingSource')}:{' '}
          {profile.priceListCode
            ? t('crm.pricingSourceList', { code: profile.priceListCode })
            : t(isRegular ? 'crm.groupMap.regular' : `crm.groupMap.${profile.group ?? 'new'}`)}
        </p>
      </CardContent>
    </Card>
  );
}

/* ─── Promote notice for unlinked (account/guest) records ──────────────── */

/**
 * A guest row is order history, not a record: there is no server row to write a name,
 * a phone or a tier onto. Registration is the only thing that makes a contact editable,
 * and it belongs to the users console — creating a fake "CRM card" here would fabricate
 * a customer the database does not have (§6).
 */
function PromoteNotice() {
  const { t } = useTranslation();
  return (
    <Card className="rounded-card border-border-subtle bg-surface shadow-1">
      <CardHeader className="border-b border-border-subtle pb-3">
        <CardTitle>{t('crm.group')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 pt-4">
        <p className="text-small text-ink-muted">{t('admin.users.subtitle')}</p>
        <Button variant="secondary" nativeButton={false} render={<Link to="/admin/settings?tab=staff" />} size="sm">
          <Users className="size-4 mr-1" />
          <span>{t('crm.createCustomer')}</span>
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
        {/* Phase 04 §3 — account status is a directory fact; guests have none. */}
        <SummaryRow
          label={t('adminV83.crm.accountStatus')}
          value={
            profile.accountStatus
              ? t(`adminV83.crm.accountStatusMap.${profile.accountStatus}`)
              : '—'
          }
        />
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
            {/* Phase 03 §4 — returns are operated from the order they belong to. */}
            <Link to={`/admin/orders/${r.orderId}`} className="text-lime-700 underline">{r.id}</Link>
            <span className="text-ink-muted">
              {formatShortDate(r.createdAt, lang)} · {t(`adminV84.rma.status.${r.status}`)}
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
