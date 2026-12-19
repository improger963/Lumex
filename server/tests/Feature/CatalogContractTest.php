<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Models\Product;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * End-to-end coverage for Backend V3 catalog (spec §05–§24).
 *
 * SQLite in-memory + array cache + null broadcast + sync queue, matching the V2
 * harness. Exercises the real HTTP stack (routes → middleware → Form Requests →
 * Actions → Resources) so the enforced guarantees — publication vs. cost
 * confidentiality, unique SKUs, bounded category depth, optimistic concurrency,
 * publish-completeness and the public read contract — are asserted exactly as the
 * SPA and admin UI will observe them.
 */
final class CatalogContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
    }

    public function test_admin_created_draft_is_hidden_from_public_until_published(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Ceramics');

        $created = $this->actingAs($admin)->postJson('/api/v1/admin/catalog/products', [
            'sku' => 'LX-DRAFT-1',
            'name' => ['hy' => 'Ceramic Mixer'],
            'price' => 1500,
            'categoryId' => $category['id'],
        ]);
        $created->assertCreated()->assertJsonPath('sku', 'LX-DRAFT-1');

        $id = $created->json('id');

        // Draft must not surface in the published public list (§07).
        $this->getJson('/api/v1/catalog/products')->assertOk()
            ->assertJsonCount(0, 'items');

        // Publishing completes the lifecycle and makes it visible (§07 / §14).
        $this->actingAs($admin)->postJson("/api/v1/admin/catalog/products/{$id}/status", ['to' => 'published'])
            ->assertOk()->assertJsonPath('status', 'published');

        $this->getJson('/api/v1/catalog/products')->assertOk()
            ->assertJsonPath('items.0.sku', 'LX-DRAFT-1');
    }

    public function test_public_product_detail_never_exposes_cost_price(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Mixers');
        $id = $this->publishProduct($admin, $category, 'LX-COST-1', 2000, 800);

        $detail = $this->getJson('/api/v1/catalog/products/LX-COST-1')->assertOk();

        // §07 / §24 — cost and margin are structurally absent from public reads.
        $detail->assertJsonMissingPath('costPrice');
        $detail->assertJsonMissingPath('margin');
        $this->assertArrayNotHasKey('costPrice', $detail->json());
    }

    public function test_duplicate_sku_is_refused(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Dup');
        $this->publishProduct($admin, $category, 'LX-DUP-1', 100);

        $this->actingAs($admin)->postJson('/api/v1/admin/catalog/products', [
            'sku' => 'LX-DUP-1',
            'name' => ['hy' => 'Second Name'],
            'price' => 100,
            'categoryId' => $category['id'],
        ])->assertStatus(409)->assertJsonPath('code', 'SKU_TAKEN');
    }

    /**
     * The create form pre-fills a code, so the allocation has to be the server's:
     * a browser counter would propose a SKU the unique index then refuses (§4).
     */
    public function test_sku_suggestion_never_proposes_a_taken_code(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Suggest');

        // Nothing in circulation yet: the sequence opens at the console's first
        // four-digit code rather than at zero.
        $this->actingAs($admin)->getJson('/api/v1/admin/catalog/products/sku-suggestion')
            ->assertOk()
            ->assertJsonPath('sku', 'LX-1000');

        $this->publishProduct($admin, $category, 'LX-1000', 5000);

        $suggested = $this->actingAs($admin)->getJson('/api/v1/admin/catalog/products/sku-suggestion')
            ->assertOk()
            ->json('sku');
        $this->assertNotSame('LX-1000', $suggested);
        $this->assertSame(
            0,
            Product::query()->whereRaw('UPPER(sku) = ?', [strtoupper((string) $suggested)])->count(),
            'the proposal must be free, not merely different',
        );

        // The proposal is genuinely usable — it survives the real unique constraint.
        $this->publishProduct($admin, $category, $suggested, 6000);

        // A legacy lower-case code occupies the same folded slot.
        $this->publishProduct($admin, $category, 'lx-1099', 7000);
        $again = $this->actingAs($admin)->getJson('/api/v1/admin/catalog/products/sku-suggestion')
            ->assertOk()
            ->json('sku');
        $this->assertNotSame('LX-1099', $again);
        $this->assertGreaterThan(1099, (int) substr((string) $again, 3));
    }

    public function test_sku_suggestion_requires_the_products_grant(): void
    {
        $shopper = User::query()->create([
            'name' => 'Shopper',
            'email' => 'sku-shopper@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();

        $this->actingAs($shopper)
            ->getJson('/api/v1/admin/catalog/products/sku-suggestion')
            ->assertForbidden();
    }

    public function test_incomplete_product_cannot_be_published(): void
    {
        $admin = $this->makeAdmin();
        // No category → assertPublishable() must refuse the transition (§07).
        $created = $this->actingAs($admin)->postJson('/api/v1/admin/catalog/products', [
            'sku' => 'LX-INCOMPLETE-1',
            'name' => ['hy' => 'No Category'],
            'price' => 500,
        ])->assertCreated();

        $this->actingAs($admin)
            ->postJson("/api/v1/admin/catalog/products/{$created->json('id')}/status", ['to' => 'published'])
            ->assertStatus(422)->assertJsonPath('code', 'INCOMPLETE_PRODUCT');
    }

    public function test_category_depth_is_bounded(): void
    {
        $admin = $this->makeAdmin();
        $parentId = null;
        // Root is depth 0; max_depth is 4, so depth 5 (the 6th node) must be refused.
        foreach (range(0, 5) as $level) {
            $response = $this->actingAs($admin)->postJson('/api/v1/admin/catalog/categories', [
                'name' => ['hy' => "Level {$level}"],
                'parentId' => $parentId,
            ]);
            if ($level === 5) {
                $response->assertStatus(422)->assertJsonPath('code', 'MAX_DEPTH');

                return;
            }
            $parentId = (int) $response->assertCreated()->json('id');
        }

        $this->fail('Expected MAX_DEPTH to be enforced at the deepest level.');
    }

    public function test_stale_version_update_is_refused(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Versioned');
        $id = $this->publishProduct($admin, $category, 'LX-VER-1', 1000);

        $this->actingAs($admin)->patchJson("/api/v1/admin/catalog/products/{$id}", [
            'name' => ['hy' => 'Renamed Product'],
            'expectedVersion' => 999,
        ])->assertStatus(409)->assertJsonPath('code', 'VERSION_CONFLICT');
    }

    public function test_public_filters_endpoint_returns_facet_contract(): void
    {
        $this->getJson('/api/v1/catalog/filters')->assertOk()
            ->assertJsonStructure(['brands', 'attributes', 'priceRange', 'totalProducts', 'categoryCounts', 'inStockCount']);
    }

    /**
     * Audit F32: the facets response must carry the aggregates the storefront
     * used to derive by walking the whole catalog — per-category counts, the
     * in-stock verdict count and per-option counts with the rendered spec key.
     */
    public function test_facets_aggregate_category_stock_and_option_counts(): void
    {
        $admin = $this->makeAdmin();
        $root = $this->createCategory($admin, 'Facet Root');
        $childId = (int) $this->actingAs($admin)->postJson('/api/v1/admin/catalog/categories', [
            'name' => ['hy' => 'Facet Child', 'ru' => 'Facet Child'],
            'parentId' => $root['id'],
            'isPublished' => true,
        ])->assertCreated()->json('id');

        $attributeId = (int) $this->actingAs($admin)->postJson('/api/v1/admin/catalog/attributes', [
            'code' => 'color',
            'type' => 'select',
            'isFilterable' => true,
            'label' => ['hy' => 'Գույն', 'ru' => 'Цвет'],
        ])->assertCreated()->json('id');
        foreach ([['red', 'Կարմիր', 'Красный'], ['blue', 'Կապույտ', 'Синий']] as [$value, $hy, $ru]) {
            $this->actingAs($admin)->postJson("/api/v1/admin/catalog/attributes/{$attributeId}/options", [
                'value' => $value,
                'label' => ['hy' => $hy, 'ru' => $ru],
            ])->assertCreated();
        }
        $this->actingAs($admin)->putJson("/api/v1/admin/catalog/categories/{$root['id']}/attributes", [
            'attributes' => [['attributeId' => $attributeId, 'isFilterable' => true]],
        ])->assertOk();

        $redInStock = $this->publishProductWithAttributes($admin, $root, 'LX-F-RED-1', 100, ['color' => 'red']);
        $this->publishProductWithAttributes($admin, $root, 'LX-F-RED-2', 200, ['color' => 'red']);
        $blueInStock = $this->publishProductWithAttributes($admin, $root, 'LX-F-BLUE-1', 300, ['color' => 'blue']);
        $this->publishProductWithAttributes($admin, ['id' => $childId], 'LX-F-CHILD-1', 400, ['color' => 'red']);

        $warehouseId = (int) $this->actingAs($admin)->postJson('/api/v1/admin/warehouses', [
            'code' => 'FACET-WH',
            'name' => 'Facet Warehouse',
            'isDefault' => true,
        ])->assertCreated()->json('id');
        $this->adjust($admin, $warehouseId, $redInStock, 5);
        $this->adjust($admin, $warehouseId, $blueInStock, 3);

        $facets = $this->getJson('/api/v1/catalog/filters')->assertOk()->json();

        // Pool totals: four published products, two with real buyable stock.
        $this->assertSame(4, $facets['totalProducts']);
        $this->assertSame(2, $facets['inStockCount']);
        $this->assertSame(3, $facets['categoryCounts'][$root['id']] ?? -1);
        $this->assertSame(1, $facets['categoryCounts'][$childId] ?? -1);

        // Option counts and the rendered spec key the spec sidebar sends back.
        $color = collect($facets['attributes'])->firstWhere('code', 'color');
        $this->assertNotNull($color);
        $options = collect($color['options'])->keyBy('value');
        $this->assertSame(2, $options['red']['count']);
        $this->assertSame(1, $options['blue']['count']);
        $this->assertSame('Գույն::Կարմիր', $options['red']['specKey']);
        $this->assertArrayHasKey('colorHex', $options['red']);
        $this->assertArrayHasKey('label', $options['red']);

        // Narrowing mirrors the list: a child category sees only its own pool.
        $narrowed = $this->getJson('/api/v1/catalog/filters?categoryIds[]='.$childId)->assertOk()->json();
        $this->assertSame(1, $narrowed['totalProducts']);
        $this->assertSame(0, $narrowed['inStockCount']);
        $this->assertSame(['categoryCounts' => [$childId => 1]], ['categoryCounts' => $narrowed['categoryCounts']]);
    }

    /**
     * Audit F32: consumers that only need specific rows (order detail product
     * lookup) must be able to fetch them by exact ids instead of walking.
     */
    public function test_admin_product_ids_filter_narrows_the_directory(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Ids');
        $first = $this->publishProduct($admin, $category, 'LX-IDS-1', 100);
        $this->publishProduct($admin, $category, 'LX-IDS-2', 200);
        $third = $this->publishProduct($admin, $category, 'LX-IDS-3', 300);

        $response = $this->actingAs($admin)
            ->getJson('/api/v1/admin/catalog/products?ids[]='.$first.'&ids[]='.$third)
            ->assertOk();

        $response->assertJsonCount(2, 'items');
        $skus = array_map('strval', array_column($response->json('items'), 'sku'));
        sort($skus);
        $this->assertSame(['LX-IDS-1', 'LX-IDS-3'], $skus);
    }

    /* ------------------------------------------------------------------ */

    /** @return array{id: int, slug: string} */
    private function createCategory(User $admin, string $name): array
    {
        $response = $this->actingAs($admin)->postJson('/api/v1/admin/catalog/categories', [
            'name' => ['hy' => $name, 'ru' => $name],
            'isPublished' => true,
        ])->assertCreated();

        return ['id' => (int) $response->json('id'), 'slug' => (string) $response->json('slug')];
    }

    /** @return int the published product id */
    private function publishProduct(User $admin, array $category, string $sku, int $price, ?int $cost = null): int
    {
        $payload = [
            'sku' => $sku,
            'name' => ['hy' => "Product {$sku}", 'ru' => "Product {$sku}"],
            'price' => $price,
            'categoryId' => $category['id'],
        ];
        if ($cost !== null) {
            $payload['costPrice'] = $cost;
        }

        $id = (int) $this->actingAs($admin)->postJson('/api/v1/admin/catalog/products', $payload)
            ->assertCreated()->json('id');

        $this->actingAs($admin)->postJson("/api/v1/admin/catalog/products/{$id}/status", ['to' => 'published'])->assertOk();

        return $id;
    }

    /** @return int the published product id, carrying typed attribute values. */
    private function publishProductWithAttributes(User $admin, array $category, string $sku, int $price, array $attributes): int
    {
        $id = (int) $this->actingAs($admin)->postJson('/api/v1/admin/catalog/products', [
            'sku' => $sku,
            'name' => ['hy' => "Product {$sku}", 'ru' => "Product {$sku}"],
            'price' => $price,
            'categoryId' => $category['id'],
            'attributes' => $attributes,
        ])->assertCreated()->json('id');

        $this->actingAs($admin)->postJson("/api/v1/admin/catalog/products/{$id}/status", ['to' => 'published'])->assertOk();

        return $id;
    }

    private function adjust(User $admin, int $warehouseId, int $productId, float $quantity): void
    {
        $this->actingAs($admin)->postJson('/api/v1/admin/inventory/adjustments', [
            'warehouseId' => $warehouseId,
            'sellableType' => 'product',
            'sellableId' => $productId,
            'reason' => 'opening',
            'quantity' => $quantity,
        ])->assertCreated();
    }

    private function makeAdmin(): User
    {
        $admin = User::query()->create([
            'name' => 'Catalog Admin',
            'email' => 'catalog-admin@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();
        $admin->roles()->attach(Role::query()->where('name', 'admin')->firstOrFail()->id);

        return $admin->refresh();
    }
}
