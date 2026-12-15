<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\Product;
use App\Models\ProductImage;
use App\Models\User;
use App\Support\CatalogCache;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Attach a product image (V3 §12).
 *
 * Accepts either an authorised upload — already validated as a real image by
 * ProductImageRequest (MIME whitelist + signature check + size/pixel caps) — or a
 * reference to an existing public-disk path. Uploaded bytes go to the public disk
 * under a safe generated path (never the client filename); intrinsic dimensions
 * and byte size are read server-side, not trusted from the request. The
 * existing LumexImage architecture on the frontend is preserved (this only feeds
 * it URLs).
 */
final class AddProductImage
{
    use RecordsCatalogMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    /**
     * @param  array<string, mixed>  $input
     */
    public function handle(User $actor, Product $product, array $input): ProductImage
    {
        $image = DB::transaction(function () use ($actor, $product, $input): ProductImage {
            $file = $input['file'] ?? null;

            if ($file instanceof UploadedFile) {
                $record = $this->storeUpload($product, $file);
            } else {
                $path = (string) ($input['path'] ?? '');
                if ($path === '' || ! $this->isSafePath($path)) {
                    throw new ApiException(422, 'BAD_REQUEST', __('catalog.errors.UNSAFE_URL'));
                }
                $record = ['disk' => 'public', 'path' => ltrim($path, '/')];
            }

            $image = ProductImage::query()->create([
                'product_id' => $product->id,
                'variant_id' => isset($input['variantId']) ? (int) $input['variantId'] : null,
                'disk' => $record['disk'],
                'path' => $record['path'],
                'type' => $input['type'] ?? 'gallery',
                'alt' => $this->altMap($input),
                'width' => $record['width'] ?? null,
                'height' => $record['height'] ?? null,
                'bytes' => $record['bytes'] ?? null,
                'mime' => $record['mime'] ?? null,
                'sort_order' => (int) ($input['order'] ?? 0),
                'source_url' => $input['sourceUrl'] ?? null,
            ]);

            $this->emit(
                $this->request,
                AuditEvent::ProductUpdated,
                'product.image_added',
                'product_image',
                (string) $image->id,
                [(string) $product->id],
                $actor,
                hint: ['productId' => (string) $product->id, 'type' => $image->type],
                auditMeta: ['path' => $image->path],
                adminOnly: ! $product->isPublished(),
            );

            return $image;
        });

        $this->bump($product);

        return $image;
    }

    /**
     * @return array{disk:string, path:string, width:?int, height:?int, bytes:?int, mime:?string}
     */
    private function storeUpload(Product $product, UploadedFile $file): array
    {
        $ext = Str::lower((string) $file->getClientOriginalExtension()) ?: 'jpg';
        $path = 'products/'.$product->id.'/'.(string) Str::uuid().'.'.$ext;

        $stream = fopen($file->getRealPath(), 'rb');
        Storage::disk('public')->put($path, $stream);
        if (is_resource($stream)) {
            fclose($stream);
        }

        $width = null;
        $height = null;
        $info = @getimagesize($file->getRealPath());
        if (is_array($info)) {
            $width = $info[0] !== false ? (int) $info[0] : null;
            $height = $info[1] !== false ? (int) $info[1] : null;
        }

        return [
            'disk' => 'public',
            'path' => $path,
            'width' => $width,
            'height' => $height,
            'bytes' => Storage::disk('public')->exists($path) ? (int) Storage::disk('public')->size($path) : null,
            'mime' => $file->getClientMimeType(),
        ];
    }

    /**
     * Guard against path traversal / absolute references on the supplied path.
     */
    private function isSafePath(string $path): bool
    {
        return ! Str::contains($path, ['..', "\0"]) && ! Str::startsWith($path, ['/', 'http']);
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, string>
     */
    private function altMap(array $input): array
    {
        $alt = (array) ($input['alt'] ?? []);

        return [
            'hy' => (string) ($alt['hy'] ?? ''),
            'ru' => (string) ($alt['ru'] ?? ''),
        ];
    }

    public function bump(Product $product): void
    {
        $this->cache->forgetFamily('product');
        $this->cache->forgetEntity('product', (string) $product->id);
    }
}
