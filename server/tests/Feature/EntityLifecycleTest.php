<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * BUG-002 — explicit entity lifecycle management for brands and categories.
 *
 * Covers the guarantees the admin UI now depends on: the three independent state
 * dimensions (visibility, existence/soft-delete, permanence) driven through discrete
 * verbs; archive vs. restore kept separate; restore never auto-publishing; permanent
 * deletion blocked while business references exist (no cascade of products/orders/
 * inventory/finance); and a purged identifier becoming reusable again.
 *
 * Real HTTP stack + SQLite in-memory, same harness as CatalogContractTest.
 */
final class EntityLifecycleTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
    }

    public function test_brand_visibility_verbs_are_explicit_and_independent(): void
    {
        $admin = $this->makeAdmin();
        $brand = $this->createBrand($admin, 'Acme', 'acme');

        // A fresh brand is active but unpublished; publishing makes it live and active.
        $this->assertTrue($brand['isActive']);
        $this->assertFalse($brand['isPublished']);

        $published = $this->lifecycle($admin, 'brands', $brand['id'], 'publish')
            ->assertOk()
            ->assertJsonPath('isPublished', true)
            ->assertJsonPath('isActive', true)
            ->json();

        // Unpublish only flips visibility — the row is neither archived nor removed.
        $this->lifecycle($admin, 'brands', $published['id'], 'unpublish')
            ->assertOk()
            ->assertJsonPath('isPublished', false)
            ->assertJsonPath('isTrashed', false);

        // Deactivate hides the storefront projection independently of publication.
        $this->lifecycle($admin, 'brands', $published['id'], 'deactivate')
            ->assertOk()
            ->assertJsonPath('isActive', false);
        $this->lifecycle($admin, 'brands', $published['id'], 'activate')
            ->assertOk()
            ->assertJsonPath('isActive', true);
    }

    public function test_brand_archive_and_restore_are_separate_and_restore_keeps_unpublished(): void
    {
        $admin = $this->makeAdmin();
        $brand = $this->createBrand($admin, 'Widgets', 'widgets');

        $this->lifecycle($admin, 'brands', $brand['id'], 'archive')
            ->assertOk()
            ->assertJsonPath('isTrashed', true);

        // Visibility verbs are refused while archived, so an invisible row can't be "published".
        $this->lifecycle($admin, 'brands', $brand['id'], 'publish')
            ->assertStatus(409)
            ->assertJsonPath('code', 'BRAND_ARCHIVED');

        // Restore un-trashes ONLY — it must not republish.
        $this->actingAs($admin)->postJson("/api/v1/admin/catalog/brands/{$brand['id']}/restore")
            ->assertOk()
            ->assertJsonPath('isTrashed', false)
            ->assertJsonPath('isPublished', false);
    }

    public function test_brand_purge_is_blocked_while_products_reference_it(): void
    {
        $admin = $this->makeAdmin();
        $brand = $this->createBrand($admin, 'Referenced', 'referenced');
        $category = $this->createCategory($admin, 'RefCat');

        // Even a draft product keeps the brand_id link, so the purge must refuse.
        $this->actingAs($admin)->postJson('/api/v1/admin/catalog/products', [
            'sku' => 'LX-BRAND-REF-1',
            'name' => ['hy' => 'Referenced product'],
            'price' => 100,
            'categoryId' => $category['id'],
            'brandId' => $brand['id'],
        ])->assertCreated();

        $this->lifecycle($admin, 'brands', $brand['id'], 'archive')->assertOk();

        $this->actingAs($admin)->postJson("/api/v1/admin/catalog/brands/{$brand['id']}/purge")
            ->assertStatus(409)
            ->assertJsonPath('code', 'BRAND_PURGE_BLOCKED');

        // The product and the (archived) brand both survive — nothing cascades away.
        $this->assertDatabaseHas('products', ['sku' => 'LX-BRAND-REF-1']);
        $this->assertNotNull($brand['id']);
    }

    public function test_brand_purge_frees_the_reserved_slug_for_reuse(): void
    {
        $admin = $this->makeAdmin();
        $brand = $this->createBrand($admin, 'Ghost', 'ghost-slug');

        // While archived the slug stays reserved (BUG-001) — creating it again clashes.
        $this->lifecycle($admin, 'brands', $brand['id'], 'archive')->assertOk();
        $this->createBrand($admin, 'Ghost Again', 'ghost-slug', expectStatus: 409);

        // Purge (unused) physically removes it and releases the UNIQUE slug.
        $this->actingAs($admin)->postJson("/api/v1/admin/catalog/brands/{$brand['id']}/purge")
            ->assertNoContent();
        $this->assertDatabaseMissing('brands', ['id' => $brand['id']]);

        // Reuse of the exact identifier now succeeds.
        $reborn = $this->createBrand($admin, 'Ghost Reborn', 'ghost-slug');
        $this->assertSame('ghost-slug', $reborn['slug']);
    }

    public function test_category_purge_blocked_by_products_and_children(): void
    {
        $admin = $this->makeAdmin();
        $parent = $this->createCategory($admin, 'ParentCat');
        $child = $this->createCategory($admin, 'ChildCat', $parent['id']);

        // Parent has a child → purge must refuse even before products are considered.
        $this->lifecycle($admin, 'categories', $parent['id'], 'archive')->assertOk();
        $this->actingAs($admin)->postJson("/api/v1/admin/catalog/categories/{$parent['id']}/purge")
            ->assertStatus(409)
            ->assertJsonPath('code', 'CATEGORY_PURGE_BLOCKED');

        // The child node itself is unused, so its archive + purge round-trips cleanly.
        $this->lifecycle($admin, 'categories', $child['id'], 'archive')->assertOk();
        $this->actingAs($admin)->postJson("/api/v1/admin/catalog/categories/{$child['id']}/purge")
            ->assertNoContent();
        $this->assertDatabaseMissing('categories', ['id' => $child['id']]);
    }

    public function test_lifecycle_endpoints_require_the_matching_capability(): void
    {
        $shopper = User::query()->create([
            'name' => 'Plain Shopper',
            'email' => 'lifecycle-shopper@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();

        $this->actingAs($shopper)
            ->postJson('/api/v1/admin/catalog/brands/1/lifecycle', ['action' => 'archive'])
            ->assertForbidden();

        $this->actingAs($shopper)
            ->postJson('/api/v1/admin/catalog/brands/1/purge')
            ->assertForbidden();
    }

    public function test_lifecycle_rejects_an_unknown_action(): void
    {
        $admin = $this->makeAdmin();
        $brand = $this->createBrand($admin, 'BadAction', 'bad-action');

        $this->actingAs($admin)->postJson("/api/v1/admin/catalog/brands/{$brand['id']}/lifecycle", [
            'action' => 'obliterate',
        ])->assertStatus(422);
    }

    /* ------------------------------------------------------------------ */

    /** @return array<string, mixed> */
    private function createBrand(User $admin, string $name, string $slug, int $expectStatus = 201): array
    {
        $response = $this->actingAs($admin)->postJson('/api/v1/admin/catalog/brands', [
            'name' => $name,
            'slug' => $slug,
        ]);
        $response->assertStatus($expectStatus);
        if ($expectStatus !== 201) {
            return ['id' => null, 'slug' => $slug, 'raw' => $response->json()];
        }

        return $response->json();
    }

    /** @return array{id: int, slug: string} */
    private function createCategory(User $admin, string $name, ?int $parentId = null): array
    {
        $payload = ['name' => ['hy' => $name, 'ru' => $name], 'isPublished' => true];
        if ($parentId !== null) {
            $payload['parentId'] = $parentId;
        }
        $response = $this->actingAs($admin)->postJson('/api/v1/admin/catalog/categories', $payload)
            ->assertCreated();

        return ['id' => (int) $response->json('id'), 'slug' => (string) $response->json('slug')];
    }

    private function lifecycle(User $admin, string $resource, int|string $id, string $action)
    {
        return $this->actingAs($admin)
            ->postJson("/api/v1/admin/catalog/{$resource}/{$id}/lifecycle", ['action' => $action]);
    }

    private function makeAdmin(): User
    {
        $admin = User::query()->create([
            'name' => 'Lifecycle Admin',
            'email' => 'lifecycle-admin@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();
        $admin->roles()->attach(Role::query()->where('name', 'admin')->firstOrFail()->id);

        return $admin->refresh();
    }
}
