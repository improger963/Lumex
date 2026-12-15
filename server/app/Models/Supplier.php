<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * Supplier root (Backend V4 §14).
 *
 * PRIVATE business data: never joined, exposed or serialized through any
 * public surface. Duplicates are refused on the verified tax id and on the
 * lowercased name key; deactivation is preferred over deletion once purchase
 * history exists.
 */
class Supplier extends Model
{
    use SoftDeletes;

    protected $fillable = [
        'code', 'name', 'name_key', 'legal_name', 'tax_id', 'registration_info',
        'country_code', 'address', 'phone', 'email', 'website', 'payment_terms',
        'default_currency', 'lead_time_days_min', 'lead_time_days_max',
        'is_active', 'notes', 'created_by', 'updated_by',
    ];

    /** Contact details are staff-only; the whole model stays admin-side regardless. */
    protected $hidden = ['created_by', 'updated_by'];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'lead_time_days_min' => 'integer',
            'lead_time_days_max' => 'integer',
            'version' => 'integer',
        ];
    }

    /** @return HasMany<SupplierContact> */
    public function contacts(): HasMany
    {
        return $this->hasMany(SupplierContact::class);
    }

    /** @return HasMany<SupplierProduct> */
    public function supplierProducts(): HasMany
    {
        return $this->hasMany(SupplierProduct::class);
    }

    /** @return HasMany<PurchaseOrder> */
    public function purchaseOrders(): HasMany
    {
        return $this->hasMany(PurchaseOrder::class);
    }

    /**
     * @param  Builder<self>  $query
     * @return Builder<self>
     */
    public function scopeActive(Builder $query): Builder
    {
        return $query->where('is_active', true);
    }

    public static function makeNameKey(string $name): string
    {
        return mb_strtolower(trim(preg_replace('/\s+/u', ' ', $name) ?? $name));
    }

    public function hasPurchaseHistory(): bool
    {
        return $this->purchaseOrders()->exists() || $this->supplierProducts()->exists();
    }
}
