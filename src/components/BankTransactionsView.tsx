import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FileSpreadsheet,
  Loader2,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrency, formatDate, makeSafeId, todayIso } from '../lib/formatters';
import { downloadSampleCsvTemplate, readBankStatementSheet, type ParsedStatementSheet } from '../lib/statementParser';
import { computeActualBankTotals, isMisclassifiedBankTxn, validateBankTxnDirection } from '../lib/bankGuards';
import { ConfirmDialog } from './ConfirmDialog';
import { BankImportPreviewModal } from './BankImportPreviewModal';

type TabKey = 'all' | 'unmatched' | 'duplicates' | 'matched';

export function BankTransactionsView() {
  const {
    transactions,
    invoices,
    profile,
    addTransactions,
    addPaymentRecord,
    deleteTransaction,
    moveMisclassifiedTxnToLedger,
    showToast,
  } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const currency = profile.currency || 'INR';

  const [tab, setTab] = useState<TabKey>('all');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [importing, setImporting] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [importError, setImportError] = useState('');
  const [pendingSheet, setPendingSheet] = useState<ParsedStatementSheet | null>(null);
  const [showManual, setShowManual] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [manualForm, setManualForm] = useState({
    transactionId: '',
    transactionDate: todayIso(),
    description: '',
    debitAmount: '',
    creditAmount: '',
    referenceNumber: '',
    accountDetails: 'HDFC Current Account',
  });

  const handleStatementUpload = async (file: File) => {
    setImportError('');
    setImporting(true);
    try {
      const sheet = await readBankStatementSheet(file);
      setPendingSheet(sheet);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to parse bank statement.';
      setImportError(msg);
      showToast(msg, 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const dr = Math.max(0, Number(manualForm.debitAmount) || 0);
    const cr = Math.max(0, Number(manualForm.creditAmount) || 0);
    if (!manualForm.description.trim()) {
      showToast('Enter a transaction description or narration.', 'warning');
      return;
    }
    const dir = validateBankTxnDirection(dr, cr);
    if (!dir.valid || !dir.type) {
      showToast(dir.error || 'Enter either a debit amount or a credit amount.', 'warning');
      return;
    }
    const txnDocId = makeSafeId('txn');
    const txnDisplayId = manualForm.transactionId.trim() || `MAN-${Date.now().toString().slice(-6)}`;
    const refStr = manualForm.referenceNumber.trim();
    const added = await addTransactions([
      {
        id: txnDocId,
        transactionId: txnDisplayId,
        transactionDate: manualForm.transactionDate,
        description: manualForm.description.trim(),
        debitAmount: dr,
        creditAmount: cr,
        transactionType: dir.type,
        referenceNumber: refStr,
        accountDetails: manualForm.accountDetails.trim(),
        isDuplicate: false,
        duplicateOfId: '',
        source: 'manual',
        matchStatus: 'Unmatched',
      },
    ]);

    if (added > 0 && dir.type === 'Debit' && refStr) {
      const matchedInv = invoices.find(
        (i) => i.invoiceNumber.toLowerCase() === refStr.toLowerCase()
      );
      if (matchedInv) {
        await addPaymentRecord({
          paymentDate: manualForm.transactionDate,
          invoiceId: matchedInv.id,
          invoiceNumber: matchedInv.invoiceNumber,
          vendorName: matchedInv.vendorName,
          direction: 'Outflow',
          amount: dr,
          paymentMethod: 'Bank Transfer',
          referenceNumber: refStr,
          bankTransactionId: txnDocId,
          bankTxnRef: txnDisplayId,
          ledgerEntryId: '',
          verificationStatus: 'Verified',
          source: 'bank_manual',
          notes: `Recorded via manual bank debit ${txnDisplayId}.`,
        });
      }
    }

    if (added > 0) {
      setManualForm({
        transactionId: '',
        transactionDate: todayIso(),
        description: '',
        debitAmount: '',
        creditAmount: '',
        referenceNumber: '',
        accountDetails: 'HDFC Current Account',
      });
      setShowManual(false);
    }
  };

  const counts = useMemo(
    () => ({
      all: transactions.length,
      unmatched: transactions.filter((t) => !t.isDuplicate && t.matchStatus === 'Unmatched').length,
      duplicates: transactions.filter((t) => t.isDuplicate).length,
      matched: transactions.filter((t) => t.matchStatus === 'Matched' || t.matchStatus === 'Partially Matched').length,
    }),
    [transactions]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const min = minAmount ? Number(minAmount) : 0;
    return transactions
      .filter((t) => {
        if (tab === 'unmatched' && (t.isDuplicate || t.matchStatus !== 'Unmatched')) return false;
        if (tab === 'duplicates' && !t.isDuplicate) return false;
        if (tab === 'matched' && t.matchStatus !== 'Matched' && t.matchStatus !== 'Partially Matched') return false;
        if (dateFrom && t.transactionDate < dateFrom) return false;
        if (dateTo && t.transactionDate > dateTo) return false;
        const amt = t.debitAmount > 0 ? t.debitAmount : t.creditAmount;
        if (min > 0 && amt < min) return false;
        if (!q) return true;
        return (
          t.transactionId.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.referenceNumber.toLowerCase().includes(q) ||
          t.accountDetails.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate));
  }, [transactions, tab, search, dateFrom, dateTo, minAmount]);

  const misclassifiedTxns = useMemo(
    () => transactions.filter((t) => isMisclassifiedBankTxn(t)),
    [transactions]
  );

  const totals = useMemo(() => computeActualBankTotals(filtered), [filtered]);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* CSV / Excel Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          const file = e.dataTransfer.files?.[0];
          if (file) handleStatementUpload(file);
        }}
        className={`bg-white border-2 border-dashed rounded-xl p-6 transition-colors ${
          dragActive ? 'border-indigo-600 bg-indigo-50/40' : 'border-slate-300 hover:border-slate-400'
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              {importing ? <Loader2 className="w-5 h-5 animate-spin" /> : <FileSpreadsheet className="w-5 h-5" />}
            </div>
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">
                {importing ? 'Parsing bank statement...' : 'Import bank statement (CSV or Excel)'}
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Automatically detects Date, Description/Narration, Debit, Credit, Reference/UTR, and flags duplicate entries on import.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleStatementUpload(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={importing}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" /> Upload Statement
            </button>
            <button
              type="button"
              onClick={downloadSampleCsvTemplate}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> CSV Template
            </button>
            <button
              type="button"
              onClick={() => setShowManual(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Entry
            </button>
          </div>
        </div>
        {importError && (
          <div className="mt-4 flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{importError}</span>
          </div>
        )}
      </div>

      {/* Tabs + Totals */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'unmatched', label: `Unmatched (${counts.unmatched})` },
              { id: 'duplicates', label: `Duplicates (${counts.duplicates})` },
              { id: 'matched', label: `Matched (${counts.matched})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                tab === item.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-600 font-mono tabular-nums">
          <span>Actual Bank Debits: <strong className="text-slate-900">{formatCurrency(totals.debit, currency)}</strong></span>
          <span>Actual Bank Credits: <strong className="text-emerald-700">{formatCurrency(totals.credit, currency)}</strong></span>
        </div>
      </div>

      {misclassifiedTxns.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              <strong>{misclassifiedTxns.length}</strong> non-bank invoice booking entr{misclassifiedTxns.length > 1 ? 'ies' : 'y'} detected and excluded from bank Debit/Credit totals and reconciliation. Invoice bookings belong exclusively in the Digital Ledger.
            </span>
          </div>
          <button
            type="button"
            onClick={async () => {
              for (const mt of misclassifiedTxns) {
                await moveMisclassifiedTxnToLedger(mt.id);
              }
            }}
            className="px-3 py-1.5 text-xs font-semibold text-amber-900 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 cursor-pointer whitespace-nowrap"
          >
            Move to Ledger Only
          </button>
        </div>
      )}

      {/* Search & Date / Amount Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search description, ref, ID..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
          />
        </div>
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          aria-label="Filter from date"
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          aria-label="Filter to date"
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
        />
        <input
          type="number"
          min="0"
          value={minAmount}
          onChange={(e) => setMinAmount(e.target.value)}
          placeholder="Min amount"
          className="px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
        />
      </div>

      {/* Transactions Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                <th className="text-left font-medium px-5 py-3">Transaction ID</th>
                <th className="text-left font-medium px-3 py-3">Date</th>
                <th className="text-left font-medium px-3 py-3">Description / Reference</th>
                <th className="text-left font-medium px-3 py-3">Type</th>
                <th className="text-right font-medium px-3 py-3">Debit</th>
                <th className="text-right font-medium px-3 py-3">Credit</th>
                <th className="text-left font-medium px-3 py-3">Status</th>
                <th className="text-right font-medium px-5 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-sm text-slate-500">
                    No transactions found for the current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((txn) => {
                  const isMisclassified = isMisclassifiedBankTxn(txn);
                  const txnType = txn.transactionType || (txn.debitAmount > 0 ? 'Debit' : 'Credit');
                  return (
                  <tr
                    key={txn.id}
                    className={
                      isMisclassified
                        ? 'bg-amber-50/60 hover:bg-amber-50'
                        : txn.isDuplicate
                          ? 'bg-red-50/40 hover:bg-red-50/70'
                          : 'hover:bg-slate-50/80'
                    }
                  >
                    <td className="px-5 py-3 whitespace-nowrap">
                      <div className="font-mono text-xs font-semibold text-slate-900">{txn.transactionId}</div>
                      <div className="text-[11px] text-slate-500">
                        {isMisclassified
                          ? 'Booking (Excluded)'
                          : txn.source === 'demo'
                            ? 'Sample'
                            : txn.source === 'manual'
                              ? 'Manual'
                              : 'Imported'}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-700 whitespace-nowrap">{formatDate(txn.transactionDate)}</td>
                    <td className="px-3 py-3 max-w-[300px]">
                      <div className="text-xs font-medium text-slate-900 truncate">{txn.description}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        Ref: {txn.referenceNumber || '—'} · {txn.accountDetails}
                      </div>
                    </td>
                    <td className={`px-3 py-3 text-xs font-medium whitespace-nowrap ${txnType === 'Debit' ? 'text-slate-700' : 'text-emerald-700'}`}>
                      {txnType}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                      {txn.debitAmount > 0 ? formatCurrency(txn.debitAmount, currency) : '—'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-medium text-emerald-700 tabular-nums whitespace-nowrap">
                      {txn.creditAmount > 0 ? formatCurrency(txn.creditAmount, currency) : '—'}
                    </td>
                    <td className="px-3 py-3 text-xs whitespace-nowrap">
                      {isMisclassified ? (
                        <span className="text-amber-800 font-semibold">
                          Invoice Booking (Not Bank)
                        </span>
                      ) : txn.isDuplicate ? (
                        <span className="text-red-700 font-semibold">
                          Duplicate of {txn.duplicateOfId}
                        </span>
                      ) : (
                        <span
                          className={`font-semibold ${
                            txn.matchStatus === 'Matched'
                              ? 'text-emerald-700'
                              : txn.matchStatus === 'Partially Matched'
                                ? 'text-amber-700'
                                : txn.matchStatus === 'Mismatch'
                                  ? 'text-red-700'
                                  : 'text-slate-500'
                          }`}
                        >
                          {txn.matchStatus}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      {isMisclassified && (
                        <button
                          type="button"
                          onClick={() => moveMisclassifiedTxnToLedger(txn.id)}
                          className="mr-1.5 px-2 py-1 text-[11px] font-semibold text-amber-800 bg-white border border-amber-300 rounded hover:bg-amber-100 cursor-pointer"
                        >
                          Move to Ledger
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(txn.id)}
                        title="Delete transaction"
                        className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Manual Bank Entry Modal */}
      {showManual && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden animate-slide-up">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900">Add Bank Transaction</h3>
              <button type="button" onClick={() => setShowManual(false)} className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleManualSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Transaction ID</label>
                  <input
                    type="text"
                    value={manualForm.transactionId}
                    onChange={(e) => setManualForm({ ...manualForm, transactionId: e.target.value })}
                    placeholder="HDFC-2026-9100"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date *</label>
                  <input
                    type="date"
                    value={manualForm.transactionDate}
                    onChange={(e) => setManualForm({ ...manualForm, transactionDate: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description / Narration *</label>
                <input
                  type="text"
                  value={manualForm.description}
                  onChange={(e) => setManualForm({ ...manualForm, description: e.target.value })}
                  placeholder="NEFT/VENDOR NAME/INV-2026-XXX"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Debit Amount (Paid Out)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={manualForm.debitAmount}
                    onChange={(e) =>
                      setManualForm({
                        ...manualForm,
                        debitAmount: e.target.value,
                        creditAmount: Number(e.target.value) > 0 ? '' : manualForm.creditAmount,
                      })
                    }
                    placeholder="0.00"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">Vendor payments &amp; bank outflows.</p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Credit Amount (Received)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={manualForm.creditAmount}
                    onChange={(e) =>
                      setManualForm({
                        ...manualForm,
                        creditAmount: e.target.value,
                        debitAmount: Number(e.target.value) > 0 ? '' : manualForm.debitAmount,
                      })
                    }
                    placeholder="0.00"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">Deposits &amp; customer receipts.</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Reference / UTR #</label>
                  <input
                    type="text"
                    list="ledgerlens-open-invoices"
                    value={manualForm.referenceNumber}
                    onChange={(e) => setManualForm({ ...manualForm, referenceNumber: e.target.value })}
                    placeholder="INV-2026-101"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                  <datalist id="ledgerlens-open-invoices">
                    {invoices.map((inv) => (
                      <option key={inv.id} value={inv.invoiceNumber}>
                        {inv.vendorName} — {formatCurrency(inv.totalAmount, currency)}
                      </option>
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Account Details</label>
                  <input
                    type="text"
                    value={manualForm.accountDetails}
                    onChange={(e) => setManualForm({ ...manualForm, accountDetails: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setShowManual(false)} className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 cursor-pointer">
                  Save Transaction
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {pendingSheet && (
        <BankImportPreviewModal
          sheet={pendingSheet}
          ownerId={profile.ownerId}
          existingTransactions={transactions}
          currency={currency}
          onCancel={() => setPendingSheet(null)}
          onConfirmImport={async (txnsToImport, meta) => {
            await addTransactions(txnsToImport, { skipDuplicates: meta.skippedDuplicates > 0 });
            if (meta.skippedBookings > 0) {
              showToast(
                `Skipped ${meta.skippedBookings} invoice booking/ledger row(s) — invoice bookings belong exclusively in the Digital Ledger.`,
                'warning'
              );
            } else if (meta.invalidRows > 0) {
              showToast(`Skipped ${meta.invalidRows} invalid row(s) during import.`, 'warning');
            }
            setPendingSheet(null);
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(confirmDeleteId)}
        title="Delete Bank Transaction"
        description="This will permanently remove the selected bank transaction from your workspace. You may want to re-run reconciliation afterward."
        confirmLabel="Delete Transaction"
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={async () => {
          if (confirmDeleteId) await deleteTransaction(confirmDeleteId);
          setConfirmDeleteId(null);
        }}
      />
    </div>
  );
}
