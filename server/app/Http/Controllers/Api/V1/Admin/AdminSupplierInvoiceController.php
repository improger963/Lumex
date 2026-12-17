<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Procurement\PostSupplierInvoice;
use App\Actions\Procurement\RecognizeSupplierInvoice;
use App\Enums\SupplierInvoiceStatus;
use App\Http\Controllers\Controller;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\SupplierInvoiceResource;
use App\Models\SupplierInvoice;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * V8.2.3 §23 — Supplier invoice admin API.
 *
 * Submitting, approving and recognizing are explicit lifecycle Actions.
 * The API surface is read-heavy; mutations use dedicated action endpoints.
 */
final class AdminSupplierInvoiceController extends Controller
{
    /** GET /admin/finance/supplier-invoices */
    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', SupplierInvoice::class);

        $query = SupplierInvoice::query()->with('supplier');
        if (($status = $request->input('status')) !== null && $status !== '') {
            $query->where('status', $status);
        }
        if (($supplierId = $request->input('supplierId')) !== null && $supplierId !== '') {
            $query->where('supplier_id', (int) $supplierId);
        }
        if (($poId = $request->input('purchaseOrderId')) !== null && $poId !== '') {
            $query->where('purchase_order_id', (int) $poId);
        }
        if (($q = trim((string) $request->input('q', ''))) !== '') {
            $like = '%'.addcslashes($q, '%_\\').'%';
            $query->where('invoice_number', 'like', $like);
        }
        $query->orderByDesc('id');

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (SupplierInvoice $inv) => SupplierInvoiceResource::make($inv)->resolve($request),
        ));
    }

    /** GET /admin/finance/supplier-invoices/{invoice} */
    public function show(Request $request, SupplierInvoice $invoice): JsonResponse
    {
        $this->authorize('view', $invoice);
        $invoice->load('lines');

        return response()->json(SupplierInvoiceResource::make($invoice, detail: true)->resolve($request));
    }

    /** POST /admin/finance/supplier-invoices */
    public function store(Request $request, PostSupplierInvoice $action): JsonResponse
    {
        $this->authorize('create', SupplierInvoice::class);

        $input = $request->validate([
            'invoiceNumber' => 'required|string|max:80',
            'supplierId' => 'required|integer|exists:suppliers,id',
            'purchaseOrderId' => 'nullable|integer|exists:purchase_orders,id',
            'currency' => 'nullable|string|size:3',
            'invoiceDate' => 'required|date',
            'dueDate' => 'nullable|date',
            'notes' => 'nullable|string|max:2000',
            'referenceDocument' => 'nullable|string|max:500',
            'idempotencyKey' => 'nullable|string|max:255',
            'lines' => 'required|array|min:1|max:200',
            'lines.*.goodsReceiptItemId' => 'nullable|integer|exists:goods_receipt_items,id',
            'lines.*.sellableType' => 'nullable|string|in:product,variant',
            'lines.*.sellableId' => 'nullable|integer',
            'lines.*.quantity' => 'required|numeric|min:0.001',
            'lines.*.unitPriceMinor' => 'required|integer|min:0',
            'lines.*.discountMinor' => 'nullable|integer|min:0',
            'lines.*.taxMinor' => 'nullable|integer|min:0',
        ]);

        /** @var User $actor */
        $actor = $request->user();
        ['invoice' => $invoice] = $action->handle($actor, $input);

        return response()->json(
            SupplierInvoiceResource::make($invoice->load('lines'), detail: true)->resolve($request),
            201,
        );
    }

    /** POST /admin/finance/supplier-invoices/{invoice}/approve */
    public function approve(Request $request, SupplierInvoice $invoice): JsonResponse
    {
        $this->authorize('approve', $invoice);

        if ($invoice->status !== SupplierInvoiceStatus::Submitted && $invoice->status !== SupplierInvoiceStatus::UnderReview) {
            return response()->json(['error' => 'Invoice is not in a submittable state for approval.'], 409);
        }

        /** @var User $actor */
        $actor = $request->user();
        $invoice->forceFill([
            'status' => SupplierInvoiceStatus::Approved,
            'approved_by' => $actor->id,
            'approved_at' => now(),
            'version' => $invoice->version + 1,
        ])->save();

        return response()->json(SupplierInvoiceResource::make($invoice->load('lines'), detail: true)->resolve($request));
    }

    /** POST /admin/finance/supplier-invoices/{invoice}/recognize */
    public function recognize(Request $request, SupplierInvoice $invoice, RecognizeSupplierInvoice $action): JsonResponse
    {
        $this->authorize('recognize', $invoice);

        /** @var User $actor */
        $actor = $request->user();
        $result = $action->handle($actor, $invoice);

        return response()->json(SupplierInvoiceResource::make($result->load('lines'), detail: true)->resolve($request));
    }

    /** POST /admin/finance/supplier-invoices/{invoice}/cancel */
    public function cancel(Request $request, SupplierInvoice $invoice): JsonResponse
    {
        $this->authorize('cancel', $invoice);

        if ($invoice->status === SupplierInvoiceStatus::Recognized) {
            return response()->json(['error' => 'A recognized invoice cannot be directly cancelled; use a credit note.'], 409);
        }

        $invoice->forceFill([
            'status' => SupplierInvoiceStatus::Cancelled,
            'cancelled_at' => now(),
            'version' => $invoice->version + 1,
        ])->save();

        return response()->json(SupplierInvoiceResource::make($invoice, detail: true)->resolve($request));
    }
}
