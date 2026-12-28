import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrency, formatDate } from '../lib/formatters';
import type { ApprovalStatus, Invoice, UserRole } from '../types/finance';

const ROLES: UserRole[] = ['Finance Executive', 'Finance Manager', 'Administrator'];

export function ApprovalsView() {
  const {
    profile,
    activeRole,
    setActiveRole,
    invoices,
    auditLogs,
    decideInvoiceApproval,
  } = useApp();
  const currency = profile.currency || 'INR';

  const [filter, setFilter] = useState<'All' | ApprovalStatus>('Pending Approval');
  const [modal, setModal] = useState<{ invoice: Invoice; decision: 'Approved' | 'Rejected' } | null>(null);
  const [reason, setReason] = useState('');

  const counts = useMemo(() => {
    const pending = invoices.filter((i) => (i.approvalStatus || 'Pending Approval') === 'Pending Approval').length;
    const approved = invoices.filter((i) => i.approvalStatus === 'Approved').length;
    const rejected = invoices.filter((i) => i.approvalStatus === 'Rejected').length;
    return { pending, approved, rejected };
  }, [invoices]);

  const filtered = useMemo(() => {
    return invoices.filter((i) => {
      const s = i.approvalStatus || 'Pending Approval';
      if (filter === 'All') return true;
      return s === filter;
    });
  }, [invoices, filter]);

  const approvalHistory = useMemo(
    () =>
      auditLogs.filter(
        (l) =>
          l.action.includes('APPROVED') ||
          l.action.includes('REJECTED') ||
          l.action === 'ROLE_SWITCHED'
      ),
    [auditLogs]
  );

  return (
    <div className="space-y-5">
      {/* Role Selector Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-900">Role-Based Approval Permissions</div>
            <p className="text-xs text-slate-500 mt-0.5">
              Active role: <strong className="text-slate-900">{activeRole}</strong>. Finance Executives can prepare and review records, while Approve/Reject actions require Finance Manager or Administrator (enforced by server check).
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <label htmlFor="role-select" className="text-xs font-medium text-slate-600 whitespace-nowrap">
            Switch Role:
          </label>
          <select
            id="role-select"
            value={activeRole}
            onChange={(e) => setActiveRole(e.target.value as UserRole)}
            className="px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-amber-600" /> Pending Approval
          </div>
          <div className="font-mono text-2xl font-bold text-amber-700 tabular-nums mt-1">{counts.pending}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Approved
          </div>
          <div className="font-mono text-2xl font-bold text-emerald-700 tabular-nums mt-1">{counts.approved}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
            <XCircle className="w-3.5 h-3.5 text-red-600" /> Rejected
          </div>
          <div className="font-mono text-2xl font-bold text-red-600 tabular-nums mt-1">{counts.rejected}</div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
        {(['Pending Approval', 'Approved', 'Rejected', 'All'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setFilter(t)}
            className={`px-3.5 py-2 rounded-lg cursor-pointer ${
              filter === t ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Queue Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-3 px-4">Invoice</th>
                <th className="py-3 px-4">Vendor</th>
                <th className="py-3 px-4">Due Date</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4">Workflow Status</th>
                <th className="py-3 px-4">Decision Notes</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No invoices in "{filter}".
                  </td>
                </tr>
              ) : (
                filtered.map((inv) => {
                  const st = inv.approvalStatus || 'Pending Approval';
                  return (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-mono font-semibold text-slate-900">{inv.invoiceNumber}</div>
                        <div className="text-[11px] text-slate-500">{inv.poNumber ? `PO: ${inv.poNumber}` : 'No PO linked'}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-800">{inv.vendorName}</td>
                      <td className="py-3 px-4 text-slate-600">{formatDate(inv.dueDate)}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatCurrency(inv.totalAmount, inv.currency || currency)}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`font-semibold ${
                            st === 'Approved' ? 'text-emerald-700' : st === 'Rejected' ? 'text-red-700' : 'text-amber-700'
                          }`}
                        >
                          {st}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[11px] text-slate-600 max-w-xs">
                        {inv.rejectionReason ? (
                          <span className="text-red-700">{inv.rejectionReason}</span>
                        ) : inv.approvedBy ? (
                          <span>By {inv.approvedBy} ({inv.approvedAt ? formatDate(inv.approvedAt) : ''})</span>
                        ) : (
                          'Awaiting decision'
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setReason('');
                              setModal({ invoice: inv, decision: 'Approved' });
                            }}
                            className="px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md cursor-pointer"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReason('');
                              setModal({ invoice: inv, decision: 'Rejected' });
                            }}
                            className="px-2.5 py-1.5 text-[11px] font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-md cursor-pointer"
                          >
                            Reject
                          </button>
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

      {/* Approval History & Activity */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-indigo-600" />
          <h2 className="font-display text-sm font-semibold text-slate-900">Approval History & Role Activity</h2>
        </div>
        <div className="divide-y divide-slate-100 text-xs">
          {approvalHistory.length === 0 ? (
            <div className="p-6 text-center text-slate-500">No approval decisions recorded yet.</div>
          ) : (
            approvalHistory.slice(0, 15).map((entry) => (
              <div key={entry.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-slate-900">{entry.summary}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {entry.actorName} ({entry.actorRole}) · {entry.previousValue} → {entry.newValue}
                  </div>
                </div>
                <div className="font-mono text-[11px] text-slate-400 shrink-0">
                  {new Date(entry.timestampIso).toLocaleString('en-IN')}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Decision Modal */}
      {modal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl p-5 space-y-4 text-xs">
            <h3 className="font-display text-base font-semibold text-slate-900">
              {modal.decision === 'Approved' ? 'Approve Invoice' : 'Reject Invoice'} — {modal.invoice.invoiceNumber}
            </h3>
            <p className="text-slate-600">
              {modal.invoice.vendorName} · {formatCurrency(modal.invoice.totalAmount, modal.invoice.currency || currency)} · Acting as <strong>{activeRole}</strong>.
            </p>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                {modal.decision === 'Rejected' ? 'Rejection Reason (required, min 4 chars) *' : 'Approval Note (optional)'}
              </label>
              <textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={modal.decision === 'Rejected' ? 'Explain why this invoice is rejected...' : 'Optional sign-off comment'}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModal(null)} className="px-4 py-2 border border-slate-300 rounded-lg cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ok = await decideInvoiceApproval(modal.invoice.id, modal.decision, reason);
                  if (ok) setModal(null);
                }}
                className={`px-4 py-2 text-white font-semibold rounded-lg cursor-pointer ${
                  modal.decision === 'Approved' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                Confirm {modal.decision}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
