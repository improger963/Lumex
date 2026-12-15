<?php

/*
|--------------------------------------------------------------------------
| Password hashing configuration
|--------------------------------------------------------------------------
|
| LUMEX Backend V2 §05: Argon2id is the sole accepted algorithm for user
| passwords. Laravel's Hash facade handles transparent rehashing when the
| cost parameters below change; verify() succeeds against legacy bcrypt
| hashes only if they are marked for immediate rotation (see
| App\Providers\AuthServiceProvider::boot).
|
| memory_cost is expressed in KiB; time_cost in iterations;
| threads controls the parallelism (kept low so containers stay under
| their memory ceiling).
|
*/

return [

    'driver' => env('HASH_DRIVER', 'argon2id'),

    'bcrypt' => [
        'rounds' => env('BCRYPT_ROUNDS', 12),
        'verify' => true,
    ],

    'argon' => [
        'memory' => env('ARGON_MEMORY', 65536),   // 64 MiB
        'threads' => env('ARGON_THREADS', 2),
        'time' => env('ARGON_TIME', 4),
        'verify' => true,
    ],

    'recheck' => env('HASH_VERIFY_ON_LOGIN', true),

    'recheck_after' => null, // use PHP's password_needs_rehash() defaults

];
