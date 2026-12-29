<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsInventory;
use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\Product;
use App\Models\ProductVariant;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One live cart line (§04/§09). Wraps a CartEngine quote line:
 * {type,id,qty,_item,_meta} joined with its PriceQuote line so every amount is
 * the server-derived value — never the browser's. The advisory quoted_* cache on
 * the row is NOT emitted; totals always come from the fresh quotation (§08).
 *
 * @mixin array<string,mixed>
 */
final class CartItemResource extends JsonResource
{
    use FormatsInventory;
    use FormatsMoney;

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var array<string,mixed> $line */
        $line = $this->resource;
        $item = $line['_item'] ?? null;
        $meta = $line['_meta'] ?? [];
        $quoted = $line['quoted'] ?? null;
        /** @var Product|null $product */
        $product = $meta['product'] ?? null;
        /** @var ProductVariant|null $variant */
        $variant = $meta['variant'] ?? null;
        $images = $product?->images ?? collect();
        $image = $variant === null
            ? $images->whereNull('variant_id')->first()
            : $images->where('variant_id', $variant->id)->first() ?? $images->whereNull('variant_id')->first();

        return [
            'id' => $item?->id !== null ? (string) $item->id : null,
            'sellableType' => (string) $line['type'],
            'sellableId' => (string) $line['id'],
            'productId' => $product?->id !== null ? (string) $product->id : ($item?->product_id !== null ? (string) $item->product_id : null),
            'variantId' => $variant?->id !== null ? (string) $variant->id : null,
            'name' => $product?->translationValue('name'),
            'sku' => $variant?->sku ?? $product?->sku,
            'image' => $image?->path,
            'unit' => (string) ($meta['unit'] ?? 'pcs'),
            'quantity' => $this->qty($line['qty']),
            'maxQty' => $item?->max_qty_per_line !== null ? $this->qty($item->max_qty_per_line) : null,
            'unitPrice' => $quoted !== null ? $this->major((int) $quoted['unit_final_minor']) : null,
            'unitBase' => $quoted !== null ? $this->major((int) $quoted['unit_base_minor']) : null,
            'lineTotal' => $quoted !== null ? $this->major((int) $quoted['line_total_minor']) : null,
            'lineDiscount' => $quoted !== null ? $this->major((int) $quoted['line_discount_minor']) : null,
            'cartAllocation' => $quoted !== null ? $this->major((int) $quoted['cart_discount_minor']) : null,
            'promotionId' => $quoted['promotion_id'] ?? null,
        ];
    }
}
