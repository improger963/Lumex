<?php

namespace App\Http\Resources;

use App\Models\Role;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin Role
 */
final class RoleResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var Role $row */
        $row = $this->resource;

        $permissions = $row->relationLoaded('permissions')
            ? $row->permissions->pluck('name')->all()
            : $row->permissions()->pluck('name')->all();

        return [
            'id' => (string) $row->id,
            'name' => $row->name,
            'label' => $row->label,
            'description' => $row->description,
            'isSystem' => $row->is_system,
            'isActive' => $row->is_active,
            'permissions' => $permissions,
        ];
    }
}
