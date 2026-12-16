<?php

namespace App\Http\Requests;

use App\Enums\OrderFulfillmentStatus;
use App\Enums\OrderPaymentStatus;
use App\Enums\OrderSource;
use App\Enums\OrderStatus;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Admin order directory query (Backend V6 §29/§35). Filters across the four
 * independent state dimensions plus source and a text search on order number /
 * contact. Only narrows what staff can LIST — row access and the confidential
 * cost view are decided by OrderPolicy, never by these filters.
 */
final class AdminOrderListRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('orders') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'q' => ['nullable', 'string', 'max:190'],
            'status' => ['nullable', 'string', Rule::in(array_column(OrderStatus::cases(), 'value'))],
            'paymentStatus' => ['nullable', 'string', Rule::in(array_column(OrderPaymentStatus::cases(), 'value'))],
            'fulfillmentStatus' => ['nullable', 'string', Rule::in(array_column(OrderFulfillmentStatus::cases(), 'value'))],
            'source' => ['nullable', 'string', Rule::in(array_column(OrderSource::cases(), 'value'))],
            'deliveryMethod' => ['nullable', 'string', 'max:40'],
            'paymentMethod' => ['nullable', 'string', 'max:40'],
            'userId' => ['nullable', 'integer', 'min:1'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date', 'after_or_equal:from'],
            'openOnly' => ['nullable', 'boolean'],
            'sort' => ['nullable', 'string', 'in:newest,oldest,number,updated,amount'],
            'page' => ['nullable', 'integer', 'min:1'],
            'pageSize' => ['nullable', 'integer', 'min:1', 'max:'.config('lumex.pagination.max_per_page', 100)],
        ];
    }
}
