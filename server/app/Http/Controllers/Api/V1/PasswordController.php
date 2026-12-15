<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\ChangePassword;
use App\Actions\RequestPasswordReset;
use App\Actions\ResetPassword;
use App\Http\Controllers\Controller;
use App\Http\Requests\ChangePasswordRequest;
use App\Http\Requests\ForgotPasswordRequest;
use App\Http\Requests\ResetPasswordRequest;
use App\Http\Resources\UserResource;
use App\Models\User;
use Illuminate\Http\JsonResponse;

/**
 * Password lifecycle (identity §05, §13, §15).
 *
 * POST /auth/password/change  — authenticated, keeps current session alive.
 * POST /auth/password/forgot  — public, enumeration-safe (always 202 shape).
 * POST /auth/password/reset   — public, consumes the single-use token.
 */
final class PasswordController extends Controller
{
    public function __construct(
        private readonly ChangePassword $change,
        private readonly RequestPasswordReset $forgot,
        private readonly ResetPassword $reset,
    ) {}

    public function change(ChangePasswordRequest $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();

        $updated = $this->change->handle(
            $user,
            (string) $request->validated('currentPassword'),
            (string) $request->validated('newPassword'),
        );

        return response()->json([
            'user' => UserResource::make($updated)->resolve($request),
        ]);
    }

    public function forgot(ForgotPasswordRequest $request): JsonResponse
    {
        $result = $this->forgot->handle((string) $request->validated('email'));

        // Always 202 with the same body regardless of whether the email
        // existed, so the endpoint cannot be used as an oracle (identity §13).
        return response()->json([
            'message' => __('auth.reset_requested'),
            'delivery' => $result['delivery'],
        ], 202);
    }

    public function reset(ResetPasswordRequest $request): JsonResponse
    {
        $user = $this->reset->handle(
            (string) $request->validated('token'),
            (string) $request->validated('password'),
        );

        return response()->json([
            'user' => UserResource::make($user)->resolve($request),
            'message' => __('auth.password_reset_done'),
        ]);
    }
}
