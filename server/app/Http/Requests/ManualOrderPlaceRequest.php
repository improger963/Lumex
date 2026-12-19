<?php

namespace App\Http\Requests;

/**
 * The staff manual-order commit (§35). It carries the same payload as the quote
 * plus the two handles the placement needs: the checkout session uuid the quote
 * was minted against, and the quote fingerprint the staff member reviewed. The
 * commit re-quotes server-side and fails closed (QUOTE_STALE) when the numbers
 * moved, so a confirmed order can never charge an amount that was not reviewed.
 */
final class ManualOrderPlaceRequest extends ManualOrderQuoteRequest
{
    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            ...parent::rules(),
            'session' => ['required', 'string', 'max:64'],
            // The fingerprint is the session version + pricing revision (e.g. "3:17"),
            // so it is short by design; only its non-empty shape is enforced here and
            // the QUOTE_STALE guard compares it with hash_equals.
            'expectedQuoteFingerprint' => ['required', 'string', 'min:1', 'max:128'],
            'operationId' => ['required', 'string', 'min:8', 'max:100'],
        ];
    }
}
