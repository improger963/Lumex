<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Enums\CustomerPricingGroup;
use App\Enums\OrderDeliveryStatus;
use App\Enums\OrderFulfillmentStatus;
use App\Enums\OrderPaymentStatus;
use App\Enums\OrderStatus;
use App\Models\CustomerAddress;
use App\Models\CustomerPricingAssignment;
use App\Models\CustomerReceivable;
use App\Models\Order;
use App\Models\OrderAddress;
use App\Models\Refund;
use App\Models\ReturnRequest;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Contract coverage for the customer directory and 360° overview that replaced the
 * browser CRM workspace (Backend V5 §08–§11 / V8.3.2 §3).
 *
 * The point of these tests is that the console no longer computes anything of its own:
 * a tier comes from the live pricing assignment, a balance comes from the receivable
 * ledger, a refund comes from the refund ledger, and a guest contact only ever exposes
 * the orders whose stored phone normalizes to exactly the digits in its id.
 */
final class CustomerDirectoryContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
    }

    public function test_directory_lists_accounts_and_guests_with_real_aggregates(): void
    {
        $admin = $this->staffUser('admin');
        $shopper = $this->customer('Armen Shopper', '+374 12 345 678');
        $this->makeOrder($shopper, total: 12000, status: OrderStatus::Delivered);
        $later = $this->makeOrder($shopper, total: 5000, status: OrderStatus::Cancelled);
        $later->forceFill(['created_at' => now()->addDay()])->save();

        // Two typed variants of one guest phone must collapse into a single contact row.
        $this->makeGuestOrder('012-345-678', 'Guest One');
        $this->makeGuestOrder('012 345 678', 'Guest Two', createdAt: now()->subDays(2));

        $response = $this->actingAs($admin)->getJson('/api/v1/admin/crm/directory')
            ->assertOk()
            ->assertJsonPath('total', 2);

        $accounts = collect($response->json('items'))->where('source', 'account')->values();
        $this->assertCount(1, $accounts);
        $this->assertSame('acc:'.$shopper->id, $accounts[0]['id']);
        $this->assertSame((string) $shopper->id, $accounts[0]['userId']);
        $this->assertTrue($accounts[0]['linked']);
        // The cancelled order is a real interaction, but it is not an order stamp.
        $this->assertSame(1, $accounts[0]['orderCount']);
        $this->assertSame('returning', $accounts[0]['group']);

        $guests = collect($response->json('items'))->where('source', 'guest')->values();
        $this->assertCount(1, $guests, 'Differently typed spellings of one phone are one contact.');
        $this->assertSame('guest:012345678', $guests[0]['id']);
        $this->assertNull($guests[0]['userId']);
        $this->assertFalse($guests[0]['linked']);
        $this->assertSame(2, $guests[0]['orderCount']);
        $this->assertSame('Guest One', $guests[0]['name']);

        // The directory is paged server-side, so a page carries its own slice and the
        // envelope still reports the whole collection.
        $first = $this->actingAs($admin)->getJson('/api/v1/admin/crm/directory?pageSize=1')
            ->assertOk()
            ->assertJsonPath('total', 2)
            ->assertJsonPath('totalPages', 2)
            ->assertJsonCount(1, 'items');
        $second = $this->actingAs($admin)->getJson('/api/v1/admin/crm/directory?pageSize=1&page=2')
            ->assertOk()
            ->assertJsonCount(1, 'items');
        $this->assertNotSame($first->json('items.0.id'), $second->json('items.0.id'));
    }

    public function test_directory_group_prefers_the_live_pricing_assignment(): void
    {
        $admin = $this->staffUser('admin');
        $tiered = $this->customer('Tiered Buyer');
        $plain = $this->customer('Plain Buyer');

        $this->assignPricing($tiered, CustomerPricingGroup::Wholesale);
        // An expired assignment is history, not a tier.
        $this->assignPricing($plain, CustomerPricingGroup::Vip, expiresAt: now()->subDay());

        $rows = collect($this->actingAs($admin)->getJson('/api/v1/admin/crm/directory')
            ->assertOk()->json('items'))->keyBy('id');

        $this->assertSame('wholesale', $rows->get('acc:'.$tiered->id)['group']);
        $this->assertSame('new', $rows->get('acc:'.$plain->id)['group']);

        $this->actingAs($admin)->getJson('/api/v1/admin/crm/directory?group=wholesale')
            ->assertOk()
            ->assertJsonCount(1, 'items')
            ->assertJsonPath('items.0.id', 'acc:'.$tiered->id);

        $this->actingAs($admin)->getJson('/api/v1/admin/crm/directory?q='.urlencode('Tiered'))
            ->assertOk()
            ->assertJsonCount(1, 'items')
            ->assertJsonPath('items.0.id', 'acc:'.$tiered->id);
    }

    public function test_account_overview_derives_every_figure_from_the_ledgers(): void
    {
        $admin = $this->staffUser('admin');
        $shopper = $this->customer('Ledger Shopper');
        $order = $this->makeOrder($shopper, total: 20000, status: OrderStatus::Delivered);

        $this->makeReceivable($order, recognized: 20000, allocated: 8000);
        $this->makeRefund($order, 5000, 'succeeded');
        $this->makeRefund($order, 1000, 'requested');
        $this->makeAddress($shopper, 'Home', default: true);

        $this->actingAs($admin)->getJson('/api/v1/admin/crm/directory/overview?id=acc:'.$shopper->id)
            ->assertOk()
            ->assertJsonPath('data.source', 'account')
            ->assertJsonPath('data.linked', true)
            ->assertJsonPath('data.orderCount', 1)
            ->assertJsonPath('data.deliveredCount', 1)
            ->assertJsonPath('data.completedPurchaseCount', 1)
            // 20000 luma completed minus the 5000 luma that actually left the till.
            // (Amounts cross the boundary as major AMD; a whole amount serializes without
            // a fraction, exactly like every other money resource in this API.)
            ->assertJsonPath('data.netCompletedTotal', 150)
            ->assertJsonPath('data.aov', 150)
            ->assertJsonPath('data.aovDenominator', 1)
            ->assertJsonPath('data.outstandingMinor', 12000)
            ->assertJsonPath('data.orders.0.total', 200)
            ->assertJsonPath('data.addresses.0.addressLine', 'Yerevan, Pushkin 12')
            ->assertJsonPath('data.conversations', []);

        // The RMA row reports its own status; the refund state is read from the refund
        // ledger, and only the newest attempt counts as the order's current state.
        $this->makeReturnRequest($order);
        $this->makeRefund($order, 2000, 'succeeded');

        $response = $this->actingAs($admin)->getJson('/api/v1/admin/crm/directory/overview?id=acc:'.$shopper->id)
            ->assertOk();

        $this->assertSame('succeeded', $response->json('data.returns.0.refundStatus'));
        $this->assertSame('received', $response->json('data.returns.0.status'));
        // 20000 completed minus 7000 executed refunds, netted in luma then rendered major.
        $this->assertSame(130, $response->json('data.netCompletedTotal'));
        $this->assertSame(130, $response->json('data.aov'));
    }

    public function test_guest_overview_only_exposes_the_exact_normalized_phone(): void
    {
        $admin = $this->staffUser('admin');
        $mine = $this->makeGuestOrder('012 345 678', 'Real Guest', total: 9000);
        // A longer number that merely contains these digits belongs to somebody else.
        $theirs = $this->makeGuestOrder('012345678901', 'Other Guest', total: 7000);

        $response = $this->actingAs($admin)
            ->getJson('/api/v1/admin/crm/directory/overview?id=guest:012345678')
            ->assertOk();

        $this->assertSame('guest:012345678', $response->json('data.id'));
        $this->assertSame('Real Guest', $response->json('data.name'));
        $this->assertSame(1, $response->json('data.orderCount'));
        $this->assertSame([(string) $mine->id], array_column($response->json('data.orders'), 'id'));
        $this->assertNotContains((string) $theirs->id, array_column($response->json('data.orders'), 'id'));
        $this->assertNull($response->json('data.outstandingMinor'), 'Guests have no receivable row to read.');
        $this->assertSame([], $response->json('data.addresses'));

        $this->actingAs($admin)->getJson('/api/v1/admin/crm/directory/overview?id=guest:0000000')
            ->assertNotFound();
    }

    public function test_update_writes_the_contact_block_and_refuses_a_taken_email(): void
    {
        $admin = $this->staffUser('admin');
        $shopper = $this->customer('Old Name', '+37412000000');
        $other = $this->customer('Someone Else');

        $this->actingAs($admin)->patchJson('/api/v1/admin/crm/customers/'.$shopper->id, [
            'name' => 'New Name',
            'phone' => '',
            'email' => $other->email,
            'notes' => 'Prefers evening calls.',
        ])->assertStatus(409);

        $this->actingAs($admin)->patchJson('/api/v1/admin/crm/customers/'.$shopper->id, [
            'name' => 'New Name',
            'phone' => '',
            'email' => '  '.$shopper->email.' ',
            'notes' => 'Prefers evening calls.',
        ])
            ->assertOk()
            ->assertJsonPath('data.name', 'New Name')
            ->assertJsonPath('data.linked', true);

        $shopper->refresh();
        $this->assertNull($shopper->phone, 'An empty phone is cleared, never stored as whitespace.');
        $this->assertSame('Prefers evening calls.', $shopper->admin_note);
    }

    public function test_directory_requires_the_customers_grant(): void
    {
        $shopper = $this->customer('Noisy Guest');

        $this->actingAs($shopper)->getJson('/api/v1/admin/crm/directory')->assertForbidden();
        $this->actingAs($shopper)->getJson('/api/v1/admin/crm/directory/overview?id=acc:'.$shopper->id)->assertForbidden();
        $this->actingAs($shopper)->patchJson('/api/v1/admin/crm/customers/'.$shopper->id, ['name' => 'Hijacked'])->assertForbidden();
    }

    public function test_pricing_group_reports_the_callers_own_live_tier(): void
    {
        $wholesale = $this->customer('Wholesale Owner');
        $guest = $this->customer('Untagged Shopper');
        $this->assignPricing($wholesale, CustomerPricingGroup::Vip);

        $this->actingAs($wholesale)->getJson('/api/v1/account/pricing-group')
            ->assertOk()
            ->assertJsonPath('group', 'vip');

        $this->actingAs($guest)->getJson('/api/v1/account/pricing-group')
            ->assertOk()
            ->assertJsonPath('group', null);
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    private function staffUser(string $role): User
    {
        $user = User::query()->create([
            'name' => ucfirst($role).' Operator',
            'email' => $role.'+'.uniqid().'@lumex.test',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ]);
        $user->roles()->attach(Role::query()->where('name', $role)->firstOrFail()->id);

        return $user->refresh();
    }

    /** Mirrors RegisterCustomer: a shopper always carries the `customer` role. */
    private function customer(string $name, ?string $phone = null): User
    {
        $user = User::query()->create([
            'name' => $name,
            'email' => Str::slug($name).'.'.uniqid().'@lumex.test',
            'phone' => $phone,
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ]);
        $user->roles()->attach(Role::query()->where('name', 'customer')->firstOrFail()->id);

        return $user->refresh();
    }

    private function assignPricing(
        User $customer,
        CustomerPricingGroup $group,
        ?Carbon $expiresAt = null,
    ): CustomerPricingAssignment {
        $admin = $this->staffUser('admin');

        return CustomerPricingAssignment::query()->create([
            'user_id' => $customer->id,
            'group' => $group,
            'is_active' => true,
            'assigned_at' => now()->subDay(),
            'assigned_by' => $admin->id,
            'expires_at' => $expiresAt,
        ]);
    }

    private function makeOrder(User $customer, int $total, OrderStatus $status): Order
    {
        return Order::query()->create([
            'order_number' => 'ORD-DIR+'.uniqid(),
            'user_id' => $customer->id,
            'status' => $status,
            'payment_status' => OrderPaymentStatus::Paid,
            'fulfillment_status' => OrderFulfillmentStatus::Fulfilled,
            'delivery_status' => OrderDeliveryStatus::Delivered,
            'payment_method' => 'cash_on_delivery',
            'currency' => 'AMD',
            'subtotal_minor' => $total,
            'discount_minor' => 0,
            'tax_minor' => 0,
            'delivery_fee_minor' => 0,
            'total_minor' => $total,
            'placed_at' => now(),
        ]);
    }

    private function makeGuestOrder(string $phone, string $name, int $total = 4000, ?Carbon $createdAt = null): Order
    {
        $order = Order::query()->create([
            'order_number' => 'ORD-GST+'.uniqid(),
            'user_id' => null,
            'status' => OrderStatus::Delivered,
            'payment_status' => OrderPaymentStatus::Paid,
            'fulfillment_status' => OrderFulfillmentStatus::Fulfilled,
            'delivery_status' => OrderDeliveryStatus::Delivered,
            'payment_method' => 'cash_on_delivery',
            'currency' => 'AMD',
            'subtotal_minor' => $total,
            'total_minor' => $total,
            'placed_at' => now(),
        ]);

        if ($createdAt !== null) {
            $order->forceFill(['created_at' => $createdAt])->save();
        }

        OrderAddress::query()->create([
            'order_id' => $order->id,
            'kind' => 'shipping',
            'recipient_name' => $name,
            'phone' => $phone,
            'email' => null,
            'country' => 'AM',
            'region' => 'Yerevan',
            'city' => 'Yerevan',
            'address_line' => 'Yerevan, Pushkin 12',
        ]);

        return $order;
    }

    private function makeReceivable(Order $order, int $recognized, int $allocated): CustomerReceivable
    {
        return CustomerReceivable::query()->create([
            'order_id' => $order->id,
            'order_number' => $order->order_number,
            'customer_id' => $order->user_id,
            'currency' => 'AMD',
            'recognized_minor' => $recognized,
            'merchandise_minor' => $recognized,
            'tax_minor' => 0,
            'delivery_minor' => 0,
            'cogs_minor' => 0,
            'advanced_minor' => $allocated,
            'allocated_minor' => $allocated,
            'refunded_minor' => 0,
        ]);
    }

    private function makeRefund(Order $order, int $amount, string $status): Refund
    {
        return Refund::query()->create([
            'order_id' => $order->id,
            'source' => 'customer_return',
            'amount_minor' => $amount,
            'currency' => 'AMD',
            'status' => $status,
            'idempotency_key' => 'dir-'.uniqid((string) $amount, true),
            'executed_at' => $status === 'succeeded' ? now() : null,
        ]);
    }

    private function makeReturnRequest(Order $order): ReturnRequest
    {
        return ReturnRequest::query()->create([
            'order_id' => $order->id,
            'user_id' => $order->user_id,
            'rma_number' => 'RMA-'.strtoupper(substr(uniqid(), -6)),
            'status' => 'received',
            'return_type' => 'commercial',
            'reason_code' => 'no_longer_needed',
        ]);
    }

    private function makeAddress(User $customer, string $label, bool $default = false): CustomerAddress
    {
        return CustomerAddress::query()->create([
            'user_id' => $customer->id,
            'label' => $label,
            'recipient_name' => $customer->name,
            'phone' => $customer->phone ?? '+37410000000',
            'region' => 'Yerevan',
            'city' => 'Yerevan',
            'street' => 'Pushkin',
            'building' => '12',
            'address_line' => 'Yerevan, Pushkin 12',
            'is_default' => $default,
        ]);
    }
}
