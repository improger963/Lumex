<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\NotificationTemplateKey;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\NotificationTemplateUpdateRequest;
use App\Http\Resources\NotificationTemplateResource;
use App\Models\NotificationTemplate;
use App\Models\User;
use App\Services\Communication\Templates;
use Illuminate\Http\JsonResponse;

/**
 * Notification copy editor (V9 §3).
 *
 * Templates are addressed by their code key (`/admin/notification-templates/order_shipped`)
 * and not by an id: the key is what the code, the seeder and this screen all already agree
 * on, and a numeric row id would make two installs show different numbers for the same
 * email.
 *
 * Saving is admin-only (`can.permission:settings` on the route), because it changes what
 * every future customer receives. Managers can read the copy and resend from the ledger —
 * they cannot rewrite the wording.
 */
final class NotificationTemplateController extends Controller
{
    public function __construct(
        private readonly Templates $templates,
    ) {}

    /**
     * @return JsonResponse list of every template, enum order, stored rows over defaults
     */
    public function index(): JsonResponse
    {
        return response()->json(
            array_map(
                static fn (NotificationTemplate $template): array => NotificationTemplateResource::wire($template),
                $this->templates->all(),
            ),
        );
    }

    public function update(NotificationTemplateUpdateRequest $request, string $key): JsonResponse
    {
        $templateKey = NotificationTemplateKey::tryFrom($key);

        if ($templateKey === null) {
            throw new ApiException(
                statusCode: 404,
                errorCode: 'NOT_FOUND',
                message: "Notification template '{$key}' does not exist",
            );
        }

        /** @var User $actor */
        $actor = $request->user();

        $saved = $this->templates->save($templateKey, $request->payload(), $actor);

        return response()->json(NotificationTemplateResource::wire($saved));
    }
}
