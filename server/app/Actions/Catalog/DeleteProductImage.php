<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
use App\Enums\AuditEvent;
use App\Models\Product;
use App\Models\ProductImage;
use App\Models\User;
use App\Support\CatalogCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/**
 * Detach a product image (V3 §12, reference-aware deletion).
 *
 * The DB row is removed, but the underlying file is only deleted when no other
 * image row still points at the same disk+path — so a shared/technical drawing
 * reused across variants is never pulled out from under another reference.
 */
final class DeleteProductImage
{
    use RecordsCatalogMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    public function handle(User $actor, Product $product, ProductImage $image): void
    {
        DB::transaction(function () use ($actor, $product, $image): void {
            $disk = $image->disk;
            $path = $image->path;
            $id = (int) $image->id;

            $image->delete();

            // Reference-aware: only unlink bytes nothing else points at.
            $stillReferenced = ProductImage::query()
                ->where('disk', $disk)
                ->where('path', $path)
                ->exists();
            if (! $stillReferenced && $disk === 'public') {
                Storage::disk('public')->delete($path);
            }

            $this->emit(
                $this->request,
                AuditEvent::ProductUpdated,
                'product.image_removed',
                'product_image',
                (string) $id,
                [(string) $product->id],
                $actor,
                hint: ['productId' => (string) $product->id],
                auditMeta: ['path' => $path, 'fileRemoved' => ! $stillReferenced],
                adminOnly: true,
            );
        });

        $this->cache->forgetFamily('product');
        $this->cache->forgetEntity('product', (string) $product->id);
    }
}
