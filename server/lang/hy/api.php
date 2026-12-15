<?php

/*
|--------------------------------------------------------------------------
| API error messages — Armenian (primary locale)
|--------------------------------------------------------------------------
|
| Keyed by the stable machine-readable error code. The frontend keeps its
| own presentation copy; these strings are backend system messages only.
|
*/

return [
    'errors' => [
        'BAD_REQUEST' => 'Հարցը անսովոր ձևաչափի է։',
        'UNAUTHENTICATED' => 'Անհրաժեշտ է նույնականացում։',
        'FORBIDDEN' => 'Այս գործողությունը թույլատրված չէ։',
        'NOT_FOUND' => 'Հարցված ռեսուրսը չի գտնվել։',
        'METHOD_NOT_ALLOWED' => 'Այս մեթոդը թույլատրված չէ հասցեի համար։',
        'CONFLICT' => 'Ռեսուրսը հակասում է ընթացիկ վիճակին։',
        'PAYLOAD_TOO_LARGE' => 'Հարցի մարմինը գերազանցում է թույլատրելի ծավալը։',
        'CSRF_TOKEN_MISMATCH' => 'CSRF թոկեն բացակայում է կամ սխալ է։',
        'VALIDATION_ERROR' => 'Ուղարկված տվյալներն անվավեր են։',
        'RATE_LIMITED' => 'Չափից շատ հարցեր։ Կրկին փորձեք մի փոքր ուշ։',
        'SERVICE_UNAVAILABLE' => 'Ծառայությունը ժամանակավորապես անհասանելի է։',
        'INTERNAL_ERROR' => 'Տեղի է ունեցել անսպասելի սխալ։',
    ],
];
