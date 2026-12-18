<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\ContentKind;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\SaveContentRequest;
use App\Http\Requests\ScheduleContentRequest;
use App\Http\Requests\StoreContentPageRequest;
use App\Http\Resources\ContentResource;
use App\Models\ContentRecord;
use App\Models\User;
use App\Services\Content\ContentCompletenessChecker;
use App\Services\Content\ContentEngine;
use App\Services\Content\SiteContentAssembler;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * CMS authoring surface (V9 §1).
 *
 * Thin by design: every rule that matters — payload safety, kind capability,
 * optimistic version guard, history snapshot, cache bust, `content.changed`
 * broadcast — lives in ContentEngine, so this controller cannot create a second
 * behaviour for the same edit. It only translates HTTP in and JSON out.
 *
 * Records are addressed by their authoring KEY (`site-info`, `hero-slides`,
 * `page:about`), not by id, because that is the identifier the editor already
 * holds and it makes a URL self-describing in an audit log. Page keys carry a
 * colon, hence the explicit `where()` pattern on every route.
 */
final class ContentController extends Controller
{
    public function __construct(
        private readonly ContentEngine $engine,
        private readonly SiteContentAssembler $assembler,
        private readonly ContentCompletenessChecker $completeness,
    ) {}

    /**
     * Hub rows for every record the actor may manage. A bare array, matching
     * `listContentRecords(kind?)` in the client contract.
     */
    public function index(Request $request): JsonResponse
    {
        $actor = $this->actor($request);
        $this->guardAnyContent($actor);
        $kind = $request->input('kind') !== null ? ContentKind::tryFrom((string) $request->input('kind')) : null;

        $rows = $this->engine->listManageable($kind, $actor);

        return response()->json(array_map(
            static fn (ContentRecord $record): array => ContentResource::listEntry($record),
            $rows,
        ));
    }

    /**
     * Editorial QA over what a visitor would currently see. Computed on read and
     * never cached: it must reflect unsaved-to-production drafts the moment they
     * are published, and the dataset is a handful of rows.
     */
    public function completeness(Request $request): JsonResponse
    {
        $this->guardAnyContent($this->actor($request));

        return response()->json(
            $this->completeness->check($this->assembler->assemble(true)),
        );
    }

    /**
     * Staff preview of the storefront aggregate, drafts included. Uncached and
     * never reachable without a session, so unpublished copy has no public path.
     */
    public function preview(Request $request): JsonResponse
    {
        $this->guardAnyContent($this->actor($request));

        return response()->json($this->assembler->assemble(true));
    }

    public function show(Request $request, string $key): JsonResponse
    {
        $actor = $this->actor($request);
        $record = $this->engine->mustFind($key);
        $this->engine->authorize($record, $actor);

        return response()->json(ContentResource::make($record)->resolve($request));
    }

    /** Retained snapshots, newest first. The engine re-checks the kind grant. */
    public function versions(Request $request, string $key): JsonResponse
    {
        $actor = $this->actor($request);

        return response()->json($this->engine->versions($key, $actor));
    }

    /**
     * Saves an authored document. This is the one write path the editor uses;
     * `status` rides along when the operator explicitly changed it.
     */
    public function update(SaveContentRequest $request, string $key): JsonResponse
    {
        $actor = $this->actor($request);

        $record = $this->engine->save(
            $key,
            (array) $request->validated('data'),
            $request->input('status') !== null ? (string) $request->input('status') : null,
            $request->schedule(),
            $request->expectedVersion(),
            $actor,
        );

        return response()->json(ContentResource::make($record)->resolve($request));
    }

    public function publish(Request $request, string $key): JsonResponse
    {
        $actor = $this->actor($request);

        $record = $this->engine->publish($key, $this->expectedVersion($request), $actor);

        return response()->json(ContentResource::make($record)->resolve($request));
    }

    public function unpublish(Request $request, string $key): JsonResponse
    {
        $actor = $this->actor($request);

        $record = $this->engine->unpublish($key, $this->expectedVersion($request), $actor);

        return response()->json(ContentResource::make($record)->resolve($request));
    }

    public function schedule(ScheduleContentRequest $request, string $key): JsonResponse
    {
        $actor = $this->actor($request);

        $record = $this->engine->schedule(
            $key,
            (string) $request->validated('publishAt'),
            $request->input('unpublishAt') !== null ? (string) $request->input('unpublishAt') : null,
            $request->expectedVersion(),
            $actor,
        );

        return response()->json(ContentResource::make($record)->resolve($request));
    }

    public function revert(Request $request, string $key): JsonResponse
    {
        $actor = $this->actor($request);

        $data = $request->validate(['version' => ['required', 'integer', 'min:1']]);
        $record = $this->engine->revert($key, (int) $data['version'], $actor);

        return response()->json(ContentResource::make($record)->resolve($request));
    }

    public function storePage(StoreContentPageRequest $request): JsonResponse
    {
        $actor = $this->actor($request);
        $record = $this->engine->createPage($request->document(), $request->desiredStatus(), $actor);

        return response()->json(ContentResource::make($record)->resolve($request), 201);
    }

    /**
     * Deletes a page by SLUG — its record key is always `page:{slug}`, derived in
     * the engine, so the URL never carries a duplicated identifier.
     */
    public function destroyPage(Request $request, string $slug): JsonResponse
    {
        $actor = $this->actor($request);
        $this->engine->deletePage(ContentKind::pageKey($slug), $actor);

        return response()->json(['deleted' => true]);
    }

    private function expectedVersion(Request $request): ?int
    {
        $value = $request->input('expectedVersion');

        return is_numeric($value) ? (int) $value : null;
    }

    private function actor(Request $request): User
    {
        /** @var User|null $user */
        $user = $request->user();

        return $user ?? throw new ApiException(401, 'UNAUTHENTICATED', 'Authentication required');
    }

    /**
     * Aggregate reads (preview, completeness) span EVERY kind, so no single
     * capability describes them and the per-record guard cannot apply. Holding any
     * content capability is the right gate: it keeps a non-editor out of draft copy
     * without inventing a thirteenth permission that would drift from
     * KIND_CAPABILITY in client/src/lib/contentRules.ts.
     */
    private function guardAnyContent(User $actor): void
    {
        foreach (ContentKind::cases() as $kind) {
            if ($actor->canPermission($kind->capability())) {
                return;
            }
        }

        throw new ApiException(403, 'FORBIDDEN', 'No content management capability');
    }
}
