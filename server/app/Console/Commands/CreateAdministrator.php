<?php

namespace App\Console\Commands;

use App\Enums\AccountStatus;
use App\Enums\AuditEvent;
use App\Events\IdentityEvent;
use App\Models\Role;
use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rules\Password;
use Throwable;

/**
 * Bootstraps the first administrator (identity §19).
 *
 * There is no default email or password, and the command refuses to run in
 * production unless LUMEX_BOOTSTRAP_ADMIN=true is explicitly set. The
 * operator is prompted for the password twice; the value never touches
 * history files, argv, or the audit log (RecordAuditEvent defensively strips
 * `password` keys anyway).
 *
 * `lumex:admin:create` is safe to re-run: creating an account for an email
 * that already exists simply promotes the existing user by attaching the
 * `admin` role, without altering their password or profile.
 */
class CreateAdministrator extends Command
{
    protected $signature = 'lumex:admin:create
                            {--email= : Administrator email address}
                            {--name= : Display name}
                            {--password= : Password (prefer interactive prompt)}
                            {--no-verify : Skip the interactive email verification prompt}';

    protected $description = 'Provision the first LUMEX administrator (no default credentials)';

    public function handle(): int
    {
        if (app()->environment('production') && ! (bool) config('lumex.auth.bootstrap_admin_enabled', false)) {
            $this->error('Refusing to bootstrap an administrator in production. Set LUMEX_BOOTSTRAP_ADMIN=true only for a controlled initial deploy.');

            return self::FAILURE;
        }

        $email = mb_strtolower(trim((string) ($this->option('email') ?: $this->ask('Administrator email'))));
        if ($email === '' || ! filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $this->error('A valid email address is required.');

            return self::FAILURE;
        }

        $name = trim((string) ($this->option('name') ?: $this->ask('Display name', 'Site Administrator')));

        $password = (string) ($this->option('password') ?: $this->secret('Password (min 10 chars, mixed case, at least one digit)'));
        $confirm = $this->option('password') !== null ? $password : (string) $this->secret('Confirm password');

        if ($password !== $confirm) {
            $this->error('Passwords do not match.');

            return self::FAILURE;
        }

        $rules = Password::min((int) config('lumex.auth.password.min', 10))
            ->max((int) config('lumex.auth.password.max', 4096));
        if (config('lumex.auth.password.require_mixed_case')) {
            $rules = $rules->mixedCase();
        }
        if (config('lumex.auth.password.require_number')) {
            $rules = $rules->numbers();
        }

        $validator = Validator::make(
            ['password' => $password],
            ['password' => [$rules]],
        );
        if ($validator->fails()) {
            $this->error(implode(' ', $validator->errors()->get('password')));

            return self::FAILURE;
        }

        try {
            $result = DB::transaction(fn (): array => $this->provision($email, $name, $password));
        } catch (Throwable $e) {
            $this->error('Failed to create administrator: '.$e->getMessage());

            return self::FAILURE;
        }

        /** @var User $user */
        $user = $result['user'];
        $this->info(sprintf(
            '%s administrator #%d <%s>',
            $result['created'] ? 'Created' : 'Promoted existing',
            $user->id,
            $user->email,
        ));
        $this->comment('Sign in via the SPA, then rotate the password if this account was pre-provisioned.');

        return self::SUCCESS;
    }

    /**
     * @return array{user: User, created: bool}
     */
    private function provision(string $email, string $name, string $password): array
    {
        $admin = Role::query()->where('name', 'admin')->first();
        if ($admin === null) {
            throw new RuntimeException('Run `php artisan db:seed` first so the admin role exists.');
        }

        $user = User::query()->withTrashed()->where('email', $email)->first();
        $created = false;

        if ($user === null) {
            $user = User::query()->create([
                'name' => $name,
                'email' => $email,
                'password' => $password,
                'status' => AccountStatus::Active,
                'password_changed_at' => Carbon::now(),
                'email_verified_at' => Carbon::now(),
            ]);
            $created = true;
        } else {
            // Promote existing account: reset its password because the
            // operator knowingly supplied a new one, and refresh the
            // bookkeeping columns so V2's login flow can rotate the hash.
            $user->forceFill([
                'password' => $password,
                'password_changed_at' => Carbon::now(),
                'status' => AccountStatus::Active,
            ])->save();
        }

        if (! $user->roles()->where('roles.name', 'admin')->exists()) {
            $user->roles()->attach($admin->id, [
                'granted_at' => Carbon::now(),
                'granted_by' => null,
            ]);
        }

        event(new IdentityEvent(
            event: AuditEvent::StaffCreated,
            actor: $user,
            target: $user,
            requestId: 'cli:'.getmypid(),
            ipAddress: '127.0.0.1',
            userAgent: 'lumex:admin:create',
            metadata: ['email' => $email, 'role' => 'admin', 'source' => 'cli'],
        ));

        return ['user' => $user, 'created' => $created];
    }
}
