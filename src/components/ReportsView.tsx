import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  exportInvoicesReport,
  exportLedgerReport,
  exportPaymentReport,
  exportReconciliationReport,
  exportUnmatchedTransactionsReport,
  type ExportFormat,
} from '../lib/exportReports';
import { formatCompactCurrency, formatCurrency } from '../lib/formatters';

export function ReportsView() {
  const { invoices, ledgerEntries, transactions, reconciliations, profile, showToast } = useApp();
  const currency = profile.currency || 'INR';
  const company = profile.companyName || 'LedgerLens Workspace';

  const overdueInvoices = useMemo(
    () => invoices.filter((i) => i.status === 'Overdue'),
    [invoices]
  );
  const unmatchedTxns = useMemo(
    () => transactions.filter((t) => t.matchStatus === 'Unmatched' || t.isDuplicate),
    [transactions]
  );

  const vendorChartData = useMemo(() => {
    const map = new Map<string, { vendor: string; paid: number; pending: number }>();
    for (const inv of invoices) {
      const shortName = inv.vendorName.split(' ').slice(0, 2).join(' ');
      const cur = map.get(shortName) || { vendor: shortName, paid: 0, pending: 0 };
      cur.paid += inv.paidAmount;
      cur.pending += Math.max(0, inv.totalAmount - inv.paidAmount);
      map.set(shortName, cur);
    }
    return Array.from(map.values())
      .sort((a, b) => b.paid + b.pending - (a.paid + a.pending))
      .slice(0, 8);
  }, [invoices]);

  const taxSummary = useMemo(() => {
    const subtotal = invoices.reduce((s, i) => s + i.subtotal, 0);
    const gst = invoices.reduce((s, i) => s + i.taxAmount, 0);
    const total = invoices.reduce((s, i) => s + i.totalAmount, 0);
    return { subtotal, gst, total };
  }, [invoices]);

  const reportCards = [
    {
      title: 'Invoice Summary Report',
      description: 'Complete register of all invoices with GSTIN, subtotal, GST, paid amount, pending balance, and status.',
      meta: `${invoices.length} invoices`,
      onExport: (fmt: ExportFormat) => {
        exportInvoicesReport(fmt, invoices, 'Invoice Summary Report', 'ledgerlens_invoice_summary', currency, company);
        showToast(`Exported Invoice Summary (${fmt.toUpperCase()}).`, 'success');
      },
    },
    {
      title: 'Ledger Report',
      description: 'Chronological digital ledger with Entry ID, debits, credits, running payable balance, and references.',
      meta: `${ledgerEntries.length} ledger entries`,
      onExport: (fmt: ExportFormat) => {
        exportLedgerReport(fmt, ledgerEntries, currency, company);
        showToast(`Exported Digital Ledger Report (${fmt.toUpperCase()}).`, 'success');
      },
    },
    {
      title: 'Payment Report',
      description: 'All bank payment entries with Debit/Credit type, UTR reference, account details, and match status.',
      meta: `${transactions.length} transactions`,
      onExport: (fmt: ExportFormat) => {
        exportPaymentReport(fmt, transactions, currency, company);
        showToast(`Exported Payment Report (${fmt.toUpperCase()}).`, 'success');
      },
    },
    {
      title: 'Reconciliation Report',
      description: 'Invoice vs payment match register with difference, confidence scores, match type, and audit notes.',
      meta: `${reconciliations.length} records`,
      onExport: (fmt: ExportFormat) => {
        exportReconciliationReport(fmt, reconciliations, currency, company);
        showToast(`Exported Reconciliation Report (${fmt.toUpperCase()}).`, 'success');
      },
    },
    {
      title: 'Unmatched Transaction Report',
      description: 'Unreconciled bank entries and flagged duplicate transactions awaiting investigation.',
      meta: `${unmatchedTxns.length} flagged entries`,
      onExport: (fmt: ExportFormat) => {
        exportUnmatchedTransactionsReport(fmt, unmatchedTxns, currency, company);
        showToast(`Exported Unmatched Transactions (${fmt.toUpperCase()}).`, 'success');
      },
    },
    {
      title: 'Overdue Invoice Report',
      description: 'Past-due invoices prioritized for immediate payment follow-up and vendor settlement.',
      meta: `${overdueInvoices.length} overdue`,
      onExport: (fmt: ExportFormat) => {
        exportInvoicesReport(fmt, overdueInvoices, 'Overdue Invoice Report', 'ledgerlens_overdue_invoices', currency, company);
        showToast(`Exported Overdue Invoice Report (${fmt.toUpperCase()}).`, 'success');
      },
    },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Taxable Subtotal</div>
          <div className="font-mono text-2xl font-semibold text-slate-900 mt-1.5 tabular-nums">
            {formatCurrency(taxSummary.subtotal, currency)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Total GST / Tax</div>
          <div className="font-mono text-2xl font-semibold text-indigo-700 mt-1.5 tabular-nums">
            {formatCurrency(taxSummary.gst, currency)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Gross Invoice Value</div>
          <div className="font-mono text-2xl font-semibold text-slate-900 mt-1.5 tabular-nums">
            {formatCurrency(taxSummary.total, currency)}
          </div>
        </div>
      </div>

      {/* Vendor Exposure Chart */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">Vendor-wise Paid vs Pending</h3>
            <p className="text-xs text-slate-500">Top 8 vendors by total billed value</p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-600">
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" /> Paid</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-indigo-600" /> Pending</span>
          </div>
        </div>
        <div className="h-72 w-full">
          {vendorChartData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-sm text-slate-500">No invoice data available.</div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={vendorChartData} margin={{ top: 10, right: 16, left: 0, bottom: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="vendor" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis
                  tickFormatter={(v) => formatCompactCurrency(v, currency)}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  width={64}
                />
                <Tooltip
                  formatter={(v: unknown, name: unknown) => [
                    formatCurrency(Number(v) || 0, currency),
                    name === 'paid' ? 'Paid' : 'Pending',
                  ]}
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    border: 'none',
                    borderRadius: '8px',
                    color: '#F8FAFC',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="paid" stackId="a" fill="#16A34A" radius={[0, 0, 0, 0]} />
                <Bar dataKey="pending" stackId="a" fill="#4F46E5" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      {/* Downloadable Reports Grid (CSV, Excel, PDF) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {reportCards.map((card) => (
          <div key={card.title} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
            <div>
              <div className="text-xs font-mono text-indigo-700 mb-1">{card.meta}</div>
              <h4 className="font-display text-sm font-semibold text-slate-900">{card.title}</h4>
              <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{card.description}</p>
            </div>
            <div className="grid grid-cols-3 gap-1.5 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => card.onExport('pdf')}
                className="inline-flex items-center justify-center gap-1 px-2 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <FileText className="w-3 h-3" /> PDF
              </button>
              <button
                type="button"
                onClick={() => card.onExport('xlsx')}
                className="inline-flex items-center justify-center gap-1 px-2 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors cursor-pointer"
              >
                <FileSpreadsheet className="w-3 h-3" /> Excel
              </button>
              <button
                type="button"
                onClick={() => card.onExport('csv')}
                className="inline-flex items-center justify-center gap-1 px-2 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <Download className="w-3 h-3" /> CSV
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Quick Download Bar */}
      <div className="bg-slate-900 text-white rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h4 className="font-display text-sm font-semibold">Full LedgerLens Reconciliation Pack</h4>
          <p className="text-xs text-slate-300 mt-0.5">
            Download the complete reconciliation report including confidence scoring, variances, and audit notes.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              exportReconciliationReport('xlsx', reconciliations, currency, company);
              showToast('Downloaded reconciliation summary Excel.', 'success');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-500 cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => {
              exportReconciliationReport('pdf', reconciliations, currency, company);
              showToast('Downloaded reconciliation summary PDF.', 'success');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-900 bg-white rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" /> PDF Report
          </button>
        </div>
      </div>
    </div>
  );
}
