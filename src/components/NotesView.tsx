import React, { useMemo, useState } from 'react';
import { Ban, FilePlus2, MinusCircle, PlusCircle, Upload, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrency, formatDate, todayIso } from '../lib/formatters';
import type { CreditDebitNote } from '../types/finance';

export function NotesView() {
  const {
    profile,
    invoices,
    creditDebitNotes,
    addCreditDebitNote,
    voidCreditDebitNote,
    showToast,
  } = useApp();
  const currency = profile.currency || 'INR';

  const [filter, setFilter] = useState<'All' | 'Credit Note' | 'Debit Note'>('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [voidTarget, setVoidTarget] = useState<CreditDebitNote | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const [form, setForm] = useState({
    noteNumber: `CN-${new Date().getFullYear()}-${String(creditDebitNotes.length + 1).padStart(3, '0')}`,
    noteType: 'Credit Note' as 'Credit Note' | 'Debit Note',
    noteDate: todayIso(),
    invoiceId: '',
    amount: 0,
    taxAmount: 0,
    reason: '',
    status: 'Applied' as 'Applied' | 'Draft',
    fileName: '',
    notes: '',
  });

  const totals = useMemo(() => {
    let credits = 0;
    let debits = 0;
    for (const n of creditDebitNotes) {
      if (n.status !== 'Applied') continue;
      if (n.noteType === 'Credit Note') credits += n.totalAmount;
      else debits += n.totalAmount;
    }
    return { credits, debits, net: debits - credits };
  }, [creditDebitNotes]);

  const filtered = useMemo(
    () => creditDebitNotes.filter((n) => filter === 'All' || n.noteType === filter),
    [creditDebitNotes, filter]
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const inv = invoices.find((i) => i.id === form.invoiceId);
    if (!inv) {
      showToast('Select the original invoice to link this note.', 'warning');
      return;
    }
    if (!form.noteNumber.trim() || form.amount < 0) {
      showToast('Provide a valid note number and amount.', 'warning');
      return;
    }
    const totalAmount = Number((form.amount + form.taxAmount).toFixed(2));
    await addCreditDebitNote({
      noteNumber: form.noteNumber.trim(),
      noteType: form.noteType,
      noteDate: form.noteDate,
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      vendorName: inv.vendorName,
      amount: form.amount,
      taxAmount: form.taxAmount,
      totalAmount,
      reason: form.reason.trim(),
      status: form.status,
      fileName: form.fileName.trim(),
      notes: form.notes.trim(),
      source: 'manual',
    });
    setModalOpen(false);
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
            <MinusCircle className="w-3.5 h-3.5 text-emerald-600" /> Applied Credit Notes
          </div>
          <div className="font-mono text-2xl font-bold text-emerald-700 tabular-nums mt-1">
            {formatCurrency(totals.credits, currency)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Reduces outstanding payable</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
            <PlusCircle className="w-3.5 h-3.5 text-indigo-600" /> Applied Debit Notes
          </div>
          <div className="font-mono text-2xl font-bold text-indigo-700 tabular-nums mt-1">
            {formatCurrency(totals.debits, currency)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Increases outstanding payable</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Net Adjustment Impact</div>
          <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {totals.net >= 0 ? '+' : ''}
            {formatCurrency(totals.net, currency)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">{creditDebitNotes.length} total notes logged</div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-medium">
          {(['All', 'Credit Note', 'Debit Note'] as const).map((t) => (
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
        <button
          type="button"
          onClick={() => {
            setForm({
              noteNumber: `CN-${new Date().getFullYear()}-${String(creditDebitNotes.length + 1).padStart(3, '0')}`,
              noteType: 'Credit Note',
              noteDate: todayIso(),
              invoiceId: invoices[0]?.id || '',
              amount: 0,
              taxAmount: 0,
              reason: '',
              status: 'Applied',
              fileName: '',
              notes: '',
            });
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 cursor-pointer"
        >
          <FilePlus2 className="w-4 h-4" /> New Credit / Debit Note
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-3 px-4">Note #</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Linked Invoice</th>
                <th className="py-3 px-4">Vendor</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4 text-right">Amount (Incl. Tax)</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    No credit or debit notes recorded yet.
                  </td>
                </tr>
              ) : (
                filtered.map((n) => (
                  <tr key={n.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-mono font-semibold text-slate-900">{n.noteNumber}</div>
                      {n.fileName && <div className="text-[11px] text-slate-400">{n.fileName}</div>}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800">{n.noteType}</td>
                    <td className="py-3 px-4 font-mono text-indigo-700">{n.invoiceNumber}</td>
                    <td className="py-3 px-4 text-slate-800">
                      <div>{n.vendorName}</div>
                      <div className="text-[11px] text-slate-500 truncate max-w-[200px]">{n.reason}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-600">{formatDate(n.noteDate)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {n.noteType === 'Credit Note' ? '-' : '+'}
                      {formatCurrency(n.totalAmount, currency)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-semibold ${
                          n.status === 'Applied' ? 'text-emerald-700' : n.status === 'Voided' ? 'text-red-700' : 'text-amber-700'
                        }`}
                      >
                        {n.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {n.status !== 'Voided' && (
                        <button
                          type="button"
                          onClick={() => {
                            setVoidReason('');
                            setVoidTarget(n);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 rounded cursor-pointer"
                        >
                          <Ban className="w-3 h-3" /> Void
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900">Add Credit / Debit Note</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleSubmit} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Note Type</label>
                  <select
                    value={form.noteType}
                    onChange={(e) => {
                      const nt = e.target.value as 'Credit Note' | 'Debit Note';
                      const prefix = nt === 'Credit Note' ? 'CN' : 'DN';
                      setForm({
                        ...form,
                        noteType: nt,
                        noteNumber: `${prefix}-${new Date().getFullYear()}-${String(creditDebitNotes.length + 1).padStart(3, '0')}`,
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Credit Note">Credit Note (reduces payable)</option>
                    <option value="Debit Note">Debit Note (adds payable)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Note Number *</label>
                  <input required value={form.noteNumber} onChange={(e) => setForm({ ...form, noteNumber: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div className="col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Link to Original Invoice *</label>
                  <select required value={form.invoiceId} onChange={(e) => setForm({ ...form, invoiceId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                    <option value="">Select invoice...</option>
                    {invoices.map((i) => (
                      <option key={i.id} value={i.id}>{i.invoiceNumber} — {i.vendorName} ({formatCurrency(i.totalAmount, i.currency)})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Note Date</label>
                  <input type="date" value={form.noteDate} onChange={(e) => setForm({ ...form, noteDate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Status</label>
                  <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as 'Applied' | 'Draft' })} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                    <option value="Applied">Applied (posts to Ledger)</option>
                    <option value="Draft">Draft (do not post yet)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Taxable Amount</label>
                  <input type="number" min="0" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">GST / Tax Amount</label>
                  <input type="number" min="0" step="0.01" value={form.taxAmount} onChange={(e) => setForm({ ...form, taxAmount: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div className="col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Reason *</label>
                  <input required value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="e.g., Price revision, damaged goods, SLA rebate" className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
                <div className="col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Attach Note PDF / Image (reference filename)</label>
                  <label className="flex items-center gap-2 px-3 py-2 border border-dashed border-slate-300 rounded-lg cursor-pointer hover:bg-slate-50">
                    <Upload className="w-4 h-4 text-slate-400" />
                    <span className="text-slate-600 truncate">{form.fileName || 'Choose PDF or image file...'}</span>
                    <input
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) setForm({ ...form, fileName: f.name });
                      }}
                    />
                  </label>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 border border-slate-300 rounded-lg cursor-pointer">Cancel</button>
                <button type="submit" className="px-4 py-2 bg-indigo-600 text-white font-semibold rounded-lg hover:bg-indigo-700 cursor-pointer">
                  Save Note ({formatCurrency(form.amount + form.taxAmount, currency)})
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {voidTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl p-5 space-y-4 text-xs">
            <h3 className="font-display text-base font-semibold text-slate-900">Void {voidTarget.noteNumber}</h3>
            <p className="text-slate-600">
              Voiding reverses the outstanding adjustment on {voidTarget.invoiceNumber}. Requires Finance Manager or Administrator permission.
            </p>
            <textarea
              rows={3}
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Reason for voiding this note..."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setVoidTarget(null)} className="px-4 py-2 border border-slate-300 rounded-lg cursor-pointer">Cancel</button>
              <button
                type="button"
                onClick={async () => {
                  const ok = await voidCreditDebitNote(voidTarget.id, voidReason || 'Voided by reviewer');
                  if (ok) setVoidTarget(null);
                }}
                className="px-4 py-2 bg-red-600 text-white font-semibold rounded-lg hover:bg-red-700 cursor-pointer"
              >
                Void Note
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
