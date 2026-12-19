<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Payment\Concerns\RecordsCommerceMutation;
use App\Actions\Payment\ConfirmBankTransfer;
use App\Actions\Payment\ConfirmCashCollection;
use App\Actions\Payment\ReconcilePayment;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\ConfirmBankTransferRequest;
use App\Http\Requests\ConfirmCashCollectionRequest;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\PaymentAttemptResource;
use App\Http\Resources\PaymentEvidenceResource;
use App\Http\Resources\PaymentIntentResource;
use App\Http\Resources\PaymentMethodResource;
use App\Http\Resources\PaymentTransactionResource;
use App\Models\Order;
use App\Models\PaymentAttempt;
use App\Models\PaymentEvidence;
use App\Models\PaymentIntent;
use App\Models\PaymentMethod;
use App\Models\PaymentTransaction;
use App\Models\User;
use App\Services\Payments\PaymentEngine;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use RuntimeException;

/**
 * Administrative payment console (Backend V7 §08-§17). Method catalogue, intent
 * directory with the full ledger projection, and the explicit money verbs:
 * cash/bank confirmation, failure recording and reconciliation. Confirmation is
 * staff-only work (§08/§09) — amounts are always taken from the attempt's own
 * obligation, never echoed from an external claim. Every mutation is audited.
 */
final class AdminPaymentController extends Controller
{
    use RecordsCommerceMutation;

    public function __construct(
        private readonly PaymentEngine $payments,
        private readonly ConfirmCashCollection $confirmCash,
        private readonly ConfirmBankTransfer $confirmBank,
        private readonly ReconcilePayment $reconcile,
    ) {}

    /** GET /admin/payments/methods — full method catalogue (admin projection). */
    public function methods(Request $request): JsonResponse
    {
        $methods = PaymentMethod::query()->orderBy('display_order')->get();

        return response()->json([
            'methods' => $methods
                ->map(fn (PaymentMethod $m) => PaymentMethodResource::make($m, admin: true)->resolve($request))
                ->all(),
        ]);
    }

    /**
     * POST /admin/payments/intents — open (or reuse) a payment intent for an order (§08/§12).
     *
     * Cash and bank-transfer confirmation is staff work: the admin records payment
     * without the customer needing to initiate an intent from their own account.
     * The method code defaults to the order's payment_method; the engine enforces
     * idempotency (reuses an open intent rather than creating a duplicate).
     */
    public function storeIntentAction(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'orderId' => ['required', 'integer', 'exists:orders,id'],
            'methodCode' => ['sometimes', 'string', 'max:64'],
        ]);

        /** @var Order $order */
        $order = Order::query()->findOrFail((int) $validated['orderId']);
        $this->authorize('view', $order);

        /** @var User $admin */
        $admin = $request->user();
        $methodCode = (string) ($validated['methodCode'] ?? $order->payment_method ?? '');

        if ($methodCode === '') {
            throw new ApiException(422, 'METHOD_REQUIRED', 'No payment method on the order; supply methodCode.');
        }

        $intent = $this->payments->initiatePayment($order, $methodCode, $admin);

        $this->emitCommerce(
            AuditEvent::PaymentIntentInitiated,
            'payment.intent.initiated',
            [$intent->id],
            $admin,
            targetType: 'payment_intent',
            targetId: (string) $intent->id,
            hint: ['orderId' => (string) $order->id, 'methodCode' => $methodCode, 'status' => $intent->status],
            auditMeta: ['order_id' => (string) $order->id, 'method_code' => $methodCode],
            customerUserId: $order->user_id,
            request: $request,
        );

        return response()->json([
            'intent' => PaymentIntentResource::make($intent, admin: true)->resolve($request),
        ], 201);
    }

    /** GET /admin/payments/intents — filterable intent directory. */
    public function index(Request $request): JsonResponse
    {
        $query = PaymentIntent::query()->with('order:id,order_number,user_id');

        if ($status = $request->input('status')) {
            $query->where('status', (string) $status);
        }
        if ($method = $request->input('methodCode')) {
            $query->where('method_code', (string) $method);
        }
        if ($order = $request->input('orderId')) {
            $query->where('order_id', (int) $order);
        }

        $perPage = min((int) $request->input('pageSize', 20), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->latest('id')->paginate(max($perPage, 1))->withQueryString();

        return response()->json(
            PaginatedResource::encode(
                $paginator,
                fn (PaymentIntent $intent) => PaymentIntentResource::make($intent, admin: true)->resolve($request),
            )
        );
    }

    /** GET /admin/payments/intents/{intent} — full projection with ledger + evidence. */
    public function show(Request $request, PaymentIntent $intent): JsonResponse
    {
        $this->authorize('view', $intent);

        $intent->load([
            'order:id,order_number,user_id,total_minor,currency',
            'attempts' => fn ($q) => $q->latest('id'),
            'transactions' => fn ($q) => $q->latest('id'),
            'evidence',
        ]);

        return response()->json([
            'intent' => PaymentIntentResource::make($intent, admin: true, detail: true)->resolve($request),
        ]);
    }

    /** GET /admin/payments/transactions — the immutable ledger (§13). */
    public function transactions(Request $request): JsonResponse
    {
        $query = PaymentTransaction::query();

        if ($order = $request->input('orderId')) {
            $query->where('order_id', (int) $order);
        }
        if ($type = $request->input('type')) {
            $query->where('type', (string) $type);
        }

        $perPage = min((int) $request->input('pageSize', 20), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->latest('id')->paginate(max($perPage, 1))->withQueryString();

        return response()->json(
            PaginatedResource::encode(
                $paginator,
                fn (PaymentTransaction $tx) => PaymentTransactionResource::make($tx)->resolve($request),
            )
        );
    }

    /** POST /admin/payments/intents/{intent}/reconcile — expected vs collected (§16). */
    public function reconcileAction(Request $request, PaymentIntent $intent): JsonResponse
    {
        $this->authorize('reconcile', $intent);

        /** @var User $admin */
        $admin = $request->user();

        $result = $this->reconcile->handle($intent, $admin);

        $this->emitCommerce(
            AuditEvent::PaymentReconciled,
            'payment.reconciled',
            [$intent->id],
            $admin,
            targetType: 'payment_intent',
            targetId: (string) $intent->id,
            hint: [
                'orderId' => (string) $intent->order_id,
                'balanced' => $result['balanced'],
                'outstandingMinor' => $result['outstanding_minor'],
            ],
            auditMeta: ['intent_id' => (string) $intent->id, 'balanced' => $result['balanced']],
            customerUserId: $intent->order?->user_id,
            request: $request,
        );

        return response()->json([
            'balanced' => $result['balanced'],
            'outstandingMinor' => $result['outstanding_minor'],
            'refundedMinor' => $intent->refunded_minor,
            'discrepancies' => $result['discrepancies'],
            'reconciliationId' => (string) $result['reconciliation']->id,
        ]);
    }

    /**
     * POST /admin/payments/intents/{intent}/attempts — open a collection attempt
     * (§12). Cash/bank confirmation always works on an explicit attempt, so the
     * attempt is opened by staff at the moment collection actually begins.
     */
    public function createAttemptAction(Request $request, PaymentIntent $intent): JsonResponse
    {
        $this->authorize('confirm', $intent);

        try {
            $attempt = $this->payments->createAttempt($intent, $request->user());
        } catch (RuntimeException $e) {
            throw new ApiException(422, strtoupper($e->getMessage()), 'Payment attempt could not be opened.');
        }

        return response()->json([
            'attempt' => PaymentAttemptResource::make($attempt, admin: true)->resolve($request),
        ], 201);
    }

    /** POST /admin/payments/attempts/{attempt}/confirm-cash — explicit cash collection (§08). */
    public function confirmCashAction(ConfirmCashCollectionRequest $request, PaymentAttempt $attempt): JsonResponse
    {
        $this->authorize('confirm', $attempt->intent);

        /** @var User $employee */
        $employee = $request->user();

        $result = $this->confirmCash->handle(
            $attempt,
            $employee,
            (int) $request->validated('amountMinor'),
            $request->input('notes'),
        );

        if (! ($result['success'] ?? false)) {
            throw new ApiException(422, strtoupper((string) ($result['error'] ?? 'confirmation_failed')), 'Cash collection could not be confirmed.');
        }

        $this->emitCommerce(
            AuditEvent::CashCollectionConfirmed,
            'payment.cash.confirmed',
            [$attempt->id],
            $employee,
            targetType: 'payment_attempt',
            targetId: (string) $attempt->id,
            hint: [
                'orderId' => (string) $attempt->intent->order_id,
                'intentId' => (string) $attempt->payment_intent_id,
                'amountMinor' => $attempt->amount_minor,
            ],
            auditMeta: ['intent_id' => (string) $attempt->payment_intent_id, 'attempt_id' => (string) $attempt->id],
            customerUserId: $attempt->intent->order?->user_id,
            request: $request,
        );

        return response()->json([
            'attempt' => PaymentAttemptResource::make($attempt->fresh(), admin: true)->resolve($request),
        ]);
    }

    /** POST /admin/payments/attempts/{attempt}/confirm-bank — explicit transfer reconciliation (§09). */
    public function confirmBankAction(ConfirmBankTransferRequest $request, PaymentAttempt $attempt): JsonResponse
    {
        $this->authorize('confirm', $attempt->intent);

        /** @var User $admin */
        $admin = $request->user();

        $result = $this->confirmBank->handle(
            $attempt,
            $admin,
            (int) $request->validated('receivedMinor'),
            $request->input('reference'),
            $request->input('notes'),
        );

        if (! ($result['success'] ?? false)) {
            throw new ApiException(422, strtoupper((string) ($result['error'] ?? 'confirmation_failed')), 'Bank transfer could not be confirmed.');
        }

        $this->emitCommerce(
            AuditEvent::BankTransferConfirmed,
            'payment.bank.confirmed',
            [$attempt->id],
            $admin,
            targetType: 'payment_attempt',
            targetId: (string) $attempt->id,
            hint: [
                'orderId' => (string) $attempt->intent->order_id,
                'intentId' => (string) $attempt->payment_intent_id,
                'receivedMinor' => (int) $request->validated('receivedMinor'),
            ],
            auditMeta: ['intent_id' => (string) $attempt->payment_intent_id, 'attempt_id' => (string) $attempt->id],
            customerUserId: $attempt->intent->order?->user_id,
            request: $request,
        );

        return response()->json([
            'attempt' => PaymentAttemptResource::make($attempt->fresh(), admin: true)->resolve($request),
        ]);
    }

    /** POST /admin/payments/attempts/{attempt}/fail — record an explicit provider/attempt failure (§12). */
    public function failAttempt(Request $request, PaymentAttempt $attempt): JsonResponse
    {
        $this->authorize('confirm', $attempt->intent);

        $reasonCode = (string) $request->input('reasonCode', 'failed');

        // Audit F14 — the engine refuses to fail an attempt that already holds
        // money (captured) or is already terminal; surface that as a stable 409
        // instead of a 500, and never rewrite committed money through a failure.
        try {
            $this->payments->failPayment($attempt, $reasonCode, $request->user());
        } catch (RuntimeException $e) {
            throw new ApiException(409, 'ATTEMPT_NOT_FAILABLE', $e->getMessage());
        }

        $this->emitCommerce(
            AuditEvent::PaymentFailed,
            'payment.failed',
            [$attempt->id],
            $request->user(),
            targetType: 'payment_attempt',
            targetId: (string) $attempt->id,
            hint: [
                'orderId' => (string) $attempt->intent->order_id,
                'intentId' => (string) $attempt->payment_intent_id,
                'reasonCode' => $reasonCode,
            ],
            auditMeta: ['intent_id' => (string) $attempt->payment_intent_id, 'reason_code' => $reasonCode],
            customerUserId: $attempt->intent->order?->user_id,
            request: $request,
        );

        return response()->json([
            'attempt' => PaymentAttemptResource::make($attempt->fresh(), admin: true)->resolve($request),
        ]);
    }

    /** GET /admin/payments/evidence/{evidence} — private evidence metadata read (§09). */
    public function evidence(Request $request, PaymentEvidence $evidence): JsonResponse
    {
        $this->authorize('view', $evidence->intent);

        return response()->json([
            'evidence' => PaymentEvidenceResource::make($evidence)->resolve($request),
        ]);
    }
}
