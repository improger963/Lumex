<?php

namespace App\Actions\Catalog\Concerns;

use App\Exceptions\ApiException;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * Reserved-identifier rules for the catalog (V3 §05 / §06 / §08, BUG-001).
 *
 * `slug` / `sku` / `code` columns are UNIQUE in the database, but the catalog
 * rows are soft-deleting: an archived record keeps reserving its identifier
 * forever. Checking uniqueness through the default scope therefore *looks* free
 * and then dies on INSERT as an unhandled QueryException (500). Every write
 * path must resolve against `withTrashed()` so the operator gets a 409 that
 * names the clashing row instead of a stack trace.
 *
 * Two deliberate policies, one shared bug class fixed system-wide:
 *   • an identifier the operator typed is NEVER silently renamed — a clash is a
 *     409 that says whether the owner is live or archived (and offers restore);
 *   • an identifier the system derived (name → slug) may be disambiguated with
 *     a numeric suffix, but only against live rows, exactly as before.
 */
trait ResolvesReservedIdentifiers
{
    /**
     * @param  class-string<Model>  $model
     * @param  array<string, string>  $labels  column => key used in the conflict payload
     */
    protected function assertIdentifierFree(
        string $model,
        string $column,
        string $value,
        string $field,
        string $errorCode,
        ?int $ignoreId = null,
        array $labels = [],
    ): void {
        $clash = $this->scopeTrashed($model)
            ->when($ignoreId !== null, fn ($q) => $q->whereKeyNot($ignoreId))
            ->where($column, $value)
            ->first();

        if ($clash === null) {
            return;
        }

        throw new ApiException(409, $errorCode, $this->identifierTakenMessage($column, $errorCode), [
            'field' => $field,
            'value' => $value,
            'conflict' => $this->conflictPayload($clash, $labels),
        ]);
    }

    /**
     * Case/whitespace-normalised name check, also across archived rows. Names are
     * not backed by a UNIQUE index, so the refusal is the only guard.
     *
     * @param  class-string<Model>  $model
     * @param  list<string>  $columns
     * @param  array<string, string>  $labels
     */
    protected function assertNormalisedNameFree(
        string $model,
        string $name,
        string $field,
        string $errorCode,
        ?int $ignoreId = null,
        array $columns = ['id', 'name', 'slug', 'deleted_at'],
        array $labels = [],
    ): void {
        $needle = $this->normaliseName($name);

        $clash = $this->scopeTrashed($model)
            ->when($ignoreId !== null, fn ($q) => $q->whereKeyNot($ignoreId))
            ->get($columns)
            ->first(fn (Model $row) => $this->normaliseName((string) $row->getAttribute('name')) === $needle);

        if ($clash === null) {
            return;
        }

        throw new ApiException(409, $errorCode, $this->identifierTakenMessage($errorCode), [
            'field' => $field,
            'value' => $name,
            'conflict' => $this->conflictPayload($clash, $labels),
        ]);
    }

    protected function normaliseName(string $name): string
    {
        return mb_strtolower(trim(preg_replace('/\s+/u', ' ', $name) ?? $name));
    }

    /**
     * Soft-deleting models must resolve uniqueness across archived rows (the UNIQUE
     * index does); plain models have no deleted_at to widen and would fatall on
     * withTrashed().
     *
     * @param  class-string<Model>  $model
     * @return Builder<Model>
     */
    private function scopeTrashed(string $model): Builder
    {
        return in_array(SoftDeletes::class, class_uses_recursive($model), true)
            ? $model::withTrashed()
            : $model::query();
    }

    /**
     * A live clash means "edit the existing record"; an archived one means
     * "restore it or pick another identifier" — the operator must be able to
     * tell those apart, and both keep the machine code stable.
     *
     * The raw attribute map is read instead of `getAttribute()`: not every
     * catalog model soft-deletes (AttributeDefinition has no `deleted_at`
     * column at all), and asking a plain model for a missing attribute raises
     * MissingAttributeException, which turned a duplicate attribute code into
     * an HTTP 500 instead of the 409 the contract promises.
     *
     * @return array<string, mixed>
     */
    private function conflictPayload(Model $clash, array $labels): array
    {
        $attributes = $clash->getAttributes();

        $payload = [
            'id' => (string) $clash->getKey(),
            'archived' => array_key_exists('deleted_at', $attributes) && $attributes['deleted_at'] !== null,
        ];

        foreach ($labels as $column => $label) {
            $value = $attributes[$column] ?? null;
            $payload[$label] = is_scalar($value) ? (string) $value : null;
        }

        return $payload;
    }

    /**
     * The machine code is the contract; the human line follows the request locale
     * (hy/ru/en) through the catalog language files, like every other Action.
     */
    private function identifierTakenMessage(string $errorCode): string
    {
        $line = __("catalog.errors.{$errorCode}");

        return $line !== "catalog.errors.{$errorCode}" ? $line : __('catalog.errors.SLUG_TAKEN');
    }
}
