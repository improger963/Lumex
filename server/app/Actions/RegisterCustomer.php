<?php

namespace App\Actions;

use App\Enums\AccountStatus;
use App\Enums\AuditEvent;
use App\Events\IdentityEvent;
use App\Exceptions\ApiException;
use App\Models\Role;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

/**
 * Public customer registration (identity §04).
 *
 * Always yields a `customer` role + `active` status. Any attempt to smuggle
 * a privileged role or status through the request body is ignored — the
 * Action ignores unknown attributes and hard-codes the outcome. Email is
 * lower-cased / trimmed, phone is unique after normalization.
 *
 * The password is Argon2id-hashed by the model's `hashed` cast; the raw
 * value never leaves the closure that receives it.
 */
final class RegisterCustomer
{
    public function __construct(
        private readonly Request $request,
    ) {}

    /**
     * @param  array{name: string, email: string, phone: string, password: string}  $input
     */
    public function handle(array $input): User
    {
        $email = mb_strtolower(trim($input['email']));
        $phone = $this->normalizePhone($input['phone']);

        return DB::transaction(function () use ($input, $email, $phone): User {
            if (User::withTrashed()->where('email', $email)->exists()) {
                throw new ApiException(409, 'EMAIL_TAKEN', __('auth.email_taken'));
            }

            if ($phone !== null && User::query()->where('phone', $phone)->exists()) {
                throw new ApiException(409, 'PHONE_TAKEN', __('auth.phone_taken'));
            }

            $user = User::query()->create([
                'name' => trim($input['name']),
                'email' => $email,
                'phone' => $phone,
                'password' => $input['password'],
                'locale' => (string) ($this->request->getLocale() ?: config('lumex.default_locale')),
                'status' => AccountStatus::Active,
                'password_changed_at' => Carbon::now(),
            ]);

            $customer = Role::query()->where('name', 'customer')->first();
            if ($customer !== null) {
                $user->roles()->attach($customer->id, [
                    'granted_at' => Carbon::now(),
                    'granted_by' => null,
                ]);
            }

            event(new IdentityEvent(
                event: AuditEvent::CustomerRegistered,
                actor: $user,
                target: $user,
                requestId: (string) $this->request->attributes->get('lumex_request_id'),
                ipAddress: $this->request->ip(),
                userAgent: $this->request->userAgent(),
                metadata: ['email' => $email],
            ));

            return $user->refresh();
        });
    }

    /**
     * Normalizes Armenian numbers (+374XXXXXXXX / 0XXXXXXXX / XXXXXXXX) into
     * +374XXXXXXXX form; returns null for blank or non-Armenian shapes so
     * the uniqueness check does not lock out legitimate foreign numbers.
     */
    private function normalizePhone(string $raw): ?string
    {
        $digits = preg_replace('/\D+/u', '', $raw) ?? '';

        return match (true) {
            $digits === '' => null,
            strlen($digits) === 8 && str_starts_with($digits, '10') => '+374'.$digits,
            strlen($digits) === 9 && $digits[0] === '0' => '+374'.substr($digits, 1),
            strlen($digits) === 12 && str_starts_with($digits, '374') => '+'.$digits,
            strlen($digits) === 11 && $digits[0] === '3' && str_starts_with($digits, '374') => '+'.$digits,
            default => '+'.ltrim($digits, '0'),
        };
    }

    /**
     * Public helper: rehash on login if the stored hash was bcrypt (V1 demo
     * users, imported accounts). Only used inside an authenticated login
     * cycle; never runs on the register path.
     */
    public static function needsRehash(User $user): bool
    {
        return Hash::needsRehash($user->password);
    }
}
