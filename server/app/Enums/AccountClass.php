<?php

namespace App\Enums;

/**
 * Chart-of-accounts classes (Backend V8 §08).
 *
 * Drives the normal balance of an account and groups the operational P&L /
 * balance-sheet reports (§36 / §38). This is an internal operational structure —
 * it deliberately does NOT claim parity with a statutory Armenian chart (§08).
 */
enum AccountClass: string
{
    case Asset = 'asset';
    case Liability = 'liability';
    case Equity = 'equity';
    case Revenue = 'revenue';
    case CostOfGoodsSold = 'cogs';
    case OperatingExpense = 'operating_expense';
    case OtherIncome = 'other_income';
    case OtherExpense = 'other_expense';

    /** Debit-normal for assets/expenses, credit-normal otherwise (§09). */
    public function normalBalance(): PostingDirection
    {
        return match ($this) {
            self::Asset, self::CostOfGoodsSold, self::OperatingExpense, self::OtherExpense => PostingDirection::Debit,
            default => PostingDirection::Credit,
        };
    }

    /** Balance-sheet (statement of financial position) classes (§38). */
    public function isBalanceSheet(): bool
    {
        return match ($this) {
            self::Asset, self::Liability, self::Equity => true,
            default => false,
        };
    }

    /** Profit-and-loss classes (§36). */
    public function isProfitAndLoss(): bool
    {
        return ! $this->isBalanceSheet();
    }

    public function label(): string
    {
        return __('finance.account_classes.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
