<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Enums\AuditEvent;
use App\Enums\OrderDeliveryStatus;
use App\Enums\OrderFulfillmentStatus;
use App\Enums\OrderPaymentStatus;
use App\Enums\OrderStatus;
use App\Models\AuditLog;
use App\Models\BackInStockSubscription;
use App\Models\CallbackRequest;
use App\Models\Cart;
use App\Models\CustomerAddress;
use App\Models\NewsletterSubscriber;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\ProductReview;
use App\Models\Role;
use App\Models\StoreSetting;
use App\Models\User;
use App\Models\WishlistItem;
use App\Services\Communication\WorkingHours;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * End-to-end coverage for the real-backend parity tranche.
 *
 * These are the surfaces the SPA used to serve out of IndexedDB: product reviews,
 * the moderation queues (reviews / callbacks / back-in-stock / newsletter), the store
 * settings document and customer self-deletion. The assertions deliberately check the
 * two things the browser can no longer enforce for itself — who is allowed to see a
 * cost input, and which rows are allowed to be public — plus the audit trail that
 * replaces the mock's silent local writes.
 */
final class EngagementContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
    }

    /* ------------------------------ settings ------------------------------ */

    public function test_public_settings_never_leak_cost_inputs(): void
    {
        $body = $this->getJson('/api/v1/settings')->assertOk()->json();

        $this->assertArrayHasKey('storeName', $body);
        $this->assertArrayHasKey('freeShippingThreshold', $body);
        $this->assertArrayNotHasKey('finance', $body, 'the storefront must not learn what things cost the shop');
        $this->assertArrayNotHasKey('defaultMarkupPercent', $body);
    }

    public function test_staff_settings_include_the_finance_block(): void
    {
        $body = $this->actingAs($this->admin())->getJson('/api/v1/admin/settings')
            ->assertOk()->json();

        $this->assertArrayHasKey('finance', $body);
        // Global markup is gone: pricing is per-product, so the admin document
        // must not carry a store-wide default anymore.
        $this->assertArrayNotHasKey('defaultMarkupPercent', $body);
        $this->assertSame(1, (int) $body['version']);
    }

    public function test_store_settings_update_bumps_the_version_and_refuses_an_out_of_range_markup(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin)->putJson('/api/v1/admin/settings/store', [
            'storeName' => ['hy' => 'Lumex Storefront', 'ru' => 'Lumex Storefront'],
            'freeShippingThreshold' => 25000,
            'expectedVersion' => 1,
        ])->assertOk()->assertJsonPath('storeName.hy', 'Lumex Storefront')->assertJsonPath('version', 2);

        // The global markup knob no longer exists: a save that still sends it is
        // refused as an unknown settings key (422), the version must not move and
        // nothing may be audited for a refused write.
        $this->actingAs($admin)->putJson('/api/v1/admin/settings/store', [
            'defaultMarkupPercent' => 900,
            'expectedVersion' => 2,
        ])->assertStatus(422);

        $this->assertSame(2, (int) StoreSetting::query()->sole()->version);

        // The refused write must not have consumed a version.
        $this->assertSame(2, (int) $this->actingAs($admin)->getJson('/api/v1/admin/settings')->assertOk()->json('version'));

        $this->assertSame(
            1,
            AuditLog::query()->where('event', AuditEvent::StoreSettingsUpdated->value)->count(),
            'only the accepted save may be audited',
        );

        // An optimistic-concurrency miss is refused with the version the caller must
        // re-read, which is what the settings form's conflict banner consumes.
        $this->actingAs($admin)->putJson('/api/v1/admin/settings/store', [
            'tagline' => ['hy' => 'Stale', 'ru' => 'Stale'],
            'expectedVersion' => 1,
        ])->assertStatus(409);
    }

    public function test_business_hours_text_is_generated_from_the_structured_schedule(): void
    {
        $admin = $this->admin();

        // BUG-011: the schedule is the single knob. Saving it regenerates the
        // hy/ru storefront text; the form no longer carries a hand-typed copy.
        $response = $this->actingAs($admin)->putJson('/api/v1/admin/settings/store', [
            'communication' => [
                'telegram' => ['enabled' => true, 'username' => 'lumex_am'],
                'viber' => ['enabled' => true, 'number' => '+37410554433'],
                'whatsapp' => ['enabled' => true, 'number' => '+37410554433'],
                'defaultGreeting' => ['hy' => 'Բարև', 'ru' => 'Здравствуйте'],
                'businessHours' => [
                    'start' => '10:00',
                    'end' => '20:00',
                    'workDays' => [1, 2, 3, 4, 5],
                    'timezone' => 'Asia/Yerevan',
                ],
            ],
            'expectedVersion' => 1,
        ])->assertOk();

        // A contiguous run renders as a range, in the same format the shipped
        // defaults use ("Երկ–Շբթ 09:00–19:00").
        $this->assertSame('Երկ–Ուրբ 10:00–20:00', $response->json('workingHours.hy'));
        $this->assertSame('Пн–Пт 10:00–20:00', $response->json('workingHours.ru'));

        // The public projection carries the generated text too — Header, Footer
        // and the contact surfaces all read it from here.
        $public = $this->getJson('/api/v1/settings')->assertOk()->json();
        $this->assertSame('Երկ–Ուրբ 10:00–20:00', $public['workingHours']['hy']);
        $this->assertSame('Пн–Пт 10:00–20:00', $public['workingHours']['ru']);

        // Scattered days render as a list in Monday-first display order.
        $this->actingAs($admin)->putJson('/api/v1/admin/settings/store', [
            'communication' => [
                'telegram' => ['enabled' => true, 'username' => 'lumex_am'],
                'viber' => ['enabled' => true, 'number' => '+37410554433'],
                'whatsapp' => ['enabled' => true, 'number' => '+37410554433'],
                'defaultGreeting' => ['hy' => 'Բարև', 'ru' => 'Здравствуйте'],
                'businessHours' => [
                    'start' => '11:00',
                    'end' => '18:00',
                    'workDays' => [1, 3, 6],
                    'timezone' => 'Asia/Yerevan',
                ],
            ],
            'expectedVersion' => 2,
        ])->assertOk()
            ->assertJsonPath('workingHours.hy', 'Երկ, Չոր, Շբթ 11:00–18:00')
            ->assertJsonPath('workingHours.ru', 'Пн, Ср, Сб 11:00–18:00');

        // Chat availability reads the SAME schedule — one authority, no drift.
        $config = app(WorkingHours::class)->config();
        $this->assertSame('11:00', $config['start']);
        $this->assertSame('18:00', $config['end']);
        $this->assertSame([1, 3, 6], $config['work_days']);
        $this->assertSame('Asia/Yerevan', $config['timezone']);
    }

    public function test_a_malformed_schedule_never_destroys_the_existing_hours_text(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin)->putJson('/api/v1/admin/settings/store', [
            'communication' => [
                'telegram' => ['enabled' => true, 'username' => 'lumex_am'],
                'viber' => ['enabled' => true, 'number' => '+37410554433'],
                'whatsapp' => ['enabled' => true, 'number' => '+37410554433'],
                'defaultGreeting' => ['hy' => 'Բարև', 'ru' => 'Здравствуйте'],
                'businessHours' => [
                    'start' => '10:00',
                    'end' => '20:00',
                    'workDays' => [1, 2, 3, 4, 5],
                    'timezone' => 'Asia/Yerevan',
                ],
            ],
            'expectedVersion' => 1,
        ])->assertOk()->assertJsonPath('workingHours.hy', 'Երկ–Ուրբ 10:00–20:00');

        // A typo in the schedule is refused by generation, not by blanking the
        // storefront: the last valid text survives the save, and chat
        // availability falls back to the documented deployment defaults.
        $this->actingAs($admin)->putJson('/api/v1/admin/settings/store', [
            'communication' => [
                'telegram' => ['enabled' => true, 'username' => 'lumex_am'],
                'viber' => ['enabled' => true, 'number' => '+37410554433'],
                'whatsapp' => ['enabled' => true, 'number' => '+37410554433'],
                'defaultGreeting' => ['hy' => 'Բարև', 'ru' => 'Здравствуйте'],
                'businessHours' => [
                    'start' => '99:99',
                    'end' => '20:00',
                    'workDays' => [1, 2, 3, 4, 5],
                    'timezone' => 'Asia/Yerevan',
                ],
            ],
            'expectedVersion' => 2,
        ])->assertOk()->assertJsonPath('workingHours.hy', 'Երկ–Ուրբ 10:00–20:00');

        $config = app(WorkingHours::class)->config();
        $this->assertSame('09:00', $config['start']);
        $this->assertSame('19:00', $config['end']);
        $this->assertSame([1, 2, 3, 4, 5, 6], $config['work_days']);
    }

    public function test_a_cleared_social_profile_stays_cleared_on_every_read(): void
    {
        $admin = $this->admin();

        // BUG-010: the owner can clear a platform, and the storefront must drop
        // only that icon. The stored socialLinks block is the complete intent —
        // the recursive defaults merge must not resurrect a dropped key.
        $this->actingAs($admin)->putJson('/api/v1/admin/settings/store', [
            'socialLinks' => [
                'instagram' => 'https://instagram.com/lumex.armenia',
                'facebook' => 'https://facebook.com/lumex.armenia',
                'telegram' => 'https://t.me/lumex_am',
            ],
            'expectedVersion' => 1,
        ])->assertOk()
            ->assertJsonPath('socialLinks.facebook', 'https://facebook.com/lumex.armenia');

        // The admin form sends an omitted key for a cleared platform (its
        // `|| undefined` mapping), so the save carries no facebook entry.
        $this->actingAs($admin)->putJson('/api/v1/admin/settings/store', [
            'socialLinks' => [
                'instagram' => 'https://instagram.com/lumex.armenia',
                'telegram' => 'https://t.me/lumex_am',
            ],
            'expectedVersion' => 2,
        ])->assertOk()
            ->assertJsonPath('socialLinks.instagram', 'https://instagram.com/lumex.armenia')
            ->assertJsonPath('socialLinks.telegram', 'https://t.me/lumex_am');

        // Both the admin document and the public projection read the cleared
        // shape back — no demo URL comes back on a later read.
        $this->assertSame('', $this->actingAs($admin)->getJson('/api/v1/admin/settings')->assertOk()->json('socialLinks.facebook'));
        $this->assertSame('', $this->getJson('/api/v1/settings')->assertOk()->json('socialLinks.facebook'));
    }

    public function test_finance_settings_mirror_vat_into_the_order_rate(): void
    {
        // Phase 03 — the standalone settings/finance endpoint retired with the
        // accounting console; the store form owns the finance block now, and the
        // VAT mirror rule travels with it.
        $this->actingAs($this->admin())->putJson('/api/v1/admin/settings/store', [
            'finance' => ['taxMode' => 'vat', 'vatRate' => 20],
        ])->assertOk()->assertJsonPath('finance.taxMode', 'vat');

        $doc = $this->actingAs($this->admin())->getJson('/api/v1/admin/settings')->assertOk()->json();
        $this->assertSame(20.0, (float) $doc['vatRate']);

        $this->actingAs($this->admin())->putJson('/api/v1/admin/settings/store', [
            'finance' => ['taxMode' => 'none', 'vatRate' => 20],
        ])->assertOk();

        // "No VAT regime" legitimately means no VAT line — the document says so too.
        $this->assertSame(
            0.0,
            (float) $this->actingAs($this->admin)->getJson('/api/v1/admin/settings')->assertOk()->json('vatRate'),
        );
    }

    public function test_settings_writes_are_refused_without_the_capability(): void
    {
        $customer = $this->makeCustomer('settings-customer@example.com');

        $this->actingAs($customer)->getJson('/api/v1/admin/settings')->assertForbidden();
        $this->actingAs($customer)->putJson('/api/v1/admin/settings/store', ['storeName' => ['hy' => 'x', 'ru' => 'x']])
            ->assertForbidden();
    }

    /* ------------------------------- reviews ------------------------------ */

    public function test_a_new_review_is_pending_and_invisible_until_moderated(): void
    {
        $productId = $this->publishProduct('LX-REV-1');
        $author = $this->makeCustomer('review-author@example.com');

        $reviewId = (int) $this->actingAs($author)
            ->postJson("/api/v1/catalog/products/{$productId}/reviews", [
                'rating' => 5,
                'title' => 'Solid',
                'comment' => 'Works exactly as described',
            ])->assertCreated()->assertJsonPath('status', 'pending')->json('id');

        // Pending content never reaches the public list, but the moderation queue sees it.
        $this->app['auth']->forgetGuards();
        $this->getJson("/api/v1/catalog/products/{$productId}/reviews")
            ->assertOk()->assertJsonPath('items', []);

        $this->actingAs($this->admin())->getJson('/api/v1/admin/moderation/reviews')
            ->assertOk()->assertJsonPath('items.0.id', (string) $reviewId);

        $this->actingAs($this->admin())->patchJson("/api/v1/admin/moderation/reviews/{$reviewId}", ['status' => 'approved'])
            ->assertOk()->assertJsonPath('status', 'approved')->assertJsonPath('userId', (string) $author->id);

        $this->app['auth']->forgetGuards();
        $this->getJson("/api/v1/catalog/products/{$productId}/reviews")
            ->assertOk()->assertJsonPath('items.0.id', (string) $reviewId)
            ->assertJsonPath('items.0.userName', 'Shopper');

        $review = ProductReview::query()->findOrFail($reviewId);
        $this->assertSame($this->admin()->id, $review->moderated_by);
        $this->assertNotNull($review->moderated_at);
        $this->assertFalse((bool) $review->verified_purchase, 'no order exists, so no badge may be claimed');

        $this->assertSame(
            1,
            AuditLog::query()->where('event', AuditEvent::ReviewModerated->value)->count(),
        );
    }

    public function test_a_review_requires_a_signed_in_customer(): void
    {
        $productId = $this->publishProduct('LX-REV-0');

        $this->app['auth']->forgetGuards();
        $this->postJson("/api/v1/catalog/products/{$productId}/reviews", ['rating' => 5, 'comment' => 'Great'])
            ->assertUnauthorized();
        $this->assertSame(0, ProductReview::query()->count());
    }

    public function test_one_review_per_customer_per_product(): void
    {
        $productId = $this->publishProduct('LX-REV-2');
        $author = $this->makeCustomer('review-twice@example.com');

        $this->actingAs($author)->postJson("/api/v1/catalog/products/{$productId}/reviews", [
            'rating' => 4, 'comment' => 'First',
        ])->assertCreated();

        $this->actingAs($author)->postJson("/api/v1/catalog/products/{$productId}/reviews", [
            'rating' => 1, 'comment' => 'Second',
        ])->assertStatus(409)->assertJsonPath('code', 'REVIEW_EXISTS');

        $this->assertSame(1, ProductReview::query()->where('product_id', $productId)->count());
    }

    public function test_verified_purchase_comes_from_a_real_order(): void
    {
        $productId = $this->publishProduct('LX-REV-3');
        $buyer = $this->makeCustomer('review-buyer@example.com');
        $order = $this->makeOrder($buyer);

        $this->attachProduct($order, $productId);

        $this->actingAs($buyer)->postJson("/api/v1/catalog/products/{$productId}/reviews", [
            'rating' => 5, 'comment' => 'Bought it, like it',
        ])->assertCreated()->assertJsonPath('verifiedPurchase', true);
    }

    public function test_review_moderation_refuses_an_unknown_status(): void
    {
        $productId = $this->publishProduct('LX-REV-4');
        $author = $this->makeCustomer('review-bad-status@example.com');
        $reviewId = (int) $this->actingAs($author)
            ->postJson("/api/v1/catalog/products/{$productId}/reviews", ['rating' => 3, 'comment' => 'OK'])
            ->assertCreated()->json('id');

        $this->actingAs($this->admin())->patchJson("/api/v1/admin/moderation/reviews/{$reviewId}", ['status' => 'archived'])
            ->assertStatus(422);
    }

    /* ------------------------------ callbacks ----------------------------- */

    public function test_a_guest_callback_is_queued_and_then_handled_by_staff(): void
    {
        $this->app['auth']->forgetGuards();
        $id = (int) $this->postJson('/api/v1/callbacks', [
            'name' => 'Ani Petrosyan',
            'phone' => '+37493000000',
            'topic' => 'Bulk order',
            'message' => 'Please call',
        ])->assertCreated()->assertJsonPath('status', 'pending')->json('id');

        $this->assertSame(1, CallbackRequest::query()->count());
        $this->assertNull(CallbackRequest::query()->findOrFail($id)->user_id);

        $this->actingAs($this->admin())->getJson('/api/v1/admin/moderation/callbacks')
            ->assertOk()->assertJsonPath('items.0.id', (string) $id);

        $this->actingAs($this->admin())->postJson("/api/v1/admin/moderation/callbacks/{$id}/handle")
            ->assertOk()->assertJsonPath('status', 'handled')->assertJsonPath('handledBy', $this->admin()->name);

        $this->assertNotNull(CallbackRequest::query()->findOrFail($id)->handled_at);
        $this->assertSame(1, AuditLog::query()->where('event', AuditEvent::CallbackHandled->value)->count());

        // The phone number is a contact value; it stays on the queue row only.
        $audit = AuditLog::query()->where('event', AuditEvent::CallbackHandled->value)->sole();
        $this->assertStringNotContainsString('+37493000000', (string) json_encode($audit->metadata));
    }

    public function test_callback_requires_name_and_phone(): void
    {
        $this->postJson('/api/v1/callbacks', ['name' => 'Nobody'])->assertStatus(422);
        $this->postJson('/api/v1/callbacks', ['phone' => '+374000000'])->assertStatus(422);
        $this->assertSame(0, CallbackRequest::query()->count());
    }

    /* ----------------------------- newsletter ----------------------------- */

    public function test_newsletter_opt_in_is_one_row_per_address(): void
    {
        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/newsletter/subscriptions', ['email' => 'Sub@Example.com', 'locale' => 'hy'])
            ->assertCreated()->assertJsonPath('email', 'sub@example.com');

        $this->postJson('/api/v1/newsletter/subscriptions', ['email' => 'sub@example.com', 'locale' => 'ru'])
            ->assertOk()->assertJsonPath('locale', 'ru');

        $this->assertSame(1, NewsletterSubscriber::query()->count());

        $this->postJson('/api/v1/newsletter/subscriptions', ['email' => 'sub@example.com', 'locale' => 'de'])
            ->assertStatus(422);

        $this->actingAs($this->admin())->getJson('/api/v1/admin/moderation/newsletter')
            ->assertOk()->assertJsonPath('items.0.email', 'sub@example.com');
    }

    /* --------------------------- back in stock ---------------------------- */

    public function test_back_in_stock_registration_is_unique_and_marking_is_idempotent(): void
    {
        $productId = $this->publishProduct('LX-BIS-1');

        $this->app['auth']->forgetGuards();
        $first = $this->postJson("/api/v1/catalog/products/{$productId}/back-in-stock", ['email' => 'watcher@example.com'])
            ->assertCreated()->json('id');
        $repeat = $this->postJson("/api/v1/catalog/products/{$productId}/back-in-stock", ['email' => 'watcher@example.com'])
            ->assertOk()->json('id');

        $this->assertSame($first, $repeat, 'a repeat registration refreshes the row instead of stacking a second recipient');
        $this->assertSame(1, BackInStockSubscription::query()->count());

        $this->actingAs($this->admin())->getJson('/api/v1/admin/moderation/back-in-stock')
            ->assertOk()->assertJsonPath('items.0.id', (string) $first)
            ->assertJsonPath('items.0.notified', false);

        $this->actingAs($this->admin())->postJson("/api/v1/admin/moderation/back-in-stock/{$first}/notified")
            ->assertOk()->assertJsonPath('notified', true);

        $audits = fn () => AuditLog::query()->where('event', AuditEvent::BackInStockNotified->value)->count();
        $this->assertSame(1, $audits());

        // A second click changes nothing and must not fabricate a second "we told them" entry.
        $this->actingAs($this->admin())->postJson("/api/v1/admin/moderation/back-in-stock/{$first}/notified")->assertOk();
        $this->assertSame(1, $audits());
    }

    /* ------------------------- admin aggregates --------------------------- */

    public function test_order_stats_aggregate_per_customer_and_zero_cancelled_totals(): void
    {
        $buyer = $this->makeCustomer('stats-buyer@example.com');
        $this->makeOrder($buyer, totalMinor: 12000);
        $this->makeOrder($buyer, totalMinor: 3000, status: OrderStatus::Cancelled);
        $this->makeCustomer('stats-empty@example.com');

        $stats = $this->actingAs($this->admin())->getJson('/api/v1/admin/users/order-stats')->assertOk()->json();

        $this->assertSame(2, (int) $stats[(string) $buyer->id]['count']);
        $this->assertSame(120.0, (float) $stats[(string) $buyer->id]['ltv'], 'a cancelled order contributes no revenue');
        $this->assertArrayNotHasKey('999999', $stats);
    }

    public function test_ordered_product_ids_include_direct_and_variant_lines(): void
    {
        $direct = $this->publishProduct('LX-OID-1');
        $throughVariant = $this->publishProduct('LX-OID-2');
        $never = $this->publishProduct('LX-OID-3');

        $buyer = $this->makeCustomer('ordered-buyer@example.com');
        $order = $this->makeOrder($buyer);
        $this->attachProduct($order, $direct);

        $variantId = (int) $this->actingAs($this->admin())->postJson("/api/v1/admin/catalog/products/{$throughVariant}/variants", [
            'sku' => 'LX-OID-2-VAR',
            'combination' => ['color' => 'Anthracite'],
        ])->assertCreated()->json('id');

        $this->attachVariant($order, (int) $variantId, $throughVariant);

        $ids = $this->actingAs($this->admin())->getJson('/api/v1/admin/catalog/products/ordered-product-ids')
            ->assertOk()->json();

        $this->assertContains((string) $direct, $ids);
        $this->assertContains((string) $throughVariant, $ids, 'a variant line must count for its parent product');
        $this->assertNotContains((string) $never, $ids);
    }

    public function test_products_expose_their_internal_code_to_staff_only(): void
    {
        $productId = $this->publishProduct('LX-CODE-1');
        $expectedCode = sprintf('LX-%d', 9999 + $productId);

        $adminRow = $this->actingAs($this->admin())
            ->getJson('/api/v1/admin/catalog/products?q=LX-CODE-1&pageSize=5')->assertOk()->json('items.0');
        $this->assertSame($expectedCode, $adminRow['internalCode']);

        // Searching the numeric code finds the same product the SKU search finds.
        $this->actingAs($this->admin())->getJson('/api/v1/admin/catalog/products?q='.$productId)
            ->assertOk()->assertJsonPath('items.0.sku', 'LX-CODE-1');

        // Searching the LX internal code itself must find the product too.
        $this->actingAs($this->admin())->getJson('/api/v1/admin/catalog/products?q='.$expectedCode)
            ->assertOk()->assertJsonPath('items.0.sku', 'LX-CODE-1');

        $this->actingAs($this->admin())->getJson('/api/v1/admin/catalog/products?sort=internalCode_desc&pageSize=1')
            ->assertOk()->assertJsonPath('items.0.sku', 'LX-CODE-1');

        $this->app['auth']->forgetGuards();
        $body = (string) $this->getJson('/api/v1/catalog/products/LX-CODE-1')->assertOk()->getContent();
        $this->assertStringNotContainsString('internalCode', $body, 'the internal code is staff metadata, not storefront data');
    }

    /* ------------------------- account deletion --------------------------- */

    public function test_deleting_an_account_purges_working_data_and_keeps_the_history(): void
    {
        $productId = $this->publishProduct('LX-DEL-1');
        $customer = $this->makeCustomer('delete-me@example.com');
        $order = $this->makeOrder($customer);

        $this->actingAs($customer)->postJson('/api/v1/wishlist', [
            'ownerKey' => "user:{$customer->id}", 'productId' => $productId,
        ])->assertOk();
        CustomerAddress::query()->create([
            'user_id' => $customer->id, 'label' => 'Home', 'recipient_name' => 'Me',
            'phone' => '+374111111', 'country' => 'AM', 'region' => 'Kentron',
            'city' => 'Yerevan', 'street' => 'Aram', 'address_line' => 'Aram 12, apt 3',
        ]);
        Cart::query()->create(['user_id' => $customer->id, 'currency' => 'AMD', 'status' => 'active']);

        $this->actingAs($customer)->deleteJson('/api/v1/account', ['password' => 'not-the-password'])
            ->assertStatus(400)->assertJsonPath('code', 'WRONG_PASSWORD');
        $this->assertNotNull(User::query()->find($customer->id), 'a refused deletion must not touch the row');

        $this->actingAs($customer)->deleteJson('/api/v1/account', ['password' => 'Passw0rd!xyz'])->assertOk();

        $this->assertSoftDeleted('users', ['id' => $customer->id]);
        $this->assertSame(0, WishlistItem::query()->where('owner_key', 'user:'.$customer->id)->count());
        $this->assertSame(0, Cart::query()->where('user_id', $customer->id)->count());
        $this->assertSame(0, CustomerAddress::query()->where('user_id', $customer->id)->count());
        $this->assertNotNull(Order::query()->find($order->id), '§6: historical orders survive an account deletion');
        $this->assertSame(1, AuditLog::query()->where('event', AuditEvent::AccountDeleted->value)->count());

        // The address stays reserved: a soft-deleted identity may not be re-registered.
        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/auth/register', [
            'name' => 'Impostor', 'email' => 'delete-me@example.com',
            'phone' => '+374222222', 'password' => 'Passw0rd!xyz',
        ])->assertStatus(409)->assertJsonPath('code', 'EMAIL_TAKEN');
    }

    public function test_the_last_active_admin_may_not_delete_their_own_account(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin)->deleteJson('/api/v1/account', ['password' => 'Passw0rd!xyz'])
            ->assertStatus(409)->assertJsonPath('code', 'LAST_ADMIN');

        $this->admin()->refresh();
        $this->assertNotSoftDeleted('users', ['id' => $admin->id]);
    }

    public function test_account_deletion_requires_authentication(): void
    {
        $this->app['auth']->forgetGuards();
        $this->deleteJson('/api/v1/account', ['password' => 'Passw0rd!xyz'])->assertUnauthorized();
    }

    /* ------------------------------ moderation ---------------------------- */

    public function test_moderation_queue_is_closed_to_customers(): void
    {
        $customer = $this->makeCustomer('mod-customer@example.com');

        $this->actingAs($customer)->getJson('/api/v1/admin/moderation/reviews')->assertForbidden();
        $this->actingAs($customer)->getJson('/api/v1/admin/moderation/newsletter')->assertForbidden();
    }

    /* --------------------------------------------------------------------- */

    private ?User $admin = null;

    /** One admin per test method — publishProduct may run several times. */
    private function admin(): User
    {
        return $this->admin ??= $this->makeUser('engage-admin@example.com', 'Engage Admin', 'admin');
    }

    /** @return int the published product id */
    private function publishProduct(string $sku): int
    {
        $admin = $this->admin();
        $categoryId = (int) $this->actingAs($admin)->postJson('/api/v1/admin/catalog/categories', [
            'name' => ['hy' => 'Engagement', 'ru' => 'Engagement'],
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

    private function makeOrder(User $customer, int $totalMinor = 12000, OrderStatus $status = OrderStatus::Completed): Order
    {
        return Order::query()->create([
            'order_number' => 'ORD-EG+'.uniqid(),
            'user_id' => $customer->id,
            'status' => $status,
            'payment_status' => OrderPaymentStatus::Paid,
            'fulfillment_status' => OrderFulfillmentStatus::Fulfilled,
            'delivery_status' => OrderDeliveryStatus::Delivered,
            'payment_method' => 'cash_on_delivery',
            'currency' => 'AMD',
            'subtotal_minor' => $totalMinor,
            'discount_minor' => 0,
            'tax_minor' => 0,
            'delivery_fee_minor' => 0,
            'total_minor' => $totalMinor,
            'placed_at' => now(),
        ]);
    }

    /**
     * A plain product line. Only the columns the ordered-product-id union and the
     * verified-purchase probe read are populated — nothing is invented for the rest.
     */
    private function attachProduct(Order $order, int $productId, ?int $variantId = null): OrderItem
    {
        return OrderItem::query()->create([
            'order_id' => $order->id,
            'product_id' => $productId,
            'variant_id' => $variantId,
            'sellable_type' => $variantId === null ? 'product' : 'variant',
            'sellable_id' => $variantId ?? $productId,
            'sku' => 'LX-EG+'.uniqid(),
            'name_hy' => 'Engagement line',
            'name_ru' => 'Engagement line',
            'quantity' => 1,
            'fulfilled_qty' => 1,
            'unit_base_minor' => 12000,
            'unit_applied_minor' => 12000,
            'line_discount_minor' => 0,
            'cart_allocation_minor' => 0,
            'tax_alloc_minor' => 0,
            'line_total_minor' => 12000,
            'currency' => 'AMD',
        ]);
    }

    /** A variant line: the parent product must still show up in the ordered set. */
    private function attachVariant(Order $order, int $variantId, int $productId): OrderItem
    {
        return $this->attachProduct($order, $productId, $variantId);
    }
}
