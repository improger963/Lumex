<?php

namespace App\Actions\Order;

use App\Exceptions\ApiException;
use App\Models\CustomerAddress;
use App\Models\User;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Customer address management (Backend V6 §10).
 *
 * Owns the persistent address book: create / update / delete / set-default, all
 * strictly scoped to the authenticated owner (a customer may never read or mutate
 * another's addresses) and version-guarded for optimistic concurrency. The
 * one-default-per-user invariant is reconciled inside a transaction under a row
 * lock, since a portable partial-unique cannot be expressed across MySQL/SQLite.
 *
 * Deleting an address is a soft delete that never touches historical order
 * snapshots — orders COPY these fields at placement (§20). Nothing here invents
 * geographic data: country defaults to Armenia but every field the customer
 * supplies is stored verbatim.
 */
final class AddressActions
{
    /** @return Collection<int, CustomerAddress> */
    public function list(User $user): Collection
    {
        return CustomerAddress::query()
            ->where('user_id', $user->id)
            ->orderByDesc('is_default')
            ->orderBy('id')
            ->get();
    }

    /** @param  array<string,mixed>  $input */
    public function create(User $user, array $input): CustomerAddress
    {
        return DB::transaction(function () use ($user, $input): CustomerAddress {
            $makeDefault = (bool) ($input['is_default'] ?? false)
                || ! CustomerAddress::query()->where('user_id', $user->id)->exists();

            if ($makeDefault) {
                $this->clearDefaults($user);
            }

            $address = CustomerAddress::query()->create([
                'user_id' => $user->id,
                'label' => $input['label'] ?? null,
                'recipient_name' => $input['recipient_name'],
                'phone' => $input['phone'],
                'country' => $input['country'] ?? 'AM',
                'region' => $input['region'],
                'city' => $input['city'],
                'street' => $input['street'] ?? null,
                'building' => $input['building'] ?? null,
                'apartment' => $input['apartment'] ?? null,
                'postal_code' => $input['postal_code'] ?? null,
                'address_line' => $input['address_line'] ?? $this->render($input),
                'delivery_instructions' => $input['delivery_instructions'] ?? null,
                'is_default' => $makeDefault,
            ]);

            return $address;
        });
    }

    /**
     * @param  array<string,mixed>  $input
     */
    public function update(User $user, CustomerAddress $address, array $input, mixed $expectedVersion = null): CustomerAddress
    {
        $this->assertOwned($user, $address);
        $this->guardVersion($address, $expectedVersion);

        return DB::transaction(function () use ($user, $address, $input): CustomerAddress {
            if (! empty($input['is_default']) && ! $address->is_default) {
                $this->clearDefaults($user);
                $address->is_default = true;
            }

            foreach (['label', 'recipient_name', 'phone', 'country', 'region', 'city', 'street', 'building', 'apartment', 'postal_code', 'address_line', 'delivery_instructions'] as $f) {
                if (array_key_exists($f, $input)) {
                    $address->$f = $input[$f];
                }
            }

            if (empty($address->address_line)) {
                $address->address_line = $this->render($input);
            }

            $address->save();
            $this->bumpVersion($address);

            return $address->refresh();
        });
    }

    public function delete(User $user, CustomerAddress $address): void
    {
        $this->assertOwned($user, $address);

        DB::transaction(function () use ($user, $address): void {
            $wasDefault = (bool) $address->is_default;
            $address->delete();

            // Promote a survivor so the owner always keeps a usable default (§10).
            if ($wasDefault) {
                $next = CustomerAddress::query()->where('user_id', $user->id)->oldest('id')->first();
                $next?->forceFill(['is_default' => true])->save();
            }
        });
    }

    public function setDefault(User $user, CustomerAddress $address): CustomerAddress
    {
        $this->assertOwned($user, $address);

        return DB::transaction(function () use ($user, $address): CustomerAddress {
            $this->clearDefaults($user);
            $address->forceFill(['is_default' => true])->save();
            $this->bumpVersion($address);

            return $address->refresh();
        });
    }

    private function assertOwned(User $user, CustomerAddress $address): void
    {
        if ((int) $address->user_id !== (int) $user->id) {
            throw new ApiException(403, 'FORBIDDEN', __('checkout.errors.ADDRESS_FORBIDDEN'));
        }
    }

    private function clearDefaults(User $user): void
    {
        CustomerAddress::query()
            ->where('user_id', $user->id)
            ->where('is_default', true)
            ->lockForUpdate()
            ->get()
            ->each(fn (CustomerAddress $a) => $a->forceFill(['is_default' => false])->save());
    }

    /** Build a single-line rendering when the caller omits address_line (§10). */
    private function render(array $input): string
    {
        $parts = array_filter([
            $input['street'] ?? null,
            isset($input['building']) ? "{$input['building']}" : null,
            isset($input['apartment']) ? (string) $input['apartment'] : null,
            $input['city'] ?? null,
            $input['region'] ?? null,
        ], static fn ($v): bool => $v !== null && $v !== '');

        return implode(', ', $parts) ?: (string) ($input['city'] ?? '');
    }

    private function guardVersion(CustomerAddress $address, mixed $expectedVersion): void
    {
        if ($expectedVersion !== null && (int) $expectedVersion !== (int) $address->version) {
            throw new ApiException(409, 'VERSION_CONFLICT', __('orders.errors.VERSION_CONFLICT'));
        }
    }

    private function bumpVersion(CustomerAddress $address): void
    {
        $address->newQueryWithoutScopes()->whereKey($address->getKey())->increment('version');
    }
}
