import type { BankTransaction } from '../types/finance';

const VALID_BANK_SOURCES = new Set<string>(['csv_upload', 'excel_upload', 'manual', 'demo']);

/**
 * Returns true if the narration/description belongs to an invoice booking entry
 * (which belongs exclusively in the Digital Ledger, NEVER in Bank Transactions).
 */
export function isInvoiceBookingNarration(text: string): boolean {
  const normalized = (text || '').trim().toLowerCase();
  if (!normalized) return false;
  return (
    /^invoice\s+booked\b/.test(normalized) ||
    /\binvoice\s+booked\s*[—–\-:]/.test(normalized) ||
    /^invoice\s+booking\b/.test(normalized) ||
    /\bauto[_\s]invoice\b/.test(normalized)
  );
}

/**
 * Detects if a BankTransaction record is actually a misclassified invoice booking
 * or ledger-only entry (for example from accidentally uploading a Digital Ledger CSV export).
 */
export function isMisclassifiedBankTxn(txn: Pick<BankTransaction, 'transactionId' | 'description' | 'debitAmount' | 'creditAmount' | 'source'>): boolean {
  if (!VALID_BANK_SOURCES.has(txn.source)) {
    return true;
  }
  if (isInvoiceBookingNarration(txn.description)) {
    return true;
  }
  // Ledger entry codes like LED-0001 with a credit-only entry are AP invoice bookings, not bank credits.
  const idStr = (txn.transactionId || '').trim().toUpperCase();
  if (/^LED-\d+/.test(idStr) && txn.creditAmount > 0 && txn.debitAmount === 0) {
    return true;
  }
  return false;
}

/**
 * Filters a transaction array down to actual bank statement / manually recorded bank transactions only.
 */
export function filterActualBankTransactions(transactions: BankTransaction[]): BankTransaction[] {
  return transactions.filter((txn) => !isMisclassifiedBankTxn(txn));
}

/**
 * Validates that a bank transaction represents strictly one cash-flow direction:
 * - Debit (>0, credit=0): Money paid OUT of the company's bank account (e.g., vendor payment).
 * - Credit (>0, debit=0): Money received INTO the company's bank account.
 */
export function validateBankTxnDirection(
  debitAmount: number,
  creditAmount: number
): { valid: boolean; type?: 'Debit' | 'Credit'; error?: string } {
  const dr = Number.isFinite(debitAmount) ? debitAmount : 0;
  const cr = Number.isFinite(creditAmount) ? creditAmount : 0;
  if (dr < 0 || cr < 0) {
    return { valid: false, error: 'Debit and credit amounts cannot be negative.' };
  }
  if (dr === 0 && cr === 0) {
    return { valid: false, error: 'Enter either a debit amount or a credit amount greater than zero.' };
  }
  if (dr > 0 && cr > 0) {
    return {
      valid: false,
      error: 'A single bank transaction cannot be both a debit and a credit. Enter only one direction.',
    };
  }
  return { valid: true, type: dr > 0 ? 'Debit' : 'Credit' };
}

/**
 * Computes actual bank debit and credit totals strictly from genuine bank transactions
 * (excluding any misclassified invoice booking entries).
 */
export function computeActualBankTotals(transactions: BankTransaction[]): {
  debit: number;
  credit: number;
  netCashFlow: number;
  excludedCount: number;
} {
  let debit = 0;
  let credit = 0;
  let excludedCount = 0;
  for (const txn of transactions) {
    if (isMisclassifiedBankTxn(txn)) {
      excludedCount += 1;
      continue;
    }
    if (txn.debitAmount > 0 && txn.creditAmount === 0) {
      debit += txn.debitAmount;
    } else if (txn.creditAmount > 0 && txn.debitAmount === 0) {
      credit += txn.creditAmount;
    }
  }
  const roundedDebit = Number(debit.toFixed(2));
  const roundedCredit = Number(credit.toFixed(2));
  return {
    debit: roundedDebit,
    credit: roundedCredit,
    netCashFlow: Number((roundedCredit - roundedDebit).toFixed(2)),
    excludedCount,
  };
}

/**
 * Deterministic key linking an invoice and a bank transaction for payment record deduplication.
 */
export function buildPaymentRecordKey(bankTransactionId: string, invoiceId: string): string {
  const t = (bankTransactionId || 'nobank').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const i = (invoiceId || 'noinv').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  return `payrec_${t}_${i}`.slice(0, 120);
}
