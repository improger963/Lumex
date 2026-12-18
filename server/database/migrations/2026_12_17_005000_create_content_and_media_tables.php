<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * CMS content + media library schema (V9 §1 / §2).
 *
 * Two tables back the authoring layer that the frontend has been running on
 * IndexedDB since Workstream 2 (docs/CONTENT.md):
 *
 *  - `content_records` — one row per authored record, keyed by a stable `key`
 *    (singletons such as `home`, `faq`, `site-info`, pages as `page:{slug}`).
 *    The payload itself is a JSON document: the client model is a polymorphic
 *    block tree (RichText AST, home sections, banner lists) whose shape is
 *    owned by `ContentDataByKind`, and §10 of DATABASE_CONVENTIONS forbids
 *    flattening authored copy into derived columns. Structure that the server
 *    *queries* — kind, status, schedule window, page slug — is promoted to real
 *    columns and indexed; everything it only renders stays in `data`.
 *  - `media_assets` — the image registry content refers to by id. Bytes live on
 *    a Laravel disk (`public` for storefront imagery, `private` for documents),
 *    never in the row; only `path` is stored, so a disk move never rewrites
 *    content. `alt` is a hy/ru object because a missing alt text is an
 *    accessibility error the completeness report has to see.
 *
 * Version history is stored inline (newest first, capped in the engine, not
 * here) rather than in a `content_versions` table: the client contract already
 * treats `history` as an opaque, bounded snapshot list that a revert re-commits
 * as a NEW version, so history is never destroyed and needs no row-level
 * indexing, foreign keys or per-version permissions.
 *
 * Additive only — no existing table is touched, and down() drops exactly these
 * two tables.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('content_records', function (Blueprint $t): void {
            $t->id();
            $t->uuid('uuid')->unique();

            // Stable authoring key: `home`, `faq`, `site-info`, `page:about`, …
            $t->string('key', 120)->unique();
            $t->string('kind', 40);
            $t->string('status', 20)->default('draft');

            // Denormalised only for pages (kind = 'page'); unique, and NULL for
            // every singleton row so multiple NULLs never collide.
            $t->string('slug', 160)->nullable()->unique();

            $t->timestampTz('publish_at')->nullable();
            $t->timestampTz('unpublish_at')->nullable();

            $t->json('data');
            // NOT NULL but deliberately WITHOUT `default('[]')`: MySQL rejects a column
            // default on a JSON type (SQLSTATE 42000 / 1101), and a pre-seeded raw array
            // would bypass the `array` cast. Every writer passes `[]` (ContentEngine,
            // ContentDefaultsSeeder, tests) and every reader uses `?? []`.
            $t->json('history');
            $t->unsignedInteger('version')->default(1);

            // Name snapshot: an editor can be deleted without erasing who
            // authored the copy (mirrors audit_logs.actor_email).
            $t->string('updated_by', 160)->nullable();
            $t->foreignId('updated_by_id')->nullable()->constrained('users')->nullOnDelete();

            $t->timestampsTz();

            $t->index(['status', 'kind'], 'content_records_status_kind_idx');
            // Schedule sweep: which record becomes visible / expires next.
            $t->index(['publish_at', 'unpublish_at'], 'content_records_schedule_idx');
        });

        Schema::create('media_assets', function (Blueprint $t): void {
            $t->id();
            $t->uuid('uuid')->unique();

            $t->string('disk', 32)->default('public');
            $t->string('path', 512);
            // Optimised preview derived from `path` (see MediaLibrary §2);
            // nullable because documents and already-small images have none.
            $t->string('preview_path', 512)->nullable();

            $t->string('filename', 255);
            $t->string('mime', 80);
            $t->unsignedBigInteger('bytes')->nullable();
            $t->unsignedInteger('width')->nullable();
            $t->unsignedInteger('height')->nullable();

            $t->json('alt');
            $t->string('folder', 60)->default('general');
            // `private` never resolves a public URL; it is served through an
            // authorised download route only.
            $t->string('visibility', 12)->default('public');

            $t->unsignedInteger('version')->default(1);
            $t->string('uploaded_by', 160)->nullable();
            $t->foreignId('uploaded_by_id')->nullable()->constrained('users')->nullOnDelete();

            $t->timestampsTz();

            $t->unique(['disk', 'path'], 'media_assets_disk_path_unique');
            $t->index(['visibility', 'created_at'], 'media_assets_visibility_created_idx');
            $t->index(['folder', 'visibility'], 'media_assets_folder_visibility_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('media_assets');
        Schema::dropIfExists('content_records');
    }
};
