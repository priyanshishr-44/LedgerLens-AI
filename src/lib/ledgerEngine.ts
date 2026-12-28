import type { BankTransaction, Invoice, LedgerEntry, ReconciliationRecord } from '../types/finance';
import { makeSafeId } from './formatters';
import { isMisclassifiedBankTxn } from './bankGuards';

export interface LedgerEntryWithBalance extends LedgerEntry {
  balance: number;
}

/**
 * Generates deterministic deduplication keys so re-uploading an invoice or re-running
 * reconciliation never produces duplicate ledger entries.
 */
export function buildInvoiceLedgerKey(invoiceNumber: string): string {
  return `inv:${invoiceNumber.trim().toLowerCase().replace(/[^a-z0-9]/g, '')}`;
}

export function buildPaymentLedgerKey(txnId: string, invoiceNumber: string): string {
  const t = txnId.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const i = invoiceNumber.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  return `pay:${t}:${i}`;
}

export function buildNoteLedgerKey(noteNumber: string, invoiceNumber: string): string {
  const n = noteNumber.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const i = invoiceNumber.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  return `note:${n}:${i}`;
}

export function computeRunningBalances(entries: LedgerEntry[]): LedgerEntryWithBalance[] {
  const sorted = [...entries].sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    if (byDate !== 0) return byDate;
    return a.entryCode.localeCompare(b.entryCode);
  });

  let running = 0;
  return sorted.map((entry) => {
    // Accounts Payable perspective: Invoice = Credit (liability added), Payment = Debit (liability settled)
    // Wait — running net payable balance = Credit - Debit (amount owed).
    running = Number((running + entry.credit - entry.debit).toFixed(2));
    return {
      ...entry,
      balance: running,
    };
  });
}

export function buildLedgerFromInvoice(
  ownerId: string,
  inv: Invoice,
  existingEntries: LedgerEntry[]
): LedgerEntry | null {
  const key = buildInvoiceLedgerKey(inv.invoiceNumber);
  if (existingEntries.some((e) => e.deduplicationKey === key)) {
    return null;
  }
  const nextNum = existingEntries.length + 1;
  return {
    id: makeSafeId('led'),
    ownerId,
    entryCode: `LED-${String(nextNum).padStart(4, '0')}`,
    date: inv.invoiceDate,
    description: `Invoice booked — ${inv.vendorName} (${inv.category || 'Services'})`,
    invoiceId: inv.id,
    invoiceNumber: inv.invoiceNumber,
    counterparty: inv.vendorName,
    debit: 0,
    credit: Number(inv.totalAmount.toFixed(2)),
    referenceNumber: inv.invoiceNumber,
    entryType: 'invoice',
    source: inv.source === 'demo' ? 'demo' : 'auto_invoice',
    deduplicationKey: key,
    notes: inv.gstin ? `GSTIN ${inv.gstin} · GST ${inv.gstRate}%` : `GST ${inv.gstRate}%`,
  };
}

export function syncLedgerEntries(
  ownerId: string,
  invoices: Invoice[],
  reconciliations: ReconciliationRecord[],
  transactions: BankTransaction[],
  existingEntries: LedgerEntry[]
): LedgerEntry[] {
  const byKey = new Map<string, LedgerEntry>();
  for (const e of existingEntries) {
    byKey.set(e.deduplicationKey, e);
  }

  let seq = existingEntries.length;
  const nextCode = () => {
    seq += 1;
    return `LED-${String(seq).padStart(4, '0')}`;
  };

  // 1. Ensure every confirmed (non-pending-verification) invoice has exactly one ledger entry
  for (const inv of invoices) {
    const key = buildInvoiceLedgerKey(inv.invoiceNumber);
    if (byKey.has(key)) continue;
    byKey.set(key, {
      id: makeSafeId('led'),
      ownerId,
      entryCode: nextCode(),
      date: inv.invoiceDate,
      description: `Invoice booked — ${inv.vendorName} (${inv.category || 'General'})`,
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      counterparty: inv.vendorName,
      debit: 0,
      credit: Number(inv.totalAmount.toFixed(2)),
      referenceNumber: inv.invoiceNumber,
      entryType: 'invoice',
      source: inv.source === 'demo' ? 'demo' : 'auto_invoice',
      deduplicationKey: key,
      notes: inv.gstin ? `GSTIN ${inv.gstin} · Terms: ${inv.paymentTerms}` : `Terms: ${inv.paymentTerms}`,
    });
  }

  // 2. Ensure every approved/auto-approved reconciliation creates payment debit entries (no double-counting!)
  for (const rec of reconciliations) {
    if (rec.reviewStatus !== 'auto_approved' && rec.reviewStatus !== 'approved') continue;
    if (rec.matchType === 'duplicate' || rec.matchType === 'unmatched') continue;
    if (rec.transactionIds.length === 0 || rec.invoiceIds.length === 0) continue;

    if (rec.matchType === 'many_to_one' && rec.invoiceIds.length > 1) {
      const txn = transactions.find((t) => t.id === rec.transactionIds[0]);
      if (!txn || txn.isDuplicate || isMisclassifiedBankTxn(txn) || txn.debitAmount <= 0 || txn.creditAmount > 0) {
        continue;
      }
      const date = txn.transactionDate || new Date().toISOString().slice(0, 10);
      const ref = txn.referenceNumber || txn.transactionId || rec.invoiceNumber;
      for (const invId of rec.invoiceIds) {
        const inv = invoices.find((i) => i.id === invId);
        if (!inv) continue;
        const payKey = buildPaymentLedgerKey(txn.transactionId || rec.transactionId, inv.invoiceNumber);
        if (byKey.has(payKey)) continue;
        byKey.set(payKey, {
          id: makeSafeId('led'),
          ownerId,
          entryCode: nextCode(),
          date,
          description: `Combined settlement for ${inv.invoiceNumber} (${txn.transactionId || 'Bank'})`,
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          counterparty: inv.vendorName,
          debit: Number(inv.totalAmount.toFixed(2)),
          credit: 0,
          referenceNumber: ref,
          entryType: 'payment',
          source: inv.source === 'demo' ? 'demo' : 'auto_reconciliation',
          deduplicationKey: payKey,
          notes: `Matched via N:1 combined payout (${rec.confidence}% confidence)`,
        });
      }
      continue;
    }

    // One-to-one, one-to-many, or approved partial — strictly backed by actual DEBIT bank transactions
    const inv = invoices.find((i) => i.id === rec.invoiceIds[0]);
    for (const txnId of rec.transactionIds) {
      const txn = transactions.find((t) => t.id === txnId);
      if (!txn || txn.isDuplicate || isMisclassifiedBankTxn(txn) || txn.debitAmount <= 0 || txn.creditAmount > 0) continue;
      const amt = txn.debitAmount;
      const payKey = buildPaymentLedgerKey(txn.transactionId, rec.invoiceNumber);
      if (byKey.has(payKey)) continue;
      byKey.set(payKey, {
        id: makeSafeId('led'),
        ownerId,
        entryCode: nextCode(),
        date: txn.transactionDate,
        description: `Payment settled — ${rec.vendorName} (${txn.transactionId})`,
        invoiceId: inv?.id || rec.invoiceId,
        invoiceNumber: rec.invoiceNumber,
        counterparty: rec.vendorName,
        debit: Number(amt.toFixed(2)),
        credit: 0,
        referenceNumber: txn.referenceNumber || txn.transactionId,
        entryType: 'payment',
        source: txn.source === 'demo' ? 'demo' : 'auto_reconciliation',
        deduplicationKey: payKey,
        notes: `Matched via ${rec.matchType.replace(/_/g, ' ')} (${rec.confidence}% confidence)`,
      });
    }
  }

  return Array.from(byKey.values());
}
