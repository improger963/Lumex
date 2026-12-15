<?php

namespace App\Http\Resources;

use App\Models\Supplier;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Supplier projection (V4 §15 / §23). Confidential commercial data — this is
 * admin-channel only. The legacy storefront `Supplier` shape (contactPerson,
 * active) is mirrored from the structured fields so the existing purchases UI
 * keeps working while richer contact/currency detail is available to new screens.
 *
 * @mixin Supplier
 */
final class SupplierResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var Supplier $s */
        $s = $this->resource;
        $primary = $s->contacts?->firstWhere('is_primary', true) ?? $s->contacts?->first();

        return [
            'id' => (string) $s->id,
            'code' => $s->code,
            'name' => $s->name,
            'legalName' => $s->legal_name,
            'taxId' => $s->tax_id,
            'registrationInfo' => $s->registration_info,
            'countryCode' => $s->country_code,
            'address' => $s->address,
            'phone' => $s->phone,
            'email' => $s->email,
            'website' => $s->website,
            'paymentTerms' => $s->payment_terms,
            'defaultCurrency' => $s->default_currency,
            'leadTimeDaysMin' => $s->lead_time_days_min !== null ? (int) $s->lead_time_days_min : null,
            'leadTimeDaysMax' => $s->lead_time_days_max !== null ? (int) $s->lead_time_days_max : null,
            'active' => (bool) $s->is_active,
            'notes' => $s->notes,
            // Legacy-compatible convenience fields.
            'contactPerson' => $primary?->name ?? '',
            'contacts' => $s->contacts?->map(fn ($c): array => [
                'id' => (string) $c->id,
                'name' => $c->name,
                'role' => $c->role,
                'phone' => $c->phone,
                'email' => $c->email,
                'isPrimary' => (bool) $c->is_primary,
                'note' => $c->note,
            ])->all(),
            'version' => (int) $s->version,
            'createdAt' => $s->created_at?->toIso8601String(),
            'updatedAt' => $s->updated_at?->toIso8601String(),
        ];
    }
}
