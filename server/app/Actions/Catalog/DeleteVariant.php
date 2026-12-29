<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
use App\Enums\AuditEvent;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use App\Support\CatalogCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Remove a variant (V3 §11). Its variant-scoped images cascade with it; the
 * parent product is untouched. Realtime + audit fire so the product page drops
 * the swatch immediately (§25).
 */
final class DeleteVariant
{
    use RecordsCatalogMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    public function handle(User $actor, Product $product, ProductVariant $variant): void
    {
        DB::transaction(function () use ($actor, $product, $variant): void {
            $sku = $variant->sku;
            $variant->delete();

            $this->emit(
                $this->request,
                AuditEvent::ProductUpdated,
                'variant.changed',
                'variant',
                (string) $variant->id,
                [(string) $product->id, (string) $variant->id],
                $actor,
                hint: ['productId' => (string) $product->id],
                auditMeta: ['sku' => $sku, 'removed' => true],
                adminOnly: true,
            );
        });

        $this->cache->forgetFamily('product');
        $this->cache->forgetFamily('search');
        $this->cache->forgetFamily('filters');
        $this->cache->forgetFamily('availability');
        $this->cache->forgetEntity('product', (string) $product->id);
    }
}
