import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CircleDashed,
  Eye,
  History,
  Loader2,
  Play,
  Unlink,
  X,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrency, formatDate } from '../lib/formatters';
import type { MatchStatus } from '../types/finance';

type FilterTab = 'all' | 'review' | 'Matched' | 'Partially Matched' | 'Mismatch' | 'Unmatched';

const MATCH_TYPE_LABELS: Record<string, string> = {
  one_to_one: '1:1 Match',
  one_to_many: '1:N Split',
  many_to_one: 'N:1 Combined',
  partial: 'Partial Pay',
  duplicate: 'Duplicate',
  unmatched: 'Unmatched',
};

function StatusIndicator({ status }: { status: MatchStatus }) {
  if (status === 'Matched') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
        <CheckCircle2 className="w-3.5 h-3.5" /> Matched
      </span>
    );
  }
  if (status === 'Partially Matched') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
        <AlertTriangle className="w-3.5 h-3.5" /> Partially Matched
      </span>
    );
  }
  if (status === 'Mismatch') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
        <XCircle className="w-3.5 h-3.5" /> Mismatch
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
      <CircleDashed className="w-3.5 h-3.5" /> Unmatched
    </span>
  );
}

export function ReconciliationView() {
  const {
    invoices,
    transactions,
    paymentRecords,
    reconciliations,
    reconciliationRuns,
    profile,
    runAutoReconciliation,
    approveMatch,
    rejectMatch,
    markMatchUnmatched,
  } = useApp();

  const currency = profile.currency || 'INR';
  const [filter, setFilter] = useState<FilterTab>('all');
  const [running, setRunning] = useState(false);
  const [reviewRecordId, setReviewRecordId] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<'approve' | 'reject' | 'unmatched' | null>(null);
  const [reviewError, setReviewError] = useState('');

  const reviewRecord = useMemo(
    () => (reviewRecordId ? reconciliations.find((r) => r.id === reviewRecordId) || null : null),
    [reviewRecordId, reconciliations]
  );

  const openReview = (id: string) => {
    setReviewError('');
    setReviewRecordId(id);
  };

  const closeReview = () => {
    setReviewError('');
    setReviewRecordId(null);
  };

  const handleReviewAction = async (recId: string, action: 'approve' | 'reject' | 'unmatched', closeOnSuccess = false) => {
    if (actionBusy) return;
    setReviewError('');
    setActionBusy(action);
    try {
      const res =
        action === 'approve'
          ? await approveMatch(recId)
          : action === 'reject'
            ? await rejectMatch(recId)
            : await markMatchUnmatched(recId);
      if (res.ok) {
        if (closeOnSuccess) closeReview();
      } else if (closeOnSuccess) {
        setReviewError(res.error || 'Action could not be completed.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected error while updating match.';
      if (closeOnSuccess) setReviewError(msg);
    } finally {
      setActionBusy(null);
    }
  };

  const summary = useMemo(() => {
    const processed = invoices.length;
    const matched = reconciliations.filter((r) => r.matchStatus === 'Matched').length;
    const partial = reconciliations.filter((r) => r.matchStatus === 'Partially Matched').length;
    const unmatched = reconciliations.filter((r) => r.matchStatus === 'Unmatched').length;
    const mismatches = reconciliations.filter((r) => r.matchStatus === 'Mismatch' && r.matchType !== 'duplicate').length;
    const duplicates = reconciliations.filter((r) => r.matchType === 'duplicate').length;
    const pendingReview = reconciliations.filter((r) => r.reviewStatus === 'pending_review').length;
    const accuracy = processed > 0 ? Math.round(((matched + partial) / processed) * 100) : 0;
    return { processed, matched, partial, unmatched, mismatches, duplicates, pendingReview, accuracy: Math.min(100, accuracy) };
  }, [invoices, reconciliations]);

  const filtered = useMemo(() => {
    return reconciliations
      .filter((r) => {
        if (filter === 'all') return true;
        if (filter === 'review') return r.reviewStatus === 'pending_review';
        return r.matchStatus === filter;
      })
      .sort((a, b) => {
        // Put pending review items first
        if (a.reviewStatus === 'pending_review' && b.reviewStatus !== 'pending_review') return -1;
        if (b.reviewStatus === 'pending_review' && a.reviewStatus !== 'pending_review') return 1;
        return b.confidence - a.confidence;
      });
  }, [reconciliations, filter]);

  const handleRun = async () => {
    setRunning(true);
    try {
      await runAutoReconciliation();
    } finally {
      setRunning(false);
    }
  };

  const linkedInvoices = useMemo(
    () => (reviewRecord ? invoices.filter((i) => reviewRecord.invoiceIds.includes(i.id)) : []),
    [reviewRecord, invoices]
  );

  const linkedTxns = useMemo(
    () => (reviewRecord ? transactions.filter((t) => reviewRecord.transactionIds.includes(t.id)) : []),
    [reviewRecord, transactions]
  );

  const linkedPayments = useMemo(() => {
    if (!reviewRecord) return [];
    const ids = reviewRecord.paymentRecordIds || [];
    return paymentRecords.filter(
      (p) =>
        ids.includes(p.id) ||
        (reviewRecord.invoiceIds.includes(p.invoiceId) &&
          (reviewRecord.transactionIds.includes(p.bankTransactionId) || !p.bankTransactionId))
    );
  }, [reviewRecord, paymentRecords]);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* KPI Summary Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3.5">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Records Checked</div>
          <div className="font-mono text-2xl font-semibold text-slate-900 mt-1.5 tabular-nums">{summary.processed}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Successfully Matched</div>
          <div className="font-mono text-2xl font-semibold text-emerald-700 mt-1.5 tabular-nums">{summary.matched}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Partially Matched</div>
          <div className="font-mono text-2xl font-semibold text-amber-700 mt-1.5 tabular-nums">{summary.partial}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Unmatched Records</div>
          <div className="font-mono text-2xl font-semibold text-slate-700 mt-1.5 tabular-nums">{summary.unmatched}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Amount Mismatches</div>
          <div className="font-mono text-2xl font-semibold text-amber-700 mt-1.5 tabular-nums">{summary.mismatches}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Duplicate Transactions</div>
          <div className="font-mono text-2xl font-semibold text-red-700 mt-1.5 tabular-nums">{summary.duplicates}</div>
        </div>
      </div>

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
          {(
            [
              { id: 'all', label: `All (${reconciliations.length})` },
              { id: 'review', label: `Needs Review (${summary.pendingReview})` },
              { id: 'Matched', label: 'Matched' },
              { id: 'Partially Matched', label: 'Partial' },
              { id: 'Mismatch', label: 'Mismatch' },
              { id: 'Unmatched', label: 'Unmatched' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                filter === t.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleRun}
          disabled={running}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-60 whitespace-nowrap cursor-pointer"
        >
          <Play className="w-3.5 h-3.5" />
          {running ? 'Running Engine...' : 'Run Reconciliation'}
        </button>
      </div>

      {/* Confidence Legend */}
      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 bg-white border border-slate-200 rounded-xl px-4 py-2.5">
        <span className="font-medium text-slate-900">Confidence Tiers:</span>
        <span>100% Exact Match (auto-approved)</span>
        <span aria-hidden="true">·</span>
        <span>85–99% High Confidence</span>
        <span aria-hidden="true">·</span>
        <span>60–84% Possible Match (manual review required)</span>
        <span aria-hidden="true">·</span>
        <span>&lt;60% Unmatched</span>
      </div>

      {/* Detailed Reconciliation Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                <th className="text-left font-medium px-5 py-3">Invoice Number</th>
                <th className="text-right font-medium px-3 py-3">Invoice Amount</th>
                <th className="text-right font-medium px-3 py-3">Payment Amount</th>
                <th className="text-right font-medium px-3 py-3">Difference</th>
                <th className="text-left font-medium px-3 py-3">Match Status</th>
                <th className="text-left font-medium px-3 py-3">Confidence</th>
                <th className="text-right font-medium px-5 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-sm text-slate-500">
                    {reconciliations.length === 0
                      ? 'Click "Run Reconciliation" to match invoices against your bank transactions.'
                      : 'No reconciliation records in this category.'}
                  </td>
                </tr>
              ) : (
                filtered.map((rec) => {
                  const barColor =
                    rec.confidence >= 85
                      ? 'bg-emerald-600'
                      : rec.confidence >= 60
                        ? 'bg-amber-500'
                        : 'bg-slate-400';

                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-5 py-3.5 max-w-[220px]">
                        <div className="font-mono text-xs font-semibold text-slate-900">{rec.invoiceNumber}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {rec.vendorName} · {MATCH_TYPE_LABELS[rec.matchType] || rec.matchType}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                        {rec.invoiceAmount > 0 ? formatCurrency(rec.invoiceAmount, currency) : '—'}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {rec.paymentAmount > 0 ? formatCurrency(rec.paymentAmount, currency) : '—'}
                      </td>
                      <td className={`px-3 py-3.5 text-right font-mono text-xs font-medium tabular-nums whitespace-nowrap ${
                        Math.abs(rec.variance) <= 1 ? 'text-slate-400' : rec.variance < 0 ? 'text-amber-700' : 'text-red-700'
                      }`}>
                        {rec.invoiceAmount > 0 && rec.paymentAmount > 0
                          ? `${rec.variance > 0 ? '+' : ''}${formatCurrency(rec.variance, currency)}`
                          : '—'}
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <StatusIndicator status={rec.matchStatus} />
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <div className="w-14 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                            <div className={`h-full ${barColor}`} style={{ width: `${rec.confidence}%` }} />
                          </div>
                          <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums w-9">
                            {rec.confidence}%
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openReview(rec.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap cursor-pointer"
                          >
                            <Eye className="w-3 h-3" /> Review
                          </button>
                          {rec.invoiceIds.length > 0 && rec.transactionIds.length > 0 && rec.reviewStatus !== 'approved' && rec.reviewStatus !== 'auto_approved' && (
                            <button
                              type="button"
                              disabled={actionBusy !== null}
                              onClick={() => handleReviewAction(rec.id, 'approve', false)}
                              title="Approve match"
                              className="p-1.5 text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 rounded-md cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {rec.matchType !== 'unmatched' && rec.reviewStatus !== 'rejected' && (
                            <button
                              type="button"
                              disabled={actionBusy !== null}
                              onClick={() => handleReviewAction(rec.id, 'reject', false)}
                              title="Reject match"
                              className="p-1.5 text-red-700 hover:bg-red-50 disabled:opacity-50 rounded-md cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {rec.matchType !== 'unmatched' && (
                            <button
                              type="button"
                              disabled={actionBusy !== null}
                              onClick={() => handleReviewAction(rec.id, 'unmatched', false)}
                              title="Mark as unmatched"
                              className="p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-50 rounded-md cursor-pointer"
                            >
                              <Unlink className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Reconciliation Run History */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-slate-600" />
            <h3 className="font-display text-sm font-semibold text-slate-900">Reconciliation History</h3>
          </div>
          <span className="text-xs text-slate-500 font-mono tabular-nums">{reconciliationRuns.length} run(s)</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/60 text-slate-500">
                <th className="text-left font-medium px-5 py-2.5">Run Date</th>
                <th className="text-right font-medium px-3 py-2.5">Checked</th>
                <th className="text-right font-medium px-3 py-2.5">Matched</th>
                <th className="text-right font-medium px-3 py-2.5">Partial</th>
                <th className="text-right font-medium px-3 py-2.5">Unmatched</th>
                <th className="text-right font-medium px-3 py-2.5">Duplicates</th>
                <th className="text-right font-medium px-3 py-2.5">Rate</th>
                <th className="text-left font-medium px-5 py-2.5">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reconciliationRuns.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-6 text-center text-slate-500">
                    No reconciliation runs recorded yet.
                  </td>
                </tr>
              ) : (
                reconciliationRuns.map((run) => (
                  <tr key={run.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                      {new Date(run.runDate).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900">{run.totalChecked}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700 font-semibold">{run.matchedCount}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-amber-700">{run.partialCount}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600">{run.unmatchedCount}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-red-700">{run.duplicateCount}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-indigo-700">{run.accuracyPercent}%</td>
                    <td className="px-5 py-2.5 text-slate-600 max-w-[280px] truncate">{run.summaryNote}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Match Review Side Drawer */}
      {reviewRecord && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex justify-end">
          <div className="bg-white w-full max-w-lg h-full shadow-2xl flex flex-col animate-slide-up">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">Review Match Details</h3>
                <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5">
                  <span className="font-mono font-semibold text-slate-900">{reviewRecord.confidence}% confidence</span>
                  <span aria-hidden="true">·</span>
                  <span>{reviewRecord.matchCategory}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={closeReview}
                aria-label="Close review drawer"
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                <StatusIndicator status={reviewRecord.matchStatus} />
                <span className="text-xs text-slate-500">
                  Review State: <strong className="text-slate-800">{reviewRecord.reviewStatus.replace('_', ' ')}</strong>
                </span>
              </div>

              {/* Matching Reasons */}
              <div>
                <h4 className="text-xs font-semibold text-slate-900 mb-2">Matching Reasoning</h4>
                <ul className="space-y-2">
                  {reviewRecord.reasons.map((reason, idx) => (
                    <li key={idx} className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 leading-relaxed">
                      {reason}
                    </li>
                  ))}
                </ul>
              </div>

              {/* Linked Invoices */}
              <div>
                <h4 className="text-xs font-semibold text-slate-900 mb-2">Linked Invoices ({linkedInvoices.length})</h4>
                {linkedInvoices.length === 0 ? (
                  <p className="text-xs text-slate-500">No linked invoice (e.g., duplicate bank debit alert).</p>
                ) : (
                  <div className="space-y-2">
                    {linkedInvoices.map((inv) => {
                      const remaining = Math.max(0, Number((inv.totalAmount - (inv.paidAmount || 0)).toFixed(2)));
                      return (
                      <div key={inv.id} className="flex items-center justify-between border border-slate-200 rounded-lg px-3.5 py-2.5 text-xs">
                        <div>
                          <div className="font-mono font-semibold text-slate-900">{inv.invoiceNumber}</div>
                          <div className="text-slate-500">{inv.vendorName} · {formatDate(inv.invoiceDate)}</div>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <div className="font-semibold text-slate-900">{formatCurrency(inv.totalAmount, currency)}</div>
                          {remaining > 0 && remaining < inv.totalAmount && (
                            <div className="text-[11px] text-amber-700">Remaining: {formatCurrency(remaining, currency)}</div>
                          )}
                        </div>
                      </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Linked Payment Records */}
              <div>
                <h4 className="text-xs font-semibold text-slate-900 mb-2">Linked Payment Records ({linkedPayments.length})</h4>
                {linkedPayments.length === 0 ? (
                  <p className="text-xs text-slate-500">No verified or pending payment record linked yet.</p>
                ) : (
                  <div className="space-y-2">
                    {linkedPayments.map((pr) => (
                      <div key={pr.id} className="flex items-center justify-between border border-slate-200 rounded-lg px-3.5 py-2.5 text-xs gap-3">
                        <div className="min-w-0">
                          <div className="font-mono font-semibold text-slate-900">
                            {pr.paymentNumber} · {pr.direction}
                          </div>
                          <div className="text-slate-500">
                            {pr.bankTxnRef ? `Bank: ${pr.bankTxnRef}` : 'No bank transaction linked'} ·{' '}
                            <span
                              className={
                                pr.verificationStatus === 'Verified'
                                  ? 'text-emerald-700 font-semibold'
                                  : pr.verificationStatus === 'Rejected'
                                    ? 'text-red-700 font-semibold'
                                    : 'text-amber-700 font-semibold'
                              }
                            >
                              {pr.verificationStatus}
                            </span>
                          </div>
                        </div>
                        <div className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                          {formatCurrency(pr.amount, currency)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Linked Bank Transactions */}
              <div>
                <h4 className="text-xs font-semibold text-slate-900 mb-2">Linked Bank Transactions ({linkedTxns.length})</h4>
                {linkedTxns.length === 0 ? (
                  <p className="text-xs text-slate-500">No matching bank transaction linked yet.</p>
                ) : (
                  <div className="space-y-2">
                    {linkedTxns.map((txn) => (
                      <div key={txn.id} className="flex items-center justify-between border border-slate-200 rounded-lg px-3.5 py-2.5 text-xs gap-3">
                        <div className="min-w-0">
                          <div className="font-mono font-semibold text-slate-900">{txn.transactionId}</div>
                          <div className="text-slate-600 truncate">{txn.description}</div>
                          <div className="text-slate-500">{formatDate(txn.transactionDate)}</div>
                        </div>
                        <div className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                          {formatCurrency(txn.debitAmount > 0 ? txn.debitAmount : txn.creditAmount, currency)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {reviewError && (
              <div className="mx-4 mt-3 flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{reviewError}</span>
              </div>
            )}

            <div className="p-4 border-t border-slate-200 flex flex-wrap items-center gap-2">
              {reviewRecord.invoiceIds.length > 0 && reviewRecord.transactionIds.length > 0 && (
                <button
                  type="button"
                  disabled={
                    actionBusy !== null ||
                    reviewRecord.reviewStatus === 'approved' ||
                    reviewRecord.reviewStatus === 'auto_approved'
                  }
                  onClick={() => handleReviewAction(reviewRecord.id, 'approve', true)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                >
                  {actionBusy === 'approve' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  {reviewRecord.reviewStatus === 'approved' || reviewRecord.reviewStatus === 'auto_approved'
                    ? 'Approved'
                    : actionBusy === 'approve'
                      ? 'Approving...'
                      : 'Approve Match'}
                </button>
              )}
              <button
                type="button"
                disabled={actionBusy !== null}
                onClick={() => handleReviewAction(reviewRecord.id, 'reject', true)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-60 cursor-pointer"
              >
                {actionBusy === 'reject' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <XCircle className="w-3.5 h-3.5" />
                )}
                Reject Match
              </button>
              <button
                type="button"
                disabled={actionBusy !== null}
                onClick={() => handleReviewAction(reviewRecord.id, 'unmatched', true)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
              >
                {actionBusy === 'unmatched' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Unlink className="w-3.5 h-3.5" />
                )}
                Mark Unmatched
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
