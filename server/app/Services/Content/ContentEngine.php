<?php

namespace App\Services\Content;

use App\Enums\AuditEvent;
use App\Enums\ContentKind;
use App\Enums\ContentStatus;
use App\Events\ContentEvent;
use App\Exceptions\ApiException;
use App\Models\ContentRecord;
use App\Models\User;
use App\Support\SiteContentCache;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * The single CMS write path (V9 §1).
 *
 * Mirrors client/src/services/mockApiContent.ts exactly, because that file is
 * the contract the admin UI was built against:
 *
 *   - a DATA change commits a version: the previous payload is pushed to
 *     `history` newest-first, capped at ContentRecord::MAX_VERSIONS, and the
 *     version counter advances (commitContentVersion);
 *   - a LIFECYCLE change (publish / unpublish / schedule) advances the version
 *     but stores no snapshot, since the document itself did not change;
 *   - a revert replays a historical payload as a NEW version, so history is
 *     never destroyed and the trail stays linear;
 *   - every mutation authorizes by kind capability INSIDE the service, not only
 *     in the route, and emits one `content.changed` event on the public topic.
 *
 * Optimistic locking is enforced under a row lock: two editors cannot both pass
 * the version guard and then silently clobber each other.
 */
final class ContentEngine
{
    public function __construct(
        private readonly ContentDocumentValidator $validator,
        private readonly SiteContentCache $cache,
    ) {}

    // --------------------------------------------------------------- reads

    public function find(string $key): ?ContentRecord
    {
        return ContentRecord::query()->where('key', $key)->first();
    }

    /** @throws ApiException 404 NOT_FOUND */
    public function mustFind(string $key): ContentRecord
    {
        return $this->find($key) ?? throw new ApiException(
            statusCode: 404,
            errorCode: 'NOT_FOUND',
            message: "Content '{$key}' not found",
        );
    }

    /**
     * Records the actor may manage, ordered by kind then key. Filtering happens
     * here (not in the route) because authorization is per KIND: an editor with
     * `content.faq` must see the FAQ record and no other.
     *
     * @return list<ContentRecord>
     */
    public function listManageable(?ContentKind $kind, User $user): array
    {
        $rows = ContentRecord::query()
            ->when($kind !== null, fn ($query) => $query->where('kind', $kind->value))
            ->orderBy('kind')
            ->orderBy('key')
            ->get();

        return $rows
            ->filter(fn (ContentRecord $record) => $user->canPermission($record->kind->capability()))
            ->values()
            ->all();
    }

    /** @return list<array<string, mixed>> */
    public function versions(string $key, User $user): array
    {
        $record = $this->mustFind($key);
        $this->authorize($record, $user);

        return array_values($record->history ?? []);
    }

    /** @throws ApiException 403 FORBIDDEN when the kind is outside the actor's grants */
    public function authorize(ContentRecord $record, User $user): void
    {
        $capability = $record->kind->capability();

        if (! $user->canPermission($capability)) {
            throw new ApiException(
                statusCode: 403,
                errorCode: 'FORBIDDEN',
                message: "Cannot manage content kind '{$record->kind->value}'",
                details: ['requiredCapability' => $capability],
            );
        }
    }

    // ----------------------------------------------------------- mutations

    /**
     * Saves an authored payload. `$schedule` may carry `publishAt` /
     * `unpublishAt` keys; a key that is absent leaves that boundary untouched,
     * an explicit null clears it -- the same distinction the editor relies on.
     *
     * @param  array<array-key, mixed>  $data
     * @param  array<string, string|null>  $schedule
     */
    public function save(
        string $key,
        array $data,
        ?string $status,
        array $schedule,
        ?int $expectedVersion,
        User $user,
    ): ContentRecord {
        $probe = $this->mustFind($key);
        $this->authorize($probe, $user);

        $statusEnum = $status !== null ? ContentStatus::tryFrom($status) : null;

        if ($status !== null && $statusEnum === null) {
            throw new ApiException(
                statusCode: 422,
                errorCode: 'INVALID_STATUS',
                message: 'status must be draft, published or scheduled',
            );
        }

        // Validate before opening a transaction: a rejected payload must not
        // take a row lock or write an audit row.
        $clean = $this->validator->assertValid($probe->kind, $data, $probe->slug);

        $record = DB::transaction(function () use ($probe, $clean, $statusEnum, $schedule, $expectedVersion, $user): ContentRecord {
            $locked = $this->lock($probe);
            $this->guardVersion($locked, $expectedVersion);

            $this->applySchedule($locked, $schedule);

            $this->commit($locked, $clean, $statusEnum, $user);

            return $locked;
        });

        $this->announce(
            audit: AuditEvent::ContentDraftSaved,
            record: $record,
            changedFields: $this->changedTopLevel($clean, $probe->data),
            auditMeta: ['version' => $record->version, 'diff' => $this->lastDiff($record)],
            user: $user,
        );

        return $record;
    }

    /** Publishes immediately and drops any schedule window. */
    public function publish(string $key, ?int $expectedVersion, User $user): ContentRecord
    {
        return $this->lifecycle(
            $key,
            $expectedVersion,
            $user,
            status: ContentStatus::Published,
            schedule: ['publishAt' => null, 'unpublishAt' => null],
            audit: AuditEvent::ContentPublished,
        );
    }

    /** Hides a record from the storefront again (back to draft). */
    public function unpublish(string $key, ?int $expectedVersion, User $user): ContentRecord
    {
        return $this->lifecycle(
            $key,
            $expectedVersion,
            $user,
            status: ContentStatus::Draft,
            schedule: [],
            audit: AuditEvent::ContentUnpublished,
        );
    }

    /** Sets a future publish/unpublish window. */
    public function schedule(
        string $key,
        ?string $publishAt,
        ?string $unpublishAt,
        ?int $expectedVersion,
        User $user,
    ): ContentRecord {
        if ($publishAt === null || $publishAt === '') {
            throw new ApiException(
                statusCode: 422,
                errorCode: 'INVALID_DATE',
                message: 'publishAt is required to schedule a record',
            );
        }

        try {
            $from = Carbon::parse($publishAt);
        } catch (\Throwable) {
            throw new ApiException(
                statusCode: 422,
                errorCode: 'INVALID_DATE',
                message: 'publishAt is not a valid date',
            );
        }

        if ($unpublishAt !== null && $unpublishAt !== '') {
            try {
                $until = Carbon::parse($unpublishAt);
            } catch (\Throwable) {
                throw new ApiException(
                    statusCode: 422,
                    errorCode: 'INVALID_DATE',
                    message: 'unpublishAt is not a valid date',
                );
            }

            // The visibility interval is half-open, so an end equal to the start
            // would show nothing at all -- that is a typo, not a campaign.
            if ($until->lessThanOrEqualTo($from)) {
                throw new ApiException(
                    statusCode: 422,
                    errorCode: 'INVALID_DATE',
                    message: 'unpublishAt must be later than publishAt',
                );
            }
        }

        return $this->lifecycle(
            $key,
            $expectedVersion,
            $user,
            status: ContentStatus::Scheduled,
            schedule: ['publishAt' => $publishAt, 'unpublishAt' => $unpublishAt ?: null],
            audit: AuditEvent::ContentScheduled,
        );
    }

    /**
     * Replays a retained snapshot as a NEW version. The current payload is
     * itself pushed to history first, so a revert is always undoable.
     */
    public function revert(string $key, int $version, User $user): ContentRecord
    {
        $probe = $this->mustFind($key);
        $this->authorize($probe, $user);

        $target = null;

        foreach ($probe->history ?? [] as $snapshot) {
            if ((int) ($snapshot['version'] ?? 0) === $version) {
                $target = $snapshot;

                break;
            }
        }

        if ($target === null || ! isset($target['data']) || ! is_array($target['data'])) {
            throw new ApiException(
                statusCode: 404,
                errorCode: 'VERSION_NOT_FOUND',
                message: "Version {$version} not found",
            );
        }

        $record = DB::transaction(function () use ($probe, $target, $user): ContentRecord {
            $locked = $this->lock($probe);
            $this->commit($locked, (array) $target['data'], null, $user);

            return $locked;
        });

        $this->announce(
            audit: AuditEvent::ContentReverted,
            record: $record,
            changedFields: ['data'],
            auditMeta: ['revertedTo' => $version],
            user: $user,
        );

        return $record;
    }

    /**
     * Creates a static content page. Keys are derived from the slug, so a page
     * cannot be duplicated under two names.
     *
     * @param  array<array-key, mixed>  $data
     */
    public function createPage(array $data, ContentStatus $status, User $user): ContentRecord
    {
        $slug = (string) ($data['slug'] ?? '');

        if (! $this->validator->isSlug($slug)) {
            throw new ApiException(
                statusCode: 422,
                errorCode: 'CONTENT_INVALID',
                message: 'Content payload failed validation',
                details: ['fields' => ['slug' => 'Slug must be lowercase letters, digits and single hyphens']],
            );
        }

        $key = ContentKind::pageKey($slug);

        if ($this->find($key) !== null) {
            throw new ApiException(
                statusCode: 409,
                errorCode: 'CONTENT_EXISTS',
                message: "A page with slug '{$slug}' already exists",
            );
        }

        $clean = $this->validator->assertValid(ContentKind::Page, $data, $slug);

        $record = DB::transaction(function () use ($key, $slug, $clean, $status, $user): ContentRecord {
            $created = ContentRecord::query()->create([
                'key' => $key,
                'kind' => ContentKind::Page->value,
                'status' => $status->value,
                'slug' => $slug,
                'data' => $clean,
                'history' => [],
                'version' => 1,
                'updated_by' => $user->name,
                'updated_by_id' => $user->id,
            ]);

            return $created;
        });

        $this->announce(
            audit: AuditEvent::ContentPageCreated,
            record: $record,
            changedFields: ['slug'],
            auditMeta: ['slug' => $slug],
            user: $user,
        );

        return $record;
    }

    /**
     * Removes a page record. A published page is refused rather than silently
     * un-routing a live URL: unpublish first, then delete.
     */
    public function deletePage(string $key, User $user): void
    {
        $record = $this->mustFind($key);
        $this->authorize($record, $user);

        if ($record->kind !== ContentKind::Page) {
            throw new ApiException(
                statusCode: 409,
                errorCode: 'CONTENT_NOT_DELETABLE',
                message: 'Only page records can be deleted; singletons are permanent',
            );
        }

        if ($record->status === ContentStatus::Published || $record->isVisibleAt()) {
            throw new ApiException(
                statusCode: 409,
                errorCode: 'CONTENT_PUBLISHED',
                message: 'Unpublish the page before deleting it',
                details: ['status' => $record->status->value],
            );
        }

        $record->delete();

        $this->cache->forgetPublic();
        $this->announce(
            audit: AuditEvent::ContentPageDeleted,
            record: $record,
            changedFields: ['deleted'],
            auditMeta: ['key' => $record->key],
            user: $user,
        );
    }

    // ------------------------------------------------------------- internals

    /**
     * A lifecycle-only change: status and/or window move, the payload does not,
     * so no history snapshot is taken (identical to the mock's mutateContent).
     *
     * @param  array<string, string|null>  $schedule
     */
    private function lifecycle(
        string $key,
        ?int $expectedVersion,
        User $user,
        ContentStatus $status,
        array $schedule,
        AuditEvent $audit,
    ): ContentRecord {
        $probe = $this->mustFind($key);
        $this->authorize($probe, $user);

        $record = DB::transaction(function () use ($probe, $expectedVersion, $status, $schedule, $user): ContentRecord {
            $locked = $this->lock($probe);
            $this->guardVersion($locked, $expectedVersion);

            $this->applySchedule($locked, $schedule);

            $locked->status = $status;
            $locked->version = $locked->version + 1;
            $locked->updated_by = $user->name;
            $locked->updated_by_id = $user->id;
            $locked->save();

            return $locked;
        });

        $this->announce(
            audit: $audit,
            record: $record,
            changedFields: ['status'],
            auditMeta: ['status' => $status->value],
            user: $user,
        );

        return $record;
    }

    /**
     * @param  array<string, string|null>  $schedule
     */
    private function applySchedule(ContentRecord $record, array $schedule): void
    {
        if (array_key_exists('publishAt', $schedule)) {
            $record->publish_at = $schedule['publishAt'] !== null ? Carbon::parse($schedule['publishAt']) : null;
        }

        if (array_key_exists('unpublishAt', $schedule)) {
            $record->unpublish_at = $schedule['unpublishAt'] !== null ? Carbon::parse($schedule['unpublishAt']) : null;
        }
    }

    /**
     * Pushes the outgoing payload into history and writes the new one.
     *
     * @param  array<array-key, mixed>  $data
     */
    private function commit(ContentRecord $record, array $data, ?ContentStatus $status, User $user): void
    {
        $snapshot = [
            'version' => $record->version,
            'data' => $record->data,
            'diffSummary' => self::diffSummary($record->data, $data),
            'updatedAt' => $record->updated_at?->toIso8601String() ?? '',
            'updatedBy' => (string) ($record->updated_by ?? ''),
            'updatedById' => (string) ($record->updated_by_id ?? ''),
        ];

        $history = array_slice(
            array_merge([$snapshot], array_values($record->history ?? [])),
            0,
            ContentRecord::MAX_VERSIONS,
        );

        $record->data = $data;
        $record->history = $history;
        $record->version = $record->version + 1;
        $record->status = $status ?? $record->status;
        $record->updated_by = $user->name;
        $record->updated_by_id = $user->id;
        $record->save();
    }

    /**
     * Re-read the row under a write lock so the version guard means something
     * under concurrent editors (a no-op on sqlite, which tests run on).
     */
    private function lock(ContentRecord $record): ContentRecord
    {
        $locked = ContentRecord::query()->whereKey($record->getKey())->lockForUpdate()->first();

        if ($locked === null) {
            throw new ApiException(
                statusCode: 404,
                errorCode: 'NOT_FOUND',
                message: "Content '{$record->key}' no longer exists",
            );
        }

        return $locked;
    }

    private function guardVersion(ContentRecord $record, ?int $expectedVersion): void
    {
        if ($expectedVersion !== null && $expectedVersion !== $record->version) {
            throw new ApiException(
                statusCode: 409,
                errorCode: 'VERSION_CONFLICT',
                message: 'The content changed since it was loaded.',
                details: ['currentVersion' => $record->version],
            );
        }
    }

    /**
     * One dispatch does both jobs, like every other domain here: an append-only
     * audit row (RecordContentAudit) and a `content.changed` envelope on the
     * public channel, which the client maps to the `contentChanged` invalidation
     * domain. The cached aggregate is dropped in the same breath.
     */
    private function announce(
        AuditEvent $audit,
        ContentRecord $record,
        array $changedFields,
        array $auditMeta,
        User $user,
    ): void {
        $this->cache->forgetPublic();

        event(new ContentEvent(
            audit: $audit,
            entityIds: [$record->key],
            actor: $user,
            targetId: $record->key,
            hint: [
                'kind' => $record->kind->value,
                'key' => $record->key,
                'status' => $record->status->value,
                'version' => $record->version,
            ],
            changedFields: $changedFields,
            version: $record->version,
            auditMeta: $auditMeta,
            requestId: (string) request()->attributes->get('lumex_request_id'),
        ));
    }

    /** @return list<string> */
    private function changedTopLevel(array $before, mixed $after): array
    {
        $after = is_array($after) ? $after : [];
        $keys = [];

        foreach (array_unique([...array_keys($before), ...array_keys($after)]) as $key) {
            if (($before[$key] ?? null) !== ($after[$key] ?? null)) {
                $keys[] = (string) $key;
            }
        }

        sort($keys);

        return $keys;
    }

    private function lastDiff(ContentRecord $record): string
    {
        return (string) ($record->history[0]['diffSummary'] ?? '');
    }

    /**
     * Human-readable summary of what changed between two payloads -- the port of
     * `summarizeContentDiff` in client/src/lib/contentRules.ts. Locale-free and
     * deterministic so the same edit yields the same string on both sides.
     */
    public static function diffSummary(mixed $before, mixed $after): string
    {
        $b = is_array($before) ? $before : [];
        $a = is_array($after) ? $after : [];

        $keys = [];

        foreach ([...array_keys($b), ...array_keys($a)] as $key) {
            $keys[(string) $key] = true;
        }

        $keys = array_keys($keys);
        sort($keys);

        $changes = [];

        foreach ($keys as $key) {
            $previous = $b[$key] ?? null;
            $next = $a[$key] ?? null;

            if (self::deepEqual($previous, $next)) {
                continue;
            }

            $previousList = is_array($previous) && array_is_list($previous);
            $nextList = is_array($next) && array_is_list($next);

            if ($previousList || $nextList) {
                $changes[] = sprintf(
                    '%s (%d→%d)',
                    $key,
                    $previousList ? count((array) $previous) : 0,
                    $nextList ? count((array) $next) : 0,
                );

                continue;
            }

            if (! array_key_exists($key, $a)) {
                $changes[] = "{$key} removed";
            } elseif (! array_key_exists($key, $b)) {
                $changes[] = "{$key} added";
            } else {
                $changes[] = "{$key} changed";
            }
        }

        return $changes !== [] ? implode(', ', $changes) : 'no field changes';
    }

    private static function deepEqual(mixed $a, mixed $b): bool
    {
        if ($a === $b) {
            return true;
        }

        if (! is_array($a) || ! is_array($b) || array_is_list($a) !== array_is_list($b)) {
            return false;
        }

        return json_encode($a, JSON_UNESCAPED_UNICODE) === json_encode($b, JSON_UNESCAPED_UNICODE);
    }
}
