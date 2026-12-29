<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
use App\Enums\AuditEvent;
use App\Models\PriceLabelTemplate;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Price-label template lifecycle (Visual Price Label Designer §12).
 *
 * Owns create / update / duplicate / set-default / delete of a reusable design and
 * nothing else — resolved prices are never written here (§6). Every mutation reuses
 * the catalog conventions the rest of the admin surface already relies on: the
 * optimistic-lock guard + bump (RecordsCatalogMutation), an append-only audit row
 * and admin-channel realtime via a single CatalogEvent dispatch, and a transaction
 * so a set-default flip (clear the old, set the new) is atomic.
 *
 * Template management is admin-only (`priceLabels.manage`); the controller enforces
 * the policy before calling in. All events are marked adminOnly so design metadata
 * never touches the public realtime channel.
 */
final class ManagePriceLabelTemplate
{
    use RecordsCatalogMutation;

    public function __construct(private readonly Request $request) {}

    /**
     * @param  array<string, mixed>  $input  validated PriceLabelTemplateRequest payload
     */
    public function create(User $actor, array $input): PriceLabelTemplate
    {
        return DB::transaction(function () use ($actor, $input): PriceLabelTemplate {
            if (! empty($input['is_default'])) {
                $this->clearDefault();
            }

            $template = PriceLabelTemplate::query()->create([
                'name' => trim((string) $input['name']),
                'width_mm' => (int) $input['width_mm'],
                'height_mm' => (int) $input['height_mm'],
                'orientation' => $input['orientation'] ?? 'portrait',
                'layout' => $input['layout'] ?? [],
                'elements' => $input['elements'] ?? [],
                'print_preferences' => $input['print_preferences'] ?? null,
                'is_default' => (bool) ($input['is_default'] ?? false),
                'schema_version' => (int) ($input['schema_version'] ?? 1),
                'created_by' => $actor->id,
                'updated_by' => $actor->id,
            ]);

            $this->emit(
                $this->request,
                AuditEvent::PriceLabelTemplateCreated,
                'priceLabelTemplate.created',
                'price_label_template',
                (string) $template->id,
                [(string) $template->id],
                $actor,
                hint: ['name' => $template->name],
                auditMeta: ['name' => $template->name, 'width_mm' => $template->width_mm, 'height_mm' => $template->height_mm],
                version: (int) $template->version,
                adminOnly: true,
            );

            return $template->refresh();
        });
    }

    /**
     * @param  array<string, mixed>  $input
     */
    public function update(User $actor, PriceLabelTemplate $template, array $input): PriceLabelTemplate
    {
        return DB::transaction(function () use ($actor, $template, $input): PriceLabelTemplate {
            $this->guardVersion((int) $template->version, $input['expectedVersion'] ?? null);

            if (! empty($input['is_default']) && ! $template->is_default) {
                $this->clearDefault($template->id);
            }

            // A partial PATCH must keep untouched design columns; only keys actually
            // present in the request are written, so a rename never wipes the canvas.
            $attrs = ['updated_by' => $actor->id];
            foreach (['name', 'width_mm', 'height_mm', 'orientation', 'layout', 'elements', 'print_preferences', 'is_default', 'schema_version'] as $field) {
                if (array_key_exists($field, $input)) {
                    $attrs[$field] = $input[$field];
                }
            }

            $template->forceFill($attrs)->save();
            $this->bumpVersion($template);

            $this->emit(
                $this->request,
                AuditEvent::PriceLabelTemplateUpdated,
                'priceLabelTemplate.changed',
                'price_label_template',
                (string) $template->id,
                [(string) $template->id],
                $actor,
                hint: ['name' => $template->name],
                changedFields: array_keys($attrs),
                auditMeta: ['name' => $template->name],
                version: (int) $template->fresh()->version,
                adminOnly: true,
            );

            return $template->refresh();
        });
    }

    /**
     * Clone a design into a new, non-default template so an operator can iterate on
     * a variant of an existing layout without mutating the original.
     */
    public function duplicate(User $actor, PriceLabelTemplate $source): PriceLabelTemplate
    {
        return DB::transaction(function () use ($actor, $source): PriceLabelTemplate {
            $copy = PriceLabelTemplate::query()->create([
                'name' => $this->uniqueName(trim($source->name).' (copy)'),
                'width_mm' => $source->width_mm,
                'height_mm' => $source->height_mm,
                'orientation' => $source->orientation,
                'layout' => $source->layout,
                'elements' => $source->elements,
                'print_preferences' => $source->print_preferences,
                'is_default' => false,
                'schema_version' => $source->schema_version,
                'created_by' => $actor->id,
                'updated_by' => $actor->id,
            ]);

            $this->emit(
                $this->request,
                AuditEvent::PriceLabelTemplateDuplicated,
                'priceLabelTemplate.created',
                'price_label_template',
                (string) $copy->id,
                [(string) $copy->id],
                $actor,
                hint: ['name' => $copy->name],
                auditMeta: ['source_id' => (string) $source->id, 'name' => $copy->name],
                version: (int) $copy->version,
                adminOnly: true,
            );

            return $copy->refresh();
        });
    }

    /** Make this the template offered first in the print flow; atomically clears the old default. */
    public function setDefault(User $actor, PriceLabelTemplate $template): PriceLabelTemplate
    {
        return DB::transaction(function () use ($actor, $template): PriceLabelTemplate {
            $this->guardVersion((int) $template->version, null);

            if (! $template->is_default) {
                $this->clearDefault($template->id);
                $template->forceFill(['is_default' => true, 'updated_by' => $actor->id])->save();
                $this->bumpVersion($template);
            }

            $this->emit(
                $this->request,
                AuditEvent::PriceLabelTemplateUpdated,
                'priceLabelTemplate.changed',
                'price_label_template',
                (string) $template->id,
                [(string) $template->id],
                $actor,
                hint: ['name' => $template->name],
                changedFields: ['is_default'],
                auditMeta: ['name' => $template->name, 'default' => true],
                version: (int) $template->fresh()->version,
                adminOnly: true,
            );

            return $template->refresh();
        });
    }

    public function delete(User $actor, PriceLabelTemplate $template): void
    {
        DB::transaction(function () use ($actor, $template): void {
            $template->delete();

            $this->emit(
                $this->request,
                AuditEvent::PriceLabelTemplateDeleted,
                'priceLabelTemplate.deleted',
                'price_label_template',
                (string) $template->id,
                [(string) $template->id],
                $actor,
                hint: ['name' => $template->name],
                auditMeta: ['name' => $template->name],
                adminOnly: true,
            );
        });
    }

    /** Record a print batch outcome once, so "who printed what price and when" is answerable (§12). */
    public function recordPrint(User $actor, array $metadata): void
    {
        $this->emit(
            $this->request,
            AuditEvent::PriceLabelsPrinted,
            'priceLabels.printed',
            'price_label_print',
            (string) ($metadata['templateId'] ?? 'none'),
            [],
            $actor,
            auditMeta: $metadata,
            adminOnly: true,
        );
    }

    private function clearDefault(?int $exceptId = null): void
    {
        PriceLabelTemplate::query()
            ->when($exceptId, fn ($q) => $q->whereKeyNot($exceptId))
            ->where('is_default', true)
            ->update(['is_default' => false]);
    }

    private function uniqueName(string $base): string
    {
        $name = $base;
        $i = 1;
        while (PriceLabelTemplate::query()->where('name', $name)->exists()) {
            $name = $base.' '.++$i;
        }

        return mb_substr($name, 0, 160);
    }
}
