import type {
  BankTransaction,
  Invoice,
  MatchCategory,
  MatchStatus,
  MatchType,
  PaymentRecord,
  ReconciliationRecord,
  ReviewStatus,
} from '../types/finance';
import { daysBetween, makeSafeId } from './formatters';
import { buildPaymentRecordKey, isMisclassifiedBankTxn } from './bankGuards';

function normalizeText(value: string): string {
  return (value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeToken(value: string): string {
  return (value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

const STOP_WORDS = new Set([
  'pvt', 'ltd', 'private', 'limited', 'inc', 'corp', 'corporation', 'llp',
  'co', 'company', 'india', 'indian', 'services', 'solutions', 'systems',
  'technologies', 'tech', 'enterprises', 'group', 'corporate', 'payment',
  'neft', 'rtgs', 'imps', 'upi', 'inv', 'invoice', 'bill', 'ref', 'utr', 'the', 'and',
]);

function extractKeywords(text: string): string[] {
  return normalizeText(text)
    .split(' ')
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

function vendorSimilarity(vendorName: string, txnDescription: string): { score: number; matchedWords: string[] } {
  const vendorWords = extractKeywords(vendorName);
  const descNorm = normalizeText(txnDescription);
  if (vendorWords.length === 0 || !descNorm) return { score: 0, matchedWords: [] };

  const matched = vendorWords.filter((word) => {
    if (descNorm.includes(word)) return true;
    // Allow 4+ char prefix match for bank truncation (e.g. "infosys" vs "infy" or "mahindr")
    if (word.length >= 5 && descNorm.includes(word.slice(0, 5))) return true;
    return false;
  });

  const ratio = matched.length / vendorWords.length;
  return { score: ratio, matchedWords: matched };
}

function getTxnAmount(txn: BankTransaction): number {
  return txn.debitAmount > 0 ? txn.debitAmount : txn.creditAmount;
}

export function classifyConfidence(confidence: number): MatchCategory {
  if (confidence >= 100) return 'Exact Match';
  if (confidence >= 85) return 'High Confidence';
  if (confidence >= 60) return 'Possible Match';
  return 'Unmatched';
}

export function detectDuplicateTransactions(transactions: BankTransaction[]): BankTransaction[] {
  const seen = new Map<string, BankTransaction[]>();
  return transactions.map((txn) => {
    const amount = getTxnAmount(txn);
    const amountKey = amount.toFixed(2);
    const bucket = seen.get(amountKey) || [];

    const descKeywords = extractKeywords(txn.description).slice(0, 3).join(' ');
    const refNorm = normalizeToken(txn.referenceNumber);

    const dup = bucket.find((prev) => {
      const dateGap = daysBetween(prev.transactionDate, txn.transactionDate);
      if (dateGap > 7) return false;
      const prevRef = normalizeToken(prev.referenceNumber);
      const prevKeywords = extractKeywords(prev.description).slice(0, 3).join(' ');
      if (refNorm && prevRef && refNorm === prevRef) return true;
      if (dateGap <= 3 && descKeywords && prevKeywords && descKeywords === prevKeywords) return true;
      if (dateGap <= 2 && normalizeText(prev.description) === normalizeText(txn.description)) return true;
      return false;
    });

    bucket.push(txn);
    seen.set(amountKey, bucket);

    if (dup) {
      return {
        ...txn,
        isDuplicate: true,
        duplicateOfId: dup.transactionId,
      };
    }
    return {
      ...txn,
      isDuplicate: false,
      duplicateOfId: '',
    };
  });
}

function scoreInvoiceTxnPair(inv: Invoice, txn: BankTransaction): { confidence: number; reasons: string[]; amountRatio: number; variance: number } {
  const invAmt = inv.totalAmount;
  const txnAmt = getTxnAmount(txn);
  const variance = Number((txnAmt - invAmt).toFixed(2));
  const absDiff = Math.abs(variance);
  const amountRatio = invAmt > 0 ? txnAmt / invAmt : 0;

  let score = 0;
  const reasons: string[] = [];

  const invNumNorm = normalizeToken(inv.invoiceNumber);
  const txnRefNorm = normalizeToken(txn.referenceNumber);
  const txnDescNorm = normalizeToken(txn.description);
  const invNumMatched =
    invNumNorm.length >= 4 &&
    (txnRefNorm.includes(invNumNorm) || txnDescNorm.includes(invNumNorm));

  const vendor = vendorSimilarity(inv.vendorName, txn.description);
  const daysFromInv = daysBetween(txn.transactionDate, inv.invoiceDate);
  const daysFromDue = daysBetween(txn.transactionDate, inv.dueDate);
  const dateOk = txn.transactionDate >= inv.invoiceDate || daysFromInv <= 3;

  // 1. Amount matching (up to 45 pts)
  if (absDiff <= 0.5) {
    score += 45;
    reasons.push(`Exact amount match (${invAmt.toLocaleString('en-IN')})`);
  } else if (invAmt > 0 && absDiff / invAmt <= 0.025) {
    // Allow minor bank fee / TDS rounding up to 2.5%
    score += 36;
    reasons.push(`Near-exact amount match (variance ₹${absDiff.toLocaleString('en-IN')}, ${(absDiff / invAmt * 100).toFixed(1)}%)`);
  } else if (invAmt > 0 && absDiff / invAmt <= 0.11 && vendor.score >= 0.4) {
    // Possible TDS deduction (e.g. 2%-10% TDS)
    score += 24;
    reasons.push(`Possible TDS/deduction variance of ₹${absDiff.toLocaleString('en-IN')} (${(absDiff / invAmt * 100).toFixed(1)}%)`);
  } else if (txnAmt > 0 && txnAmt < invAmt && (invNumMatched || vendor.score >= 0.5)) {
    score += 22;
    reasons.push(`Partial payment detected (${(amountRatio * 100).toFixed(1)}% of invoice total)`);
  } else if (txnAmt > invAmt && absDiff / Math.max(invAmt, 1) > 0.025 && (invNumMatched || vendor.score >= 0.5)) {
    score += 18;
    reasons.push(`Amount exceeds invoice total by ₹${absDiff.toLocaleString('en-IN')} (possible overpayment or mismatch)`);
  }

  // 2. Invoice number / reference number matching (up to 35 pts)
  if (invNumMatched) {
    score += 35;
    reasons.push(`Invoice number ${inv.invoiceNumber} found in bank reference/narration`);
  } else if (txnRefNorm.length >= 4 && invNumNorm.length >= 4) {
    const suffix = invNumNorm.slice(-4);
    if (suffix && (txnRefNorm.includes(suffix) || txnDescNorm.includes(suffix))) {
      score += 15;
      reasons.push(`Partial invoice reference suffix "${suffix}" matched`);
    }
  }

  // 3. Vendor name matching (up to 15 pts)
  if (vendor.score >= 0.65) {
    score += 15;
    reasons.push(`Vendor name matched (${vendor.matchedWords.join(', ')})`);
  } else if (vendor.score >= 0.35) {
    score += 9;
    reasons.push(`Partial vendor keyword match (${vendor.matchedWords.join(', ')})`);
  }

  // 4. Date proximity (up to 5 pts)
  if (dateOk && (daysFromInv <= 45 || daysFromDue <= 20)) {
    score += 5;
    reasons.push(`Transaction date (${txn.transactionDate}) aligns within payment window`);
  } else if (daysFromInv <= 75) {
    score += 2;
    reasons.push(`Transaction date within 75 days of invoice date`);
  }

  // Exact match bonus check: exact amount + invoice ref + vendor name + valid date = 100
  const capped = Math.min(100, Math.round(score));
  return { confidence: capped, reasons, amountRatio, variance };
}

export interface ReconciliationRunResult {
  reconciliations: ReconciliationRecord[];
  updatedInvoices: Invoice[];
  updatedTransactions: BankTransaction[];
  updatedPaymentRecords: PaymentRecord[];
  stats: {
    exactMatches: number;
    highConfidenceMatches: number;
    possibleMatches: number;
    partialMatches: number;
    duplicateCount: number;
    unmatchedInvoices: number;
    unmatchedTransactions: number;
    accuracyPercent: number;
  };
}

export function runReconciliationEngine(
  ownerId: string,
  invoices: Invoice[],
  rawTransactions: BankTransaction[],
  existingPaymentRecords: PaymentRecord[] = []
): ReconciliationRunResult {
  // Step 1: Separate genuine bank transactions from any misclassified invoice booking entries
  const validBankInputs = rawTransactions.filter((t) => !isMisclassifiedBankTxn(t));
  const invalidBankInputs = rawTransactions
    .filter((t) => isMisclassifiedBankTxn(t))
    .map((t) => ({ ...t, matchStatus: 'Mismatch' as const }));

  // Detect duplicate bank transactions among actual bank rows only
  const transactions = detectDuplicateTransactions(validBankInputs);
  const usedTxnIds = new Set<string>();
  const usedInvIds = new Set<string>();
  const reconciliations: ReconciliationRecord[] = [];

  // CRITICAL ACCOUNTING RULE:
  // Vendor invoice payments (Accounts Payable) are OUTFLOWS = DEBIT in the company's bank statement.
  // Bank CREDITS (money received into the company's bank account) must NEVER be matched as vendor invoice payments.
  const nonDuplicateTxns = transactions.filter(
    (t) => !t.isDuplicate && t.debitAmount > 0 && t.creditAmount === 0
  );
  const duplicateTxns = transactions.filter((t) => t.isDuplicate);

  // Step 2: Check MANY-TO-ONE (2 or 3 invoices from the same vendor paid in a single combined transaction)
  for (const txn of nonDuplicateTxns) {
    if (usedTxnIds.has(txn.id)) continue;
    const txnAmt = getTxnAmount(txn);

    const candidateInvoices = invoices.filter((inv) => {
      if (usedInvIds.has(inv.id)) return false;
      if (inv.totalAmount <= 0 || inv.totalAmount >= txnAmt) return false;
      const vSim = vendorSimilarity(inv.vendorName, txn.description);
      const invNumNorm = normalizeToken(inv.invoiceNumber);
      const refMatch = invNumNorm.length >= 4 && (normalizeToken(txn.description).includes(invNumNorm) || normalizeToken(txn.referenceNumber).includes(invNumNorm));
      return vSim.score >= 0.45 || refMatch;
    });

    if (candidateInvoices.length >= 2) {
      let matchedSubset: Invoice[] | null = null;
      // Pair search
      for (let i = 0; i < candidateInvoices.length && !matchedSubset; i++) {
        for (let j = i + 1; j < candidateInvoices.length; j++) {
          const sum = candidateInvoices[i].totalAmount + candidateInvoices[j].totalAmount;
          if (Math.abs(sum - txnAmt) <= 1.0) {
            matchedSubset = [candidateInvoices[i], candidateInvoices[j]];
            break;
          }
        }
      }
      // Triple search if no pair matched
      if (!matchedSubset && candidateInvoices.length >= 3) {
        for (let i = 0; i < candidateInvoices.length && !matchedSubset; i++) {
          for (let j = i + 1; j < candidateInvoices.length && !matchedSubset; j++) {
            for (let k = j + 1; k < candidateInvoices.length; k++) {
              const sum =
                candidateInvoices[i].totalAmount +
                candidateInvoices[j].totalAmount +
                candidateInvoices[k].totalAmount;
              if (Math.abs(sum - txnAmt) <= 1.0) {
                matchedSubset = [candidateInvoices[i], candidateInvoices[j], candidateInvoices[k]];
                break;
              }
            }
          }
        }
      }

      if (matchedSubset) {
        const sumTotal = matchedSubset.reduce((s, inv) => s + inv.totalAmount, 0);
        const refsFound = matchedSubset.filter((inv) => {
          const tok = normalizeToken(inv.invoiceNumber);
          return tok.length >= 4 && (normalizeToken(txn.description).includes(tok) || normalizeToken(txn.referenceNumber).includes(tok));
        }).length;

        const confidence = refsFound === matchedSubset.length ? 96 : refsFound >= 1 ? 90 : 86;
        const invNumbers = matchedSubset.map((i) => i.invoiceNumber).join(', ');
        const vendorNames = Array.from(new Set(matchedSubset.map((i) => i.vendorName))).join(', ');

        usedTxnIds.add(txn.id);
        matchedSubset.forEach((inv) => usedInvIds.add(inv.id));

        reconciliations.push({
          id: makeSafeId('rec'),
          ownerId,
          invoiceId: matchedSubset[0].id,
          invoiceIds: matchedSubset.map((i) => i.id),
          invoiceNumber: invNumbers,
          vendorName: vendorNames,
          invoiceAmount: Number(sumTotal.toFixed(2)),
          transactionId: txn.id,
          transactionIds: [txn.id],
          paymentAmount: Number(txnAmt.toFixed(2)),
          variance: Number((txnAmt - sumTotal).toFixed(2)),
          confidence,
          matchCategory: classifyConfidence(confidence),
          matchType: 'many_to_one',
          reviewStatus: confidence >= 85 ? 'auto_approved' : 'pending_review',
          matchStatus: 'Matched',
          reasons: [
            `Combined payment of ₹${txnAmt.toLocaleString('en-IN')} equals ${matchedSubset.length} invoices (${invNumbers})`,
            `Vendor matched across combined transaction ${txn.transactionId}`,
            refsFound > 0 ? `${refsFound}/${matchedSubset.length} invoice numbers referenced in narration` : 'Exact sum matched by vendor name and payment date',
          ],
        });
      }
    }
  }

  // Step 3: Check ONE-TO-ONE exact & high-confidence matches first
  const candidatePairs: { inv: Invoice; txn: BankTransaction; confidence: number; reasons: string[]; variance: number; amountRatio: number }[] = [];

  for (const inv of invoices) {
    if (usedInvIds.has(inv.id)) continue;
    for (const txn of nonDuplicateTxns) {
      if (usedTxnIds.has(txn.id)) continue;
      const scored = scoreInvoiceTxnPair(inv, txn);
      if (scored.confidence >= 60) {
        candidatePairs.push({ inv, txn, ...scored });
      }
    }
  }

  // Sort descending by confidence so highest quality pairs lock first
  candidatePairs.sort((a, b) => b.confidence - a.confidence);

  // First pass: lock exact & full one-to-one matches (confidence >= 60 and close to full amount)
  for (const pair of candidatePairs) {
    if (usedInvIds.has(pair.inv.id) || usedTxnIds.has(pair.txn.id)) continue;
    const txnAmt = getTxnAmount(pair.txn);
    const invAmt = pair.inv.totalAmount;
    const isNearFull = invAmt > 0 && Math.abs(txnAmt - invAmt) / invAmt <= 0.11;
    if (!isNearFull) continue;

    // Check if there are multiple split transactions for this invoice that sum to exact total
    if (Math.abs(txnAmt - invAmt) > 1.0 && pair.confidence < 85) {
      continue;
    }

    const matchCategory = classifyConfidence(pair.confidence);
    const isOverpayment = txnAmt > invAmt + Math.max(1, invAmt * 0.025);
    const isAutoApproved = pair.confidence >= 85 && !isOverpayment;

    let matchStatus: MatchStatus = 'Unmatched';
    let reviewStatus: ReviewStatus = 'pending_review';
    let matchType: MatchType = 'one_to_one';

    if (isOverpayment) {
      matchStatus = 'Mismatch';
      reviewStatus = 'pending_review';
    } else if (isAutoApproved) {
      matchStatus = 'Matched';
      reviewStatus = 'auto_approved';
    } else {
      matchStatus = 'Partially Matched';
      reviewStatus = 'pending_review';
    }

    usedInvIds.add(pair.inv.id);
    usedTxnIds.add(pair.txn.id);

    reconciliations.push({
      id: makeSafeId('rec'),
      ownerId,
      invoiceId: pair.inv.id,
      invoiceIds: [pair.inv.id],
      invoiceNumber: pair.inv.invoiceNumber,
      vendorName: pair.inv.vendorName,
      invoiceAmount: invAmt,
      transactionId: pair.txn.id,
      transactionIds: [pair.txn.id],
      paymentAmount: txnAmt,
      variance: pair.variance,
      confidence: pair.confidence,
      matchCategory,
      matchType,
      reviewStatus,
      matchStatus,
      reasons: pair.reasons,
    });
  }

  // Step 4: Check ONE-TO-MANY (one invoice paid through 2–3 separate transactions)
  for (const inv of invoices) {
    if (usedInvIds.has(inv.id)) continue;
    const relatedTxns = nonDuplicateTxns.filter((txn) => {
      if (usedTxnIds.has(txn.id)) return false;
      const txnAmt = getTxnAmount(txn);
      if (txnAmt <= 0 || txnAmt >= inv.totalAmount) return false;
      const invTok = normalizeToken(inv.invoiceNumber);
      const refMatch = invTok.length >= 4 && (normalizeToken(txn.referenceNumber).includes(invTok) || normalizeToken(txn.description).includes(invTok));
      const vSim = vendorSimilarity(inv.vendorName, txn.description);
      return refMatch || vSim.score >= 0.5;
    });

    if (relatedTxns.length >= 2) {
      let subset: BankTransaction[] | null = null;
      for (let i = 0; i < relatedTxns.length && !subset; i++) {
        for (let j = i + 1; j < relatedTxns.length; j++) {
          const sum = getTxnAmount(relatedTxns[i]) + getTxnAmount(relatedTxns[j]);
          if (Math.abs(sum - inv.totalAmount) <= 1.0) {
            subset = [relatedTxns[i], relatedTxns[j]];
            break;
          }
        }
      }
      if (!subset && relatedTxns.length >= 3) {
        for (let i = 0; i < relatedTxns.length && !subset; i++) {
          for (let j = i + 1; j < relatedTxns.length && !subset; j++) {
            for (let k = j + 1; k < relatedTxns.length; k++) {
              const sum =
                getTxnAmount(relatedTxns[i]) +
                getTxnAmount(relatedTxns[j]) +
                getTxnAmount(relatedTxns[k]);
              if (Math.abs(sum - inv.totalAmount) <= 1.0) {
                subset = [relatedTxns[i], relatedTxns[j], relatedTxns[k]];
                break;
              }
            }
          }
        }
      }

      if (subset) {
        const sumPaid = subset.reduce((s, t) => s + getTxnAmount(t), 0);
        const refsCount = subset.filter((t) => {
          const tok = normalizeToken(inv.invoiceNumber);
          return tok.length >= 4 && (normalizeToken(t.referenceNumber).includes(tok) || normalizeToken(t.description).includes(tok));
        }).length;
        const confidence = refsCount === subset.length ? 95 : refsCount >= 1 ? 89 : 82;
        const isAuto = confidence >= 85;

        usedInvIds.add(inv.id);
        subset.forEach((t) => usedTxnIds.add(t.id));

        reconciliations.push({
          id: makeSafeId('rec'),
          ownerId,
          invoiceId: inv.id,
          invoiceIds: [inv.id],
          invoiceNumber: inv.invoiceNumber,
          vendorName: inv.vendorName,
          invoiceAmount: inv.totalAmount,
          transactionId: subset[0].id,
          transactionIds: subset.map((t) => t.id),
          paymentAmount: Number(sumPaid.toFixed(2)),
          variance: Number((sumPaid - inv.totalAmount).toFixed(2)),
          confidence,
          matchCategory: classifyConfidence(confidence),
          matchType: 'one_to_many',
          reviewStatus: isAuto ? 'auto_approved' : 'pending_review',
          matchStatus: isAuto ? 'Matched' : 'Partially Matched',
          reasons: [
            `Split payment match: ${subset.length} transactions (${subset.map((t) => t.transactionId).join(' + ')}) sum to ₹${sumPaid.toLocaleString('en-IN')}`,
            refsCount > 0 ? `Invoice ${inv.invoiceNumber} referenced in ${refsCount}/${subset.length} payments` : `Vendor keywords matched across all ${subset.length} installments`,
          ],
        });
      }
    }
  }

  // Step 5: Check PARTIAL PAYMENTS & POSSIBLE MATCHES (remaining single pairs >= 50)
  for (const inv of invoices) {
    if (usedInvIds.has(inv.id)) continue;
    const partialCandidates = nonDuplicateTxns
      .filter((t) => !usedTxnIds.has(t.id))
      .map((t) => ({ txn: t, ...scoreInvoiceTxnPair(inv, t) }))
      .filter((c) => {
        const txnAmt = getTxnAmount(c.txn);
        const invTok = normalizeToken(inv.invoiceNumber);
        const refMatch = invTok.length >= 4 && (normalizeToken(c.txn.referenceNumber).includes(invTok) || normalizeToken(c.txn.description).includes(invTok));
        const vSim = vendorSimilarity(inv.vendorName, c.txn.description);
        return c.confidence >= 55 || (txnAmt < inv.totalAmount && (refMatch || vSim.score >= 0.55));
      })
      .sort((a, b) => b.confidence - a.confidence);

    if (partialCandidates.length > 0) {
      const best = partialCandidates[0];
      const txnAmt = getTxnAmount(best.txn);
      const isPartial = txnAmt < inv.totalAmount - 1;
      const isOver = txnAmt > inv.totalAmount + 1;
      const adjustedConfidence = Math.min(84, Math.max(60, best.confidence));

      usedInvIds.add(inv.id);
      usedTxnIds.add(best.txn.id);

      reconciliations.push({
        id: makeSafeId('rec'),
        ownerId,
        invoiceId: inv.id,
        invoiceIds: [inv.id],
        invoiceNumber: inv.invoiceNumber,
        vendorName: inv.vendorName,
        invoiceAmount: inv.totalAmount,
        transactionId: best.txn.id,
        transactionIds: [best.txn.id],
        paymentAmount: txnAmt,
        variance: Number((txnAmt - inv.totalAmount).toFixed(2)),
        confidence: adjustedConfidence,
        matchCategory: classifyConfidence(adjustedConfidence),
        matchType: isPartial ? 'partial' : 'one_to_one',
        reviewStatus: 'pending_review', // NEVER auto-approve low/medium confidence
        matchStatus: isOver ? 'Mismatch' : 'Partially Matched',
        reasons: [
          ...best.reasons,
          isPartial
            ? `Remaining balance due: ₹${(inv.totalAmount - txnAmt).toLocaleString('en-IN')}`
            : isOver
              ? `Requires manual review — overpayment variance ₹${(txnAmt - inv.totalAmount).toLocaleString('en-IN')}`
              : 'Flagged for manual verification (confidence below 85%)',
        ],
      });
    }
  }

  // Step 6: Flag DUPLICATE bank transactions explicitly
  for (const dupTxn of duplicateTxns) {
    reconciliations.push({
      id: makeSafeId('rec'),
      ownerId,
      invoiceId: '',
      invoiceIds: [],
      invoiceNumber: 'Duplicate Alert',
      vendorName: dupTxn.description.slice(0, 50),
      invoiceAmount: 0,
      transactionId: dupTxn.id,
      transactionIds: [dupTxn.id],
      paymentAmount: getTxnAmount(dupTxn),
      variance: getTxnAmount(dupTxn),
      confidence: 0,
      matchCategory: 'Unmatched',
      matchType: 'duplicate',
      reviewStatus: 'pending_review',
      matchStatus: 'Mismatch',
      reasons: [
        `Duplicate transaction detected matching ${dupTxn.duplicateOfId}`,
        `Identical amount ₹${getTxnAmount(dupTxn).toLocaleString('en-IN')} posted within duplicate detection window`,
      ],
    });
  }

  // Step 7: Record UNMATCHED invoices
  for (const inv of invoices) {
    if (usedInvIds.has(inv.id)) continue;
    reconciliations.push({
      id: makeSafeId('rec'),
      ownerId,
      invoiceId: inv.id,
      invoiceIds: [inv.id],
      invoiceNumber: inv.invoiceNumber,
      vendorName: inv.vendorName,
      invoiceAmount: inv.totalAmount,
      transactionId: '',
      transactionIds: [],
      paymentAmount: 0,
      variance: -inv.totalAmount,
      confidence: 0,
      matchCategory: 'Unmatched',
      matchType: 'unmatched',
      reviewStatus: 'unmatched',
      matchStatus: 'Unmatched',
      reasons: ['No corresponding bank transaction found meeting minimum matching criteria (60% confidence).'],
    });
  }

  // Step 8: Connect Invoices ↔ Payment Records ↔ Bank Transactions (deduplicated)
  const paymentMap = new Map<string, PaymentRecord>();
  const linkedByPair = new Map<string, PaymentRecord>();
  for (const pr of existingPaymentRecords) {
    paymentMap.set(pr.id, { ...pr });
    if (pr.bankTransactionId && pr.invoiceId) {
      linkedByPair.set(buildPaymentRecordKey(pr.bankTransactionId, pr.invoiceId), pr);
    }
  }

  let paySeq = paymentMap.size;
  const nextPayNumber = () => {
    paySeq += 1;
    return `PAY-${String(paySeq).padStart(4, '0')}`;
  };

  const finalReconciliations = reconciliations.map((rec) => {
    if (rec.matchType === 'duplicate' || rec.matchType === 'unmatched' || rec.transactionIds.length === 0 || rec.invoiceIds.length === 0) {
      return { ...rec, paymentRecordIds: [] as string[] };
    }
    const isVerified = rec.reviewStatus === 'auto_approved' || rec.reviewStatus === 'approved';
    const linkedIds: string[] = [];

    for (const invId of rec.invoiceIds) {
      const inv = invoices.find((i) => i.id === invId);
      if (!inv) continue;
      for (const txnId of rec.transactionIds) {
        const txn = transactions.find((t) => t.id === txnId);
        if (!txn || txn.isDuplicate || isMisclassifiedBankTxn(txn) || txn.debitAmount <= 0 || txn.creditAmount > 0) continue;

        const pairKey = buildPaymentRecordKey(txn.id, inv.id);
        const existingLinked = linkedByPair.get(pairKey);
        const allocatedAmt = rec.matchType === 'many_to_one' && rec.invoiceIds.length > 1 ? inv.totalAmount : txn.debitAmount;

        if (existingLinked) {
          const updatedPr: PaymentRecord = {
            ...existingLinked,
            amount: Number(allocatedAmt.toFixed(2)),
            bankTransactionId: txn.id,
            bankTxnRef: txn.transactionId,
            verificationStatus: isVerified ? 'Verified' : existingLinked.verificationStatus === 'Rejected' ? 'Rejected' : 'Pending Verification',
          };
          paymentMap.set(updatedPr.id, updatedPr);
          linkedIds.push(updatedPr.id);
          continue;
        }

        // Reuse an existing Pending Verification manual ledger payment record if invoice + amount match
        const pendingManual = Array.from(paymentMap.values()).find(
          (p) =>
            !p.bankTransactionId &&
            p.direction === 'Outflow' &&
            p.verificationStatus === 'Pending Verification' &&
            (p.invoiceId === inv.id || (p.invoiceNumber && p.invoiceNumber.toLowerCase() === inv.invoiceNumber.toLowerCase())) &&
            Math.abs(p.amount - allocatedAmt) <= 1.0
        );

        if (pendingManual) {
          const upgraded: PaymentRecord = {
            ...pendingManual,
            invoiceId: inv.id,
            invoiceNumber: inv.invoiceNumber,
            bankTransactionId: txn.id,
            bankTxnRef: txn.transactionId,
            verificationStatus: isVerified ? 'Verified' : 'Pending Verification',
          };
          paymentMap.set(upgraded.id, upgraded);
          linkedByPair.set(pairKey, upgraded);
          linkedIds.push(upgraded.id);
          continue;
        }

        const prId = pairKey;
        const created: PaymentRecord = {
          id: prId,
          ownerId,
          paymentNumber: nextPayNumber(),
          paymentDate: txn.transactionDate,
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          vendorName: inv.vendorName,
          direction: 'Outflow',
          amount: Number(allocatedAmt.toFixed(2)),
          paymentMethod: txn.description.toUpperCase().includes('RTGS')
            ? 'RTGS'
            : txn.description.toUpperCase().includes('IMPS')
              ? 'IMPS'
              : txn.description.toUpperCase().includes('UPI')
                ? 'UPI'
                : 'NEFT',
          referenceNumber: txn.referenceNumber || txn.transactionId,
          bankTransactionId: txn.id,
          bankTxnRef: txn.transactionId,
          ledgerEntryId: '',
          verificationStatus: isVerified ? 'Verified' : 'Pending Verification',
          source: txn.source === 'demo' ? 'demo' : 'reconciliation',
          notes: `Linked via ${rec.matchType.replace(/_/g, ' ')} reconciliation (${rec.confidence}% confidence).`,
        };
        paymentMap.set(created.id, created);
        linkedByPair.set(pairKey, created);
        linkedIds.push(created.id);
      }
    }

    return { ...rec, paymentRecordIds: linkedIds };
  });

  const updatedPaymentRecords = Array.from(paymentMap.values());

  // Step 9: Synchronize invoice statuses & transaction matchStatuses
  // STRICT RULE: Never mark an invoice Paid unless backed by a VERIFIED payment record + actual debit bank transaction!
  const today = new Date().toISOString().slice(0, 10);
  const updatedInvoices = invoices.map((inv) => {
    const rec = finalReconciliations.find((r) => r.invoiceIds.includes(inv.id));
    const verifiedPayments = updatedPaymentRecords.filter(
      (p) =>
        p.invoiceId === inv.id &&
        p.direction === 'Outflow' &&
        p.verificationStatus === 'Verified' &&
        Boolean(p.bankTransactionId)
    );
    const verifiedSum = Number(verifiedPayments.reduce((s, p) => s + p.amount, 0).toFixed(2));

    if (!rec || rec.matchType === 'unmatched' || rec.reviewStatus === 'rejected') {
      if (verifiedSum > 0) {
        return {
          ...inv,
          paidAmount: Math.min(inv.totalAmount, verifiedSum),
          status: verifiedSum >= inv.totalAmount - 1 ? ('Paid' as const) : ('Partially Paid' as const),
        };
      }
      const nextStatus: Invoice['status'] =
        inv.status === 'Pending Verification'
          ? 'Pending Verification'
          : inv.dueDate && inv.dueDate < today
            ? 'Overdue'
            : 'Unpaid';
      return { ...inv, paidAmount: 0, status: nextStatus };
    }

    if (rec.reviewStatus === 'auto_approved' || rec.reviewStatus === 'approved') {
      const effectivePaid = verifiedSum > 0 ? Math.min(inv.totalAmount, verifiedSum) : 0;
      if (effectivePaid >= inv.totalAmount - 1) {
        return { ...inv, paidAmount: inv.totalAmount, status: 'Paid' as const };
      }
      if (effectivePaid > 0) {
        return { ...inv, paidAmount: Number(effectivePaid.toFixed(2)), status: 'Partially Paid' as const };
      }
    }

    // Pending review: do NOT mark Paid until verified by bank transaction approval!
    return {
      ...inv,
      paidAmount: verifiedSum > 0 ? Math.min(inv.totalAmount, verifiedSum) : 0,
      status:
        verifiedSum >= inv.totalAmount - 1
          ? ('Paid' as const)
          : verifiedSum > 0
            ? ('Partially Paid' as const)
            : inv.dueDate && inv.dueDate < today
              ? ('Overdue' as const)
              : ('Unpaid' as const),
    };
  });

  const updatedValidTransactions = transactions.map((txn) => {
    if (txn.isDuplicate) {
      return { ...txn, matchStatus: 'Mismatch' as const };
    }
    // Bank credits (inflows) stay Unmatched against AP vendor invoices (not vendor payments)
    if (txn.creditAmount > 0 && txn.debitAmount === 0) {
      return { ...txn, matchStatus: 'Unmatched' as const };
    }
    const rec = finalReconciliations.find((r) => r.transactionIds.includes(txn.id));
    if (!rec) return { ...txn, matchStatus: 'Unmatched' as const };
    return { ...txn, matchStatus: rec.matchStatus };
  });

  const updatedTransactions = [...updatedValidTransactions, ...invalidBankInputs];

  // Step 10: Summary metrics
  const exactMatches = finalReconciliations.filter((r) => r.matchCategory === 'Exact Match').length;
  const highConfidenceMatches = finalReconciliations.filter((r) => r.matchCategory === 'High Confidence').length;
  const possibleMatches = finalReconciliations.filter((r) => r.matchCategory === 'Possible Match').length;
  const partialMatches = finalReconciliations.filter((r) => r.matchStatus === 'Partially Matched').length;
  const unmatchedInvoices = updatedInvoices.filter((i) => !usedInvIds.has(i.id)).length;
  const unmatchedTransactions = updatedValidTransactions.filter((t) => !t.isDuplicate && !usedTxnIds.has(t.id)).length;
  const matchedInvoiceCount = invoices.length - unmatchedInvoices;
  const accuracyPercent = invoices.length > 0 ? Math.round((matchedInvoiceCount / invoices.length) * 100) : 0;

  return {
    reconciliations: finalReconciliations,
    updatedInvoices,
    updatedTransactions,
    updatedPaymentRecords,
    stats: {
      exactMatches,
      highConfidenceMatches,
      possibleMatches,
      partialMatches,
      duplicateCount: duplicateTxns.length,
      unmatchedInvoices,
      unmatchedTransactions,
      accuracyPercent,
    },
  };
}

export interface MatchApprovalResult {
  ok: boolean;
  error?: string;
  alreadyApproved?: boolean;
  updatedRec?: ReconciliationRecord;
  touchedInvoices: Invoice[];
  nextInvoices: Invoice[];
  touchedTxns: BankTransaction[];
  nextTransactions: BankTransaction[];
  touchedPaymentRecords: PaymentRecord[];
  createdPaymentRecordIds: string[];
  nextPaymentRecords: PaymentRecord[];
  remainingBalance: number;
}

function roundMoney(value: number): number {
  return Number((Number.isFinite(value) ? value : 0).toFixed(2));
}

function detectPayMethod(description: string): PaymentRecord['paymentMethod'] {
  const upper = (description || '').toUpperCase();
  if (upper.includes('NEFT')) return 'NEFT';
  if (upper.includes('RTGS')) return 'RTGS';
  if (upper.includes('IMPS')) return 'IMPS';
  if (upper.includes('UPI')) return 'UPI';
  if (upper.includes('CHQ') || upper.includes('CHEQUE')) return 'Cheque';
  if (upper.includes('CARD')) return 'Card';
  return 'Bank Transfer';
}

/**
 * Pure validator and state planner for approving a reconciliation match.
 * - Prevents duplicate approvals.
 * - Validates linked invoice(s), actual non-duplicate Debit bank transaction(s), and payment record direction.
 * - Preserves 'Partially Matched' / 'Partially Paid' classification and exact remaining balance.
 * - Links existing pending PaymentRecord or deterministically creates a Verified PaymentRecord (zero duplicates).
 */
export function computeMatchApprovalPlan(
  ownerId: string,
  target: ReconciliationRecord,
  invoices: Invoice[],
  transactions: BankTransaction[],
  paymentRecords: PaymentRecord[],
  allReconciliations: ReconciliationRecord[]
): MatchApprovalResult {
  const fail = (error: string, alreadyApproved = false): MatchApprovalResult => ({
    ok: false,
    error,
    alreadyApproved,
    touchedInvoices: [],
    nextInvoices: invoices,
    touchedTxns: [],
    nextTransactions: transactions,
    touchedPaymentRecords: [],
    createdPaymentRecordIds: [],
    nextPaymentRecords: paymentRecords,
    remainingBalance: 0,
  });

  if (target.reviewStatus === 'approved' || target.reviewStatus === 'auto_approved') {
    return fail(`Match for ${target.invoiceNumber} is already approved.`, true);
  }

  if (!allReconciliations.some((r) => r.id === target.id)) {
    return fail('Reconciliation record no longer exists.');
  }

  const linkedInvoices = invoices.filter((inv) => target.invoiceIds.includes(inv.id));
  if (linkedInvoices.length === 0) {
    return fail(`Linked invoice (${target.invoiceNumber}) was not found. Refresh or re-run reconciliation.`);
  }

  const linkedTxns = transactions.filter((t) => target.transactionIds.includes(t.id));
  if (linkedTxns.length === 0) {
    return fail(`Linked bank transaction was not found for ${target.invoiceNumber}.`);
  }

  const validDebitTxns = linkedTxns.filter(
    (t) =>
      !t.isDuplicate &&
      !isMisclassifiedBankTxn(t) &&
      t.debitAmount > 0 &&
      t.creditAmount === 0
  );
  if (validDebitTxns.length === 0) {
    return fail('Cannot approve vendor payment match without a corresponding non-duplicate bank debit transaction.');
  }

  const linkedPayIds = new Set(target.paymentRecordIds || []);
  const matchedPaymentRecords = paymentRecords.filter(
    (p) =>
      linkedPayIds.has(p.id) ||
      (target.invoiceIds.includes(p.invoiceId) && target.transactionIds.includes(p.bankTransactionId))
  );

  if (matchedPaymentRecords.some((p) => p.direction === 'Inflow')) {
    return fail('Cannot approve vendor invoice match using an Inflow (credit) payment record.');
  }

  const actualDebitTotal = roundMoney(validDebitTxns.reduce((sum, t) => sum + t.debitAmount, 0));
  const approvedPaymentAmount =
    target.paymentAmount > 0
      ? roundMoney(Math.min(target.paymentAmount, actualDebitTotal))
      : actualDebitTotal;

  if (approvedPaymentAmount <= 0) {
    return fail('Approved payment amount must be greater than zero.');
  }

  const invoiceTotal = roundMoney(linkedInvoices.reduce((sum, inv) => sum + inv.totalAmount, 0));
  const variance = roundMoney(approvedPaymentAmount - invoiceTotal);
  const matchStatus: 'Matched' | 'Partially Matched' =
    approvedPaymentAmount >= invoiceTotal - 1 ? 'Matched' : 'Partially Matched';

  // Build/update linked PaymentRecords deterministically without duplicates
  const nextPayMap = new Map<string, PaymentRecord>();
  for (const p of paymentRecords) {
    nextPayMap.set(p.id, p);
  }
  const touchedPaymentRecords: PaymentRecord[] = [];
  const createdPaymentRecordIds: string[] = [];
  const finalLinkedPaymentIds = new Set<string>(Array.from(linkedPayIds));
  let paySeq = paymentRecords.length;
  const nextPaymentNumber = () => {
    paySeq += 1;
    return `PAY-${String(paySeq).padStart(4, '0')}`;
  };

  for (const inv of linkedInvoices) {
    for (const txn of validDebitTxns) {
      const pairKey = buildPaymentRecordKey(txn.id, inv.id);
      const existingById = nextPayMap.get(pairKey);
      const existingByLink = Array.from(nextPayMap.values()).find(
        (p) =>
          p.invoiceId === inv.id &&
          (p.bankTransactionId === txn.id ||
            (linkedPayIds.has(p.id) && !p.bankTransactionId) ||
            (!p.bankTransactionId &&
              p.verificationStatus === 'Pending Verification' &&
              p.direction === 'Outflow' &&
              Math.abs(p.amount - txn.debitAmount) <= 1))
      );
      const existing = existingById || existingByLink;
      const share =
        linkedInvoices.length > 1
          ? roundMoney(inv.totalAmount)
          : roundMoney(Math.min(inv.totalAmount, validDebitTxns.length === 1 ? approvedPaymentAmount : txn.debitAmount));

      if (existing) {
        const cleanNotes = (existing.notes || '')
          .replace(/\s*\(Approved via reconciliation\)$/i, '')
          .trim();
        const updatedPr: PaymentRecord = {
          ...existing,
          direction: 'Outflow',
          amount: share > 0 ? share : existing.amount,
          bankTransactionId: txn.id,
          bankTxnRef: txn.transactionId,
          verificationStatus: 'Verified',
          notes: (cleanNotes
            ? `${cleanNotes} (Approved via reconciliation)`
            : `Verified via approved match for ${inv.invoiceNumber} (${txn.transactionId}).`
          ).slice(0, 600),
        };
        nextPayMap.set(existing.id, updatedPr);
        if (!touchedPaymentRecords.some((tp) => tp.id === existing.id)) {
          touchedPaymentRecords.push(updatedPr);
        }
        finalLinkedPaymentIds.add(existing.id);
      } else {
        const newPr: PaymentRecord = {
          id: pairKey,
          ownerId,
          paymentNumber: nextPaymentNumber(),
          paymentDate: txn.transactionDate,
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          vendorName: inv.vendorName,
          direction: 'Outflow',
          amount: share,
          paymentMethod: detectPayMethod(txn.description),
          referenceNumber: txn.referenceNumber || txn.transactionId,
          bankTransactionId: txn.id,
          bankTxnRef: txn.transactionId,
          ledgerEntryId: '',
          verificationStatus: 'Verified',
          source: 'reconciliation',
          notes: `Verified via approved match for ${inv.invoiceNumber} (${txn.transactionId}).`,
        };
        nextPayMap.set(newPr.id, newPr);
        touchedPaymentRecords.push(newPr);
        createdPaymentRecordIds.push(newPr.id);
        finalLinkedPaymentIds.add(newPr.id);
      }
    }
  }

  const nextPaymentRecords = Array.from(nextPayMap.values());

  // Update invoices strictly from verified linked payment records
  const touchedInvoices: Invoice[] = [];
  const nextInvoices = invoices.map((inv) => {
    if (!target.invoiceIds.includes(inv.id)) return inv;
    const verifiedForInv = nextPaymentRecords.filter(
      (p) =>
        p.invoiceId === inv.id &&
        p.direction === 'Outflow' &&
        p.verificationStatus === 'Verified' &&
        Boolean(p.bankTransactionId)
    );
    const verifiedSum = roundMoney(verifiedForInv.reduce((sum, p) => sum + p.amount, 0));
    const share = Math.min(inv.totalAmount, verifiedSum > 0 ? verifiedSum : approvedPaymentAmount);
    const nextInv: Invoice = {
      ...inv,
      paidAmount: roundMoney(share),
      status: share >= inv.totalAmount - 1 ? 'Paid' : 'Partially Paid',
    };
    touchedInvoices.push(nextInv);
    return nextInv;
  });

  const remainingBalance = roundMoney(
    touchedInvoices.reduce((sum, inv) => sum + Math.max(0, inv.totalAmount - inv.paidAmount), 0)
  );

  // Update bank transactions
  const touchedTxns: BankTransaction[] = [];
  const nextTransactions = transactions.map((txn) => {
    if (!validDebitTxns.some((v) => v.id === txn.id)) return txn;
    const nextTxn: BankTransaction = {
      ...txn,
      matchStatus,
    };
    touchedTxns.push(nextTxn);
    return nextTxn;
  });

  const updatedRec: ReconciliationRecord = {
    ...target,
    invoiceAmount: invoiceTotal,
    paymentAmount: approvedPaymentAmount,
    variance,
    paymentRecordIds: Array.from(finalLinkedPaymentIds),
    reviewStatus: 'approved',
    matchStatus,
  };

  return {
    ok: true,
    updatedRec,
    touchedInvoices,
    nextInvoices,
    touchedTxns,
    nextTransactions,
    touchedPaymentRecords,
    createdPaymentRecordIds,
    nextPaymentRecords,
    remainingBalance,
  };
}
