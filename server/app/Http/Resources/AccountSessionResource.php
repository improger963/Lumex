<?php

namespace App\Http\Resources;

use App\Models\UserSession;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * `GET /auth/sessions` row shape (client `AccountSession`).
 *
 * @mixin UserSession
 */
final class AccountSessionResource extends JsonResource
{
    public function __construct(UserSession $session, private readonly string $currentSessionId)
    {
        parent::__construct($session);
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var UserSession $row */
        $row = $this->resource;

        return [
            'id' => $row->id,
            'createdAt' => $row->created_at?->toIso8601String(),
            'lastUsedAt' => $row->last_used_at?->toIso8601String(),
            'expiresAt' => $row->expires_at?->toIso8601String(),
            'ipAddress' => $row->ip_address,
            'userAgent' => $row->device_label ?? $row->user_agent,
            'current' => $row->id === $this->currentSessionId,
        ];
    }
}
