<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Http\Resources\ProductResource;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Database\Eloquent\MissingAttributeException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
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

    public function test_required_category_attributes_are_loaded_and_round_trip_before_publication(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Required attributes');
        $bindings = [];
        foreach (['power' => 'integer', 'grounded' => 'boolean', 'colors' => 'multi_select', 'length' => 'measurement'] as $code => $type) {
            $attribute = $this->actingAs($admin)->postJson('/api/v1/admin/catalog/attributes', [
                'code' => $code, 'type' => $type, 'label' => ['hy' => $code, 'ru' => $code],
            ])->assertCreated()->json('id');
            $bindings[] = ['attributeId' => (int) $attribute, 'isRequired' => true, 'order' => count($bindings)];
            if ($code === 'colors') {
                $this->actingAs($admin)->postJson("/api/v1/admin/catalog/attributes/{$attribute}/options", [
                    'value' => 'red', 'label' => ['hy' => 'Կարմիր', 'ru' => 'Красный'],
                ])->assertCreated();
            }
        }
        $this->actingAs($admin)->putJson("/api/v1/admin/catalog/categories/{$category['id']}/attributes", ['attributes' => $bindings])->assertOk();
        $this->getJson("/api/v1/admin/catalog/attributes?categoryId={$category['id']}")
            ->assertOk()->assertJsonCount(4, 'items')->assertJsonPath('items.0.isRequired', true);
        $created = $this->postJson('/api/v1/admin/catalog/products', [
            'sku' => 'LX-ATTR-1', 'name' => ['hy' => 'Attribute draft'], 'price' => 100,
            'categoryId' => $category['id'], 'status' => 'draft',
        ])->assertCreated();
        $id = $created->json('id');
        $this->postJson("/api/v1/admin/catalog/products/{$id}/status", ['to' => 'published'])
            ->assertUnprocessable()->assertJsonPath('code', 'MISSING_REQUIRED_ATTRIBUTE')
            ->assertJsonPath('details.attributeCode', 'power');
        $values = ['power' => 0, 'grounded' => false, 'colors' => ['red'], 'length' => ['value' => 2.5, 'unit' => 'm']];
        $updated = $this->patchJson("/api/v1/admin/catalog/products/{$id}", ['attributes' => $values])
            ->assertOk()->assertJsonPath('attributes.grounded', false)->assertJsonPath('attributes.colors', ['red'])
            ->assertJsonPath('attributes.length.value', 2.5);
        $this->patchJson("/api/v1/admin/catalog/products/{$id}", ['attributes' => $updated->json('attributes')])->assertOk();
        foreach (['grounded' => 'not a boolean', 'colors' => 'red', 'length' => ['value' => '1e999']] as $code => $invalid) {
            $this->patchJson("/api/v1/admin/catalog/products/{$id}", ['attributes' => [$code => $invalid]])
                ->assertUnprocessable()->assertJsonPath('code', 'INVALID_ATTRIBUTE_VALUE')->assertJsonPath('details.attributeCode', $code);
        }
        $this->postJson("/api/v1/admin/catalog/products/{$id}/status", ['to' => 'published'])->assertOk();
        $this->patchJson("/api/v1/admin/catalog/products/{$id}", ['attributes' => ['power' => 'not a number']])
            ->assertUnprocessable()->assertJsonPath('details.attributeCode', 'power');
        $this->getJson("/api/v1/admin/catalog/products/{$id}")->assertOk()->assertJsonPath('attributes.grounded', false);
    }

    public function test_category_changes_preserve_attributes_and_require_explicit_removal(): void
    {
        $admin = $this->makeAdmin();
        $first = $this->createCategory($admin, 'First attributes');
        $second = $this->createCategory($admin, 'Second attributes');
        $ids = [];
        foreach (['shared', 'old', 'new'] as $code) {
            $ids[$code] = (int) $this->actingAs($admin)->postJson('/api/v1/admin/catalog/attributes', [
                'code' => $code, 'type' => 'text', 'label' => ['hy' => $code],
            ])->assertCreated()->json('id');
        }
        foreach ([[$first, ['shared', 'old']], [$second, ['shared', 'new']]] as [$category, $codes]) {
            $this->putJson("/api/v1/admin/catalog/categories/{$category['id']}/attributes", [
                'attributes' => array_map(fn ($code) => ['attributeId' => $ids[$code], 'isRequired' => true], $codes),
            ])->assertOk();
        }
        $id = $this->postJson('/api/v1/admin/catalog/products', [
            'sku' => 'LX-CATEGORY-1', 'name' => ['hy' => 'Category draft'], 'price' => 10,
            'categoryId' => $first['id'], 'attributes' => ['shared' => 'Keep', 'old' => 'Remove'],
        ])->assertCreated()->json('id');
        // BUG-015: changing category is a patch, never a silent erase — shared and
        // now-incompatible values survive until the editor removes them explicitly.
        $this->patchJson("/api/v1/admin/catalog/products/{$id}", ['categoryId' => $second['id']])
            ->assertOk()->assertJsonPath('attributes', ['shared' => 'Keep', 'old' => 'Remove']);
        $this->postJson("/api/v1/admin/catalog/products/{$id}/status", ['to' => 'published'])
            ->assertUnprocessable()->assertJsonPath('details.attributeCode', 'new');
        $this->patchJson("/api/v1/admin/catalog/products/{$id}", ['attributes' => ['old' => null]])
            ->assertOk()->assertJsonPath('attributes', ['shared' => 'Keep']);
        $this->patchJson("/api/v1/admin/catalog/products/{$id}", ['attributes' => ['new' => 'Fresh']])
            ->assertOk()->assertJsonPath('attributes', ['shared' => 'Keep', 'new' => 'Fresh']);
        $this->patchJson("/api/v1/admin/catalog/products/{$id}", ['categoryId' => null])
            ->assertOk()->assertJsonPath('categoryId', null)
            ->assertJsonPath('attributes', ['shared' => 'Keep', 'new' => 'Fresh']);
        $this->patchJson("/api/v1/admin/catalog/products/{$id}", ['categoryId' => $second['id']])
            ->assertOk()->assertJsonPath('attributes', ['shared' => 'Keep', 'new' => 'Fresh']);
        $this->postJson("/api/v1/admin/catalog/products/{$id}/status", ['to' => 'published'])->assertOk();
    }

    public function test_commercial_availability_and_delivery_settings_persist_separately_from_stock(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Availability');
        $id = $this->postJson('/api/v1/admin/catalog/products', [
            'sku' => 'LX-AVAIL-1',
            'name' => ['hy' => 'Availability product', 'ru' => 'Availability product'],
            'price' => 500,
            'categoryId' => $category['id'],
            'availabilityType' => 'on_order',
            'leadTimeDays' => ['min' => 2, 'max' => 6],
            'handlingDays' => 1,
            'pickupReady' => false,
            'status' => 'published',
            // Legacy/unbacked stock input must never be accepted as product stock.
            'stock' => 999,
        ])->assertCreated()
            ->assertJsonPath('availabilityType', 'on_order')
            ->assertJsonPath('leadTimeDays', ['min' => 2, 'max' => 6])
            ->assertJsonPath('handlingDays', 1)
            ->assertJsonPath('pickupReady', false)
            ->assertJsonPath('availability.available_qty', 0)
            ->json('id');

        $this->getJson("/api/v1/admin/catalog/products/{$id}")
            ->assertOk()
            ->assertJsonPath('availabilityType', 'on_order')
            ->assertJsonPath('leadTimeDays.max', 6)
            ->assertJsonPath('availability.available_qty', 0);

        $slug = (string) $this->getJson("/api/v1/admin/catalog/products/{$id}")->json('slug');
        $this->getJson("/api/v1/catalog/products/{$slug}")
            ->assertOk()
            ->assertJsonPath('availabilityType', 'on_order')
            ->assertJsonPath('leadTimeDays.min', 2)
            ->assertJsonPath('handlingDays', 1)
            ->assertJsonPath('pickupReady', false)
            ->assertJsonPath('availability.available_qty', 0);

        // Switching the commercial promise persists; clearing it is explicit null.
        $this->patchJson("/api/v1/admin/catalog/products/{$id}", [
            'availabilityType' => 'in_stock',
            'leadTimeDays' => null,
            'handlingDays' => null,
        ])->assertOk()
            ->assertJsonPath('availabilityType', 'in_stock')
            ->assertJsonPath('leadTimeDays', null)
            ->assertJsonPath('handlingDays', null)
            ->assertJsonPath('availability.available_qty', 0);
        $this->assertDatabaseHas('products', [
            'id' => $id,
            'availability_type' => 'in_stock',
            'lead_time_days_min' => null,
            'lead_time_days_max' => null,
            'handling_days' => null,
        ]);

        $this->patchJson("/api/v1/admin/catalog/products/{$id}", ['availabilityType' => null])
            ->assertOk()->assertJsonPath('availabilityType', null);
        $this->patchJson("/api/v1/admin/catalog/products/{$id}", [
            'leadTimeDays' => ['min' => 5, 'max' => 2],
        ])->assertUnprocessable();
        $this->patchJson("/api/v1/admin/catalog/products/{$id}", [
            'leadTimeDays' => ['min' => 3],
        ])->assertUnprocessable();
    }

    public function test_missing_attribute_rolls_back_published_create_and_update(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Rollback attributes');
        $attribute = $this->actingAs($admin)->postJson('/api/v1/admin/catalog/attributes', [
            'code' => 'technical', 'type' => 'text', 'label' => ['hy' => 'Technical'],
        ])->assertCreated()->json('id');
        $this->putJson("/api/v1/admin/catalog/categories/{$category['id']}/attributes", [
            'attributes' => [['attributeId' => (int) $attribute, 'isRequired' => true]],
        ])->assertOk();
        $payload = ['sku' => 'LX-ROLLBACK-1', 'name' => ['hy' => 'Original'], 'price' => 10, 'categoryId' => $category['id'], 'status' => 'published'];
        $this->postJson('/api/v1/admin/catalog/products', $payload)
            ->assertUnprocessable()->assertJsonPath('details.attributeCode', 'technical');
        $this->assertDatabaseMissing('products', ['sku' => 'LX-ROLLBACK-1']);
        $payload['attributes'] = ['technical' => 'Filled'];
        $id = $this->postJson('/api/v1/admin/catalog/products', $payload)->assertCreated()->json('id');
        $this->patchJson("/api/v1/admin/catalog/products/{$id}", ['name' => ['hy' => 'Changed'], 'attributes' => ['technical' => '  ']])
            ->assertUnprocessable()->assertJsonPath('details.attributeCode', 'technical');
        $this->getJson("/api/v1/admin/catalog/products/{$id}")->assertOk()
            ->assertJsonPath('name.hy', 'Original')->assertJsonPath('attributes.technical', 'Filled');
        $this->assertDatabaseCount('products', 1);
    }

    public function test_draft_preview_is_staff_only_and_never_exposes_cost(): void
    {
        $admin = $this->makeAdmin();
        $created = $this->actingAs($admin)->postJson('/api/v1/admin/catalog/products', [
            'sku' => 'LX-PREVIEW-1', 'name' => ['hy' => 'Preview'], 'price' => 0, 'costPrice' => 20,
        ])->assertCreated();
        $slug = $created->json('slug');
        $this->getJson("/api/v1/admin/catalog/products/preview/{$slug}")
            ->assertOk()->assertJsonPath('active', false)->assertJsonMissingPath('costPrice');
        $this->getJson("/api/v1/catalog/products/{$slug}")->assertNotFound();
        $customer = User::query()->create(['name' => 'Customer', 'email' => 'preview-customer@example.com', 'password' => 'Passw0rd!xyz', 'status' => AccountStatus::Active, 'email_verified_at' => now()]);
        $this->actingAs($customer)->getJson("/api/v1/admin/catalog/products/preview/{$slug}")->assertForbidden();
        auth()->forgetGuards();
        $this->getJson("/api/v1/admin/catalog/products/preview/{$slug}")->assertUnauthorized();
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
     * There is no server-generated SKU anymore: `sku` is the manufacturer's own
     * article number, typed by the operator, while the `LX-…` identifier is the
     * internal code (Product::internalCode()) — a read-only projection of the
     * primary key, never a SKU and never offered as one. The product's SKU must
     * be whatever the operator entered.
     */
    public function test_sku_is_stored_verbatim_and_never_autogenerated(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Verbatim');

        $created = $this->actingAs($admin)->postJson('/api/v1/admin/catalog/products', [
            'sku' => 'GROHE-32467002',
            'name' => ['hy' => 'Verbatim Name'],
            'price' => 100,
            'categoryId' => $category['id'],
        ])->assertCreated()->json();

        $this->assertSame('GROHE-32467002', $created['sku']);
        $this->assertStringStartsWith('LX-', (string) $created['internalCode']);
        $this->assertNotSame($created['internalCode'], $created['sku'], 'the internal code is never substituted for the SKU');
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

        $this->adjust($admin, $redInStock, 5);
        $this->adjust($admin, $blueInStock, 3);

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
        // Option counts cover the whole published pool (including the child
        // category product that now round-trips its color attribute).
        $this->assertSame(3, $options['red']['count']);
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

    /* ---------------------------------------------------------------------
     |  BUG-016 — catalog API failure
     | ------------------------------------------------------------------ */

    /**
     * The reported 500 was a schema/code drift: ProductResource read the BUG-015
     * availability columns while 2026_12_21_000200 had not been applied, and
     * Model::shouldBeStrict() turns that read into MissingAttributeException.
     * Asserting the migrated schema here means "the code shipped without its
     * migration" fails in CI instead of in the admin directory.
     */
    public function test_availability_columns_exist_in_the_migrated_schema(): void
    {
        foreach ([
            'availability_type', 'lead_time_days_min', 'lead_time_days_max',
            'handling_days', 'pickup_ready',
        ] as $column) {
            $this->assertTrue(
                Schema::hasColumn('products', $column),
                "products.{$column} is missing — the availability migration was not applied."
            );
        }
    }

    /**
     * Every directory projection failed at the same line, so paging, sorting and
     * each filter has to answer 200 and carry the availability contract.
     */
    public function test_admin_directory_answers_paging_sorting_and_filtering(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Directory');
        for ($i = 1; $i <= 4; $i++) {
            $this->publishProduct($admin, $category, "LX-B16-{$i}", $i * 100);
        }

        $queries = [
            'default',
            'pageSize=2',
            'pageSize=2&page=2',
            'sort=price_desc',
            'sort=price_asc',
            'sort=newest',
            'sort=oldest',
            'sort=name',
            'sort=internalCode_asc',
            'sort=internalCode_desc',
            'status=published',
            'status=all',
            'archived=1',
            'categoryId='.$category['id'],
            'featured=1',
            'minPrice=150',
            'maxPrice=250',
            'inStock=1',
            'discounted=1',
            'stock=low',
            'stock=out',
            'health=missingPhotos',
            'health=missingPrices',
            'health=profitWarnings',
            'q=LX-B16',
            'q=2',
            'ids[]=1&ids[]=2',
            'page=99&pageSize=100',
        ];

        foreach ($queries as $query) {
            $response = $this->actingAs($admin)
                ->getJson('/api/v1/admin/catalog/products?'.$query);
            $this->assertSame(200, $response->getStatusCode(), "directory query failed: {$query}");
            foreach ($response->json('items', []) as $item) {
                $this->assertArrayHasKey('availabilityType', $item, "availability contract missing: {$query}");
                $this->assertArrayHasKey('leadTimeDays', $item, "availability contract missing: {$query}");
                $this->assertArrayHasKey('handlingDays', $item, "availability contract missing: {$query}");
                $this->assertArrayHasKey('pickupReady', $item, "availability contract missing: {$query}");
            }
        }
    }

    /**
     * The equivalent product-returning endpoints across storefront, editor,
     * inventory, promotions and discount tooling all serialize through
     * ProductResource, so each one is exercised on the same dataset.
     */
    public function test_related_product_endpoints_stay_available(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Related');
        $first = $this->publishProduct($admin, $category, 'LX-B16-A', 100);
        $second = $this->publishProduct($admin, $category, 'LX-B16-B', 200);
        $slug = (string) $this->getJson("/api/v1/admin/catalog/products/{$first}")->json('slug');

        $routes = [
            '/api/v1/catalog/products?page=1&pageSize=2&sort=price_desc',
            "/api/v1/catalog/products/{$slug}",
            "/api/v1/catalog/products/by-ids?ids[]={$first}&ids[]={$second}",
            "/api/v1/catalog/products/{$slug}/related",
            '/api/v1/catalog/search?q=LX-B16',
            '/api/v1/catalog/best-sellers',
            '/api/v1/catalog/filters',
            "/api/v1/admin/catalog/products/{$first}",
            "/api/v1/admin/catalog/products/{$first}/variants",
            "/api/v1/admin/catalog/products/{$first}/images",
            "/api/v1/admin/catalog/products/{$first}/relations",
            "/api/v1/admin/catalog/products/preview/{$slug}",
            '/api/v1/admin/catalog/products/ordered-product-ids',
            '/api/v1/admin/catalog/attributes',
            '/api/v1/admin/pricing/promotions',
            '/api/v1/admin/pricing/product-discounts',
        ];

        foreach ($routes as $route) {
            $this->actingAs($admin)->getJson($route)->assertOk();
        }
    }

    /**
     * Direct regression for the proven stack frame. A consumer is allowed to
     * project a narrow column set; serializing such a model used to raise
     * MissingAttributeException from ProductResource and answer HTTP 500. An
     * unpromised product must serialize the promise as null, never invent one.
     */
    public function test_product_resource_serializes_a_narrowed_projection_without_throwing(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Narrow');
        $id = $this->publishProduct($admin, $category, 'LX-B16-NARROW', 100);

        // Exactly the shape the live database had before 2026_12_21_000200 was
        // applied: every product column except the availability ones.
        $projected = array_values(array_diff(
            Schema::getColumnListing('products'),
            ['availability_type', 'lead_time_days_min', 'lead_time_days_max', 'handling_days', 'pickup_ready'],
        ));

        $narrow = Product::query()->select($projected)->whereKey($id)->firstOrFail();

        // Strict mode is what made the missing projection fatal.
        $this->assertStrictModeIsArmed($narrow);

        $payload = ProductResource::make($narrow)->resolve(Request::create('/'));

        $this->assertNull($payload['availabilityType']);
        $this->assertNull($payload['leadTimeDays']);
        $this->assertNull($payload['handlingDays']);
        $this->assertNull($payload['pickupReady']);
        $this->assertSame('LX-B16-NARROW', $payload['sku']);
        $this->assertSame([], $payload['specs']);

        // A full projection still carries the real promise.
        $full = ProductResource::make(Product::query()->whereKey($id)->firstOrFail())
            ->resolve(Request::create('/'));
        $this->assertArrayHasKey('availabilityType', $full);
    }

    /** Proves the narrowed model genuinely lacks the column, i.e. strict mode is armed. */
    private function assertStrictModeIsArmed(Product $product): void
    {
        $threw = false;
        try {
            $product->availability_type;
        } catch (MissingAttributeException) {
            $threw = true;
        }
        $this->assertTrue($threw, 'strict mode is not armed — this test no longer reproduces BUG-016');
    }

    /* ------------------------------------------------------------------ */

    /**
     * Phase 01 — a variant carries its own purchase cost (acquisition data).
     * The cost round-trips through the admin surface only: the public catalog
     * projection never exposes it, an explicit null clears it and duplicates
     * of a variant SKU or combination stay refused.
     */
    public function test_variant_cost_round_trips_admin_only_and_duplicates_are_refused(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Variant Cost');
        $id = $this->publishProduct($admin, $category, 'LX-VC-1', 100);

        $created = $this->actingAs($admin)->postJson("/api/v1/admin/catalog/products/{$id}/variants", [
            'sku' => 'LX-VC-1-RED',
            'combination' => ['color' => 'Red'],
            'cost' => 40,
            'priceDelta' => 10,
        ])->assertCreated()->assertJsonPath('cost', 40);
        $variantId = (int) $created->json('id');

        $items = $this->actingAs($admin)
            ->getJson("/api/v1/admin/catalog/products/{$id}/variants")
            ->assertOk()->json('items');
        $this->assertSame(40.0, (float) $items[0]['cost']);

        // An explicit null clears the recorded cost; an omitted key preserves it.
        $this->actingAs($admin)
            ->patchJson("/api/v1/admin/catalog/products/{$id}/variants/{$variantId}", ['cost' => null])
            ->assertOk()->assertJsonPath('cost', null);
        $patched = $this->actingAs($admin)
            ->patchJson("/api/v1/admin/catalog/products/{$id}/variants/{$variantId}", ['priceDelta' => 20])
            ->assertOk()->assertJsonPath('priceDelta', 20);
        // A partial update without combination axes preserves the recorded combination.
        $this->assertSame(['color' => 'Red'], $patched->json('combination'));

        // The public projection never carries acquisition cost.
        $body = (string) $this->getJson('/api/v1/catalog/products/LX-VC-1')->assertOk()->getContent();
        $this->assertStringNotContainsString('"cost"', $body);
        $public = json_decode($body, true);
        $this->assertNotEmpty($public['variants']);
        $this->assertArrayNotHasKey('cost', $public['variants'][0]);

        // Duplicate SKU and duplicate combination stay refused.
        $this->actingAs($admin)->postJson("/api/v1/admin/catalog/products/{$id}/variants", [
            'sku' => 'LX-VC-1-RED',
            'combination' => ['color' => 'Blue'],
        ])->assertStatus(409)->assertJsonPath('code', 'SKU_TAKEN');
        $this->actingAs($admin)->postJson("/api/v1/admin/catalog/products/{$id}/variants", [
            'sku' => 'LX-VC-1-BLUE',
            'combination' => ['color' => 'Red'],
        ])->assertStatus(409)->assertJsonPath('code', 'DUPLICATE_VARIANT');
    }

    /**
     * Phase 01 — the availability row exposes each variant's OWN sellable
     * quantity, so the storefront judges a selected variant by its own stock
     * and a parent never borrows an unrelated variant's balance.
     */
    public function test_availability_exposes_per_variant_sellable_quantity(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Variant Stock');
        $id = $this->publishProduct($admin, $category, 'LX-VS-1', 100);

        $variantId = (int) $this->actingAs($admin)->postJson("/api/v1/admin/catalog/products/{$id}/variants", [
            'sku' => 'LX-VS-1-A',
            'combination' => ['color' => 'Red'],
        ])->assertCreated()->json('id');
        $otherId = (int) $this->actingAs($admin)->postJson("/api/v1/admin/catalog/products/{$id}/variants", [
            'sku' => 'LX-VS-1-B',
            'combination' => ['color' => 'Blue'],
        ])->assertCreated()->json('id');

        foreach ([[$variantId, 7], [$otherId, 3]] as [$sellableId, $quantity]) {
            $this->actingAs($admin)->postJson('/api/v1/admin/inventory/adjustments', [
                'sellableType' => 'variant',
                'sellableId' => $sellableId,
                'reason' => 'opening',
                'quantity' => $quantity,
            ])->assertCreated();
        }

        $row = $this->getJson('/api/v1/catalog/products/LX-VS-1')->assertOk()->json('availability');
        $this->assertSame(7, $row['variant_qty'][(string) $variantId]);
        $this->assertSame(3, $row['variant_qty'][(string) $otherId]);
        $this->assertSame(10, $row['available_qty'], 'the parent total aggregates both variants');
        $this->assertSame('available', $row['status']);
    }

    /**
     * BUG-027 — `product_variants.id` and `products.id` come from independent
     * sequences, so a variant can carry the SAME NUMBER as its own product. The
     * availability row must keep those two sellables apart: a variant-led product
     * used to lose both map entries on the collision and report `out_of_stock`
     * while it held stock.
     */
    public function test_availability_separates_a_variant_whose_id_equals_the_product_id(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Collision');
        $id = $this->publishProduct($admin, $category, 'LX-COLL-1', 100);

        $variantId = (int) $this->actingAs($admin)->postJson("/api/v1/admin/catalog/products/{$id}/variants", [
            'sku' => 'LX-COLL-1-A',
            'combination' => ['color' => 'Red'],
        ])->assertCreated()->json('id');

        // Force the exact production condition instead of hoping the sequences meet.
        DB::table('product_variants')->where('id', $variantId)->update(['id' => $id]);
        $this->assertSame($id, (int) DB::table('product_variants')->where('sku', 'LX-COLL-1-A')->value('id'));

        $this->actingAs($admin)->postJson('/api/v1/admin/inventory/adjustments', [
            'sellableType' => 'product', 'sellableId' => $id, 'reason' => 'opening', 'quantity' => 5,
        ])->assertCreated();
        $this->actingAs($admin)->postJson('/api/v1/admin/inventory/adjustments', [
            'sellableType' => 'variant', 'sellableId' => $id, 'reason' => 'opening', 'quantity' => 7,
        ])->assertCreated();

        $row = $this->getJson('/api/v1/catalog/products/LX-COLL-1')->assertOk()->json('availability');
        $this->assertSame(5, $row['product_qty'], 'the product-level balance keeps its own row');
        $this->assertSame(7, $row['variant_qty'][(string) $id], 'the variant balance is keyed by the variant');
        $this->assertSame('available', $row['variants'][(string) $id] ?? null, 'the variant map survived the collision');
        $this->assertSame('available', $row['status']);
        $this->assertSame(12, $row['available_qty']);
    }

    /**
     * Unified product/variant creation §2 and §8: the parent picker is served by the
     * ordinary admin directory in candidate mode, and a variant is a first-class
     * sellable — its own barcode (unique across every sellable) and its own internal
     * code from a disjoint band.
     */
    public function test_parent_candidate_directory_and_variant_identity(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Parent Candidates');
        $parent = $this->publishProduct($admin, $category, 'PD-PARENT', 5000);
        $child = $this->publishProduct($admin, $category, 'PD-CHILD', 4000);

        $items = $this->actingAs($admin)
            ->getJson('/api/v1/admin/catalog/products?forParent=1&excludeProductId='.$child.'&per_page=100')
            ->assertOk()->json('items');
        $ids = array_column($items, 'id');
        $this->assertContains((string) $parent, $ids, 'a normal published product can host a family');
        $this->assertNotContains((string) $child, $ids, 'the record being attached is never offered as its own parent');
        $this->assertSame([0], array_values(array_unique(array_map(fn (array $i): int => (int) ($i['variantCount'] ?? -1), $items))), 'every candidate row states its family size');
        $this->assertMatchesRegularExpression('/^LX-\d{5}$/', $items[0]['internalCode']);

        // The variant gets its own scannable identity, and that code resolves to
        // exactly one sellable — never to a product.
        $variant = $this->actingAs($admin)->postJson("/api/v1/admin/catalog/products/{$parent}/variants", [
            'sku' => 'PD-PARENT-RED', 'barcode' => 'PD-BARCODE-1', 'combination' => ['color' => 'Red'],
        ])->assertCreated()->json();
        $this->assertSame('PD-BARCODE-1', $variant['barcode']);
        $this->assertMatchesRegularExpression('/^LX-101\d*$/', $variant['internalCode']);
        $this->assertNull(Product::idFromInternalCode($variant['internalCode']), 'a variant code is not a product code');
        $this->assertSame((int) $variant['id'], ProductVariant::idFromInternalCode($variant['internalCode']));

        // A barcode means one sellable, wherever it is presented.
        $this->actingAs($admin)->postJson("/api/v1/admin/catalog/products/{$child}/variants", [
            'sku' => 'PD-CHILD-RED', 'barcode' => 'PD-BARCODE-1', 'combination' => ['color' => 'Red'],
        ])->assertStatus(409)->assertJsonPath('code', 'BARCODE_TAKEN');
        DB::table('products')->where('id', $child)->update(['barcode' => 'PD-PRODUCT-BAR']);
        $this->actingAs($admin)->postJson("/api/v1/admin/catalog/products/{$parent}/variants", [
            'sku' => 'PD-PARENT-BLU', 'barcode' => 'PD-PRODUCT-BAR', 'combination' => ['color' => 'Blue'],
        ])->assertStatus(409)->assertJsonPath('code', 'BARCODE_TAKEN');

        // The picker finds the family through the variant it cannot yet see.
        $found = $this->actingAs($admin)
            ->getJson('/api/v1/admin/catalog/products?q=PD-BARCODE-1&per_page=50')
            ->assertOk()->json('items');
        $this->assertContains((string) $parent, array_column($found, 'id'));
        $this->assertSame(1, ProductVariant::query()->count(), 'a refused variant write created nothing');

        // A product that is retained provenance of a variant is no longer a parent
        // candidate — promoting it would nest two families (§2 guard, one authority).
        $retired = $this->publishProduct($admin, $category, 'PD-RETIRED', 3000);
        DB::table('product_variants')->where('id', $variant['id'])->update(['origin_product_id' => $retired]);
        $candidates = $this->actingAs($admin)
            ->getJson('/api/v1/admin/catalog/products?forParent=1&per_page=100')->assertOk()->json('items');
        $this->assertNotContains((string) $retired, array_column($candidates, 'id'));
        $this->assertContains((string) $parent, array_column($candidates, 'id'));
    }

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

    private function adjust(User $admin, int $productId, float $quantity): void
    {
        $this->actingAs($admin)->postJson('/api/v1/admin/inventory/adjustments', [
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
