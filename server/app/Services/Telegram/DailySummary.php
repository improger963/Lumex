<?php

namespace App\Services\Telegram;

use App\Enums\OrderPaymentStatus;
use App\Enums\OrderStatus;
use App\Enums\Permission;
use App\Enums\TelegramEventType;
use App\Models\InventoryBalance;
use App\Models\Order;
use App\Models\PaymentTransaction;
use App\Models\Refund;
use App\Services\Communication\Outbox;
use App\Services\Communication\TemplateRenderer;
use App\Support\RbacResolver;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * The daily commercial summary (Telegram Business Notification Center §7).
 *
 * Every figure is read from the authoritative business records for one
 * business-day window (Asia/Yerevan by default, configurable): orders placed /
 * completed / cancelled, confirmed payment receipts, recognized revenue,
 * executed refunds, the open-order snapshot and the low-stock list. Nothing is
 * projected, simulated or invented — the same discipline as the finance
 * report, and recognized revenue uses the SAME boundary the report uses
 * (FinanceReportService::isRecognized: not cancelled, not refunded).
 *
 * Revenue and cash receipts are deliberately DIFFERENT lines: recognized
 * revenue is what the window's orders contribute commercially; confirmed
 * payments are what actually landed. The copy keeps them apart and the
 * payload keeps them in separate tokens.
 *
 * Per-recipient finance gating (§7): recipients without the `finance`
 * capability receive the commercial lines (counts, order totals, stock) but
 * their money tokens are blanked — the summary never leaks figures a
 * recipient may not see, and the delivery-time re-check still applies.
 */
final class DailySummary
{
    /** Cap on the low-stock lines embedded in the message (the count is exact). */
    private const LOW_STOCK_LINE_CAP = 8;

    public function __construct(
        private readonly Outbox $outbox,
        private readonly Recipients $recipients,
        private readonly SettingsService $settings,
        private readonly RbacResolver $rbac,
        private readonly TemplateRenderer $renderer,
    ) {}

    /**
     * Build and queue the summary for one window. Safe to run twice for the
     * same date: the per-chat idempotency key makes the second run a no-op.
     *
     * @return int number of outbox rows created
     */
    public function run(?string $date = null): int
    {
        if (! $this->settings->isLive()) {
            return 0;
        }

        $installation = $this->settings->current();

        if (! $installation->summary_enabled) {
            return 0;
        }

        $timezone = (string) config('lumex.communication.telegram.summary.timezone', 'Asia/Yerevan');

        // The window is the day BEFORE the run by default (a 09:00 summary
        // reports yesterday); an explicit date runs a past/fixed day.
        $day = $date !== null ? Carbon::parse($date, $timezone) : Carbon::now($timezone)->subDay();
        $from = $day->copy()->startOfDay();
        $to = $day->copy()->endOfDay();

        $metrics = $this->metrics($from, $to);
        $created = 0;

        foreach ($this->recipients->forEvent(TelegramEventType::DailySummary) as $binding) {
            // The summary rides the binding's own switch as well as the
            // installation-level one; both must be on.
            if (! $binding->summary_enabled) {
                continue;
            }

            $canSeeFinance = $binding->user !== null
                && $this->rbac->check($binding->user, Permission::FINANCE);

            $vars = $this->vars($metrics, $day, $canSeeFinance, (string) $binding->locale);

            $message = $this->outbox->enqueueStaffFor(
                $binding,
                TelegramEventType::DailySummary,
                $vars,
                [
                    'relatedEntityType' => 'daily_summary',
                    'relatedEntityId' => $day->toDateString(),
                    'idempotencyBase' => 'tg:daily_summary:'.$day->toDateString(),
                ],
            );

            if ($message !== null) {
                $created++;
            }
        }

        return $created;
    }

    /**
     * The window's authoritative figures. Each line is one query against the
     * record that owns it — no derived or estimated numbers.
     *
     * @return array<string, mixed>
     */
    private function metrics(Carbon $from, Carbon $to): array
    {
        $newOrders = Order::query()
            ->whereBetween('placed_at', [$from, $to])
            ->get(['id', 'total_minor', 'status', 'payment_status']);

        $confirmed = PaymentTransaction::query()
            ->whereBetween('created_at', [$from, $to])
            ->where('status', 'succeeded')
            ->whereIn('type', [
                'capture',
                'cash_collection',
                'bank_transfer_confirmation',
            ])
            ->get(['amount_minor']);

        // Recognized revenue — the SAME boundary as FinanceReportService:
        // placed in the window, not cancelled, not refunded/partially refunded.
        $recognized = $newOrders
            ->reject(fn (Order $order): bool => $order->status === OrderStatus::Cancelled
                || in_array($order->payment_status, [OrderPaymentStatus::Refunded, OrderPaymentStatus::PartiallyRefunded], true))
            ->sum(fn (Order $order): int => (int) $order->total_minor);

        $refunds = Refund::query()
            ->whereBetween('executed_at', [$from, $to])
            ->where('status', 'succeeded')
            ->get(['amount_minor']);

        $lowStock = $this->lowStockRows();

        return [
            'newOrdersCount' => $newOrders->count(),
            'newOrdersTotal' => (int) $newOrders->sum(fn (Order $order): int => (int) $order->total_minor),
            'completedOrdersCount' => Order::query()->whereBetween('completed_at', [$from, $to])->count(),
            'cancelledOrdersCount' => Order::query()->whereBetween('cancelled_at', [$from, $to])->count(),
            'confirmedPaymentsCount' => $confirmed->count(),
            'confirmedPaymentsTotal' => (int) $confirmed->sum(fn ($tx): int => (int) $tx->amount_minor),
            'recognizedRevenue' => (int) $recognized,
            'refundsCount' => $refunds->count(),
            'refundsTotal' => (int) $refunds->sum(fn (Refund $refund): int => (int) $refund->amount_minor),
            'pendingOrdersCount' => Order::query()
                ->whereNotIn('status', [OrderStatus::Completed->value, OrderStatus::Cancelled->value])
                ->count(),
            'lowStockCount' => count($lowStock),
            'lowStockRows' => $lowStock,
        ];
    }

    /**
     * The template variable map for one recipient. Money tokens are blanked
     * for recipients without the `finance` capability; the pre-rendered
     * `financeLines` block carries the same decision in copy form — labelled
     * lines in the recipient's locale, so the message reads well for both.
     *
     * @param  array<string, mixed>  $metrics
     * @return array<string, mixed>
     */
    private function vars(array $metrics, Carbon $day, bool $canSeeFinance, string $locale): array
    {
        $money = $canSeeFinance;

        $lines = [];

        if ($money) {
            $labels = $locale === 'ru'
                ? [
                    'payments' => 'Подтверждённые платежи',
                    'revenue' => 'Признанная выручка',
                    'refunds' => 'Проведённые возвраты',
                    'ordersTotal' => 'Сумма новых заказов',
                ]
                : [
                    'payments' => 'Հաստատված վճարումներ',
                    'revenue' => 'Ընդունված եկամուտ',
                    'refunds' => 'Կատարված վերադարձներ',
                    'ordersTotal' => 'Նոր պատվերների գումար',
                ];

            // Cash receipts and recognized revenue stay separate lines on
            // purpose (§7): what landed vs. what the window's orders
            // contribute commercially.
            $lines[] = $labels['payments'].': '.$metrics['confirmedPaymentsCount'].' — '
                .$this->renderer->formatAmd($metrics['confirmedPaymentsTotal']);
            $lines[] = $labels['revenue'].': '.$this->renderer->formatAmd($metrics['recognizedRevenue']);
            $lines[] = $labels['refunds'].': '.$metrics['refundsCount'].' — '
                .$this->renderer->formatAmd($metrics['refundsTotal']);
            $lines[] = $labels['ordersTotal'].': '.$this->renderer->formatAmd($metrics['newOrdersTotal']);
        }

        $stockLines = array_slice($metrics['lowStockRows'], 0, self::LOW_STOCK_LINE_CAP);
        $stockText = implode("\n", array_map(
            static fn (array $row): string => '• '.($row['sku'] !== '' ? (string) $row['sku'] : ('#'.$row['sellable_id']))
                .' — '.number_format((float) $row['available'], 0, '.', ' '),
            $stockLines,
        ));

        $origin = rtrim((string) config('lumex.frontend_url', ''), '/');

        return [
            'date' => $day->toDateString(),
            'newOrdersCount' => (string) $metrics['newOrdersCount'],
            'newOrdersTotal' => $money ? $this->renderer->formatAmd($metrics['newOrdersTotal']) : '',
            'completedOrdersCount' => (string) $metrics['completedOrdersCount'],
            'cancelledOrdersCount' => (string) $metrics['cancelledOrdersCount'],
            'confirmedPaymentsCount' => $money ? (string) $metrics['confirmedPaymentsCount'] : '',
            'confirmedPaymentsTotal' => $money ? $this->renderer->formatAmd($metrics['confirmedPaymentsTotal']) : '',
            'recognizedRevenue' => $money ? $this->renderer->formatAmd($metrics['recognizedRevenue']) : '',
            'refundsCount' => $money ? (string) $metrics['refundsCount'] : '',
            'refundsTotal' => $money ? $this->renderer->formatAmd($metrics['refundsTotal']) : '',
            'pendingOrdersCount' => (string) $metrics['pendingOrdersCount'],
            'lowStockCount' => (string) $metrics['lowStockCount'],
            'lowStockLines' => $stockText,
            'financeLines' => implode("\n", $lines),
            'adminUrl' => $origin.'/admin/finance/reports',
        ];
    }

    /**
     * Low-stock rows on the single logical stock balance (Phase 02) — the
     * replacement for the retired ReplenishmentService::lowStock(). Same
     * threshold semantics: reorder_qty ?? min_stock_qty, out = available ≤ 0.
     *
     * @return list<array{sellable_id: int, sku: string, available: float}>
     */
    private function lowStockRows(): array
    {
        $logicalId = (int) DB::table('warehouses')
            ->where('code', (string) config('lumex.inventory.logical_warehouse_code', 'LUMEX-STOCK'))
            ->value('id');

        $balances = InventoryBalance::query()
            ->with(['product:id,sku', 'variant:id,sku'])
            ->where('warehouse_id', $logicalId)
            ->get();

        $rows = [];
        foreach ($balances as $balance) {
            if (! $balance->isOutOfStock() && ! $balance->isLowStock()) {
                continue;
            }

            $rows[] = [
                'sellable_id' => (int) $balance->sellable_id,
                'sku' => (string) ($balance->variant?->sku ?? $balance->product?->sku ?? ''),
                'available' => (float) $balance->availableQty(),
            ];
        }

        usort($rows, fn (array $a, array $b): int => $a['available'] <=> $b['available']);

        return $rows;
    }
}
