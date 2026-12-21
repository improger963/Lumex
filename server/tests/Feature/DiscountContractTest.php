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

    /**
     * BUG-017: the campaign editor writes a discount and then reports what the engine
     * stored, reading `targets` / `benefits` back out of the same response. A write
     * used to answer with `null` rule rows (PromotionResource only renders loaded
     * relations), so the operator got no confirmation of the campaign that was saved.
     */
    public function test_promotion_writes_answer_with_the_rule_set_they_stored(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Writeback');
        $first = $this->publishProduct($admin, $category, 'LX-DISC-W1', 1000);
        $second = $this->publishProduct($admin, $category, 'LX-DISC-W2', 2000);

        $created = $this->actingAs($admin)->postJson('/api/v1/admin/pricing/promotions', [
            'status' => 'active',
            'title' => ['hy' => 'Winter', 'ru' => 'Зимняя'],
            'targets' => [
                ['type' => 'product', 'id' => $first],
                ['type' => 'product', 'id' => $second],
            ],
            'benefits' => [['type' => 'percent', 'percent' => 20]],
        ])->assertCreated();

        $promotionId = (int) $created->json('promotion.id');

        $created->assertJsonPath('created', true)
            ->assertJsonPath('promotion.status', 'active')
            ->assertJsonPath('promotion.effectiveStatus', 'active')
            ->assertJsonPath('promotion.targets.0.type', 'product')
            ->assertJsonPath('promotion.targets.0.id', (string) $first)
            ->assertJsonPath('promotion.targets.0.exclude', false)
            ->assertJsonPath('promotion.targets.1.id', (string) $second)
            ->assertJsonPath('promotion.benefits.0.type', 'percent')
            ->assertJsonPath('promotion.benefits.0.percent', 20);

        // A patch answers with the terms it just replaced, not the previous ones.
        $this->actingAs($admin)->patchJson("/api/v1/admin/pricing/promotions/{$promotionId}", [
            'status' => 'active',
            'title' => ['hy' => 'Winter', 'ru' => 'Зимняя'],
            'targets' => [
                ['type' => 'product', 'id' => $first],
                ['type' => 'product', 'id' => $second],
            ],
            'benefits' => [['type' => 'percent', 'percent' => 35]],
            'expectedVersion' => (int) $created->json('promotion.version'),
        ])->assertOk()
            ->assertJsonPath('created', false)
            ->assertJsonPath('promotion.benefits.0.percent', 35)
            ->assertJsonPath('promotion.targets.1.id', (string) $second);

        // A lifecycle move is a write too, and it must keep carrying the rule set.
        $this->actingAs($admin)->postJson("/api/v1/admin/pricing/promotions/{$promotionId}/transition", [
            'action' => 'pause',
        ])->assertOk()
            ->assertJsonPath('promotion.status', 'paused')
            ->assertJsonPath('promotion.effectiveStatus', 'paused')
            ->assertJsonPath('promotion.benefits.0.percent', 35)
            ->assertJsonPath('promotion.targets.0.id', (string) $first);
    }

    /**
     * The whole BUG-017 workflow through the seam the editor uses: one campaign over
     * two products is stored in MySQL, surfaces on the Discounts worklist addressed by
     * its promotion id, and moves the authoritative price the storefront reads.
     */
    public function test_a_saved_product_campaign_persists_and_reprices_the_storefront(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Campaign');
        $first = $this->publishProduct($admin, $category, 'LX-DISC-E2E-1', 1000);
        $second = $this->publishProduct($admin, $category, 'LX-DISC-E2E-2', 1500);

        $response = $this->actingAs($admin)->postJson('/api/v1/admin/pricing/promotions', [
            'status' => 'active',
            'title' => ['hy' => '20%', 'ru' => '20%'],
            'targets' => [
                ['type' => 'product', 'id' => $first],
                ['type' => 'product', 'id' => $second],
            ],
            'benefits' => [['type' => 'percent', 'percent' => 20]],
        ])->assertCreated();

        $promotionId = (int) $response->json('promotion.id');

        // Rows exist and target exactly the products the operator picked.
        $this->assertDatabaseHas('promotions', ['id' => $promotionId, 'status' => 'active', 'is_daily_offer' => false]);
        $this->assertSame(
            [$first, $second],
            Promotion::query()->findOrFail($promotionId)->targets()
                ->where('is_exclusion', false)->orderBy('id')->pluck('target_id')->all(),
        );
        $this->assertDatabaseHas('promotion_benefits', ['promotion_id' => $promotionId, 'type' => 'percent', 'percent' => 20]);

        $worklist = $this->actingAs($admin)->getJson('/api/v1/admin/pricing/product-discounts')->assertOk();
        $worklist->assertJsonPath('total', 2)
            ->assertJsonPath('items.0.discount.campaignId', (string) $promotionId)
            ->assertJsonPath('items.0.discountStatus', 'active')
            ->assertJsonPath('items.0.originalPrice', 1000)
            ->assertJsonPath('items.0.price', 800)
            ->assertJsonPath('items.0.discountPercent', 20)
            ->assertJsonPath('items.1.originalPrice', 1500)
            ->assertJsonPath('items.1.price', 1200);

        // Storefront money for both members comes from the same engine resolution.
        foreach ([[$first, 800], [$second, 1200]] as [$id, $expected]) {
            $this->getJson('/api/v1/pricing/price?type=product&id='.$id)
                ->assertOk()
                ->assertJsonPath('price.basePrice', $id === $first ? 1000 : 1500)
                ->assertJsonPath('price.effectivePrice', $expected)
                ->assertJsonPath('price.source', 'product')
                ->assertJsonPath('price.status', 'active');
        }

        // Pausing the campaign takes the discount off every member at once.
        $this->actingAs($admin)->postJson("/api/v1/admin/pricing/promotions/{$promotionId}/transition", [
            'action' => 'pause',
        ])->assertOk();

        $this->getJson('/api/v1/pricing/price?type=product&id='.$second)
            ->assertOk()->assertJsonPath('price.effectivePrice', 1500);
        $this->actingAs($admin)->getJson('/api/v1/admin/pricing/product-discounts?status=active')
            ->assertOk()->assertJsonPath('total', 0);
    }

    /**
     * A campaign whose window has not opened is stored, listed and reported — it is
     * simply not reducing a price yet, and the API says so instead of staying silent.
     */
    public function test_a_campaign_before_its_window_is_reported_scheduled_and_undiscounted(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Upcoming');
        $id = $this->publishProduct($admin, $category, 'LX-DISC-SCHED', 1000);

        $this->actingAs($admin)->postJson('/api/v1/admin/pricing/promotions', [
            'status' => 'active',
            'title' => ['hy' => 'From Friday', 'ru' => 'С пятницы'],
            'targets' => [['type' => 'product', 'id' => $id]],
            'benefits' => [['type' => 'percent', 'percent' => 20]],
            'startsAt' => now()->addDays(2)->toIso8601String(),
            'endsAt' => now()->addDays(9)->toIso8601String(),
        ])->assertCreated()
            ->assertJsonPath('promotion.status', 'active')
            ->assertJsonPath('promotion.effectiveStatus', 'scheduled');

        $this->actingAs($admin)->getJson('/api/v1/admin/pricing/product-discounts')
            ->assertOk()
            ->assertJsonPath('total', 1)
            ->assertJsonPath('items.0.discountStatus', 'scheduled')
            ->assertJsonPath('items.0.discount.active', false)
            ->assertJsonPath('items.0.price', 1000)
            ->assertJsonPath('items.0.discountPercent', 0);

        $this->getJson('/api/v1/pricing/price?type=product&id='.$id)
            ->assertOk()
            ->assertJsonPath('price.effectivePrice', 1000);

        // PromotionEngine::pricable() only loads campaigns whose window has opened, so
        // an upcoming one leaves no teaser on the card either — it is reported by the
        // worklist, which is where the operator manages it.
        $this->assertNull($this->getJson('/api/v1/pricing/price?type=product&id='.$id)->json('price.scheduled'));

        // The worklist can be narrowed to what is live and to what is waiting.
        $this->actingAs($admin)->getJson('/api/v1/admin/pricing/product-discounts?status=scheduled')
            ->assertOk()->assertJsonPath('total', 1);
    }

    /**
     * The catalog engine owns no discount column, so a product patch is not a discount
     * write: it must not create or alter a campaign (BUG-017 removed that writer).
     */
    public function test_a_product_patch_never_creates_a_discount(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'NotAWriter');
        $id = $this->publishProduct($admin, $category, 'LX-DISC-NOOP', 1000);

        $this->actingAs($admin)->patchJson("/api/v1/admin/catalog/products/{$id}", [
            'price' => 1000,
            'discount' => ['type' => 'percent', 'value' => 50, 'active' => true],
        ])->assertOk();

        $this->assertSame(0, Promotion::query()->count());
        $this->getJson('/api/v1/pricing/price?type=product&id='.$id)
            ->assertOk()->assertJsonPath('price.effectivePrice', 1000);
        $this->actingAs($admin)->getJson('/api/v1/admin/pricing/product-discounts')
            ->assertOk()->assertJsonPath('total', 0);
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
