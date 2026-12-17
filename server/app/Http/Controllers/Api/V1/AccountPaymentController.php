<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Payment\Concerns\RecordsCommerceMutation;
use App\Actions\Payment\UploadPaymentEvidence;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\InitiatePaymentRequest;
use App\Http\Requests\UploadPaymentEvidenceRequest;
use App\Http\Resources\PaymentEvidenceResource;
use App\Http\Resources\PaymentIntentResource;
use App\Http\Resources\PaymentMethodResource;
use App\Models\Order;
use App\Models\PaymentIntent;
use App\Models\User;
use App\Services\Payments\PaymentEngine;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use RuntimeException;

/**
 * Customer payment self-service (Backend V7 §08/§09/§12). A shopper sees only
 * their OWN orders' payment surface: eligible methods, intent status and
 * private evidence upload. Confirmation is NEVER customer work — cash/bank
 * reconciliation is staff-side (§08/§09). Amounts always come from the
 * immutable order snapshot inside PaymentEngine (§05).
 */
final class AccountPaymentController extends Controller
{
    use RecordsCommerceMutation;

    public function __construct(
        private readonly PaymentEngine $payments,
        private readonly UploadPaymentEvidence $uploadEvidence,
    ) {}

    /** GET /account/orders/{order}/payment-methods — eligible methods only (§06). */
    public function methods(Request $request, Order $order): JsonResponse
    {
        $this->authorize('view', $order);

        /** @var User $user */
        $user = $request->user();
        $methods = $this->payments->eligibleMethods($order, $user);

        $body = [
            'methods' => PaymentMethodResource::collection($methods)->resolve($request),
        ];

        // Bank details are the customer's transfer instructions (§09) — only
        // when bank transfer is actually eligible, and never with empty fields.
        if ($methods->firstWhere('code', 'bank_transfer') !== null) {
            $details = array_filter((array) config('lumex.payments.bank_details', []));
            if ($details !== []) {
                $body['bankDetails'] = $details;
            }
        }

        return response()->json($body);
    }

    /** POST /account/orders/{order}/payments — initiate (or reuse) an intent (§12). */
    public function initiate(InitiatePaymentRequest $request, Order $order): JsonResponse
    {
        $this->authorize('view', $order);

        /** @var User $user */
        $user = $request->user();
        $methodCode = (string) $request->validated('methodCode');

        $eligible = $this->payments->eligibleMethods($order, $user)
            ->firstWhere('code', $methodCode);

        if ($eligible === null) {
            throw new ApiException(422, 'METHOD_NOT_ELIGIBLE', 'Payment method is not available for this order.');
        }

        $intent = $this->payments->initiatePayment($order, $methodCode, $user);

        $this->emitCommerce(
            AuditEvent::PaymentIntentInitiated,
            'payment.intent.initiated',
            [$intent->id],
            $user,
            targetType: 'payment_intent',
            targetId: (string) $intent->id,
            hint: ['orderId' => (string) $order->id, 'methodCode' => $methodCode, 'status' => $intent->status],
            auditMeta: ['order_id' => (string) $order->id, 'method_code' => $methodCode],
            customerUserId: $order->user_id,
            request: $request,
        );

        return response()->json([
            'intent' => PaymentIntentResource::make($intent)->resolve($request),
        ], 201);
    }

    /** GET /account/orders/{order}/payments — the order's intent history (§12). */
    public function index(Request $request, Order $order): JsonResponse
    {
        $this->authorize('view', $order);

        $intents = PaymentIntent::query()
            ->where('order_id', $order->id)
            ->latest('id')
            ->get();

        return response()->json([
            'intents' => PaymentIntentResource::collection($intents)->resolve($request),
        ]);
    }

    /**
     * POST /account/orders/{order}/payments/evidence — private bank transfer
     * proof (§09). Upload never confirms payment; the file path is never echoed.
     */
    public function uploadEvidenceAction(UploadPaymentEvidenceRequest $request, Order $order): JsonResponse
    {
        $this->authorize('view', $order);

        /** @var User $user */
        $user = $request->user();

        // Evidence attaches to the newest open intent of this order (§09).
        $intent = PaymentIntent::query()
            ->where('order_id', $order->id)
            ->whereIn('status', ['created', 'authorized'])
            ->latest('id')
            ->first();

        if ($intent === null) {
            throw new ApiException(422, 'NO_OPEN_INTENT', 'There is no open payment to attach evidence to.');
        }

        $this->authorize('uploadEvidence', $intent);

        try {
            $evidence = $this->uploadEvidence->handle(
                $intent,
                $user,
                $request->file('file'),
                $request->input('reference'),
            );
        } catch (RuntimeException $e) {
            throw new ApiException(422, strtoupper($e->getMessage()), 'Payment evidence could not be stored.');
        }

        $this->emitCommerce(
            AuditEvent::PaymentEvidenceUploaded,
            'payment.evidence.uploaded',
            [$evidence->id],
            $user,
            targetType: 'payment_intent',
            targetId: (string) $intent->id,
            hint: ['orderId' => (string) $order->id, 'intentId' => (string) $intent->id],
            auditMeta: ['intent_id' => (string) $intent->id, 'mime_type' => $evidence->mime_type],
            customerUserId: $order->user_id,
            request: $request,
        );

        return response()->json([
            'evidence' => PaymentEvidenceResource::make($evidence)->resolve($request),
        ], 201);
    }
}
