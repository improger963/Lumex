<?php

namespace App\Actions;

use App\Enums\AuditEvent;
use App\Events\IdentityEvent;
use App\Models\CustomerProfile;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Customer profile update (identity §11).
 *
 * Only the customer (or an admin via a different Action) may write this
 * projection. The controller passes an already-authorized user; this Action
 * upserts the profile row and mirrors `preferred_language` onto the user's
 * `locale` column so SetLocale picks it up next request.
 */
final class UpdateCustomerProfile
{
    public function __construct(
        private readonly Request $request,
    ) {}

    /**
     * @param  array{name?: string|null, phone?: string|null, preferredLanguage?: string|null, firstName?: string|null, lastName?: string|null}  $input
     */
    public function handle(User $user, array $input): User
    {
        return DB::transaction(function () use ($user, $input): User {
            $dirty = [];
            foreach (['name', 'phone'] as $key) {
                if (array_key_exists($key, $input) && $input[$key] !== null) {
                    $dirty[$key] = $input[$key];
                }
            }
            if ($dirty !== []) {
                $user->forceFill($dirty)->save();
            }

            $language = $input['preferredLanguage'] ?? null;
            if (is_string($language) && $language !== '') {
                $user->forceFill(['locale' => $language])->save();
            }

            /** @var CustomerProfile $profile */
            $profile = $user->profile()->firstOrNew([]);
            $profile->user_id = $user->id;
            if (isset($input['firstName'])) {
                $profile->first_name = $input['firstName'];
            }
            if (isset($input['lastName'])) {
                $profile->last_name = $input['lastName'];
            }
            if (is_string($language) && $language !== '') {
                $profile->preferred_language = $language;
            }
            $profile->save();

            event(new IdentityEvent(
                event: AuditEvent::ProfileUpdated,
                actor: $user,
                target: $user,
                requestId: (string) $this->request->attributes->get('lumex_request_id'),
                ipAddress: $this->request->ip(),
                userAgent: $this->request->userAgent(),
                metadata: ['fields' => array_keys($input)],
            ));

            return $user->refresh();
        });
    }
}
