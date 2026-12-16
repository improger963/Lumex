<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Models\PriceList;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\PricingConfigSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Tests\TestCase;

/**
 * End-to-end coverage for Backend V5 pricing (spec §05–§34).
 *
 * SQLite in-memory + array cache + null broadcast + sync queue, matching the V3
 * harness. Drives the real HTTP stack (routes → policies → Form Requests →
 * PricingEngine / Actions → Resources) so the enforced guarantees are asserted
 * exactly as the SPA and admin UI observe them: the server is the single source of
 * price truth, eligibility is resolved from the session (never the body), VIP /
 * wholesale never leaks into a guest read, every edit journals history, bulk is
 * preview-then-confirm, and the import path reuses the authoritative writers.
 */
final class PricingContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->seed(PricingConfigSeeder::class);
    }

    public function test_public_price_card_resolves_base_price(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Lamps');
        $id = $this->publishProduct($admin, $category, 'LX-PRICE-1', 1500);

        $card = $this->getJson('/api/v1/pricing/price?type=product&id='.$id)->assertOk();

        $card->assertJsonPath('price.basePrice', 1500)
            ->assertJsonPath('price.effectivePrice', 1500)
            ->assertJsonPath('price.currency', 'AMD')
            // Server vocabulary (§27): 'none' = plain base price, no list/promotion.
            ->assertJsonPath('price.source', 'none');
    }

    public function test_wholesale_assignment_changes_price_and_is_isolated_from_guests(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Trade');
        $id = $this->publishProduct($admin, $category, 'LX-WS-1', 1500);

        $wholesale = PriceList::query()->where('code', 'WHOLESALE')->firstOrFail();
        $this->actingAs($admin)->putJson("/api/v1/admin/pricing/price-lists/{$wholesale->id}/items", [
            'items' => [['type' => 'product', 'id' => $id, 'price' => 1200]],
        ])->assertOk();

        $customer = $this->makeCustomer('shopper@example.com');
        $this->actingAs($admin)->postJson("/api/v1/admin/pricing/customers/{$customer->id}/pricing", [
            'group' => 'wholesale',
        ])->assertCreated();

        // The assigned shopper sees the wholesale price…
        $this->actingAs($customer)->getJson('/api/v1/pricing/price?type=product&id='.$id)
            ->assertOk()->assertJsonPath('price.effectivePrice', 1200);

        // …while a genuine guest still sees the base price (§34 isolation). The
        // container-held guard would otherwise leak the shopper into this request.
        $this->app['auth']->forgetGuards();
        $this->getJson('/api/v1/pricing/price?type=product&id='.$id)
            ->assertOk()->assertJsonPath('price.effectivePrice', 1500);
    }

    public function test_active_promotion_discounts_price_card(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Sale');
        $id = $this->publishProduct($admin, $category, 'LX-PROMO-1', 1000);

        $this->actingAs($admin)->postJson('/api/v1/admin/pricing/promotions', [
            'status' => 'active',
            'title' => ['hy' => 'Twenty off'],
            'targets' => [['type' => 'product', 'id' => $id]],
            'benefits' => [['type' => 'percent', 'percent' => 20]],
        ])->assertCreated();

        $this->getJson('/api/v1/pricing/price?type=product&id='.$id)
            ->assertOk()
            ->assertJsonPath('price.effectivePrice', 800)
            // Product-target promotion → source 'product' (§27 client vocabulary).
            ->assertJsonPath('price.source', 'product')
            ->assertJsonPath('price.status', 'active');
    }

    public function test_quote_persists_authoritative_snapshot(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Cart');
        $id = $this->publishProduct($admin, $category, 'LX-Q-1', 1500);

        $quote = $this->actingAs($admin)->postJson('/api/v1/pricing/quote', [
            'lines' => [['type' => 'product', 'id' => $id, 'qty' => '2']],
        ])->assertCreated();

        $quote->assertJsonStructure(['quote' => ['id', 'currency', 'subtotal', 'total', 'lines', 'pricingRevision']])
            ->assertJsonPath('quote.subtotal', 3000)
            ->assertJsonPath('quote.total', 3000);
    }

    public function test_base_price_edit_appends_history(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'History');
        $id = $this->publishProduct($admin, $category, 'LX-H-1', 1000);

        $this->actingAs($admin)->postJson("/api/v1/admin/pricing/sellables/product/{$id}/base-price", [
            'price' => 1600,
            'reason' => 'annual repricing',
        ])->assertOk()->assertJsonPath('newMinor', 160000);

        $this->actingAs($admin)->getJson('/api/v1/admin/pricing/price-history?productId='.$id)
            ->assertOk()
            ->assertJsonStructure(['items'])
            ->assertJsonPath('items.0.source', 'manual');
    }

    public function test_bulk_preview_then_confirm_applies(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Bulk');
        $id = $this->publishProduct($admin, $category, 'LX-B-1', 1000);

        $preview = $this->actingAs($admin)->postJson('/api/v1/admin/pricing/bulk/preview', [
            'mode' => 'set_price',
            'scopeType' => 'sellables',
            'operandValue' => 1300,
            'sellables' => [['type' => 'product', 'id' => $id]],
        ])->assertCreated();

        $preview->assertJsonPath('operation.status', 'previewed');
        $operationId = (int) $preview->json('operation.id');

        $this->actingAs($admin)->postJson("/api/v1/admin/pricing/bulk/{$operationId}/confirm")
            ->assertOk()
            ->assertJsonPath('operation.status', 'completed');

        $this->getJson('/api/v1/pricing/price?type=product&id='.$id)
            ->assertOk()->assertJsonPath('price.effectivePrice', 1300);
    }

    public function test_price_import_updates_base_price(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Import');
        $id = $this->publishProduct($admin, $category, 'LX-IMP-1', 1500);

        $csv = "sku,price\nLX-IMP-1,1700\n";
        $file = UploadedFile::fake()->createWithContent('prices.csv', $csv);

        $import = $this->actingAs($admin)->post('/api/v1/admin/pricing/imports', [
            'file' => $file,
            'mode' => 'update',
            'format' => 'csv',
            'dryRun' => false,
        ])->assertStatus(202);

        $importId = (int) $import->json('id');
        $this->actingAs($admin)->getJson("/api/v1/admin/pricing/imports/{$importId}")
            ->assertOk()
            ->assertJsonPath('status', 'completed')
            ->assertJsonPath('updatedRows', 1);

        $this->getJson('/api/v1/pricing/price?type=product&id='.$id)
            ->assertOk()->assertJsonPath('price.effectivePrice', 1700);
    }

    public function test_import_rejects_unknown_sku_without_creating_a_price(): void
    {
        $admin = $this->makeAdmin();

        $csv = "sku,price\nLX-NOPE-999,1700\n";
        $file = UploadedFile::fake()->createWithContent('bad.csv', $csv);

        $import = $this->actingAs($admin)->post('/api/v1/admin/pricing/imports', [
            'file' => $file,
            'mode' => 'upsert',
            'format' => 'csv',
            'dryRun' => true,
        ])->assertStatus(202);

        // §31: an unknown SKU is a row error — never a fictional price.
        $this->actingAs($admin)->getJson('/api/v1/admin/pricing/imports/'.((int) $import->json('id')))
            ->assertOk()
            ->assertJsonPath('failedRows', 1)
            ->assertJsonPath('rows.0.status', 'invalid');
    }

    /* ------------------------------------------------------------------ */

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
        return $this->makeUser('pricing-admin@example.com', 'Pricing Admin', 'admin');
    }

    private function makeCustomer(string $email): User
    {
        return $this->makeUser($email, 'Shopper', 'customer');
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
