<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\VerifyEmailAction;
use App\Http\Controllers\Controller;
use App\Http\Requests\ResendVerificationRequest;
use App\Http\Requests\VerifyEmailRequest;
use App\Http\Resources\UserResource;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Email verification (identity §12).
 *
 * GET  /auth/email/verify           — current status of the signed-in user
 * POST /auth/email/verify           — SPA consumes a token in the body
 * POST /auth/email/resend           — request a new token (any email, no leak)
 * GET  /auth/email/verify/{id}/{hash} — Laravel signed URL fallback
 */
final class EmailVerificationController extends Controller
{
    public function __construct(private readonly VerifyEmailAction $verifier) {}

    public function status(Request $request): JsonResponse
    {
        /** @var User|null $user */
        $user = $request->user();

        return response()->json([
            'emailVerified' => $user?->hasVerifiedEmail() ?? false,
            'email' => $user?->email,
        ]);
    }

    public function verify(VerifyEmailRequest $request): JsonResponse
    {
        $user = $this->verifier->consume((string) $request->validated('token'));

        return response()->json([
            'user' => UserResource::make($user)->resolve($request),
            'message' => __('auth.notifications.verify_subject'),
        ]);
    }

    public function resend(ResendVerificationRequest $request): JsonResponse
    {
        $email = mb_strtolower(trim((string) $request->validated('email')));
        $user = User::query()->where('email', $email)->first();

        // Same response whether the account exists or not (enumeration-safe).
        if ($user instanceof User) {
            $this->verifier->requestToken($user);
        }

        return response()->json(['message' => __('auth.reset_requested')], 202);
    }

    /**
     * Laravel signed URL handler: GET /auth/email/verify/{id}/{hash}.
     * The route is wrapped by the framework `signed` middleware, which
     * validates the signature + expiry and aborts with 403 on failure.
     */
    public function verifySigned(Request $request, int $id, string $hash): JsonResponse
    {
        $user = $this->verifier->consumeByUserId($id);

        return response()->json([
            'user' => UserResource::make($user)->resolve($request),
            'message' => __('auth.notifications.verify_subject'),
        ]);
    }
}
