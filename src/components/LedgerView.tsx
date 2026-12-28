import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Download,
  Eye,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ConfirmDialog } from './ConfirmDialog';
import { computeRunningBalances, type LedgerEntryWithBalance } from '../lib/ledgerEngine';
import { exportLedgerReport, type ExportFormat } from '../lib/exportReports';
import { formatCurrency, formatDate, todayIso } from '../lib/formatters';
import { isMisclassifiedBankTxn } from '../lib/bankGuards';

type LedgerFilter = 'all' | 'invoice' | 'payment' | 'adjustment';

export function LedgerView() {
  const {
    ledgerEntries,
    invoices,
    transactions,
    paymentRecords,
    profile,
    addLedgerEntry,
    addPaymentRecord,
    deleteLedgerEntry,
    showToast,
  } = useApp();
  const currency = profile.currency || 'INR';

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<LedgerFilter>('all');
  const [selectedEntry, setSelectedEntry] = useState<LedgerEntryWithBalance | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LedgerEntryWithBalance | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const [form, setForm] = useState({
    date: todayIso(),
    description: '',
    invoiceNumber: '',
    counterparty: '',
    entryType: 'payment' as 'payment' | 'adjustment',
    amount: '',
    referenceNumber: '',
    bankTransactionId: '',
    notes: '',
  });

  const eligibleBankDebits = useMemo(
    () =>
      transactions.filter(
        (t) => !isMisclassifiedBankTxn(t) && !t.isDuplicate && t.debitAmount > 0 && t.creditAmount === 0
      ),
    [transactions]
  );

  const entriesWithBalance = useMemo(() => computeRunningBalances(ledgerEntries), [ledgerEntries]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entriesWithBalance.filter((e) => {
      if (typeFilter !== 'all' && e.entryType !== typeFilter) return false;
      if (!q) return true;
      return (
        e.entryCode.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        e.invoiceNumber.toLowerCase().includes(q) ||
        e.counterparty.toLowerCase().includes(q) ||
        e.referenceNumber.toLowerCase().includes(q)
      );
    });
  }, [entriesWithBalance, search, typeFilter]);

  const totals = useMemo(() => {
    const totalDebit = entriesWithBalance.reduce((s, e) => s + e.debit, 0);
    const totalCredit = entriesWithBalance.reduce((s, e) => s + e.credit, 0);
    const closingBalance = totalCredit - totalDebit;
    return { totalDebit, totalCredit, closingBalance };
  }, [entriesWithBalance]);

  const handleExport = (fmt: ExportFormat) => {
    exportLedgerReport(fmt, ledgerEntries, currency, profile.companyName || 'LedgerLens');
    showToast(`Exported Digital Ledger (${fmt.toUpperCase()}).`, 'success');
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Math.max(0, Number(form.amount) || 0);
    if (!form.description.trim() || !form.counterparty.trim() || amt <= 0) {
      showToast('Enter description, vendor/customer, and a valid positive amount.', 'warning');
      return;
    }
    const matchedInv = invoices.find((i) => i.invoiceNumber.toLowerCase() === form.invoiceNumber.trim().toLowerCase());
    const linkedTxn = form.bankTransactionId
      ? eligibleBankDebits.find((t) => t.id === form.bankTransactionId)
      : undefined;
    const dedupKey = `manual:${form.entryType}:${form.referenceNumber.trim() || linkedTxn?.transactionId || Date.now()}:${form.invoiceNumber.trim().toLowerCase()}`;

    const createdEntry = await addLedgerEntry({
      date: form.date,
      description: form.description.trim(),
      invoiceId: matchedInv?.id || '',
      invoiceNumber: form.invoiceNumber.trim(),
      counterparty: form.counterparty.trim(),
      debit: form.entryType === 'payment' ? amt : 0,
      credit: form.entryType === 'adjustment' ? amt : 0,
      referenceNumber: form.referenceNumber.trim() || linkedTxn?.transactionId || `MAN-${Date.now().toString().slice(-6)}`,
      entryType: form.entryType,
      source: 'manual',
      deduplicationKey: dedupKey,
      notes:
        form.entryType === 'payment' && !linkedTxn
          ? `${form.notes.trim() ? `${form.notes.trim()} · ` : ''}Pending bank transaction verification.`
          : form.notes.trim(),
    });

    if (createdEntry && form.entryType === 'payment') {
      await addPaymentRecord({
        paymentDate: form.date,
        invoiceId: matchedInv?.id || '',
        invoiceNumber: form.invoiceNumber.trim(),
        vendorName: form.counterparty.trim(),
        direction: 'Outflow',
        amount: amt,
        paymentMethod: 'Bank Transfer',
        referenceNumber: createdEntry.referenceNumber,
        bankTransactionId: linkedTxn?.id || '',
        bankTxnRef: linkedTxn?.transactionId || '',
        ledgerEntryId: createdEntry.id,
        verificationStatus: linkedTxn ? 'Verified' : 'Pending Verification',
        source: 'ledger_manual',
        notes: linkedTxn
          ? `Linked to actual bank debit ${linkedTxn.transactionId}.`
          : 'Awaiting corresponding bank debit transaction for verification.',
      });
    }

    setForm({
      date: todayIso(),
      description: '',
      invoiceNumber: '',
      counterparty: '',
      entryType: 'payment',
      amount: '',
      referenceNumber: '',
      bankTransactionId: '',
      notes: '',
    });
    setShowAdd(false);
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Ledger Summary Totals */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Ledger Entries</div>
          <div className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">{entriesWithBalance.length}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Credits (Invoices Booked)</div>
          <div className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
            {formatCurrency(totals.totalCredit, currency)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Debits (Payments Settled)</div>
          <div className="font-mono text-2xl font-semibold text-emerald-700 mt-1 tabular-nums">
            {formatCurrency(totals.totalDebit, currency)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Net Payable Balance</div>
          <div className="font-mono text-2xl font-semibold text-indigo-700 mt-1 tabular-nums">
            {formatCurrency(totals.closingBalance, currency)}
          </div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search entry ID, invoice, ref..."
              className="pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 w-60"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            {(['all', 'invoice', 'payment', 'adjustment'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer ${
                  typeFilter === t ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" /> Record Payment
          </button>
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Excel
          </button>
          <button
            type="button"
            onClick={() => handleExport('pdf')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> PDF
          </button>
        </div>
      </div>

      {/* Digital Ledger Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                <th className="text-left font-medium px-4 py-3">Entry ID</th>
                <th className="text-left font-medium px-3 py-3">Date</th>
                <th className="text-left font-medium px-3 py-3">Description</th>
                <th className="text-left font-medium px-3 py-3">Invoice #</th>
                <th className="text-left font-medium px-3 py-3">Vendor / Customer</th>
                <th className="text-right font-medium px-3 py-3">Debit</th>
                <th className="text-right font-medium px-3 py-3">Credit</th>
                <th className="text-right font-medium px-3 py-3">Balance</th>
                <th className="text-left font-medium px-3 py-3">Reference</th>
                <th className="text-right font-medium px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-5 py-12 text-center text-sm text-slate-500">
                    <BookOpen className="w-7 h-7 text-slate-300 mx-auto mb-2" />
                    No ledger entries yet. Confirm an invoice or run reconciliation to auto-populate records.
                  </td>
                </tr>
              ) : (
                filtered.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-indigo-700 whitespace-nowrap">
                      {entry.entryCode}
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-700 whitespace-nowrap">{formatDate(entry.date)}</td>
                    <td className="px-3 py-3 text-xs text-slate-800 max-w-[230px] truncate">{entry.description}</td>
                    <td className="px-3 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">{entry.invoiceNumber || '—'}</td>
                    <td className="px-3 py-3 text-xs text-slate-700 max-w-[160px] truncate">{entry.counterparty}</td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-medium text-emerald-700 tabular-nums whitespace-nowrap">
                      {entry.debit > 0 ? formatCurrency(entry.debit, currency) : '—'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                      {entry.credit > 0 ? formatCurrency(entry.credit, currency) : '—'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatCurrency(entry.balance, currency)}
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">{entry.referenceNumber || '—'}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedEntry(entry)}
                        title="View entry details"
                        className="p-1.5 text-slate-500 hover:text-indigo-700 hover:bg-indigo-50 rounded-md cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(entry)}
                        title="Delete entry"
                        className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Record Manual Payment / Adjustment Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden animate-slide-up">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900">Record Ledger Entry</h3>
              <button type="button" onClick={() => setShowAdd(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleRecordPayment} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Entry Type</label>
                  <select
                    value={form.entryType}
                    onChange={(e) => setForm({ ...form, entryType: e.target.value as 'payment' | 'adjustment' })}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  >
                    <option value="payment">Payment (Debit)</option>
                    <option value="adjustment">Adjustment (Credit)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date *</label>
                  <input
                    type="date"
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Vendor / Customer *</label>
                <input
                  type="text"
                  value={form.counterparty}
                  onChange={(e) => setForm({ ...form, counterparty: e.target.value })}
                  placeholder="Blue Dart Express Ltd"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description *</label>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Final balance settlement via NEFT"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  required
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Amount *</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Invoice #</label>
                  <input
                    type="text"
                    value={form.invoiceNumber}
                    onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })}
                    placeholder="INV-2026-106"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Ref / UTR #</label>
                  <input
                    type="text"
                    value={form.referenceNumber}
                    onChange={(e) => setForm({ ...form, referenceNumber: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
              </div>
              {form.entryType === 'payment' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Link Bank Debit Transaction (Optional)
                  </label>
                  <select
                    value={form.bankTransactionId}
                    onChange={(e) => setForm({ ...form, bankTransactionId: e.target.value })}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  >
                    <option value="">None — keep Pending Bank Verification</option>
                    {eligibleBankDebits.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.transactionId} · {formatDate(t.transactionDate)} · {formatCurrency(t.debitAmount, currency)} — {t.description.slice(0, 40)}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Payment is marked Verified only when linked to an actual bank debit transaction.
                  </p>
                </div>
              )}
              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 cursor-pointer">
                  Post Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Entry Detail Modal */}
      {selectedEntry && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" onClick={() => setSelectedEntry(null)}>
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-xl space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <div className="font-mono text-base font-bold text-indigo-700">{selectedEntry.entryCode}</div>
                <div className="text-xs text-slate-500 capitalize">{selectedEntry.entryType} · {selectedEntry.source.replace(/_/g, ' ')}</div>
              </div>
              <button type="button" onClick={() => setSelectedEntry(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between"><span className="text-slate-500">Date</span><span className="font-medium text-slate-900">{formatDate(selectedEntry.date)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Counterparty</span><span className="font-medium text-slate-900">{selectedEntry.counterparty}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Invoice #</span><span className="font-mono font-medium text-slate-900">{selectedEntry.invoiceNumber || '—'}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Reference #</span><span className="font-mono text-slate-800">{selectedEntry.referenceNumber || '—'}</span></div>
              <div className="flex justify-between pt-2 border-t border-slate-100"><span className="text-slate-500">Debit</span><span className="font-mono font-semibold text-emerald-700">{formatCurrency(selectedEntry.debit, currency)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Credit</span><span className="font-mono font-semibold text-slate-900">{formatCurrency(selectedEntry.credit, currency)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Running Balance</span><span className="font-mono font-semibold text-indigo-700">{formatCurrency(selectedEntry.balance, currency)}</span></div>
              {selectedEntry.entryType === 'payment' && (() => {
                const linkedPay = paymentRecords.find(
                  (p) =>
                    p.ledgerEntryId === selectedEntry.id ||
                    (selectedEntry.invoiceNumber &&
                      p.invoiceNumber === selectedEntry.invoiceNumber &&
                      Math.abs(p.amount - selectedEntry.debit) <= 1)
                );
                return (
                  <div className="flex justify-between pt-2 border-t border-slate-100">
                    <span className="text-slate-500">Bank Verification</span>
                    <span
                      className={`font-semibold ${
                        linkedPay?.verificationStatus === 'Verified' ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {linkedPay?.verificationStatus === 'Verified'
                        ? `Verified (${linkedPay.bankTxnRef || 'Bank Debit'})`
                        : 'Pending Bank Verification'}
                    </span>
                  </div>
                );
              })()}
            </div>
            <p className="text-xs text-slate-600 bg-slate-50 rounded-lg p-3 leading-relaxed">{selectedEntry.description}{selectedEntry.notes ? ` — ${selectedEntry.notes}` : ''}</p>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete ledger entry?"
        description={`Remove entry ${deleteTarget?.entryCode} (${deleteTarget?.description}) from the Digital Ledger?`}
        onConfirm={async () => {
          if (deleteTarget) await deleteLedgerEntry(deleteTarget.id);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
