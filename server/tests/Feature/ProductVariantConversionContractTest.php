<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Product → variant conversion (unified catalog creation §5).
 *
 * Conversion is the only catalog write that re-homes an existing sellable, so the
 * guarantees that matter are preservation and single ownership: history, orders,
 * images, carts, the SKU/LX identity and the customer URL survive, stock MOVES
 * (never duplicates), balances are only ever written by the inventory engine, and
 * every refusal is explained before anything is confirmed. Runs the real HTTP
 * stack (routes → Form Request → policy → Action → Resources) against the same
 * SQLite harness as the catalog contract suite.
 */
final class ProductVariantConversionContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
    }

    public function test_preview_reports_the_plan_and_writes_nothing(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Conversion Preview');
        $parent = $this->publishProduct($admin, $category, 'CV-PARENT', 5000);
        $source = $this->publishProduct($admin, $category, 'CV-SOURCE', 4210);
        $this->adjust($admin, 'product', $source, 5);

        $preview = $this->actingAs($admin)
            ->postJson("/api/v1/admin/catalog/products/{$source}/convert-to-variant/preview", ['parentProductId' => (string) $parent])
            ->assertOk()
            ->assertJsonPath('canConvert', true)
            ->json();

        // The plan is stated in the identity the operator recognises: the SKU stays,
        // the LX code is carried over as the previous code, stock is counted once.
        $this->assertSame('CV-SOURCE', $preview['planned']['sku']);
        $this->assertSame(Product::internalCodeFromId($source), $preview['planned']['previousInternalCode']);
        $this->assertSame(5, $preview['dependencies']['stock']['available']);
        $this->assertSame([], $preview['blockers']);

        $this->assertSame('published', DB::table('products')->where('id', $source)->value('status'));
        $this->assertSame(0, ProductVariant::query()->count(), 'a preview must not create the variant');
        $this->assertSame(5.0, (float) DB::table('inventory_balances')->where('sellable_type', 'product')->where('sellable_id', $source)->value('on_hand_qty'));
    }

    public function test_conversion_retires_the_source_and_moves_the_sellable_once(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Conversion');
        $parent = $this->publishProduct($admin, $category, 'CX-PARENT', 5000);
        $source = $this->publishProduct($admin, $category, 'CX-SOURCE', 4210);
        $sourceSlug = (string) Product::query()->findOrFail($source)->slug;
        $this->adjust($admin, 'product', $source, 5);
        $this->adjust($admin, 'product', $parent, 6);

        $response = $this->actingAs($admin)
            ->postJson("/api/v1/admin/catalog/products/{$source}/convert-to-variant", ['parentProductId' => (string) $parent])
            ->assertCreated();
        $variantId = (int) $response->json('variant.id');
        $this->assertSame((string) $parent, $response->json('parentProductId'));
        $this->assertSame((string) $source, $response->json('convertedProductId'));

        // Identity: the row survives (archive, not delete) with its slug, SKU and code.
        $retired = DB::table('products')->where('id', $source)->first();
        $this->assertSame('archived', $retired->status);
        $this->assertSame($sourceSlug, $retired->slug);
        $this->assertSame('CX-SOURCE', $retired->sku);
        $this->assertNotNull($retired->archived_at, 'the lifecycle action stamped the archive time');

        $variant = ProductVariant::query()->findOrFail($variantId);
        $this->assertSame($parent, (int) $variant->product_id);
        $this->assertSame($source, (int) $variant->origin_product_id);
        $this->assertSame('CX-SOURCE', $variant->sku);
        $this->assertSame(4210_00 - 5000_00, (int) $variant->price_delta_minor, 'the source price is kept as a delta off the parent');
        $this->assertStringStartsWith('LX-101', (string) $variant->internalCode());
        // The parent's own price is never silently rewritten by a joining variant.
        $this->assertSame(5000_00, (int) Product::query()->findOrFail($parent)->base_price_minor);

        // Stock moved exactly once: drained source row, one in/out pair, no new balance.
        $this->assertSame(0.0, (float) DB::table('inventory_balances')->where('sellable_type', 'product')->where('sellable_id', $source)->sum('on_hand_qty'));
        $this->assertSame(5.0, (float) DB::table('inventory_balances')->where('sellable_type', 'variant')->where('sellable_id', $variantId)->sum('on_hand_qty'));
        $this->assertSame(6.0, (float) DB::table('inventory_balances')->where('sellable_type', 'product')->where('sellable_id', $parent)->sum('on_hand_qty'), 'the parent balance is untouched');
        $this->assertSame(2, DB::table('inventory_movements')->where('idempotency_key', 'like', "convert:{$source}:%")->count(), 'one out and one in, never a third posting');
        $this->assertSame(0.0, (float) DB::table('inventory_movements')->where('idempotency_key', 'like', "convert:{$source}:%")->sum('quantity'), 'the pair conserves the units');

        // The customer URL keeps working: the old slug answers with the family and the variant.
        $continuity = $this->getJson('/api/v1/catalog/products/'.$sourceSlug)->assertOk()->json();
        $this->assertSame((string) Product::query()->findOrFail($parent)->slug, $continuity['redirectSlug']);
        $this->assertSame((string) $variantId, $continuity['convertedVariantId']);

        // And the converted variant is a real public sellable with its own stock.
        $row = $this->getJson('/api/v1/catalog/sellables?items%5B%5D='."variant:{$variantId}")->assertOk()->json('items.0');
        $this->assertSame('variant', $row['sellableType']);
        $this->assertSame((string) $parent, $row['parentProductId']);
        $this->assertSame(5, $row['availability']['available_qty']);
        $this->assertArrayNotHasKey('costPrice', $row);
        $this->assertArrayNotHasKey('costPriceMinor', $row);
    }

    public function test_refusals_are_explained_and_nothing_is_written(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Conversion Refusal');
        $parent = $this->publishProduct($admin, $category, 'CR-PARENT', 5000);
        $sourceWithVariants = $this->publishProduct($admin, $category, 'CR-SOURCE', 4210);
        $this->actingAs($admin)->postJson("/api/v1/admin/catalog/products/{$sourceWithVariants}/variants", [
            'sku' => 'CR-SOURCE-A', 'combination' => ['color' => 'Red'],
        ])->assertCreated();

        // A source that owns a family cannot be moved wholesale.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/catalog/products/{$sourceWithVariants}/convert-to-variant/preview", ['parentProductId' => (string) $parent])
            ->assertOk()
            ->assertJsonPath('canConvert', false)
            ->assertJsonPath('blockers.0.code', 'CONVERSION_SOURCE_HAS_VARIANTS');
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/catalog/products/{$sourceWithVariants}/convert-to-variant", ['parentProductId' => (string) $parent])
            ->assertStatus(409)
            ->assertJsonPath('code', 'CONVERSION_SOURCE_HAS_VARIANTS');

        // Self-reference is refused on both screens.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/catalog/products/{$parent}/convert-to-variant/preview", ['parentProductId' => (string) $parent])
            ->assertOk()
            ->assertJsonPath('canConvert', false)
            ->assertJsonPath('blockers.0.code', 'CONVERSION_SELF_PARENT');

        // A missing parent is a validation failure, not a silent no-op.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/catalog/products/{$parent}/convert-to-variant/preview", [])
            ->assertStatus(422);

        $this->assertSame('published', DB::table('products')->where('id', $sourceWithVariants)->value('status'));
        $this->assertSame(1, ProductVariant::query()->count());
    }

    public function test_a_retired_provenance_row_cannot_parent_another_family(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Conversion Nesting');
        $parent = $this->publishProduct($admin, $category, 'CN-PARENT', 5000);
        $source = $this->publishProduct($admin, $category, 'CN-SOURCE', 4210);
        $other = $this->publishProduct($admin, $category, 'CN-OTHER', 3000);
        $this->adjust($admin, 'product', $source, 2);

        $this->actingAs($admin)
            ->postJson("/api/v1/admin/catalog/products/{$source}/convert-to-variant", ['parentProductId' => (string) $parent])
            ->assertCreated();

        // Variants are exactly one level deep: the retired row already lives inside a family.
        $this->actingAs($admin)
            ->postJson("/api/v1/admin/catalog/products/{$other}/convert-to-variant/preview", ['parentProductId' => (string) $source])
            ->assertOk()
            ->assertJsonPath('canConvert', false)
            ->assertJsonPath('blockers.1.code', 'CONVERSION_PARENT_IS_VARIANT');

        // The first stated refusal is returned; both codes belong to the same rule
        // (a retired provenance row is archived AND already lives in a family).
        $refusal = $this->actingAs($admin)
            ->postJson("/api/v1/admin/catalog/products/{$other}/convert-to-variant", ['parentProductId' => (string) $source])
            ->assertStatus(409)
            ->json('code');
        $this->assertContains($refusal, ['CONVERSION_PARENT_IS_VARIANT', 'CONVERSION_PARENT_ARCHIVED']);

        $this->assertSame(1, ProductVariant::query()->count(), 'the nested conversion did not happen');
        $this->assertSame('published', DB::table('products')->where('id', $other)->value('status'));
    }

    public function test_conversion_requires_the_products_capability(): void
    {
        $admin = $this->makeAdmin();
        $category = $this->createCategory($admin, 'Conversion Gate');
        $parent = $this->publishProduct($admin, $category, 'CG-PARENT', 5000);
        $source = $this->publishProduct($admin, $category, 'CG-SOURCE', 4210);

        $shopper = User::query()->create([
            'name' => 'Plain Shopper',
            'email' => 'shopper@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ]);

        $this->actingAs($shopper)
            ->postJson("/api/v1/admin/catalog/products/{$source}/convert-to-variant/preview", ['parentProductId' => (string) $parent])
            ->assertForbidden();
        $this->actingAs($shopper)
            ->postJson("/api/v1/admin/catalog/products/{$source}/convert-to-variant", ['parentProductId' => (string) $parent])
            ->assertForbidden();

        $this->assertSame('published', DB::table('products')->where('id', $source)->value('status'));
        $this->assertSame(0, ProductVariant::query()->count());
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

    private function adjust(User $admin, string $type, int $sellableId, float $quantity): void
    {
        $this->actingAs($admin)->postJson('/api/v1/admin/inventory/adjustments', [
            'sellableType' => $type,
            'sellableId' => $sellableId,
            'reason' => 'opening',
            'quantity' => $quantity,
        ])->assertCreated();
    }

    private function makeAdmin(): User
    {
        $admin = User::query()->create([
            'name' => 'Conversion Admin',
            'email' => 'conversion-admin@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();
        $admin->roles()->attach(Role::query()->where('name', 'admin')->firstOrFail()->id);

        return $admin->refresh();
    }
}
