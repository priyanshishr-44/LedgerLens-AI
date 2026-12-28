import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Columns3,
  FileSpreadsheet,
  Loader2,
  X,
} from 'lucide-react';
import type { BankTransaction, CurrencyCode } from '../types/finance';
import {
  buildStatementPreview,
  getMissingRequiredMappingFields,
  type ColumnMapping,
  type ParsedStatementSheet,
  type PreviewRowStatus,
} from '../lib/statementParser';
import { formatCurrency, formatDate } from '../lib/formatters';

interface BankImportPreviewModalProps {
  sheet: ParsedStatementSheet;
  ownerId: string;
  existingTransactions: BankTransaction[];
  currency: CurrencyCode;
  onCancel: () => void;
  onConfirmImport: (transactions: BankTransaction[], meta: { skippedDuplicates: number; skippedBookings: number; invalidRows: number }) => Promise<void>;
}

type PreviewFilter = 'all' | 'ready' | 'duplicate' | 'issues';

export function BankImportPreviewModal({
  sheet,
  ownerId,
  existingTransactions,
  currency,
  onCancel,
  onConfirmImport,
}: BankImportPreviewModalProps) {
  const [mapping, setMapping] = useState<ColumnMapping>(sheet.mapping);
  const [showMapper, setShowMapper] = useState<boolean>(!sheet.autoMappedComplete);
  const [skipDuplicates, setSkipDuplicates] = useState<boolean>(true);
  const [filter, setFilter] = useState<PreviewFilter>('all');
  const [submitting, setSubmitting] = useState<boolean>(false);

  const missingFields = useMemo(() => getMissingRequiredMappingFields(mapping), [mapping]);

  const preview = useMemo(
    () =>
      buildStatementPreview(
        sheet.rows,
        ownerId,
        sheet.source,
        mapping,
        existingTransactions,
        sheet.headerRowIndex + 1
      ),
    [sheet.rows, ownerId, sheet.source, mapping, existingTransactions, sheet.headerRowIndex]
  );

  const rowsToImport = useMemo(
    () => (skipDuplicates ? preview.transactions.filter((t) => !t.isDuplicate) : preview.transactions),
    [preview.transactions, skipDuplicates]
  );

  const importTotals = useMemo(() => {
    let debit = 0;
    let credit = 0;
    for (const t of rowsToImport) {
      debit += t.debitAmount;
      credit += t.creditAmount;
    }
    return { debit, credit };
  }, [rowsToImport]);

  const visibleRows = useMemo(() => {
    const filtered = preview.previewRows.filter((r) => {
      if (filter === 'ready') return r.status === 'ready';
      if (filter === 'duplicate') return r.status === 'duplicate';
      if (filter === 'issues') return r.status === 'invalid' || r.status === 'skipped_booking';
      return true;
    });
    return filtered.slice(0, 150);
  }, [preview.previewRows, filter]);

  const totalMatchingFilter = useMemo(
    () =>
      preview.previewRows.filter((r) => {
        if (filter === 'ready') return r.status === 'ready';
        if (filter === 'duplicate') return r.status === 'duplicate';
        if (filter === 'issues') return r.status === 'invalid' || r.status === 'skipped_booking';
        return true;
      }).length,
    [preview.previewRows, filter]
  );

  const handleFieldChange = (field: keyof ColumnMapping, value: string) => {
    setMapping((prev) => ({ ...prev, [field]: value }));
  };

  const handleConfirm = async () => {
    if (rowsToImport.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      await onConfirmImport(rowsToImport, {
        skippedDuplicates: skipDuplicates ? preview.duplicateCount : 0,
        skippedBookings: preview.skippedBookingRows,
        invalidRows: preview.invalidCount,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const renderStatus = (status: PreviewRowStatus) => {
    if (status === 'ready') {
      return <span className="text-emerald-700 font-semibold">Ready</span>;
    }
    if (status === 'duplicate') {
      return <span className="text-amber-700 font-semibold">Duplicate</span>;
    }
    if (status === 'skipped_booking') {
      return <span className="text-amber-800 font-semibold">Booking Skipped</span>;
    }
    return <span className="text-red-700 font-semibold">Invalid</span>;
  };

  const renderSelect = (label: string, field: keyof ColumnMapping, required = false, helper?: string) => (
    <div>
      <label className="block text-[11px] font-medium text-slate-700 mb-1">
        {label} {required && <span className="text-red-600">*</span>}
      </label>
      <select
        value={mapping[field]}
        onChange={(e) => handleFieldChange(field, e.target.value)}
        className={`w-full px-2.5 py-1.5 text-xs bg-white border rounded-lg focus:outline-none focus:border-indigo-600 ${
          required && !mapping[field] ? 'border-amber-400 bg-amber-50/40' : 'border-slate-300'
        }`}
      >
        <option value="">— Not mapped —</option>
        {sheet.headers.map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
      {helper && <p className="text-[10px] text-slate-500 mt-0.5">{helper}</p>}
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[90vh] flex flex-col shadow-xl overflow-hidden animate-slide-up">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold text-slate-900 truncate">
                Preview Bank Statement Import
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                {sheet.fileName} · {sheet.rows.length} row{sheet.rows.length !== 1 ? 's' : ''} detected
                {sheet.headerRowIndex > 0 ? ` (header found on row ${sheet.headerRowIndex + 1})` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowMapper((s) => !s)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                showMapper
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" />
              {showMapper ? 'Hide Mapping' : 'Map Columns'}
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              aria-label="Close preview"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {/* Missing column warning */}
          {missingFields.length > 0 && (
            <div className="flex items-start gap-2 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                Could not auto-detect: <strong>{missingFields.join(', ')}</strong>. Please map the columns below to preview your transactions.
              </span>
            </div>
          )}

          {/* Column Mapper */}
          {showMapper && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-slate-900">Column Mapping</h4>
                <button
                  type="button"
                  onClick={() => setMapping(sheet.mapping)}
                  className="text-[11px] font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer"
                >
                  Reset Auto-Detection
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {renderSelect('Date', 'date', true, 'Txn Date, Value Date')}
                {renderSelect('Description / Narration', 'description', true, 'Narration, Particulars')}
                {renderSelect('Debit / Withdrawal', 'debit', !mapping.credit && !mapping.amount, 'Outflows & vendor payments')}
                {renderSelect('Credit / Deposit', 'credit', !mapping.debit && !mapping.amount, 'Deposits & receipts')}
                {renderSelect('Reference / UTR', 'reference', false, 'UTR #, Ref No, Chq #')}
                {renderSelect('Transaction ID', 'transactionId', false, 'Optional bank ID')}
                {renderSelect('Account Details', 'account', false, 'Optional account name')}
                {(!mapping.debit && !mapping.credit) && (
                  <>
                    {renderSelect('Single Amount Column', 'amount', true, 'Used if no Debit/Credit columns')}
                    {renderSelect('Dr / Cr Type Column', 'directionType', false, 'Debit/Credit indicator')}
                  </>
                )}
              </div>
              {(mapping.debit || mapping.credit) && (
                <p className="text-[11px] text-slate-500">
                  Detected separate Debit/Credit columns. Clear both to switch to a single signed Amount + Dr/Cr Type column.
                </p>
              )}
            </div>
          )}

          {/* Summary Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 border border-slate-200 rounded-lg px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {preview.readyCount} Ready
              </span>
              {preview.duplicateCount > 0 && (
                <span className="text-amber-700 font-medium">{preview.duplicateCount} Duplicate{preview.duplicateCount > 1 ? 's' : ''}</span>
              )}
              {preview.skippedBookingRows > 0 && (
                <span className="text-amber-800 font-medium">{preview.skippedBookingRows} Invoice Booking{preview.skippedBookingRows > 1 ? 's' : ''} Skipped</span>
              )}
              {preview.invalidCount > 0 && (
                <span className="text-red-700 font-medium">{preview.invalidCount} Invalid</span>
              )}
            </div>
            <div className="flex items-center gap-4 font-mono tabular-nums text-slate-600">
              <span>Debits: <strong className="text-slate-900">{formatCurrency(importTotals.debit, currency)}</strong></span>
              <span>Credits: <strong className="text-emerald-700">{formatCurrency(importTotals.credit, currency)}</strong></span>
            </div>
          </div>

          {/* Filter Tabs + Skip Duplicates Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              {(
                [
                  { id: 'all', label: `All (${preview.previewRows.length})` },
                  { id: 'ready', label: `Ready (${preview.readyCount})` },
                  { id: 'duplicate', label: `Duplicates (${preview.duplicateCount})` },
                  { id: 'issues', label: `Skipped / Invalid (${preview.skippedBookingRows + preview.invalidCount})` },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                    filter === item.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {preview.duplicateCount > 0 && (
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={skipDuplicates}
                  onChange={(e) => setSkipDuplicates(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Skip duplicate entries (recommended)
              </label>
            )}
          </div>

          {/* Preview Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] text-slate-500">
                    <th className="text-left font-medium px-3 py-2.5 whitespace-nowrap">Row</th>
                    <th className="text-left font-medium px-3 py-2.5 whitespace-nowrap">Status</th>
                    <th className="text-left font-medium px-3 py-2.5 whitespace-nowrap">Date</th>
                    <th className="text-left font-medium px-3 py-2.5">Description / Narration</th>
                    <th className="text-left font-medium px-3 py-2.5 whitespace-nowrap">Ref / UTR</th>
                    <th className="text-right font-medium px-3 py-2.5 whitespace-nowrap">Debit</th>
                    <th className="text-right font-medium px-3 py-2.5 whitespace-nowrap">Credit</th>
                    <th className="text-left font-medium px-3 py-2.5">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                        No rows match this filter.
                      </td>
                    </tr>
                  ) : (
                    visibleRows.map((row) => (
                      <tr
                        key={row.rowNumber}
                        className={
                          row.status === 'invalid'
                            ? 'bg-red-50/40'
                            : row.status === 'duplicate' || row.status === 'skipped_booking'
                              ? 'bg-amber-50/40'
                              : 'hover:bg-slate-50/80'
                        }
                      >
                        <td className="px-3 py-2 font-mono text-slate-500 whitespace-nowrap">{row.rowNumber}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{renderStatus(row.status)}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-700">
                          {row.transaction ? formatDate(row.transaction.transactionDate) : row.rawDate || '—'}
                        </td>
                        <td className="px-3 py-2 max-w-[260px] truncate text-slate-900">
                          {row.transaction?.description || row.rawDescription || '—'}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">
                          {row.transaction?.referenceNumber || row.rawReference || '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                          {row.transaction && row.transaction.debitAmount > 0
                            ? formatCurrency(row.transaction.debitAmount, currency)
                            : row.rawDebit || '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                          {row.transaction && row.transaction.creditAmount > 0
                            ? formatCurrency(row.transaction.creditAmount, currency)
                            : row.rawCredit || '—'}
                        </td>
                        <td className="px-3 py-2 text-slate-500 max-w-[220px] truncate" title={row.reason}>
                          {row.status === 'ready' ? '—' : row.reason}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {totalMatchingFilter > visibleRows.length && (
              <div className="px-4 py-2 border-t border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                Showing first {visibleRows.length} of {totalMatchingFilter} rows. All valid rows will be imported.
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-slate-500">
            {rowsToImport.length === 0
              ? 'No valid bank transactions ready to import.'
              : `Existing bank transactions will be preserved. ${rowsToImport.length} transaction${rowsToImport.length !== 1 ? 's' : ''} will be added.`}
          </p>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onCancel}
              disabled={submitting}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={rowsToImport.length === 0 || submitting}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Import {rowsToImport.length} Transaction{rowsToImport.length !== 1 ? 's' : ''}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
