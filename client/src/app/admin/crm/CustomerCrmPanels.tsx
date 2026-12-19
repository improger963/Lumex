import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Check, Pin, Plus, StickyNote, Trash2 } from 'lucide-react';
import { StatusPill } from '../../../components/admin/StatusPill';
import { retailSelectClass } from '../../../components/admin/RetailFormGuard';
import { ErrorState } from '../../../components/common/ErrorState';
import { FieldWrapper } from '../../../components/common/FieldWrapper';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/card';
import { Input } from '../../../components/ui/input';
import { Textarea } from '../../../components/ui/textarea';
import {
  useAssignedCustomerTags,
  useAssignCustomerTag,
  useCreateCustomerNote,
  useCreateCustomerTag,
  useCustomerNotes,
  useCustomerProfile,
  useCustomerTagChart,
  useDeleteCustomerNote,
  useDetachCustomerTag,
  useTogglePinCustomerNote,
  useUpdateCustomerProfile,
} from '../../../features/admin';
import { formatMinor } from '../../../lib/minor';
import { formatShortDate } from '../../../lib/utils';
import type { Locale } from '../../../services/types';
import type {
  BackendCustomerSegment,
  BackendLifecycleStage,
  BackendNoteKind,
} from '../../../services/http/crm';

/**
 * V8.3.3 §5 — the CRM surface (§3 endpoints) inside the customer record.
 *
 * These cards only ever render for a linked customer in backend transport: the
 * IndexedDB demo keeps its own lightweight note field and has no server row to
 * attach a note, tag or follow-up to, so nothing here is simulated locally.
 */

const NOTE_KINDS: BackendNoteKind[] = ['note', 'call', 'meeting', 'email'];
const SEGMENTS: BackendCustomerSegment[] = ['retail', 'wholesale', 'vip', 'business'];
const LIFECYCLE: BackendLifecycleStage[] = ['prospect', 'active', 'inactive', 'churned'];

/** Shared failure copy for every CRM mutation on this screen and the record page. */
export function useFail() {
  const { t } = useTranslation();
  return (error: unknown) =>
    toast.error(error instanceof Error ? error.message : t('adminV83.common.saveFailed'));
}

function CardShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="rounded-card border-border-subtle bg-surface shadow-1">
      <CardHeader className="border-b border-border-subtle pb-3">
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="pt-4">{children}</CardContent>
    </Card>
  );
}

/* ─── Notes ────────────────────────────────────────────────────────────── */

export function CustomerNotesCard({ customerId, lang }: { customerId: number; lang: Locale }) {
  const { t } = useTranslation();
  const fail = useFail();
  const notes = useCustomerNotes(customerId);
  const create = useCreateCustomerNote(customerId);
  const pin = useTogglePinCustomerNote(customerId);
  const remove = useDeleteCustomerNote(customerId);

  const [body, setBody] = useState('');
  const [kind, setKind] = useState<BackendNoteKind>('note');
  const canSubmit = body.trim().length >= 2 && !create.isPending;

  const submit = () => {
    if (!canSubmit) return;
    create.mutate(
      { kind, body: body.trim() },
      {
        onSuccess: () => {
          toast.success(t('adminV83.crm.noteSaved'));
          setBody('');
          setKind('note');
        },
        onError: fail,
      },
    );
  };

  const rows = notes.data?.items ?? [];

  return (
    <CardShell title={t('adminV83.crm.notesTitle')}>
      <div className="space-y-4">
        <div className="space-y-2">
          <FieldWrapper htmlFor="cn-kind" label={t('adminV83.crm.noteKind')}>
            <select
              id="cn-kind"
              className={retailSelectClass}
              value={kind}
              onChange={(event) => setKind(event.target.value as BackendNoteKind)}
            >
              {NOTE_KINDS.map((option) => (
                <option key={option} value={option}>{t(`adminV83.crm.noteKindMap.${option}`)}</option>
              ))}
            </select>
          </FieldWrapper>
          <FieldWrapper htmlFor="cn-body" label={t('adminV83.crm.noteBody')} required>
            <Textarea
              id="cn-body"
              rows={3}
              maxLength={2000}
              value={body}
              onChange={(event) => setBody(event.target.value)}
            />
          </FieldWrapper>
          <Button size="sm" onClick={submit} loading={create.isPending} disabled={!canSubmit}>
            <Plus className="size-4 mr-1" aria-hidden="true" />
            <span>{t('adminV83.crm.addNote')}</span>
          </Button>
        </div>

        {notes.isError ? (
          <ErrorState onRetry={() => void notes.refetch()} />
        ) : notes.isLoading ? (
          <p className="text-small text-ink-muted">{t('adminV83.common.loading')}</p>
        ) : rows.length === 0 ? (
          <p className="flex items-center gap-2 text-small text-ink-muted">
            <StickyNote className="size-4" aria-hidden="true" />
            {t('adminV83.crm.noNotes')}
          </p>
        ) : (
          <ul className="space-y-3">
            {rows.map((note) => (
              <li key={note.id} className="rounded-control border border-border-subtle p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-caption font-semibold text-ink-muted">
                    {t(`adminV83.crm.noteKindMap.${note.kind}`)}
                    {note.author_name ? ` · ${note.author_name}` : ''}
                  </span>
                  <span className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => pin.mutate(note.id, { onError: fail })}
                      disabled={pin.isPending}
                      aria-pressed={note.is_pinned}
                    >
                      <Pin className="size-4" aria-hidden="true" />
                      <span className="sr-only">{t('adminV83.crm.pinNote')}</span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => remove.mutate(note.id, {
                        onSuccess: () => toast.success(t('adminV83.crm.noteDeleted')),
                        onError: fail,
                      })}
                      disabled={remove.isPending}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                      <span className="sr-only">{t('adminV83.crm.deleteNote')}</span>
                    </Button>
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-small text-ink">{note.body}</p>
                {note.created_at && (
                  <p className="mt-1 text-caption text-ink-muted">{formatShortDate(note.created_at, lang)}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </CardShell>
  );
}

/* ─── Tags ─────────────────────────────────────────────────────────────── */

export function CustomerTagsCard({ customerId }: { customerId: number }) {
  const { t } = useTranslation();
  const fail = useFail();
  const assigned = useAssignedCustomerTags(customerId);
  const chart = useCustomerTagChart();
  const assign = useAssignCustomerTag(customerId);
  const detach = useDetachCustomerTag(customerId);
  const createTag = useCreateCustomerTag();

  const [newTag, setNewTag] = useState('');
  const [pick, setPick] = useState('');

  const assignedIds = new Set((assigned.data?.items ?? []).map((tag) => tag.id));
  const candidates = (chart.data?.items ?? []).filter((tag) => !assignedIds.has(tag.id));
  const rows = assigned.data?.items ?? [];

  const attach = () => {
    if (!pick) return;
    assign.mutate(Number(pick), {
      onSuccess: () => {
        toast.success(t('adminV83.crm.tagAssigned'));
        setPick('');
      },
      onError: fail,
    });
  };

  const addTag = () => {
    const name = newTag.trim();
    if (name.length < 2 || createTag.isPending) return;
    createTag.mutate({ name, kind: 'custom' }, {
      onSuccess: (tag) => {
        toast.success(t('adminV83.crm.tagCreated'));
        setNewTag('');
        assign.mutate(tag.id, { onError: fail });
      },
      onError: fail,
    });
  };

  return (
    <CardShell title={t('adminV83.crm.tagsTitle')}>
      <div className="space-y-4">
        {assigned.isError ? (
          <ErrorState onRetry={() => void assigned.refetch()} />
        ) : rows.length === 0 ? (
          <p className="text-small text-ink-muted">{t('adminV83.crm.noTags')}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {rows.map((tag) => (
              <li key={tag.id}>
                <Badge variant="secondary" className="gap-1">
                  {tag.name}
                  <button
                    type="button"
                    onClick={() => detach.mutate(tag.id, {
                      onSuccess: () => toast.success(t('adminV83.crm.tagDetached')),
                      onError: fail,
                    })}
                    disabled={detach.isPending}
                    className="rounded-full p-0.5 text-ink-muted transition-colors duration-(--motion-button) hover:text-lumex-error-text motion-reduce:transition-none"
                    aria-label={t('adminV83.crm.detachTag')}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </Badge>
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-end gap-2">
          <FieldWrapper htmlFor="ct-pick" label={t('adminV83.crm.assignExisting')} className="min-w-44 flex-1">
            <select
              id="ct-pick"
              className={retailSelectClass}
              value={pick}
              onChange={(event) => setPick(event.target.value)}
            >
              <option value="">{t('adminV83.common.select')}</option>
              {candidates.map((tag) => (
                <option key={tag.id} value={String(tag.id)}>{tag.name}</option>
              ))}
            </select>
          </FieldWrapper>
          <Button size="sm" variant="secondary" onClick={attach} disabled={!pick || assign.isPending} loading={assign.isPending}>
            <Check className="size-4 mr-1" aria-hidden="true" />
            <span>{t('adminV83.crm.assign')}</span>
          </Button>
        </div>

        <div className="flex flex-wrap items-end gap-2 border-t border-border-subtle pt-3">
          <FieldWrapper htmlFor="ct-new" label={t('adminV83.crm.newTag')} className="min-w-44 flex-1">
            <Input
              id="ct-new"
              maxLength={60}
              value={newTag}
              onChange={(event) => setNewTag(event.target.value)}
            />
          </FieldWrapper>
          <Button size="sm" onClick={addTag} disabled={newTag.trim().length < 2} loading={createTag.isPending}>
            <Plus className="size-4 mr-1" aria-hidden="true" />
            <span>{t('adminV83.crm.createTag')}</span>
          </Button>
        </div>
      </div>
    </CardShell>
  );
}

/* ─── Classification ───────────────────────────────────────────────────── */

export function CustomerClassificationCard({ customerId, lang }: { customerId: number; lang: Locale }) {
  const { t } = useTranslation();
  const fail = useFail();
  const profile = useCustomerProfile(customerId);
  const update = useUpdateCustomerProfile(customerId);

  const data = profile.data;
  const [segment, setSegment] = useState<'' | BackendCustomerSegment>('');
  const [lifecycle, setLifecycle] = useState<'' | BackendLifecycleStage>('');
  const [company, setCompany] = useState('');
  const [taxId, setTaxId] = useState('');
  const [editing, setEditing] = useState(false);

  const seeded = editing && data;
  const currentSegment = seeded ? segment : (data?.segment ?? '');
  const currentLifecycle = seeded ? lifecycle : (data?.lifecycle_stage ?? '');
  const currentCompany = seeded ? company : (data?.company_name ?? '');
  const currentTax = seeded ? taxId : (data?.tax_id ?? '');

  const save = () => {
    update.mutate(
      {
        segment: (currentSegment || null) as BackendCustomerSegment | null,
        lifecycle_stage: (currentLifecycle || null) as BackendLifecycleStage | null,
        company_name: currentCompany.trim() || null,
        tax_id: currentTax.trim() || null,
      },
      {
        onSuccess: () => {
          toast.success(t('adminV83.crm.profileSaved'));
          setEditing(false);
        },
        onError: fail,
      },
    );
  };

  if (profile.isError) return <ErrorState onRetry={() => void profile.refetch()} />;

  return (
    <CardShell title={t('adminV83.crm.classificationTitle')}>
      {profile.isLoading || !data ? (
        <p className="text-small text-ink-muted">{t('adminV83.common.loading')}</p>
      ) : (
        <div className="space-y-3 text-small">
          <dl className="space-y-2">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-ink-muted">{t('adminV83.crm.segment')}</dt>
              <dd className="font-medium text-ink">
                {data.segment ? t(`adminV83.crm.segmentMap.${data.segment}`) : '—'}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-ink-muted">{t('adminV83.crm.lifecycle')}</dt>
              <dd className="font-medium text-ink">
                {data.lifecycle_stage ? t(`adminV83.crm.lifecycleMap.${data.lifecycle_stage}`) : '—'}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-ink-muted">{t('adminV83.crm.company')}</dt>
              <dd className="font-medium text-ink">{data.company_name ?? '—'}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-ink-muted">{t('adminV83.crm.taxId')}</dt>
              <dd className="font-medium text-ink">{data.tax_id ?? '—'}</dd>
            </div>
            {typeof data.lifetime_value_minor === 'number' && (
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-ink-muted">{t('adminV83.crm.ltv')}</dt>
                <dd className="font-medium text-ink">
                  {formatMinor(data.lifetime_value_minor)}
                  {typeof data.order_count === 'number' && data.order_count > 0 && (
                    <span className="ml-1 text-caption text-ink-muted">
                      {t('adminV83.crm.ltvOrders', { count: data.order_count })}
                    </span>
                  )}
                </dd>
              </div>
            )}
            {data.last_contacted_at && (
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-ink-muted">{t('adminV83.crm.lastContacted')}</dt>
                <dd className="font-medium text-ink">{formatShortDate(data.last_contacted_at, lang)}</dd>
              </div>
            )}
          </dl>

          {editing ? (
            <div className="space-y-3 border-t border-border-subtle pt-3">
              <FieldWrapper htmlFor="cp-segment" label={t('adminV83.crm.segment')}>
                <select
                  id="cp-segment"
                  className={retailSelectClass}
                  value={currentSegment}
                  onChange={(event) => {
                    setEditing(true);
                    setSegment(event.target.value as '' | BackendCustomerSegment);
                  }}
                >
                  <option value="">{t('adminV83.common.none')}</option>
                  {SEGMENTS.map((option) => (
                    <option key={option} value={option}>{t(`adminV83.crm.segmentMap.${option}`)}</option>
                  ))}
                </select>
              </FieldWrapper>
              <FieldWrapper htmlFor="cp-lifecycle" label={t('adminV83.crm.lifecycle')}>
                <select
                  id="cp-lifecycle"
                  className={retailSelectClass}
                  value={currentLifecycle}
                  onChange={(event) => {
                    setEditing(true);
                    setLifecycle(event.target.value as '' | BackendLifecycleStage);
                  }}
                >
                  <option value="">{t('adminV83.common.none')}</option>
                  {LIFECYCLE.map((option) => (
                    <option key={option} value={option}>{t(`adminV83.crm.lifecycleMap.${option}`)}</option>
                  ))}
                </select>
              </FieldWrapper>
              <FieldWrapper htmlFor="cp-company" label={t('adminV83.crm.company')}>
                <Input
                  id="cp-company"
                  maxLength={160}
                  value={currentCompany}
                  onChange={(event) => {
                    setEditing(true);
                    setCompany(event.target.value);
                  }}
                />
              </FieldWrapper>
              <FieldWrapper htmlFor="cp-tax" label={t('adminV83.crm.taxId')}>
                <Input
                  id="cp-tax"
                  maxLength={40}
                  value={currentTax}
                  onChange={(event) => {
                    setEditing(true);
                    setTaxId(event.target.value);
                  }}
                />
              </FieldWrapper>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={save} loading={update.isPending}>{t('adminV83.common.save')}</Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setEditing(false);
                    setSegment(data.segment ?? '');
                    setLifecycle(data.lifecycle_stage ?? '');
                    setCompany(data.company_name ?? '');
                    setTaxId(data.tax_id ?? '');
                  }}
                >
                  {t('adminV83.common.cancel')}
                </Button>
              </div>
            </div>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setSegment(data.segment ?? '');
                setLifecycle(data.lifecycle_stage ?? '');
                setCompany(data.company_name ?? '');
                setTaxId(data.tax_id ?? '');
                setEditing(true);
              }}
            >
              {t('adminV83.crm.editClassification')}
            </Button>
          )}

          <p className="text-caption text-ink-muted">{t('adminV83.crm.classificationHint')}</p>
        </div>
      )}
    </CardShell>
  );
}

/* ─── Follow-up status pill (shared with the queue page) ───────────────── */

export function FollowupStatusPill({ status }: { status: string }) {
  const { t } = useTranslation();
  const tone = status === 'completed' ? 'success' : status === 'cancelled' ? 'neutral' : status === 'in_progress' ? 'info' : 'warning';
  return (
    <StatusPill tone={tone} dot>
      {t(`adminV83.crm.followupStatus.${status}`)}
    </StatusPill>
  );
}
