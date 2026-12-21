<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Exceptions\ApiException;
use App\Models\ContentRecord;
use App\Models\MediaAsset;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use App\Services\Content\ContentEngine;
use App\Support\SiteContentCache;
use Database\Seeders\ContentDefaultsSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Contract coverage for Backend V9 §1 (CMS) and §2 (media library).
 *
 * Pins the four things the storefront and admin console depend on: the public
 * aggregate is assembled from real records and contains no draft, an authoring
 * write commits a version + history and busts the cache, authorization is per
 * KIND (not one blanket content grant), and an upload lands on a Laravel disk
 * with a URL the browser can actually load.
 */
final class ContentContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        Storage::fake('public');
    }

    /**
     * A staff account holding EXACTLY the listed capabilities.
     *
     * @param  list<string>  $permissions
     */
    private function staff(string $name, array $permissions): User
    {
        $role = Role::query()->create([
            'name' => $name,
            'label' => ucfirst($name),
            'description' => 'Test role',
        ]);

        $role->permissions()->sync(
            Permission::query()->whereIn('name', $permissions)->pluck('id')->all()
        );

        $user = User::query()->create([
            'name' => $name,
            'email' => $name.':'.uniqid().'@lumex.test',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();

        $user->roles()->attach($role->id);

        return $user->refresh();
    }

    /** Reuses the seeded administrator role (every capability). */
    private function admin(): User
    {
        $user = User::query()->create([
            'name' => 'Administrator',
            'email' => 'admin.'.uniqid().'@lumex.test',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();

        $user->roles()->attach(Role::query()->where('name', 'admin')->firstOrFail()->id);

        return $user->refresh();
    }

    /** @param  array<string, mixed>  $overrides */
    private function seedRecord(string $key, string $kind, array $data, string $status = 'draft', array $overrides = []): ContentRecord
    {
        return ContentRecord::query()->create(array_merge([
            'key' => $key,
            'kind' => $kind,
            'status' => $status,
            'data' => $data,
            'history' => [],
            'version' => 1,
            'updated_by' => 'system',
        ], $overrides));
    }

    /* ------------------------------------------------------------------ */

    public function test_defaults_seeder_is_insert_if_missing_and_populates_media(): void
    {
        $this->seed(ContentDefaultsSeeder::class);

        $this->assertSame(21, ContentRecord::query()->count());
        $this->assertSame(12, MediaAsset::query()->count());

        $hero = ContentRecord::query()->where('key', 'hero-slides')->firstOrFail();
        $slides = $hero->data['slides'] ?? [];

        $this->assertNotSame([], $slides);

        $live = 0;

        foreach ($slides as $slide) {
            // Four editorial slides ship with no artwork on purpose
            // (contentSeed.ts: "publish once the photography exists").
            if (($slide['imageUrl'] ?? '') === '') {
                $this->assertEmpty($slide['imageMediaId'] ?? '');

                continue;
            }

            // A slide that shows artwork references a real library asset, never a
            // bundle path — that is the whole reason the seeder installs media.
            $this->assertNotEmpty($slide['imageMediaId'] ?? '', 'slide '.$slide['id'].' lost its media reference');
            $this->assertMatchesRegularExpression('#^http://[^/]+/storage/media/heroes/#', (string) $slide['imageUrl']);
            $this->assertNotNull(MediaAsset::query()->where('uuid', $slide['imageMediaId'])->first());

            $live += ($slide['enabled'] ?? false) === true ? 1 : 0;
        }

        $this->assertGreaterThan(0, $live, 'the defaults must render at least one live hero slide');

        // Idempotent: a second run changes nothing.
        $edited = $hero->replicate();
        $edited->key = 'hero-slides-copy';
        $edited->uuid = (string) Str::uuid();
        $edited->save();

        ContentRecord::query()->where('key', 'site-info')->update(['version' => 7]);
        $this->seed(ContentDefaultsSeeder::class);

        $this->assertSame(22, ContentRecord::query()->count());
        $this->assertSame(7, (int) ContentRecord::query()->where('key', 'site-info')->value('version'));
        $this->assertSame(12, MediaAsset::query()->count());
    }

    public function test_reseeding_does_not_restore_deleted_pages_media_or_empty_configuration(): void
    {
        $this->seed(ContentDefaultsSeeder::class);
        ContentRecord::query()->where('key', 'home')->update(['data' => json_encode(['blocks' => []])]);
        $page = ContentRecord::query()->where('kind', 'page')->firstOrFail();
        $pageKey = $page->key;
        $page->delete();
        $asset = MediaAsset::query()->firstOrFail();
        $assetId = $asset->uuid;
        $asset->delete();

        $this->seed(ContentDefaultsSeeder::class);

        $this->assertSame(20, ContentRecord::query()->count());
        $this->assertSame(11, MediaAsset::query()->count());
        $this->assertNull(ContentRecord::query()->where('key', $pageKey)->first());
        $this->assertNull(MediaAsset::query()->where('uuid', $assetId)->first());
        $this->assertSame([], $this->getJson('/api/v1/site/content')->assertOk()->json('home.blocks'));
    }

    public function test_seo_override_validation_rejects_invalid_duplicate_and_malformed_paths_without_writing(): void
    {
        $admin = $this->admin();
        $this->seedRecord('seo', 'seo', ['titleTemplate' => '%s', 'overrides' => []]);
        $invalid = ['', 'catalog', '//example.com', 'https://example.com/catalog', '/catalog?sort=price', '/catalog#top', '/catalog/', '/a/../b', '/a%2fb', '/a b'];
        foreach ($invalid as $path) {
            $this->actingAs($admin)->putJson('/api/v1/admin/content/seo', [
                'data' => ['overrides' => [['path' => $path]]], 'expectedVersion' => 1,
            ])->assertStatus(422)->assertJsonPath('code', 'CONTENT_INVALID');
        }
        foreach ([['overrides' => 'bad'], ['overrides' => ['path' => '/catalog']], ['hreflang' => 'bad'], ['hreflang' => ['hy' => 'ru']], ['overrides' => [['path' => '/catalog'], ['path' => '/catalog']]]] as $data) {
            $this->actingAs($admin)->putJson('/api/v1/admin/content/seo', ['data' => $data, 'expectedVersion' => 1])
                ->assertStatus(422)->assertJsonPath('code', 'CONTENT_INVALID');
        }
        $this->assertSame(1, ContentRecord::query()->where('key', 'seo')->firstOrFail()->version);
        $this->actingAs($admin)->putJson('/api/v1/admin/content/seo', [
            'data' => ['titleTemplate' => '', 'overrides' => [['path' => '/'], ['path' => '/category/drills'], ['path' => '/brand/bosch'], ['path' => '/page/about']], 'hreflang' => ['hy' => '', 'ru' => 'ru-RU']],
            'expectedVersion' => 1,
        ])->assertOk()->assertJsonPath('version', 2);
    }

    public function test_banner_validation_and_public_projection_preserve_all_placements_priority_and_windows(): void
    {
        $admin = $this->admin();
        $this->seedRecord('banners', 'banners', ['items' => []]);
        foreach ([['items' => 'bad'], ['items' => [['placement' => 'unknown']]], ['items' => [['placement' => 'home', 'startsAt' => '2026-01-02T00:00:00Z', 'endsAt' => '2026-01-01T00:00:00Z']]]] as $data) {
            $this->actingAs($admin)->putJson('/api/v1/admin/content/banners', ['data' => $data])
                ->assertStatus(422)->assertJsonPath('code', 'CONTENT_INVALID');
        }
        $items = [];
        foreach (['home', 'catalog', 'category', 'cart', 'checkout'] as $priority => $placement) {
            $items[] = ['id' => $placement, 'placement' => $placement, 'enabled' => true, 'priority' => $priority, 'title' => ['hy' => $placement, 'ru' => $placement]];
        }
        $items[] = ['id' => 'disabled', 'placement' => 'catalog', 'enabled' => false, 'priority' => 99];
        $items[] = ['id' => 'future', 'placement' => 'catalog', 'enabled' => true, 'startsAt' => now()->addDay()->toIso8601String()];
        $items[] = ['id' => 'expired', 'placement' => 'catalog', 'enabled' => true, 'endsAt' => now()->subDay()->toIso8601String()];
        $this->actingAs($admin)->putJson('/api/v1/admin/content/banners', ['data' => ['items' => $items], 'expectedVersion' => 1])
            ->assertOk()->assertJsonPath('version', 2);
        $this->assertSame([], $this->getJson('/api/v1/site/content')->assertOk()->json('banners'));
        $this->actingAs($admin)->postJson('/api/v1/admin/content/banners/publish', ['expectedVersion' => 2])->assertOk();
        $this->assertSame(['checkout', 'cart', 'category', 'catalog', 'home'], array_column($this->getJson('/api/v1/site/content')->assertOk()->json('banners'), 'id'));
    }

    public function test_legacy_banner_without_placement_can_be_saved_without_rewriting_it(): void
    {
        $admin = $this->admin();
        $data = ['items' => [['id' => 'legacy', 'enabled' => true, 'title' => ['hy' => 'Legacy', 'ru' => 'Legacy']]]];
        $this->seedRecord('banners', 'banners', $data, 'published');
        $this->actingAs($admin)->putJson('/api/v1/admin/content/banners', ['data' => $data, 'expectedVersion' => 1])
            ->assertOk()->assertJsonPath('data', $data);
        $this->assertArrayNotHasKey('placement', ContentRecord::query()->where('key', 'banners')->firstOrFail()->data['items'][0]);
    }

    public function test_hidden_adopted_benefits_never_restore_inline_home_copy_or_leak_draft_copy(): void
    {
        $admin = $this->admin();
        $home = $this->seedRecord('home', 'home', ['blocks' => [['id' => 'legacy', 'kind' => 'benefits', 'items' => [['title' => ['hy' => 'Inline', 'ru' => 'Inline']]]]]], 'published');
        $this->seedRecord('benefits', 'benefits', ['contentSource' => 'standalone', 'items' => [['title' => ['hy' => 'Private copy', 'ru' => 'Private copy']]]], 'published');
        $this->actingAs($admin)->postJson('/api/v1/admin/content/benefits/unpublish', ['expectedVersion' => 1])->assertOk();
        $public = $this->getJson('/api/v1/site/content')->assertOk();
        $public->assertJsonPath('benefits', ['items' => [], 'contentSource' => 'standalone']);
        $this->assertStringNotContainsString('Private copy', $public->getContent());
        $this->assertSame($home->data, $home->fresh()->data);
        $this->actingAs($admin)->postJson('/api/v1/admin/content/benefits/schedule', [
            'publishAt' => now()->addDay()->toIso8601String(), 'expectedVersion' => 2,
        ])->assertOk();
        $this->getJson('/api/v1/site/content')->assertOk()->assertJsonPath('benefits.items', [])->assertJsonPath('benefits.contentSource', 'standalone');
    }

    public function test_item_schedule_boundary_refreshes_cached_public_content_without_a_write(): void
    {
        $this->travelTo(now()->startOfSecond());
        $start = now()->addMilliseconds(500);
        $end = now()->addMilliseconds(1500);
        $this->seedRecord('banners', 'banners', ['items' => [[
            'id' => 'scheduled', 'placement' => 'cart', 'enabled' => true,
            'startsAt' => $start->toISOString(), 'endsAt' => $end->toISOString(),
        ]]], 'published');
        $this->seedRecord('announcement', 'announcement', [
            'enabled' => true, 'text' => ['hy' => 'Notice', 'ru' => 'Notice'],
            'startsAt' => $start->toISOString(), 'endsAt' => $end->toISOString(),
        ], 'published');
        $this->seedRecord('hero-slides', 'heroSlides', ['enabled' => true, 'slides' => [[
            'id' => 'private-future', 'enabled' => true, 'startsAt' => now()->addMilliseconds(100)->toISOString(),
        ]]], 'draft');
        $first = $this->getJson('/api/v1/site/content')->assertOk();
        $first->assertJsonPath('banners', [])->assertJsonPath('announcement', null);
        $this->assertSame($start->getTimestampMs(), $first->json('nextScheduleChangeAt'));
        $this->travelTo($start->copy()->addMilliseconds(1));
        $live = $this->getJson('/api/v1/site/content')->assertOk();
        $live->assertJsonPath('banners.0.id', 'scheduled')->assertJsonPath('announcement.enabled', true);
        $this->assertSame($end->getTimestampMs(), $live->json('nextScheduleChangeAt'));
        $this->travelTo($end->copy()->addMilliseconds(1));
        $this->getJson('/api/v1/site/content')->assertOk()->assertJsonPath('banners', [])->assertJsonPath('announcement', null);
        $this->travelBack();
    }

    public function test_source_adoption_and_explicit_empty_values_round_trip_without_modifying_other_records(): void
    {
        $admin = $this->admin();
        $home = $this->seedRecord('home', 'home', ['blocks' => [['id' => 'legacy', 'kind' => 'darkCta', 'title' => ['hy' => 'Legacy', 'ru' => 'Legacy']]]], 'published');
        $this->seedRecord('site-info', 'siteInfo', ['brandName' => ['hy' => 'Published', 'ru' => 'Published']], 'published');
        $data = ['brandNameSource' => 'cms', 'taglineSource' => 'cms', 'brandName' => ['hy' => '', 'ru' => ''], 'tagline' => ['hy' => '', 'ru' => ''], 'logoMediaId' => '', 'faviconMediaId' => ''];
        $this->actingAs($admin)->putJson('/api/v1/admin/content/site-info', ['data' => $data, 'expectedVersion' => 1])->assertOk();
        $public = $this->getJson('/api/v1/site/content')->assertOk()->json('siteInfo');
        $this->assertSame('', $public['brandName']['hy']);
        $this->assertSame('', $public['logoMediaId']);
        $this->assertSame('cms', $public['taglineSource']);
        $this->seedRecord('cta', 'cta', ['enabled' => true, 'contentSource' => 'standalone', 'title' => ['hy' => '', 'ru' => ''], 'text' => ['hy' => '', 'ru' => ''], 'button' => ['label' => ['hy' => '', 'ru' => ''], 'url' => '']], 'published');
        $this->assertSame($home->data, $home->fresh()->data);
        $this->assertSame(1, $home->fresh()->version);
        app(SiteContentCache::class)->forgetPublic();
        $this->getJson('/api/v1/site/content')->assertOk()->assertJsonPath('cta.contentSource', 'standalone')->assertJsonPath('cta.button.url', '');
    }

    public function test_daily_offer_scheduled_empty_fields_do_not_resurrect_base_content(): void
    {
        $this->seedRecord('daily-offer', 'dailyOffer', [
            'enabled' => true, 'mode' => 'auto', 'productId' => 'legacy-product', 'imageMediaId' => 'legacy-art', 'imageUrl' => '/legacy.webp',
            'heading' => ['hy' => 'Legacy', 'ru' => 'Legacy'], 'note' => ['hy' => 'Legacy', 'ru' => 'Legacy'],
            'scheduled' => [['id' => 'empty', 'enabled' => true, 'priority' => 1, 'productId' => '', 'imageMediaId' => '', 'imageUrl' => '', 'heading' => ['hy' => '', 'ru' => '']]],
        ], 'published');
        $offer = $this->getJson('/api/v1/site/content')->assertOk()->json('dailyOffer');
        $this->assertSame('', $offer['productId']);
        $this->assertSame('', $offer['imageMediaId']);
        $this->assertSame('', $offer['imageUrl']);
        $this->assertSame(['hy' => '', 'ru' => ''], $offer['heading']);
        $this->assertSame(['hy' => 'Legacy', 'ru' => 'Legacy'], $offer['note']);
    }

    public function test_public_aggregate_excludes_drafts_and_private_media(): void
    {
        $this->seedRecord('site-info', 'siteInfo', [
            'brandName' => ['hy' => 'ԼՈՒՄԵՔՍ', 'ru' => 'ЛУМЕКС'],
        ], 'published');

        $this->seedRecord('banners', 'banners', [
            'items' => [
                ['id' => 'b-live', 'enabled' => true, 'imageMediaId' => 'media-public', 'link' => '/catalog', 'title' => ['hy' => 'Բաց', 'ru' => 'Открыто']],
                ['id' => 'b-off', 'enabled' => false, 'imageMediaId' => 'media-public', 'link' => '/catalog', 'title' => ['hy' => 'Անջատ', 'ru' => 'Выкл']],
            ],
        ], 'published');

        $this->seedRecord('hero-slides', 'heroSlides', ['enabled' => false, 'autoplayMs' => 0, 'transition' => 'fade', 'slides' => []], 'draft');

        $public = MediaAsset::query()->create([
            'disk' => 'public', 'path' => 'media/heroes/live.webp', 'filename' => 'live.webp',
            'mime' => 'image/webp', 'alt' => ['hy' => 'Ողջ', 'ru' => 'Привет'], 'folder' => 'heroes',
            'visibility' => 'public', 'version' => 1,
        ]);

        $private = MediaAsset::query()->create([
            'disk' => 'private', 'path' => 'media/documents/invoice.pdf', 'filename' => 'invoice.pdf',
            'mime' => 'application/pdf', 'alt' => ['hy' => '', 'ru' => ''], 'folder' => 'documents',
            'visibility' => 'private', 'version' => 1,
        ]);

        $response = $this->getJson('/api/v1/site/content')->assertOk();

        $payload = $response->json();

        $this->assertSame('ԼՈՒՄԵՔՍ', $payload['siteInfo']['brandName']['hy']);
        $this->assertSame(['b-live'], array_column($payload['banners'], 'id'));
        $this->assertArrayNotHasKey('draft', $payload['heroSlides'] ?? []);
        $this->assertSame([], $payload['heroSlides']['slides'] ?? []);
        $this->assertArrayHasKey((string) $public->uuid, $payload['mediaUrls']);
        $this->assertArrayNotHasKey((string) $private->uuid, $payload['mediaUrls']);
        $this->assertStringNotContainsString('"status":"draft"', json_encode($payload, JSON_THROW_ON_ERROR));
        $this->assertStringNotContainsString((string) $private->uuid, json_encode($payload, JSON_THROW_ON_ERROR));
    }

    public function test_save_commits_version_history_and_authorizes_per_kind(): void
    {
        $this->seedRecord('faq', 'faq', ['categories' => [], 'items' => []], 'draft');
        $this->seedRecord('banners', 'banners', ['items' => []], 'draft');

        $faqOnly = $this->staff('faq-editor', ['content.faq']);

        $ok = $this->actingAs($faqOnly)->putJson('/api/v1/admin/content/faq', [
            'data' => ['categories' => [['id' => 'c1', 'title' => ['hy' => 'Դասեր', 'ru' => 'Категории']]], 'items' => []],
            'expectedVersion' => 1,
        ])->assertOk();

        $ok->assertJsonPath('version', 2);
        $record = ContentRecord::query()->where('key', 'faq')->firstOrFail();
        $this->assertSame(1, count($record->history));
        // The snapshot describes what the edit did to the previous payload.
        $this->assertSame('categories (0→1)', $record->history[0]['diffSummary'] ?? null);
        $this->assertSame(1, $record->history[0]['version'] ?? null);

        // Same endpoint, different kind: the faq grant must not reach banners.
        $this->actingAs($faqOnly)->putJson('/api/v1/admin/content/banners', [
            'data' => ['items' => []],
        ])->assertForbidden()->assertJsonPath('code', 'FORBIDDEN');

        // The hub only ever lists records the actor may manage.
        $list = $this->actingAs($faqOnly)->getJson('/api/v1/admin/content')->assertOk()->json();
        $this->assertSame(['faq'], array_column($list, 'key'));
    }

    public function test_stale_expected_version_is_rejected(): void
    {
        $admin = $this->admin();
        $this->seedRecord('cta', 'cta', ['blocks' => []], 'draft');

        $this->actingAs($admin)->putJson('/api/v1/admin/content/cta', [
            'data' => ['blocks' => []],
            'expectedVersion' => 99,
        ])->assertConflict()->assertJsonPath('code', 'VERSION_CONFLICT');
    }

    public function test_payload_is_rejected_when_unsafe_and_revert_restores_a_snapshot(): void
    {
        $admin = $this->admin();
        $this->seedRecord('announcement', 'announcement', ['enabled' => true, 'text' => ['hy' => 'Առաջին', 'ru' => 'Первый']], 'draft');

        $this->actingAs($admin)->putJson('/api/v1/admin/content/announcement', [
            'data' => ['enabled' => true, 'text' => ['hy' => 'Երկրորդ', 'ru' => 'Второй']],
        ])->assertOk()->assertJsonPath('version', 2);

        // javascript: is refused, never coerced or stored.
        $this->actingAs($admin)->putJson('/api/v1/admin/content/announcement', [
            'data' => ['enabled' => true, 'text' => ['hy' => 'Ուշադրություն', 'ru' => 'Внимание'], 'linkUrl' => 'javascript:alert(1)'],
        ])->assertStatus(422)->assertJsonPath('code', 'CONTENT_INVALID');

        $this->assertNull(ContentRecord::query()->where('key', 'announcement')->firstOrFail()->data['linkUrl'] ?? null);

        // Replaying version 1 lands as version 3 — history is never destroyed.
        $reverted = $this->actingAs($admin)->postJson('/api/v1/admin/content/announcement/revert', ['version' => 1])
            ->assertOk();

        $reverted->assertJsonPath('version', 3)
            ->assertJsonPath('data.text.hy', 'Առաջին');

        $this->assertSame(2, count($reverted->json('history')));
    }

    public function test_lifecycle_verbs_move_visibility_and_schedule(): void
    {
        $admin = $this->admin();
        $this->seedRecord('benefits', 'benefits', [
            'items' => [['id' => 'b1', 'icon' => 'truck', 'title' => ['hy' => 'Առաքում', 'ru' => 'Доставка'], 'text' => ['hy' => 'Կրեկ', 'ru' => '']]],
        ], 'draft');

        $this->actingAs($admin)->postJson('/api/v1/admin/content/benefits/publish')->assertOk()
            ->assertJsonPath('status', 'published');

        // Draft → invisible (the aggregate falls back to the empty shape), then live.
        $this->assertSame(1, count($this->getJson('/api/v1/site/content')->assertOk()->json('benefits.items')));

        $this->actingAs($admin)->postJson('/api/v1/admin/content/benefits/schedule', [
            'publishAt' => now()->addDay()->toIso8601String(),
            'unpublishAt' => now()->addDays(2)->toIso8601String(),
        ])->assertOk()->assertJsonPath('status', 'scheduled');

        // Scheduled in the future = not yet visible to a visitor.
        $this->assertSame([], $this->getJson('/api/v1/site/content')->assertOk()->json('benefits.items'));
        $this->assertNotNull($this->getJson('/api/v1/site/content')->assertOk()->json('nextScheduleChangeAt'));

        // An unpublish window in the past hides it again.
        $this->actingAs($admin)->postJson('/api/v1/admin/content/benefits/schedule', [
            'publishAt' => now()->subDays(3)->toIso8601String(),
            'unpublishAt' => now()->subDay()->toIso8601String(),
        ])->assertOk();

        $this->assertSame([], $this->getJson('/api/v1/site/content')->assertOk()->json('benefits.items'));

        // Open window = visible again, without needing an explicit publish.
        $this->actingAs($admin)->postJson('/api/v1/admin/content/benefits/schedule', [
            'publishAt' => now()->subHour()->toIso8601String(),
            'unpublishAt' => now()->addHour()->toIso8601String(),
        ])->assertOk();

        $this->assertSame(1, count($this->getJson('/api/v1/site/content')->assertOk()->json('benefits.items')));

        $this->actingAs($admin)->postJson('/api/v1/admin/content/benefits/unpublish')->assertOk()
            ->assertJsonPath('status', 'draft');

        $this->assertSame([], $this->getJson('/api/v1/site/content')->assertOk()->json('benefits.items'));
    }

    public function test_schedule_ordering_and_page_lifecycle_are_enforced(): void
    {
        $admin = $this->admin();
        $this->seedRecord('seo', 'seo', ['titleTemplate' => '%s — LUMEX'], 'draft');

        $this->actingAs($admin)->postJson('/api/v1/admin/content/seo/schedule', [
            'publishAt' => now()->toIso8601String(),
            'unpublishAt' => now()->subHour()->toIso8601String(),
        ])->assertStatus(422)->assertJsonPath('code', 'INVALID_DATE');

        $page = $this->actingAs($admin)->postJson('/api/v1/admin/content/pages', [
            'slug' => 'warranty-terms',
            'title' => ['hy' => 'Երաշխիք', 'ru' => 'Гарантия'],
            'body' => ['hy' => [['type' => 'paragraph', 'children' => [['type' => 'text', 'text' => '24 ամիս']]]], 'ru' => []],
        ])->assertCreated()->assertJsonPath('key', 'page:warranty-terms');

        $this->assertSame('warranty-terms', $page->json('data.slug'));

        // A duplicate slug cannot create a second record.
        $this->actingAs($admin)->postJson('/api/v1/admin/content/pages', [
            'slug' => 'warranty-terms',
            'title' => ['hy' => '', 'ru' => ''],
        ])->assertConflict()->assertJsonPath('code', 'CONTENT_EXISTS');

        // A published page must be unpublished before it is deleted.
        $this->actingAs($admin)->postJson('/api/v1/admin/content/page:warranty-terms/publish')->assertOk();
        $this->actingAs($admin)->deleteJson('/api/v1/admin/content/pages/warranty-terms')
            ->assertConflict()->assertJsonPath('code', 'CONTENT_PUBLISHED');

        $this->actingAs($admin)->postJson('/api/v1/admin/content/page:warranty-terms/unpublish')->assertOk();
        $this->actingAs($admin)->deleteJson('/api/v1/admin/content/pages/warranty-terms')
            ->assertOk()->assertJsonPath('deleted', true);

        $this->assertNull(ContentRecord::query()->where('key', 'page:warranty-terms')->first());

        // A singleton is permanent, and unreachable from the page route: `pages/{slug}`
        // always resolves to `page:{slug}`, so a singleton key can never be addressed.
        $this->actingAs($admin)->postJson('/api/v1/admin/content/seo/unpublish')->assertOk();
        $this->actingAs($admin)->deleteJson('/api/v1/admin/content/pages/seo')->assertNotFound();

        // The engine still refuses it if called with a singleton key directly.
        try {
            app(ContentEngine::class)->deletePage('seo', $admin);
            $this->fail('a singleton record must not be deletable');
        } catch (ApiException $e) {
            $this->assertSame('CONTENT_NOT_DELETABLE', $e->errorCode);
        }
    }

    /* ------------------------------------------------------------------ */

    public function test_media_upload_replace_usage_and_safe_delete(): void
    {
        $admin = $this->admin();

        $upload = $this->actingAs($admin)->post('/api/v1/admin/media', [
            'file' => UploadedFile::fake()->image('campaign.webp', 900, 400),
            'folder' => 'heroes',
            'alt' => ['hy' => 'Ռազմական', 'ru' => 'Кампания'],
        ], ['Accept' => 'application/json'])->assertCreated();

        $id = $upload->json('id');
        $upload->assertJsonPath('filename', 'campaign.webp')
            ->assertJsonPath('visibility', 'public')
            ->assertJsonPath('width', 900);

        $stored = (string) $upload->json('url');
        $this->assertMatchesRegularExpression('#^http://[^/]+/storage/media/heroes/.+\.webp$#', $stored);
        $path = (string) MediaAsset::query()->where('uuid', $id)->value('path');
        Storage::disk('public')->assertExists($path);

        // The filename is display metadata only — the path is server-generated.
        $this->assertStringNotContainsString('campaign.webp', $path);

        // A second upload, this time a private document, has no public URL at all.
        $doc = $this->actingAs($admin)->post('/api/v1/admin/media', [
            'file' => UploadedFile::fake()->create('contract.pdf', 12, 'application/pdf'),
            'folder' => 'documents',
            'visibility' => 'private',
        ], ['Accept' => 'application/json'])->assertCreated();

        $this->assertNull($doc->json('url'));
        $this->assertNotNull($doc->json('downloadUrl'));

        // Alt text edit bumps the version and may re-file the asset.
        $this->actingAs($admin)->patchJson('/api/v1/admin/media/'.$id, [
            'alt' => ['hy' => 'Նոր անվանում', 'ru' => 'Новое название'],
            'folder' => 'banners',
        ])->assertOk()->assertJsonPath('version', 2)
            ->assertJsonPath('alt.hy', 'Նոր անվանում');

        // Referencing it from content makes the asset undeletable until released.
        $this->seedRecord('banners', 'banners', [
            'items' => [['id' => 'x1', 'enabled' => true, 'imageMediaId' => $id, 'placement' => 'home', 'priority' => 1, 'title' => ['hy' => 'Բաց', 'ru' => 'Открыто'], 'link' => '/catalog']],
        ], 'published');

        $this->actingAs($admin)->getJson('/api/v1/admin/media/'.$id.'/usage')->assertOk()->assertJson(['banners']);

        $this->actingAs($admin)->deleteJson('/api/v1/admin/media/'.$id)
            ->assertConflict()->assertJsonPath('code', 'MEDIA_IN_USE')
            ->assertJsonPath('details.usedBy', ['banners']);

        // Replacement keeps the id, so the reference above stays valid untouched.
        $replaced = $this->actingAs($admin)->post('/api/v1/admin/media/'.$id.'/replace', [
            'file' => UploadedFile::fake()->image('campaign-2.png', 640, 640),
        ], ['Accept' => 'application/json'])->assertOk();

        $this->assertSame($id, $replaced->json('id'));
        $this->assertSame(640, $replaced->json('width'));
        $this->assertSame(3, $replaced->json('version'));

        // Drop the reference, then the delete is allowed and leaves no bytes.
        $this->actingAs($admin)->putJson('/api/v1/admin/content/banners', ['data' => ['items' => []]])->assertOk();
        $releasedPath = (string) MediaAsset::query()->where('uuid', $id)->value('path');

        $this->actingAs($admin)->deleteJson('/api/v1/admin/media/'.$id)->assertNoContent();
        $this->assertNull(MediaAsset::query()->where('uuid', $id)->first());
        Storage::disk('public')->assertMissing($releasedPath);

        // The private document is still readable only through the authorized route.
        $this->actingAs($admin)->getJson('/api/v1/admin/media/'.$doc->json('id').'/download')->assertOk();
    }

    public function test_media_rejects_a_non_image_and_needs_the_media_capability(): void
    {
        $admin = $this->admin();
        $plain = $this->staff('no-media', ['orders']);

        $this->actingAs($plain)->getJson('/api/v1/admin/media')->assertForbidden();
        $this->actingAs($plain)->post('/api/v1/admin/media', [
            'file' => UploadedFile::fake()->image('nope.png'),
        ], ['Accept' => 'application/json'])->assertForbidden();

        // `image` inspects the signature, so a renamed script is refused.
        $this->actingAs($admin)->post('/api/v1/admin/media', [
            'file' => UploadedFile::fake()->createWithContent('shell.php', "<?php echo 'x';"),
        ], ['Accept' => 'application/json'])->assertStatus(422);
    }

    public function test_completeness_and_preview_are_guarded_and_report_holes(): void
    {
        $admin = $this->admin();
        $plain = $this->staff('no-content', ['orders']);

        $art = MediaAsset::query()->create([
            'disk' => 'public', 'path' => 'media/heroes/no-alt.webp', 'filename' => 'no-alt.webp',
            'mime' => 'image/webp', 'alt' => ['hy' => '', 'ru' => ''], 'folder' => 'heroes',
            'visibility' => 'public', 'version' => 1,
        ]);

        $this->seedRecord('site-info', 'siteInfo', ['brandName' => ['hy' => '', 'ru' => '']], 'published');
        $this->seedRecord('hero-slides', 'heroSlides', [
            'enabled' => true, 'autoplayMs' => 6000, 'transition' => 'fade',
            'slides' => [[
                'id' => 's1', 'enabled' => true, 'order' => 0, 'heading' => ['hy' => 'Բացում', 'ru' => ''],
                'description' => ['hy' => '', 'ru' => ''], 'align' => 'left', 'textTheme' => 'light',
                'overlayIntensity' => 60, 'focal' => 'center', 'imageMediaId' => (string) $art->uuid,
            ]],
        ], 'published');
        // A banner pointing at a page nobody published.
        $this->seedRecord('banners', 'banners', [
            'items' => [['id' => 'bn1', 'enabled' => true, 'placement' => 'home', 'priority' => 0,
                'title' => ['hy' => 'Գործ', 'ru' => 'Работа'], 'link' => '/pages/warranty-terms']],
        ], 'published');
        // A draft: invisible publicly, present in the staff preview, and still
        // QA'd — an editor must see the hole before publishing it.
        $this->seedRecord('cta', 'cta', ['enabled' => true, 'title' => ['hy' => 'Խնդրանք']], 'draft');

        $this->actingAs($plain)->getJson('/api/v1/admin/content/preview')->assertForbidden();
        $this->actingAs($plain)->getJson('/api/v1/admin/content/completeness')->assertForbidden();

        $preview = $this->actingAs($admin)->getJson('/api/v1/admin/content/preview')->assertOk();
        $this->assertSame('s1', $preview->json('heroSlides.slides.0.id'));
        $this->assertSame('Խնդրանք', $preview->json('cta.title.hy'));

        $this->assertNull($this->getJson('/api/v1/site/content')->assertOk()->json('cta'));

        $issues = $this->actingAs($admin)->getJson('/api/v1/admin/content/completeness')->assertOk()->json();
        $codes = array_column($issues, 'code');
        $wheres = array_column($issues, 'where');

        $this->assertContains('empty_field', $codes);            // siteInfo.brandName has neither language
        $this->assertContains('missing_translation', $codes);     // hero slide heading is hy-only
        $this->assertContains('missing_alt', $codes);             // the referenced asset carries no alt
        $this->assertContains('broken_link', $codes);             // /pages/warranty-terms is not published
        $this->assertContains('siteInfo.brandName', $wheres);
        $this->assertContains('banner.bn1', $wheres);
        $this->assertContains('media.'.$art->uuid, $wheres);
        $this->assertContains('cta.title', $wheres);
    }
}
