<?php

/*
|--------------------------------------------------------------------------
| Authentication / identity messages (English)
|--------------------------------------------------------------------------
|
| Every string here is user-facing copy returned by the API error envelope
| or embedded in an email. Error codes stay in `api.php`; this catalog only
| carries human text so the SPA can display it verbatim.
|
*/

return [
    'invalid_credentials' => 'Email or password is incorrect.',
    'user_blocked' => 'This account is currently suspended.',
    'email_taken' => 'That email address is already registered.',
    'phone_taken' => 'That phone number is already in use.',
    'wrong_password' => 'Your current password is incorrect.',
    'password_reused' => 'The new password must differ from your current one.',
    'token_invalid' => 'This link is invalid, expired, or has already been used.',
    'session_expired' => 'Your session has expired. Please sign in again.',
    'forbidden' => 'You do not have permission to perform this action.',
    'unauthenticated' => 'Please sign in to continue.',
    'unknown_role' => 'The requested role does not exist.',
    'unknown_permission' => 'The requested permission does not exist.',
    'invalid_status' => 'The requested account status is invalid.',
    'last_admin_protected' => 'The final active administrator cannot be demoted or suspended.',
    'must_change_password' => 'You must set a new password before continuing.',
    'reset_requested' => 'If that email is registered, a reset link is on its way.',
    'password_reset_done' => 'Your password has been updated. Please sign in again.',

    'status' => [
        'active' => 'Active',
        'suspended' => 'Suspended',
        'archived' => 'Archived',
    ],

    'validation' => [
        'email' => 'Please provide a valid email address.',
        'name_min' => 'The name must be at least 2 characters.',
        'password_min' => 'Passwords must be at least :min characters.',
    ],

    'notifications' => [
        'reset_subject' => 'Reset your LUMEX password',
        'reset_intro' => 'You are receiving this email because we received a password reset request for your account.',
        'reset_action' => 'Reset Password',
        'reset_expiring' => 'This password reset link will expire in :minutes minutes.',
        'reset_ignore' => 'If you did not request a password reset, no further action is required.',
        'verify_subject' => 'Verify your LUMEX email address',
        'verify_intro' => 'Please confirm your email address to finish creating your LUMEX account.',
        'verify_action' => 'Verify Email Address',
        'verify_expiring' => 'This verification link will expire in :minutes minutes.',
        'verify_ignore' => 'If you did not create an account, you can safely ignore this email.',
    ],
];
