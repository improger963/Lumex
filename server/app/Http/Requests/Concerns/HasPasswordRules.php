<?php

namespace App\Http\Requests\Concerns;

use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

/**
 * Shared password rule (identity §05).
 *
 * Backed by config('lumex.auth.password'). Long passwords, pasted
 * passwords and password managers are all accepted — the constraint is a
 * minimum entropy floor, not a maximum.
 */
trait HasPasswordRules
{
    /**
     * @return array<int, Password|Rule|\Closure>
     */
    protected function passwordRules(string $field = 'password'): array
    {
        $cfg = (array) config('lumex.auth.password', []);
        $min = (int) ($cfg['min'] ?? 10);
        $max = (int) ($cfg['max'] ?? 4096);

        $rule = Password::min($min)->max($max)->uncompromised();

        if (! empty($cfg['require_mixed_case'])) {
            $rule = $rule->mixedCase();
        }
        if (! empty($cfg['require_number'])) {
            $rule = $rule->numbers();
        }
        if (! empty($cfg['require_symbol'])) {
            $rule = $rule->symbols();
        }

        return [$field => ['required', 'string', $rule]];
    }
}
