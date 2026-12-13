<?php

namespace App\Http\Resources;

use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Single implementation of the LUMEX paginated list contract
 * (docs/backend/API_CONVENTIONS.md §3), matching the shape already consumed by
 * client/src/services/http/adminUsers.ts:
 *
 *   { items, page, pageSize, total, totalPages }
 *
 * List endpoints return `PaginatedResource::encode($paginator, fn ($row) =>
 * SomeResource::make($row))` instead of hand-building envelopes, so the keys,
 * the page-size cap and the ordering stay identical across the API.
 *
 * `encode()` is deliberately not called `make()` — JsonResource::make() is
 * variadic and must keep its signature for the resource itself.
 */
class PaginatedResource extends JsonResource
{
    /**
     * @param  LengthAwarePaginator<mixed>  $paginator
     * @param  (callable(mixed): array<string, mixed>)|null  $map
     * @return array{items: array<int, mixed>, page: int, pageSize: int, total: int, totalPages: int}
     */
    public static function encode(LengthAwarePaginator $paginator, ?callable $map = null): array
    {
        $rows = $paginator->items() ?? [];

        $items = $map === null ? $rows : array_map($map, $rows);

        return [
            'items' => array_values($items),
            'page' => $paginator->currentPage(),
            'pageSize' => $paginator->perPage(),
            'total' => $paginator->total(),
            'totalPages' => $paginator->lastPage(),
        ];
    }

    public function toArray(Request $request): array
    {
        /** @var LengthAwarePaginator<mixed> $paginator */
        $paginator = $this->resource;

        return self::encode($paginator);
    }
}
