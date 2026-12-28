import type {
  AnomalyAlert,
  AnomalyReview,
  BankTransaction,
  Invoice,
  ReconciliationRecord,
  UploadedDocument,
} from '../types/finance';
import type { ThreeWayMatchResult } from './threeWayMatchEngine';

/**
 * Rule-based Duplicate & Anomaly Detection Engine.
 * IMPORTANT: Never automatically labels any record or transaction as "fraud".
 * All findings are strictly framed as flags for human review.
 */
export function detectAnomalies(
  invoices: Invoice[],
  documents: UploadedDocument[],
  transactions: BankTransaction[],
  reconciliations: ReconciliationRecord[],
  threeWayMatches: ThreeWayMatchResult[],
  reviews: AnomalyReview[]
): AnomalyAlert[] {
  const reviewMap = new Map(reviews.map((r) => [r.anomalyId, r]));
  const alerts: AnomalyAlert[] = [];

  const withReview = (base: Omit<AnomalyAlert, 'reviewStatus' | 'reviewNote' | 'reviewedBy'>): AnomalyAlert => {
    const rev = reviewMap.get(base.id);
    return {
      ...base,
      reviewStatus: rev?.status || 'Open',
      reviewNote: rev?.note || '',
      reviewedBy: rev?.reviewedBy || '',
    };
  };

  // 1. Duplicate invoice numbers (normalized comparison)
  const invByNum = new Map<string, Invoice[]>();
  for (const inv of invoices) {
    const norm = inv.invoiceNumber.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!norm) continue;
    const list = invByNum.get(norm) || [];
    list.push(inv);
    invByNum.set(norm, list);
  }
  for (const [norm, group] of invByNum.entries()) {
    if (group.length > 1) {
      const first = group[0];
      alerts.push(
        withReview({
          id: `anom_dupinv_${norm}`,
          type: 'duplicate_invoice_number',
          severity: 'High',
          title: `Duplicate Invoice Number: ${first.invoiceNumber}`,
          description: `${group.length} invoice records share number "${first.invoiceNumber}" (${group.map((g) => g.vendorName).join(', ')}). Flagged for human review to prevent double booking.`,
          entityType: 'invoice',
          entityRef: first.invoiceNumber,
          amount: group.reduce((s, g) => s + g.totalAmount, 0),
          detectedDate: group[group.length - 1].invoiceDate,
        })
      );
    }
  }

  // 2. Repeated invoice document uploads (same filename + file size)
  const docBySig = new Map<string, UploadedDocument[]>();
  for (const doc of documents) {
    const sig = `${doc.fileName.trim().toLowerCase()}__${doc.fileSizeBytes}`;
    const list = docBySig.get(sig) || [];
    list.push(doc);
    docBySig.set(sig, list);
  }
  for (const [sig, group] of docBySig.entries()) {
    if (group.length > 1) {
      const safeSig = sig.replace(/[^a-z0-9]/g, '').slice(0, 48);
      alerts.push(
        withReview({
          id: `anom_dupdoc_${safeSig}`,
          type: 'repeated_upload',
          severity: 'Medium',
          title: `Repeated Document Upload: ${group[0].fileName}`,
          description: `"${group[0].fileName}" (${(group[0].fileSizeBytes / 1024).toFixed(0)} KB) was uploaded ${group.length} times. Verify whether this is an intentional re-upload or duplicate submission.`,
          entityType: 'document',
          entityRef: group[0].fileName,
          amount: 0,
          detectedDate: group[0].uploadedDate,
        })
      );
    }
  }

  // 3. Duplicate bank payments
  for (const txn of transactions) {
    if (!txn.isDuplicate) continue;
    const amt = txn.debitAmount > 0 ? txn.debitAmount : txn.creditAmount;
    alerts.push(
      withReview({
        id: `anom_duppay_${txn.id}`,
        type: 'duplicate_payment',
        severity: 'High',
        title: `Potential Duplicate Payment: ${txn.transactionId}`,
        description: `Bank entry ${txn.transactionId} (${txn.description}) matches ${txn.duplicateOfId || 'an earlier entry'} in amount and description. Flagged for human review — do not assume unauthorized activity before verifying with the bank.`,
        entityType: 'transaction',
        entityRef: txn.transactionId,
        amount: amt,
        detectedDate: txn.transactionDate,
      })
    );
  }

  // 4. Unusual amount differences in reconciliation (variance > ₹2,000 or > 10%)
  for (const rec of reconciliations) {
    if (rec.matchType === 'duplicate' || rec.matchType === 'unmatched') continue;
    if (rec.invoiceAmount <= 0 || rec.paymentAmount <= 0) continue;
    const absVar = Math.abs(rec.variance);
    const pct = (absVar / rec.invoiceAmount) * 100;
    if (absVar > 2000 && pct > 1 && rec.matchStatus !== 'Matched') {
      alerts.push(
        withReview({
          id: `anom_var_${rec.id}`,
          type: 'unusual_amount_difference',
          severity: pct > 25 ? 'High' : 'Medium',
          title: `Unusual Payment Variance: ${rec.invoiceNumber}`,
          description: `Invoice ${rec.invoiceNumber} (${rec.vendorName}) differs from linked payment by ${absVar.toFixed(2)} (${pct.toFixed(1)}%). Verify TDS deductions, short-payments, or credit adjustments.`,
          entityType: 'reconciliation',
          entityRef: rec.invoiceNumber,
          amount: absVar,
          detectedDate: new Date().toISOString().slice(0, 10),
        })
      );
    }
  }

  // 5. Three-way match variances flagged for review
  for (const tw of threeWayMatches) {
    if (
      tw.status === 'Quantity Mismatch' ||
      tw.status === 'Price Mismatch' ||
      tw.status === 'Amount Mismatch'
    ) {
      alerts.push(
        withReview({
          id: `anom_tw_${tw.key}`,
          type: 'po_variance',
          severity: tw.status === 'Amount Mismatch' ? 'High' : 'Medium',
          title: `3-Way Match Discrepancy: ${tw.po.poNumber}`,
          description: tw.discrepancies.join(' '),
          entityType: 'purchase_order',
          entityRef: tw.po.poNumber,
          amount: Math.abs(tw.amountVariance) || tw.poTotal,
          detectedDate: tw.invoice?.invoiceDate || tw.po.poDate,
        })
      );
    }
  }

  // Sort High severity & Open items first
  const sevRank = { High: 0, Medium: 1, Low: 2 };
  const statusRank = { Open: 0, Escalated: 1, Reviewed: 2, Dismissed: 3 };
  return alerts.sort((a, b) => {
    const s = statusRank[a.reviewStatus] - statusRank[b.reviewStatus];
    if (s !== 0) return s;
    return sevRank[a.severity] - sevRank[b.severity];
  });
}
