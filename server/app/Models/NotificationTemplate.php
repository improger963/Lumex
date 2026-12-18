<?php

namespace App\Models;

use App\Enums\NotificationEventGroup;
use App\Enums\NotificationTemplateKey;
use Illuminate\Database\Eloquent\Model;

/**
 * Editable notification copy (V9 §3), addressed by its template KEY.
 *
 * The three text columns are {hy, ru} objects because the recipient's locale is
 * chosen at send time, not at authoring time; TemplateRenderer falls back hy → ru
 * exactly like the storefront does, so an empty Russian subject still sends
 * Armenian copy instead of an empty email.
 *
 * `variables` is the allow-list of {{tokens}} for this key. Storing it (rather than
 * deriving it from the body) lets the editor warn about a typo such as
 * `{{prductName}}` before that template goes out to customers, and keeps the
 * renderer from substituting anything a template author did not declare.
 *
 * `version` backs optimistic locking on the admin editor. Editing a template is
 * admin-only: it changes what every future customer receives.
 */
class NotificationTemplate extends Model
{
    protected $table = 'notification_templates';

    protected $fillable = [
        'key', 'event_group', 'email_subject', 'email_body', 'sms_body',
        'variables', 'version', 'updated_by', 'updated_by_id',
    ];

    protected function casts(): array
    {
        return [
            'key' => NotificationTemplateKey::class,
            'event_group' => NotificationEventGroup::class,
            'email_subject' => 'array',
            'email_body' => 'array',
            'sms_body' => 'array',
            'variables' => 'array',
            'version' => 'integer',
        ];
    }

    /**
     * Templates are keyed by their code identifier, so the API address is the key
     * (`/admin/notification-templates/order_shipped`) and there is no uuid to leak.
     */
    public function getRouteKeyName(): string
    {
        return 'key';
    }
}
