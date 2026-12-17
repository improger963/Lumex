<?php

namespace App\Enums;

/**
 * Income / expense category kind (V8.3 §2).
 *
 * An income category maps to 7000 (other income) or a revenue leaf; an expense
 * category maps to 6010 / 6020 / 8000. The posting rule reads the mapped
 * ChartOfAccount from the FinancialCategory; no account is ever invented.
 */
enum FinancialCategoryKind: string
{
    case Income = 'income';
    case Expense = 'expense';
}
