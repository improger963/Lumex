<?php

namespace App\Actions\Procurement;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\Supplier;
use App\Models\User;
use App\Support\CatalogCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Create or update a supplier (V4 §14).
 *
 * Suppliers are real operational records entered by authorized staff — the
 * action never invents names, tax ids or lead times. Deduplication runs on the
 * verified tax identifier where provided plus the lowercase name key; both
 * are unique columns. Contact lists replace wholesale with a single primary
 * contact. Everything here is strictly admin-side; no public surface reads it.
 */
final class UpsertSupplier
{
    use RecordsInventoryMutation;

    private const FIELDS = [
        'code', 'name', 'legal_name', 'tax_id', 'registration_info', 'country_code',
        'address', 'phone', 'email', 'website', 'payment_terms', 'default_currency',
        'lead_time_days_min', 'lead_time_days_max', 'is_active', 'notes',
    ];

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    /**
     * @param  array<string, mixed>  $input
     * @return array{supplier: Supplier, created: bool}
     */
    public function handle(User $actor, ?Supplier $supplier, array $input): array
    {
        $name = trim((string) ($input['name'] ?? ''));
        if ($name === '') {
            throw new ApiException(422, 'SUPPLIER_NAME_REQUIRED', __('procurement.errors.SUPPLIER_NAME_REQUIRED'));
        }

        $nameKey = Supplier::makeNameKey($name);
        $taxId = trim((string) ($input['tax_id'] ?? '')) ?: null;

        $result = DB::transaction(function () use ($actor, $supplier, $input, $name, $nameKey, $taxId) {
            $dupQuery = Supplier::withTrashed()->where('id', '!=', $supplier?->id);

            if ($dupQuery->clone()->where('name_key', $nameKey)->exists()) {
                throw new ApiException(422, 'SUPPLIER_NAME_TAKEN', __('procurement.errors.SUPPLIER_NAME_TAKEN'));
            }
            if ($taxId !== null && Supplier::withTrashed()->where('tax_id', $taxId)->where('id', '!=', $supplier?->id)->exists()) {
                throw new ApiException(422, 'SUPPLIER_TAX_ID_TAKEN', __('procurement.errors.SUPPLIER_TAX_ID_TAKEN'));
            }

            $data = array_intersect_key($input, array_flip(self::FIELDS));
            $data['name'] = $name;
            $data['name_key'] = $nameKey;
            $data['tax_id'] = $taxId;
            $data['updated_by'] = $actor->id;

            if ($supplier === null) {
                $data['created_by'] = $actor->id;
                $supplier = Supplier::query()->create($data);
            } else {
                /** @var Supplier $supplier */
                $supplier = Supplier::query()->whereKey($supplier->id)->lockForUpdate()->firstOrFail();
                $supplier->fill($data)->save();
            }

            if (array_key_exists('contacts', $input)) {
                $supplier->contacts()->delete();
                $primaryTaken = false;
                foreach ($input['contacts'] as $contact) {
                    $contactName = trim((string) ($contact['name'] ?? ''));
                    if ($contactName === '') {
                        continue;
                    }
                    $isPrimary = (bool) ($contact['isPrimary'] ?? false);
                    if ($isPrimary && $primaryTaken) {
                        $isPrimary = false;
                    }
                    $primaryTaken = $primaryTaken || $isPrimary;

                    $supplier->contacts()->create([
                        'name' => $contactName,
                        'role' => $contact['role'] ?? null,
                        'phone' => $contact['phone'] ?? null,
                        'email' => $contact['email'] ?? null,
                        'is_primary' => $isPrimary,
                        'note' => $contact['note'] ?? null,
                    ]);
                }
            }

            $this->bumpVersion($supplier);

            return [$supplier->load('contacts'), $supplier->wasRecentlyCreated];
        });

        $this->emit(
            $this->request,
            $result[1] ? AuditEvent::SupplierCreated : AuditEvent::SupplierUpdated,
            'supplier.updated',
            'supplier',
            (string) $result[0]->id,
            [],
            $actor,
            hint: [],
            changedFields: ['supplier'],
            // Contact detail is staff-only PII — audit records only that it changed.
            auditMeta: ['name' => $result[0]->name, 'created' => $result[1]],
        );

        $this->invalidateInventory($this->cache, ['supplier']);

        return ['supplier' => $result[0], 'created' => $result[1]];
    }
}
