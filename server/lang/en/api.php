<?php

/*
|--------------------------------------------------------------------------
| API error messages — English (framework fallback)
|--------------------------------------------------------------------------
|
| Keyed by the stable machine-readable error code from ApiExceptionRenderer.
| The `code` field is the contract; these human-readable messages are a
| convenience only — the frontend keeps its own presentation copy.
|
*/

return [
    'errors' => [
        'BAD_REQUEST' => 'The request was malformed.',
        'UNAUTHENTICATED' => 'Authentication required.',
        'FORBIDDEN' => 'This action is unauthorized.',
        'NOT_FOUND' => 'The requested resource was not found.',
        'METHOD_NOT_ALLOWED' => 'This method is not allowed for the requested endpoint.',
        'CONFLICT' => 'The resource conflicts with the current state.',
        'PAYLOAD_TOO_LARGE' => 'The request body exceeds the allowed size.',
        'CSRF_TOKEN_MISMATCH' => 'CSRF token missing or invalid.',
        'VALIDATION_ERROR' => 'The given data was invalid.',
        'RATE_LIMITED' => 'Too many requests. Please try again later.',
        'SERVICE_UNAVAILABLE' => 'The service is temporarily unavailable.',
        'INTERNAL_ERROR' => 'An unexpected error occurred.',
    ],
];
