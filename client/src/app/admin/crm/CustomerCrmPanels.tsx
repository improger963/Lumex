import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Plus, StickyNote, Trash2, Pin } from 'lucide-react';
import { retailSelectClass } from '../../../components/admin/RetailFormGuard';
import { ErrorState } from '../../../components/common/ErrorState';
import { FieldWrapper } from '../../../components/common/FieldWrapper';
import { Button } from '../../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/card';
import { Textarea } from '../../../components/ui/textarea';
import {
  useCreateCustomerNote,
  useCustomerNotes,
  useDeleteCustomerNote,
  useTogglePinCustomerNote,
} from '../../../features/admin';
import { formatShortDate } from '../../../lib/utils';
import type { Locale } from '../../../services/types';
import type { BackendNoteKind } from '../../../services/http/crm';

/**
 * The customer record's internal notes card.
 *
 * This card only ever renders for a linked customer in backend transport: the
 * IndexedDB demo keeps its own lightweight note field and has no server row to
 * attach a note to, so nothing here is simulated locally.
 *
 * Phase 04 §2 — the tag, classification and follow-up-status cards retired
 * with the advanced CRM; simple internal notes are the retained surface.
 */

const NOTE_KINDS: BackendNoteKind[] = ['note', 'call', 'meeting', 'email'];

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