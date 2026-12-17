<?php

namespace App\Services\Finance\Integration;

use App\Exceptions\ApiException;
use App\Models\ChartOfAccount;
use Illuminate\Support\Facades\Config;

/**
 * V8.2 Finance §03 — configurable system→account mapping, resolved fail-closed.
 *
 * Posting rules never reference a raw account code or invent one: they ask for a
 * LOGICAL account key (cash, receivable, sales_revenue …) and this resolver maps
 * it through `config('lumex.finance.account_map')` to a real, active, POSTABLE
 * chart-of-accounts row. If the key is unmapped, or the target account is missing,
 * inactive or not postable, it raises instead of silently posting elsewhere — a
 * required posting account that is not provisioned is a hard configuration error,
 * never a guess (§03).
 */
final class AccountResolver
{
    /**
     * Resolve a logical account key to a postable ChartOfAccount id.
     *
     * @throws ApiException 503 when the key is unmapped or the target is unusable
     */
    public function resolve(string $logicalKey): int
    {
        /** @var array<string, string> $map */
        $map = (array) Config::get('lumex.finance.account_map', []);

        if (! array_key_exists($logicalKey, $map) || $map[$logicalKey] === null || $map[$logicalKey] === '') {
            throw new ApiException(503, 'FINANCE_MAPPING_MISSING', 'No chart-of-accounts mapping is configured for this posting account.', [
                'account_key' => $logicalKey,
            ]);
        }

        $code = (string) $map[$logicalKey];

        /** @var ChartOfAccount|null $account */
        $account = ChartOfAccount::query()->where('code', $code)->first();

        if ($account === null) {
            throw new ApiException(503, 'FINANCE_MAPPING_MISSING', 'The mapped chart-of-accounts code does not exist.', [
                'account_key' => $logicalKey,
                'code' => $code,
            ]);
        }

        if (! $account->canReceivePosting()) {
            throw new ApiException(503, 'FINANCE_ACCOUNT_UNPOSTABLE', 'The mapped chart-of-accounts account is inactive or not postable.', [
                'account_key' => $logicalKey,
                'code' => $code,
                'is_active' => $account->is_active,
                'is_postable' => $account->is_postable,
            ]);
        }

        return (int) $account->id;
    }
}
