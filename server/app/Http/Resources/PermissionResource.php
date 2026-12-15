<?php

namespace App\Http\Resources;

use App\Models\Permission;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin Permission
 */
final class PermissionResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var Permission $row */
        $row = $this->resource;

        return [
            'id' => (string) $row->id,
            'name' => $row->name,
            'domain' => $row->domain,
            'description' => $row->description,
        ];
    }
}
