<?php

namespace App\Http\Resources;

use App\Models\PaymentEvidence;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Payment evidence metadata projection (V7 §09). Evidence lives on a private
 * disk; the file path and disk are NEVER exposed through any API response —
 * only safe metadata (type, size, uploader, notes without secrets).
 *
 * @mixin PaymentEvidence
 */
final class PaymentEvidenceResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var PaymentEvidence $e */
        $e = $this->resource;

        $notes = is_array($e->notes) ? $e->notes : [];
        unset($notes['bank_reference']);

        return [
            'id' => (string) $e->id,
            'uuid' => $e->uuid,
            'mimeType' => $e->mime_type,
            'size' => $notes['size'] ?? null,
            'uploadedById' => $e->uploaded_by_id !== null ? (string) $e->uploaded_by_id : null,
            'createdAt' => $e->created_at?->toIso8601String(),
        ];
    }
}
