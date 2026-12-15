<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\Product;
use App\Models\ProductRelation;
use App\Models\User;
use App\Support\CatalogCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Create a product relationship (V3 §13).
 *
 * Self-references and duplicate (source, target, type) edges are refused —
 * the unique index is the backstop, the Action gives the stable error code.
 * `is_verified` marks a manufacturer/technically-confirmed link; only verified
 * rows may later be surfaced as "compatible" to shoppers, and compatibility is
 * never inferred from category similarity (that stays a §13 rule, not code here).
 */
final class AttachRelation
{
    use RecordsCatalogMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    /**
     * @param  array<string, mixed>  $input
     */
    public function handle(User $actor, Product $source, array $input): ProductRelation
    {
        $targetId = (int) $input['targetProductId'];
        if ($targetId === (int) $source->id) {
            throw new ApiException(422, 'SELF_REFERENCE', __('catalog.errors.SELF_REFERENCE'));
        }
        if (Product::query()->whereKey($targetId)->doesntExist()) {
            throw new ApiException(422, 'NOT_FOUND', __('catalog.errors.NOT_FOUND'));
        }

        $relationType = (string) $input['relationType'];
        if (ProductRelation::query()
            ->where('source_product_id', $source->id)
            ->where('target_product_id', $targetId)
            ->where('relation_type', $relationType)->exists()) {
            throw new ApiException(409, 'DUPLICATE_RELATION', __('catalog.errors.DUPLICATE_RELATION'));
        }

        $relation = DB::transaction(function () use ($actor, $source, $targetId, $input, $relationType): ProductRelation {
            $notes = null;
            if (isset($input['compatibilityNotes']) && is_array($input['compatibilityNotes'])) {
                $notes = array_filter([
                    'hy' => (string) ($input['compatibilityNotes']['hy'] ?? ''),
                    'ru' => (string) ($input['compatibilityNotes']['ru'] ?? ''),
                ], fn ($v) => $v !== '');
            }

            $created = ProductRelation::query()->create([
                'source_product_id' => $source->id,
                'target_product_id' => $targetId,
                'relation_type' => $relationType,
                'is_directional' => (bool) ($input['isDirectional'] ?? true),
                'is_verified' => (bool) ($input['isVerified'] ?? false),
                'is_active' => (bool) ($input['isActive'] ?? true),
                'priority' => (int) ($input['priority'] ?? 0),
                'compatibility_notes' => $notes ?: null,
                'verification_source' => $input['verificationSource'] ?? null,
            ]);

            $this->emit(
                $this->request,
                AuditEvent::ProductUpdated,
                'product.related',
                'product_relation',
                (string) $created->id,
                [(string) $source->id, (string) $targetId],
                $actor,
                hint: ['productId' => (string) $source->id, 'type' => $relationType],
                auditMeta: ['target' => $targetId, 'type' => $relationType, 'verified' => $created->is_verified],
                adminOnly: true,
            );

            return $created;
        });

        $this->cache->forgetEntity('product', (string) $source->id);
        $this->cache->forgetEntity('product', (string) $targetId);
        $this->cache->forgetFamily('product');

        return $relation;
    }
}
