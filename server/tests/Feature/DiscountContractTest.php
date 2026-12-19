<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Enums\PromotionStatus;
use App\Models\Promotion;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\PricingConfigSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Product-level discount worklist (Backend V5 §12 / §26).
 *
 * The Discounts page has no table behind it: a product discount is a promotion that
 * names the product. These tests hold that projection to its contract — money comes
 * from PricingEngine, lifecycle moves go through the same audited Actions the campaign
 * editor uses, and removing one product never damages the rest of a shared campaign.
 */
final class DiscountContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->seed(PricingConfigSeeder::class);
    }

    public function test_product_discount_is_projected_from_the_engine(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Sale');
        $id = $this->publishProduct($admin, $category, 'LX-DISC-1', 1000);
        $promotion = $this->createProductPromotion($admin, [$id], 20);

        $list = $this->actingAs($admin)->getJson('/api/v1/admin/pricing/product-discounts')->assertOk();

        $list->assertJsonPath('total', 1)
            ->assertJsonPath('items.0.id', (string) $id)
            ->assertJsonPath('items.0.discount.type', 'percent')
            ->assertJsonPath('items.0.discount.value', 20)
            ->assertJsonPath('items.0.discount.campaignId', (string) $promotion->id)
            ->assertJsonPath('items.0.discount.active', true)
            ->assertJsonPath('items.0.discountStatus', 'active')
            // Authoritative money, not a client-side recomputation.
            ->assertJsonPath('items.0.originalPrice', 1000)
            ->assertJsonPath('items.0.price', 800)
            ->assertJsonPath('items.0.discountPercent', 20)
            ->assertJsonPath('items.0.activePromoSource', 'product')
            ->assertJsonPath('items.0.pricing.effectivePrice', 800);
    }

    public function test_a_product_with_no_campaign_is_not_listed(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Plain');
        $this->publishProduct($admin, $category, 'LX-DISC-NONE', 1000);

        $this->actingAs($admin)->getJson('/api/v1/admin/pricing/product-discounts')
            ->assertOk()
            ->assertJsonPath('total', 0)
            ->assertJsonPath('items', []);
    }

    public function test_only_percent_and_fixed_benefits_reach_the_worklist(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Shipping');
        $id = $this->publishProduct($admin, $category, 'LX-DISC-FS', 1000);

        // Free shipping is a real benefit, but it is not a per-unit discount.
        $this->actingAs($admin)->postJson('/api/v1/admin/pricing/promotions', [
            'status' => 'active',
            'title' => ['hy' => 'Free shipping', 'ru' => 'Бесплатная доставка'],
            'targets' => [['type' => 'product', 'id' => $id]],
            'benefits' => [['type' => 'free_shipping']],
        ])->assertCreated();

        $this->actingAs($admin)->getJson('/api/v1/admin/pricing/product-discounts')
            ->assertOk()
            ->assertJsonPath('total', 0);
    }

    public function test_status_and_type_filters_narrow_the_worklist(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Mixed');
        $live = $this->publishProduct($admin, $category, 'LX-DISC-LIVE', 1000);
        $draft = $this->publishProduct($admin, $category, 'LX-DISC-DRAFT', 1000);

        $this->createProductPromotion($admin, [$live], 20);
        $this->createProductPromotion($admin, [$draft], 10, PromotionStatus::Draft);

        $this->actingAs($admin)->getJson('/api/v1/admin/pricing/product-discounts?status=active')
            ->assertOk()->assertJsonPath('total', 1)->assertJsonPath('items.0.id', (string) $live);

        $this->actingAs($admin)->getJson('/api/v1/admin/pricing/product-discounts?active=false')
            ->assertOk()->assertJsonPath('total', 1)->assertJsonPath('items.0.id', (string) $draft);

        $this->actingAs($admin)->getJson('/api/v1/admin/pricing/product-discounts?q=LX-DISC-DRAFT')
            ->assertOk()->assertJsonPath('total', 1)->assertJsonPath('items.0.id', (string) $draft);
    }

    public function test_bulk_deactivate_pauses_the_campaign_and_restores_the_price(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Pause');
        $id = $this->publishProduct($admin, $category, 'LX-DISC-P', 1000);
        $promotion = $this->createProductPromotion($admin, [$id], 25);

        $bulk = $this->actingAs($admin)->postJson('/api/v1/admin/pricing/product-discounts/bulk', [
            'ids' => [(string) $id],
            'action' => 'deactivate',
        ])->assertOk();

        $bulk->assertJsonPath('updated.0.discountStatus', 'inactive')
            ->assertJsonPath('updated.0.discount.active', false)
            ->assertJsonPath('updated.0.price', 1000)
            ->assertJsonPath('failed', []);

        $this->assertSame(PromotionStatus::Paused, $promotion->fresh()->status);
        $this->getJson('/api/v1/pricing/price?type=product&id='.$id)
            ->assertOk()->assertJsonPath('price.effectivePrice', 1000);
    }

    public function test_bulk_activate_re_launches_a_draft_discount(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Draft');
        $id = $this->publishProduct($admin, $category, 'LX-DISC-RA', 1000);
        $promotion = $this->createProductPromotion($admin, [$id], 30, PromotionStatus::Draft, window: true);

        $this->actingAs($admin)->postJson('/api/v1/admin/pricing/product-discounts/bulk', [
            'ids' => [(string) $id],
            'action' => 'activate',
        ])->assertOk()->assertJsonPath('updated.0.discountStatus', 'active');

        $this->assertSame(PromotionStatus::Active, $promotion->fresh()->status);
    }

    /**
     * Activation is a lifecycle move, not a field edit: TransitionPromotion refuses a
     * campaign with no defined window. The bulk endpoint reports that per row instead of
     * pretending the discount switched on, so the operator sees which product is stuck.
     */
    public function test_bulk_reports_a_refused_lifecycle_move_per_row(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'NoWindow');
        $id = $this->publishProduct($admin, $category, 'LX-DISC-NW', 1000);
        $promotion = $this->createProductPromotion($admin, [$id], 30, PromotionStatus::Draft);

        $this->actingAs($admin)->postJson('/api/v1/admin/pricing/product-discounts/bulk', [
            'ids' => [(string) $id],
            'action' => 'activate',
        ])->assertOk()
            ->assertJsonPath('updated', [])
            ->assertJsonPath('failed.0.id', (string) $id)
            ->assertJsonPath('failed.0.reason', 'WINDOW_REQUIRED');

        $this->assertSame(PromotionStatus::Draft, $promotion->fresh()->status);
    }

    public function test_removing_one_product_keeps_a_shared_campaign_and_its_exclusions(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Shared');
        $first = $this->publishProduct($admin, $category, 'LX-DISC-S1', 1000);
        $second = $this->publishProduct($admin, $category, 'LX-DISC-S2', 1000);
        $promotion = $this->createProductPromotion($admin, [$first, $second], 15);

        $this->actingAs($admin)->postJson('/api/v1/admin/pricing/product-discounts/bulk', [
            'ids' => [(string) $first],
            'action' => 'remove',
        ])->assertOk()->assertJsonPath('failed', []);

        $survivor = $promotion->fresh();
        $this->assertNotNull($survivor);
        $this->assertSame(PromotionStatus::Active, $survivor->status);
        $this->assertSame([$second], $survivor->targets()->where('is_exclusion', false)->pluck('target_id')->all());

        // The untouched product still prices at a discount; the removed one does not.
        $this->getJson('/api/v1/pricing/price?type=product&id='.$second)
            ->assertOk()->assertJsonPath('price.effectivePrice', 850);
        $this->getJson('/api/v1/pricing/price?type=product&id='.$first)
            ->assertOk()->assertJsonPath('price.effectivePrice', 1000);
    }

    public function test_removing_the_only_product_retires_the_campaign(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Solo');
        $id = $this->publishProduct($admin, $category, 'LX-DISC-SOLO', 1000);
        $promotion = $this->createProductPromotion($admin, [$id], 10);

        $this->actingAs($admin)->postJson('/api/v1/admin/pricing/product-discounts/bulk', [
            'ids' => [(string) $id],
            'action' => 'remove',
        ])->assertOk()->assertJsonPath('updated', []);

        // Soft delete keeps usage history addressable; the row is gone from the worklist.
        $this->assertSoftDeleted('promotions', ['id' => $promotion->id]);
        $this->actingAs($admin)->getJson('/api/v1/admin/pricing/product-discounts')
            ->assertOk()->assertJsonPath('total', 0);
    }

    public function test_discounts_require_the_discounts_capability(): void
    {
        $admin = $this->makeAdmin();
        $shopper = $this->makeUser('discount-shopper@example.com', 'Shopper', 'customer');

        $this->actingAs($shopper)->getJson('/api/v1/admin/pricing/product-discounts')->assertForbidden();
        $this->actingAs($shopper)->postJson('/api/v1/admin/pricing/product-discounts/bulk', [
            'ids' => ['1'], 'action' => 'activate',
        ])->assertForbidden();

        $this->assertNotNull($admin->id);
    }

    /* ------------------------------------------------------------------ */

    private function createProductPromotion(
        User $admin,
        array $productIds,
        int $percent,
        PromotionStatus $status = PromotionStatus::Active,
        bool $window = false,
    ): Promotion {
        $payload = [
            'status' => $status->value,
            'title' => ['hy' => "Minus {$percent}", 'ru' => "Минус {$percent}"],
            'targets' => array_map(static fn (int $id): array => ['type' => 'product', 'id' => $id], $productIds),
            'benefits' => [['type' => 'percent', 'percent' => $percent]],
        ];

        if ($window) {
            $payload['startsAt'] = now()->subDay()->toIso8601String();
            $payload['endsAt'] = now()->addDays(7)->toIso8601String();
        }

        $response = $this->actingAs($admin)->postJson('/api/v1/admin/pricing/promotions', $payload)->assertCreated();

        return Promotion::query()->with('targets')->findOrFail((int) $response->json('promotion.id'));
    }

    private function createCategory(User $admin, string $name): array
    {
        $response = $this->actingAs($admin)->postJson('/api/v1/admin/catalog/categories', [
            'name' => ['hy' => $name, 'ru' => $name],
            'isPublished' => true,
        ])->assertCreated();

        return ['id' => (int) $response->json('id')];
    }

    /** @return int the published product id */
    private function publishProduct(User $admin, array $category, string $sku, int $price): int
    {
        $id = (int) $this->actingAs($admin)->postJson('/api/v1/admin/catalog/products', [
            'sku' => $sku,
            'name' => ['hy' => "Product {$sku}", 'ru' => "Product {$sku}"],
            'price' => $price,
            'categoryId' => $category['id'],
        ])->assertCreated()->json('id');

        $this->actingAs($admin)->postJson("/api/v1/admin/catalog/products/{$id}/status", ['to' => 'published'])->assertOk();

        return $id;
    }

    private function makeAdmin(): User
    {
        return $this->makeUser('discount-admin@example.com', 'Discount Admin', 'admin');
    }

    private function makeUser(string $email, string $name, string $role): User
    {
        $user = User::query()->create([
            'name' => $name,
            'email' => $email,
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ]);
        $user->roles()->attach(Role::query()->where('name', $role)->firstOrFail()->id);

        return $user->refresh();
    }
}
