<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * End-to-end coverage for the V10 §2 wishlist surface.
 *
 * Drives the real HTTP stack so the enforced guarantees are asserted exactly as
 * the SPA observes them: guest device scopes are open but validated, account
 * scopes are private to their owner (or `customers` support staff), every
 * stored product id resolves against the real catalog, and the login merge
 * folds the guest list into the account list without duplicates.
 */
final class WishlistContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
    }

    public function test_guest_wishlist_toggles_and_reads_back(): void
    {
        $productId = $this->publishProduct('LX-WISH-1');
        $this->app['auth']->forgetGuards();

        $added = $this->postJson('/api/v1/wishlist', [
            'ownerKey' => 'guest:visitor-1',
            'productId' => $productId,
        ])->assertOk()->assertJsonPath('added', true);
        $added->assertJsonPath('items.0', (string) $productId);

        // Toggling the same product again removes it — the list is idempotent.
        $this->postJson('/api/v1/wishlist', [
            'ownerKey' => 'guest:visitor-1',
            'productId' => $productId,
        ])->assertOk()->assertJsonPath('added', false)->assertJsonPath('items', []);

        $this->getJson('/api/v1/wishlist?ownerKey=guest:visitor-1')
            ->assertOk()->assertJsonPath('items', []);
    }

    public function test_toggle_rejects_products_outside_the_catalog(): void
    {
        $this->postJson('/api/v1/wishlist', [
            'ownerKey' => 'guest:visitor-1',
            'productId' => 999999,
        ])->assertNotFound()->assertJsonPath('code', 'PRODUCT_NOT_FOUND');
    }

    public function test_account_wishlist_is_private_to_its_owner(): void
    {
        $productId = $this->publishProduct('LX-WISH-2');
        $owner = $this->makeCustomer('wishlist-owner@example.com');
        $stranger = $this->makeCustomer('wishlist-stranger@example.com');

        $this->actingAs($owner)->postJson('/api/v1/wishlist', [
            'ownerKey' => "user:{$owner->id}",
            'productId' => $productId,
        ])->assertOk()->assertJsonPath('added', true);

        // The owner reads the list back…
        $this->actingAs($owner)->getJson('/api/v1/wishlist?ownerKey=user:'.$owner->id)
            ->assertOk()->assertJsonPath('items.0', (string) $productId);

        // …a guest is refused…
        $this->app['auth']->forgetGuards();
        $this->getJson('/api/v1/wishlist?ownerKey=user:'.$owner->id)
            ->assertForbidden()->assertJsonPath('code', 'FORBIDDEN');

        // …and so is another account.
        $this->actingAs($stranger)->getJson('/api/v1/wishlist?ownerKey=user:'.$owner->id)
            ->assertForbidden()->assertJsonPath('code', 'FORBIDDEN');
    }

    public function test_merge_folds_guest_list_and_skips_duplicates(): void
    {
        $kept = $this->publishProduct('LX-WISH-KEEP');
        $merged = $this->publishProduct('LX-WISH-MERGE');
        $customer = $this->makeCustomer('wishlist-merge@example.com');

        // The account already holds "kept"; the guest device holds both.
        $this->actingAs($customer)->postJson('/api/v1/wishlist', [
            'ownerKey' => "user:{$customer->id}",
            'productId' => $kept,
        ])->assertOk();
        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/wishlist', ['ownerKey' => 'guest:visitor-9', 'productId' => $kept])->assertOk();
        $this->postJson('/api/v1/wishlist', ['ownerKey' => 'guest:visitor-9', 'productId' => $merged])->assertOk();

        $this->actingAs($customer)->postJson('/api/v1/wishlist/merge', [
            'guestOwnerKey' => 'guest:visitor-9',
            'userId' => $customer->id,
        ])->assertOk();

        $items = $this->actingAs($customer)
            ->getJson('/api/v1/wishlist?ownerKey=user:'.$customer->id)
            ->assertOk()->json('items');
        $this->assertSameSize([$kept, $merged], array_unique($items));
        $this->assertContains((string) $merged, $items);

        // The guest scope is emptied after the fold.
        $this->app['auth']->forgetGuards();
        $this->getJson('/api/v1/wishlist?ownerKey=guest:visitor-9')
            ->assertOk()->assertJsonPath('items', []);
    }

    public function test_merge_requires_authentication(): void
    {
        $this->postJson('/api/v1/wishlist/merge', [
            'guestOwnerKey' => 'guest:visitor-9',
            'userId' => 1,
        ])->assertUnauthorized();
    }

    public function test_invalid_owner_key_is_rejected(): void
    {
        $this->getJson('/api/v1/wishlist?ownerKey=accountance:1')
            ->assertStatus(422)->assertJsonPath('code', 'INVALID_OWNER');
    }

    /* ------------------------------------------------------------------ */

    private ?User $admin = null;

    /** One admin per test method — publishProduct may run several times. */
    private function admin(): User
    {
        return $this->admin ??= $this->makeUser('wishlist-admin@example.com', 'Wishlist Admin', 'admin');
    }

    /** @return int the published product id */
    private function publishProduct(string $sku): int
    {
        $admin = $this->admin();
        $categoryId = (int) $this->actingAs($admin)->postJson('/api/v1/admin/catalog/categories', [
            'name' => ['hy' => 'Wishlist', 'ru' => 'Wishlist'],
            'isPublished' => true,
        ])->assertCreated()->json('id');

        $id = (int) $this->actingAs($admin)->postJson('/api/v1/admin/catalog/products', [
            'sku' => $sku,
            'name' => ['hy' => "Product {$sku}", 'ru' => "Product {$sku}"],
            'price' => 1500,
            'categoryId' => $categoryId,
        ])->assertCreated()->json('id');

        $this->actingAs($admin)->postJson("/api/v1/admin/catalog/products/{$id}/status", ['to' => 'published'])->assertOk();

        return $id;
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
