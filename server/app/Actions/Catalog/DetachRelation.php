<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
use App\Enums\AuditEvent;
use App\Models\ProductRelation;
use App\Models\User;
use App\Support\CatalogCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Remove a product relationship edge (V3 §13). Both endpoint product caches are
 * busted so the recommendation rail refreshes; nothing about either product's own
 * data changes.
 */
final class DetachRelation
{
    use RecordsCatalogMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    public function handle(User $actor, ProductRelation $relation): void
    {
        DB::transaction(function () use ($actor, $relation): void {
            $sourceId = (int) $relation->source_product_id;
            $targetId = (int) $relation->target_product_id;
            $id = (int) $relation->id;
            $relation->delete();

            $this->emit(
                $this->request,
                AuditEvent::ProductUpdated,
                'product.unrelated',
                'product_relation',
                (string) $id,
                [(string) $sourceId, (string) $targetId],
                $actor,
                auditMeta: ['source' => $sourceId, 'target' => $targetId, 'removed' => true],
                adminOnly: true,
            );

            $this->cache->forgetEntity('product', (string) $sourceId);
            $this->cache->forgetEntity('product', (string) $targetId);
            $this->cache->forgetFamily('product');
        });
    }
}
