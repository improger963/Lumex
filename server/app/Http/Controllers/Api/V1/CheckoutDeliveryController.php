<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Delivery\CreateDeliveryQuote;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Http\Controllers\Concerns\ResolvesCartIdentity;
use App\Http\Controllers\Controller;
use App\Http\Requests\DeliveryQuoteRequest;
use App\Http\Resources\DeliveryQuoteResource;
use App\Models\CheckoutSession;
use App\Models\DeliveryMethod;
use App\Models\User;
use App\Services\Checkout\CheckoutEngine;
use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * Checkout delivery quotation (Backend V7 §20-§24). The fee, zone match and
 * promised window are computed server-side from configured zones/rates only —
 * a client-submitted fee is never echoed (§23). Coverage gaps surface as an
 * explicit unavailable quote with a reason, never a fabricated date (§21).
 * Session ownership is re-asserted on every call (§36), guest-capable via the
 * cart identity trait.
 */
final class CheckoutDeliveryController extends Controller
{
    use ResolvesCartIdentity;

    public function __construct(
        private readonly CheckoutEngine $checkout,
        private readonly CreateDeliveryQuote $createQuote,
    ) {}

    /** POST /checkout/{session}/delivery-quote — authoritative delivery quote (§24). */
    public function quote(DeliveryQuoteRequest $request, string $session): JsonResponse
    {
        $user = $this->shopper($request);
        $guest = $user === null ? $this->guestToken($request) : null;

        /** @var CheckoutSession $sessionModel */
        $sessionModel = CheckoutSession::query()->where('uuid', $session)->firstOrFail();
        $this->checkout->assertOwnership($sessionModel, $user, $guest);

        /** @var DeliveryMethod $method */
        $method = DeliveryMethod::query()
            ->where('code', (string) $request->validated('methodCode'))
            ->where('is_active', true)
            ->first();

        if ($method === null) {
            throw new ApiException(422, 'METHOD_NOT_AVAILABLE', 'Delivery method is not available.');
        }

        $address = array_filter([
            'country' => $request->input('address.country'),
            'region' => $request->input('address.region'),
            'city' => $request->input('address.city'),
            'locality' => $request->input('address.locality'),
        ], static fn ($v): bool => $v !== null && $v !== '');

        try {
            $out = $this->createQuote->forSession($sessionModel, $method, $address);
        } catch (RuntimeException $e) {
            throw new ApiException(422, strtoupper($e->getMessage()), 'Delivery could not be quoted for this session.');
        }

        /** @var User|null $customer */
        $customer = $sessionModel->user;

        $this->emitCommerce(
            AuditEvent::DeliveryQuoteCreated,
            'delivery.quote.created',
            [$out['quote']->id],
            $user,
            targetType: 'delivery_quote',
            targetId: (string) $out['quote']->id,
            hint: [
                'orderId' => (string) ($sessionModel->placed_order_id ?? ''),
                'methodCode' => $method->code,
                'available' => $out['available'],
            ],
            auditMeta: ['method_code' => $method->code, 'fee_minor' => $out['quote']->fee_minor],
            customerUserId: $customer?->id,
            request: $request,
        );

        return response()->json([
            'quote' => DeliveryQuoteResource::make($out['quote'])->resolve($request),
            'available' => $out['available'],
            'reason' => $out['reason'],
        ]);
    }
}
