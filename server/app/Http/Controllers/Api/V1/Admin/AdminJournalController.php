<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\JournalSourceDomain;
use App\Enums\PostingDirection;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\JournalPostRequest;
use App\Http\Requests\ReverseJournalEntryRequest;
use App\Http\Resources\FinancialJournalEntryResource;
use App\Http\Resources\PaginatedResource;
use App\Models\FinancialJournalEntry;
use App\Models\User;
use App\Services\Finance\FinanceEngine;
use App\Services\Finance\JournalLineDraft;
use App\Services\Finance\JournalPosting;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/**
 * Journal console (Backend V8 §09 / §10 / §32 / §61). Read the authoritative
 * double-entry ledger, post operator-authored entries and reverse them — always
 * through the FinanceEngine so balance (§09), idempotency (§10), period (§34) and
 * immutability (§09) invariants hold. There is deliberately no edit/delete verb:
 * a posted entry is corrected only by a compensating reversal (§32).
 */
final class AdminJournalController extends Controller
{
    public function __construct(private readonly FinanceEngine $engine) {}

    /** GET /admin/finance/journal — filterable, paginated entries. */
    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', FinancialJournalEntry::class);

        // The resource projects account code/name per line, so the nested
        // relation must be eager-loaded here too — lazy loading is disabled.
        $query = FinancialJournalEntry::query()->with('lines.account');
        if (($status = $request->input('status')) !== null && $status !== '') {
            $query->where('status', $status);
        }
        if (($domain = $request->input('sourceDomain')) !== null && $domain !== '') {
            $query->where('source_domain', $domain);
        }
        if (($periodId = $request->input('periodId')) !== null && $periodId !== '') {
            $query->where('financial_period_id', (int) $periodId);
        }
        if (! empty($request->input('from'))) {
            $query->whereDate('posted_at', '>=', $request->input('from'));
        }
        if (! empty($request->input('to'))) {
            $query->whereDate('posted_at', '<=', $request->input('to'));
        }
        if (($q = trim((string) $request->input('q', ''))) !== '') {
            $like = '%'.addcslashes($q, '%_\\').'%';
            $query->where(fn ($w) => $w->where('entry_number', 'like', $like)->orWhere('description', 'like', $like));
        }
        $query->orderByDesc('posted_at')->orderByDesc('id');

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (FinancialJournalEntry $e) => FinancialJournalEntryResource::make($e)->resolve($request),
        ));
    }

    /** GET /admin/finance/journal/{entry} */
    public function show(Request $request, FinancialJournalEntry $entry): JsonResponse
    {
        $this->authorize('view', $entry);
        $entry->load('lines.account');

        return response()->json(FinancialJournalEntryResource::make($entry, detail: true)->resolve($request));
    }

    /** POST /admin/finance/journal — operator-authored balanced entry (§32). */
    public function store(JournalPostRequest $request): JsonResponse
    {
        $this->authorize('create', FinancialJournalEntry::class);
        /** @var User $actor */
        $actor = $request->user();

        $posting = $this->buildPosting($request);
        $result = $this->engine->post($posting, $actor);

        $entry = $result['entry'];
        $entry->load('lines.account');

        return response()->json(
            FinancialJournalEntryResource::make($entry, detail: true)->resolve($request)
            + ['replayed' => $result['replayed']],
            $result['replayed'] ? 200 : 201,
        );
    }

    /** POST /admin/finance/journal/preview — §59 dry-run; validates without writing. */
    public function preview(JournalPostRequest $request): JsonResponse
    {
        $this->authorize('create', FinancialJournalEntry::class);

        $out = $this->engine->preview($this->buildPosting($request));

        return response()->json($out + ['would_post' => $out['balanced']]);
    }

    /** POST /admin/finance/journal/{entry}/reverse — compensating reversal (§32). */
    public function reverse(ReverseJournalEntryRequest $request, FinancialJournalEntry $entry): JsonResponse
    {
        $this->authorize('reverse', $entry);
        /** @var User $actor */
        $actor = $request->user();

        $result = $this->engine->reverse($entry, $actor, (string) $request->input('reason', ''));
        $reversal = $result['entry'];
        $reversal->load('lines.account');

        return response()->json(
            FinancialJournalEntryResource::make($reversal, detail: true)->resolve($request)
            + ['replayed' => $result['replayed']],
        );
    }

    /** Assemble the immutable JournalPosting from validated request lines. */
    private function buildPosting(JournalPostRequest $request): JournalPosting
    {
        $data = $request->validated();
        $domain = JournalSourceDomain::from((string) ($data['sourceDomain'] ?? JournalSourceDomain::Manual->value));

        // Commerce-sourced postings must originate from their own engines (§06).
        if (! in_array($domain, [JournalSourceDomain::Manual, JournalSourceDomain::Adjustment, JournalSourceDomain::Opening], true)) {
            throw new ApiException(422, 'SOURCE_DOMAIN_FORBIDDEN', 'This endpoint only accepts manual, adjustment or opening postings.');
        }

        $postedAt = ! empty($data['postedAt']) ? Carbon::parse($data['postedAt']) : null;

        $posting = new JournalPosting(
            sourceDomain: $domain,
            sourceEventId: $request->sourceEventId(),
            currency: $data['currency'] ?? config('lumex.pricing.currency', 'AMD'),
            postedAt: $postedAt,
            sourceRecordType: 'manual_entry',
            description: $data['description'] ?? null,
        );

        foreach ($data['lines'] as $line) {
            $posting->line(new JournalLineDraft(
                accountId: (int) $line['accountId'],
                direction: PostingDirection::from((string) $line['direction']),
                amountMinor: (int) $line['amountMinor'],
                financialAccountId: isset($line['financialAccountId']) ? (int) $line['financialAccountId'] : null,
                memo: $line['memo'] ?? null,
            ));
        }

        return $posting;
    }
}
