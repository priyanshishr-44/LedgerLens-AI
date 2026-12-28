import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrency, formatDate } from '../lib/formatters';
import type { AnomalyAlert, AnomalyReviewStatus, AnomalyType } from '../types/finance';

const TYPE_LABELS: Record<AnomalyType, string> = {
  duplicate_invoice_number: 'Duplicate Invoice #',
  repeated_upload: 'Repeated Upload',
  duplicate_payment: 'Duplicate Payment',
  unusual_amount_difference: 'Unusual Variance',
  po_variance: 'PO / 3-Way Variance',
};

export function AnomaliesView() {
  const { profile, anomalies, reviewAnomaly } = useApp();
  const currency = profile.currency || 'INR';

  const [typeFilter, setTypeFilter] = useState<'All' | AnomalyType>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | AnomalyReviewStatus>('All');
  const [selected, setSelected] = useState<AnomalyAlert | null>(null);
  const [reviewStatus, setReviewStatus] = useState<AnomalyReviewStatus>('Reviewed');
  const [reviewNote, setReviewNote] = useState('');

  const counts = useMemo(() => {
    const open = anomalies.filter((a) => a.reviewStatus === 'Open').length;
    const high = anomalies.filter((a) => a.severity === 'High' && a.reviewStatus === 'Open').length;
    const duplicates = anomalies.filter(
      (a) => a.type === 'duplicate_invoice_number' || a.type === 'duplicate_payment' || a.type === 'repeated_upload'
    ).length;
    return { open, high, duplicates };
  }, [anomalies]);

  const filtered = useMemo(
    () =>
      anomalies.filter((a) => {
        if (typeFilter !== 'All' && a.type !== typeFilter) return false;
        if (statusFilter !== 'All' && a.reviewStatus !== statusFilter) return false;
        return true;
      }),
    [anomalies, typeFilter, statusFilter]
  );

  return (
    <div className="space-y-5">
      {/* Neutral compliance framing banner */}
      <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl px-4 py-3 flex items-start gap-2.5 text-xs text-indigo-950">
        <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold">Human Review Policy:</span> These rule-based checks flag potential duplicate entries, repeated uploads, and unusual variances for human review only. LedgerLens never automatically labels any transaction or vendor record as improper or unauthorized.
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Open Items for Review</div>
          <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">{counts.open}</div>
          <div className="text-[11px] text-slate-500 mt-1">{counts.high} high priority open</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Duplicate & Upload Flags</div>
          <div className="font-mono text-2xl font-bold text-amber-700 tabular-nums mt-1">{counts.duplicates}</div>
          <div className="text-[11px] text-slate-500 mt-1">Invoice numbers, files & bank entries</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Total Flags Tracked</div>
          <div className="font-mono text-2xl font-bold text-indigo-700 tabular-nums mt-1">{anomalies.length}</div>
          <div className="text-[11px] text-slate-500 mt-1">
            {anomalies.filter((a) => a.reviewStatus === 'Reviewed' || a.reviewStatus === 'Dismissed').length} resolved by reviewers
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as 'All' | AnomalyType)}
          className="px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-600"
        >
          <option value="All">All Detection Types</option>
          {(Object.keys(TYPE_LABELS) as AnomalyType[]).map((t) => (
            <option key={t} value={t}>{TYPE_LABELS[t]}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'All' | AnomalyReviewStatus)}
          className="px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-600"
        >
          <option value="All">All Review Statuses</option>
          <option value="Open">Open</option>
          <option value="Escalated">Escalated</option>
          <option value="Reviewed">Reviewed</option>
          <option value="Dismissed">Dismissed</option>
        </select>
      </div>

      {/* Alert List */}
      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
            <CheckCircle2 className="w-6 h-6 text-emerald-600" />
            <span>No flagged items match the current filter.</span>
          </div>
        ) : (
          filtered.map((a) => (
            <div
              key={a.id}
              className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-start justify-between gap-4"
            >
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    a.severity === 'High' ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-600'
                  }`}
                >
                  {a.severity === 'High' ? <ShieldAlert className="w-4.5 h-4.5" /> : <AlertTriangle className="w-4.5 h-4.5" />}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-sm font-semibold text-slate-900">{a.title}</span>
                    <span className="text-[11px] font-medium text-slate-500">{TYPE_LABELS[a.type]}</span>
                    <span
                      className={`text-[11px] font-semibold ${
                        a.reviewStatus === 'Open'
                          ? 'text-red-700'
                          : a.reviewStatus === 'Escalated'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      {a.reviewStatus}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{a.description}</p>
                  <div className="text-[11px] text-slate-400 mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                    <span>Ref: <strong className="font-mono text-slate-600">{a.entityRef}</strong></span>
                    <span>Detected: {formatDate(a.detectedDate)}</span>
                    {a.amount > 0 && (
                      <span>Exposure: <strong className="font-mono text-slate-700">{formatCurrency(a.amount, currency)}</strong></span>
                    )}
                    {a.reviewedBy && <span>Last reviewed by {a.reviewedBy}: {a.reviewNote || a.reviewStatus}</span>}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setSelected(a);
                  setReviewStatus(a.reviewStatus === 'Open' ? 'Reviewed' : a.reviewStatus);
                  setReviewNote(a.reviewNote || '');
                }}
                className="px-3.5 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg shrink-0 cursor-pointer"
              >
                Record Review
              </button>
            </div>
          ))
        )}
      </div>

      {/* Review Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl p-5 space-y-4 text-xs">
            <h3 className="font-display text-base font-semibold text-slate-900">Human Review Decision</h3>
            <p className="text-slate-600">{selected.title}</p>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Review Status</label>
              <select
                value={reviewStatus}
                onChange={(e) => setReviewStatus(e.target.value as AnomalyReviewStatus)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="Reviewed">Reviewed (Verified)</option>
                <option value="Escalated">Escalated for Follow-up</option>
                <option value="Dismissed">Dismissed (False Positive / Expected)</option>
                <option value="Open">Re-open</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Reviewer Note</label>
              <textarea
                rows={3}
                value={reviewNote}
                onChange={(e) => setReviewNote(e.target.value)}
                placeholder="Explain verification outcome or bank confirmation reference..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSelected(null)} className="px-4 py-2 border border-slate-300 rounded-lg cursor-pointer">Cancel</button>
              <button
                type="button"
                onClick={async () => {
                  await reviewAnomaly(selected.id, reviewStatus, reviewNote);
                  setSelected(null);
                }}
                className="px-4 py-2 bg-indigo-600 text-white font-semibold rounded-lg hover:bg-indigo-700 cursor-pointer"
              >
                Save Review
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
