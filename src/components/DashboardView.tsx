import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FilePlus2,
  Landmark,
  Upload,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  formatCompactCurrency,
  formatCurrency,
  formatDate,
  formatMonthLabel,
  getMonthKey,
} from '../lib/formatters';

type DateRangeKey = 'all' | '30d' | '90d' | '180d';

const STATUS_COLORS: Record<string, string> = {
  Paid: '#16A34A',
  'Partially Paid': '#D97706',
  Unpaid: '#4F46E5',
  Overdue: '#DC2626',
  'Pending Verification': '#64748B',
};

const STATUS_TEXT: Record<string, string> = {
  Paid: 'text-emerald-700',
  'Partially Paid': 'text-amber-700',
  Unpaid: 'text-indigo-700',
  Overdue: 'text-red-700',
  'Pending Verification': 'text-slate-600',
};

export function DashboardView() {
  const {
    invoices,
    documents,
    transactions,
    ledgerEntries,
    reconciliations,
    threeWayMatches,
    anomalies,
    vendors,
    profile,
    isDemoMode,
    loadingData,
    setActiveRoute,
    loadSampleData,
  } = useApp();

  const [dateRange, setDateRange] = useState<DateRangeKey>('all');
  const currency = profile.currency || 'INR';

  const cutoffDate = useMemo(() => {
    if (dateRange === 'all') return '';
    const days = dateRange === '30d' ? 30 : dateRange === '90d' ? 90 : 180;
    const d = new Date();
    d.setDate(d.getDate() - days);
    return d.toISOString().slice(0, 10);
  }, [dateRange]);

  const filteredInvoices = useMemo(
    () => (cutoffDate ? invoices.filter((i) => i.invoiceDate >= cutoffDate) : invoices),
    [invoices, cutoffDate]
  );

  const filteredTransactions = useMemo(
    () => (cutoffDate ? transactions.filter((t) => t.transactionDate >= cutoffDate) : transactions),
    [transactions, cutoffDate]
  );

  const metrics = useMemo(() => {
    const totalInvoices = filteredInvoices.length;
    const totalInvoiceAmount = filteredInvoices.reduce((s, i) => s + i.totalAmount, 0);
    const totalPaymentsReceived = filteredInvoices.reduce((s, i) => s + i.paidAmount, 0);
    const pendingPayments = filteredInvoices.reduce((s, i) => s + Math.max(0, i.totalAmount - i.paidAmount), 0);
    const overdueInvoices = filteredInvoices.filter((i) => i.status === 'Overdue').length;
    const overdueAmount = filteredInvoices
      .filter((i) => i.status === 'Overdue')
      .reduce((s, i) => s + Math.max(0, i.totalAmount - i.paidAmount), 0);
    const reconciledCount = reconciliations.filter((r) => r.matchStatus === 'Matched').length;
    const partialCount = reconciliations.filter((r) => r.matchStatus === 'Partially Matched').length;
    const reviewCount = reconciliations.filter((r) => r.reviewStatus === 'pending_review').length;
    const duplicateCount = filteredTransactions.filter((t) => t.isDuplicate).length;
    const unmatchedTxnCount = filteredTransactions.filter((t) => t.matchStatus === 'Unmatched' && !t.isDuplicate).length;
    const verifiedDocs = documents.filter((d) => d.status === 'verified').length;
    const pendingDocs = documents.filter((d) => d.status === 'pending' || d.status === 'processed').length;
    const netLedgerBalance = ledgerEntries.reduce((s, e) => s + e.credit - e.debit, 0);

    // AP & Controls KPIs
    const pendingApprovals = invoices.filter((i) => (i.approvalStatus || 'Pending Approval') === 'Pending Approval').length;
    const vendorOutstanding = invoices
      .filter((i) => i.approvalStatus !== 'Rejected')
      .reduce((s, i) => s + Math.max(0, i.totalAmount + (i.debitAdjustedAmount || 0) - (i.creditAdjustedAmount || 0) - i.paidAmount), 0);
    const duplicateInvoiceAlerts = anomalies.filter(
      (a) => (a.type === 'duplicate_invoice_number' || a.type === 'repeated_upload' || a.type === 'duplicate_payment') && a.reviewStatus === 'Open'
    ).length;
    const poMismatches = threeWayMatches.filter(
      (m) => m.status === 'Quantity Mismatch' || m.status === 'Price Mismatch' || m.status === 'Amount Mismatch'
    ).length;
    const todayStr = new Date().toISOString().slice(0, 10);
    const next14 = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    const upcomingPayments = invoices
      .filter((i) => i.status !== 'Paid' && i.approvalStatus !== 'Rejected' && i.dueDate >= todayStr && i.dueDate <= next14)
      .reduce((s, i) => s + Math.max(0, i.totalAmount - i.paidAmount), 0);
    const upcomingCount = invoices.filter(
      (i) => i.status !== 'Paid' && i.approvalStatus !== 'Rejected' && i.dueDate >= todayStr && i.dueDate <= next14
    ).length;
    const reconciliationExceptions =
      reconciliations.filter((r) => r.matchStatus === 'Mismatch' || r.reviewStatus === 'pending_review').length +
      duplicateCount;

    return {
      totalInvoices,
      totalInvoiceAmount,
      totalPaymentsReceived,
      pendingPayments,
      overdueInvoices,
      overdueAmount,
      reconciledCount,
      partialCount,
      reviewCount,
      duplicateCount,
      unmatchedTxnCount,
      verifiedDocs,
      pendingDocs,
      netLedgerBalance,
      pendingApprovals,
      vendorOutstanding,
      duplicateInvoiceAlerts,
      poMismatches,
      upcomingPayments,
      upcomingCount,
      reconciliationExceptions,
    };
  }, [filteredInvoices, filteredTransactions, reconciliations, documents, ledgerEntries, invoices, anomalies, threeWayMatches]);

  const monthlySeries = useMemo(() => {
    const map = new Map<string, { monthKey: string; label: string; billed: number; paid: number }>();
    for (const inv of filteredInvoices) {
      const key = getMonthKey(inv.invoiceDate);
      const cur = map.get(key) || { monthKey: key, label: formatMonthLabel(key), billed: 0, paid: 0 };
      cur.billed += inv.totalAmount;
      cur.paid += inv.paidAmount;
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => a.monthKey.localeCompare(b.monthKey));
  }, [filteredInvoices]);

  const statusSeries = useMemo(() => {
    const counts = new Map<string, number>();
    for (const inv of filteredInvoices) {
      counts.set(inv.status, (counts.get(inv.status) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, value]) => ({
      name,
      value,
      color: STATUS_COLORS[name] || '#64748B',
    }));
  }, [filteredInvoices]);

  const recentInvoices = useMemo(
    () => [...filteredInvoices].sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate)).slice(0, 6),
    [filteredInvoices]
  );

  const recentTransactions = useMemo(
    () => [...filteredTransactions].sort((a, b) => b.transactionDate.localeCompare(a.transactionDate)).slice(0, 6),
    [filteredTransactions]
  );

  if (loadingData) {
    return (
      <div className="space-y-6 animate-fade-in">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[...Array(6)].map((_, idx) => (
            <div key={idx} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />
          <div className="lg:col-span-4 h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (invoices.length === 0 && transactions.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-2xl mx-auto mt-8 animate-fade-in">
        <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto mb-4">
          <Landmark className="w-6 h-6" />
        </div>
        <h2 className="font-display text-xl font-bold text-slate-900">Your LedgerLens workspace is empty</h2>
        <p className="text-sm text-slate-600 mt-2 max-w-md mx-auto leading-relaxed">
          Upload PDF/JPG/PNG invoices in Document Processing for AI extraction, import your CSV or Excel bank statement, or load clearly labeled Indian business sample data.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
          <button
            type="button"
            onClick={() => setActiveRoute('documents')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            Process Invoice
          </button>
          <button
            type="button"
            onClick={() => setActiveRoute('bank')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <FilePlus2 className="w-4 h-4" />
            Import Bank CSV
          </button>
          <button
            type="button"
            onClick={loadSampleData}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-900 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
          >
            Load Sample Data (INR)
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Toolbar: Date Range Filter & Demo Label */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span className="font-medium text-slate-800">{profile.companyName || 'Active Ledger'}</span>
          <span aria-hidden="true">·</span>
          <span>Currency {currency}</span>
          <span aria-hidden="true">·</span>
          <span>{ledgerEntries.length} Ledger Entries</span>
          {isDemoMode && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-violet-700 font-medium">Sample Data (INR)</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg" role="tablist" aria-label="Date range filter">
          {(
            [
              { id: 'all', label: 'All Time' },
              { id: '180d', label: '6M' },
              { id: '90d', label: '90D' },
              { id: '30d', label: '30D' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={dateRange === opt.id}
              onClick={() => setDateRange(opt.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                dateRange === opt.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 6 Primary LedgerLens Overview KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Total Invoices Processed</div>
          <div className="font-mono text-2xl font-semibold text-slate-900 mt-2 tabular-nums">
            {metrics.totalInvoices}
          </div>
          <div className="text-xs text-slate-500 mt-2">
            {metrics.verifiedDocs} verified docs · {metrics.pendingDocs} pending OCR
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Total Invoice Value</div>
          <div className="font-mono text-2xl font-semibold text-slate-900 mt-2 tabular-nums">
            {formatCurrency(metrics.totalInvoiceAmount, currency)}
          </div>
          <div className="text-xs text-slate-500 mt-2">
            Includes {formatCurrency(filteredInvoices.reduce((s, i) => s + i.taxAmount, 0), currency)} GST
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Total Payments Received</div>
          <div className="font-mono text-2xl font-semibold text-emerald-700 mt-2 tabular-nums">
            {formatCurrency(metrics.totalPaymentsReceived, currency)}
          </div>
          <div className="text-xs text-slate-500 mt-2">
            {metrics.totalInvoiceAmount > 0
              ? `${Math.round((metrics.totalPaymentsReceived / metrics.totalInvoiceAmount) * 100)}% of total invoice value`
              : 'No billed invoices in period'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Pending Payments</div>
          <div className="font-mono text-2xl font-semibold text-indigo-700 mt-2 tabular-nums">
            {formatCurrency(metrics.pendingPayments, currency)}
          </div>
          <div className="text-xs text-slate-500 mt-2">
            {metrics.overdueInvoices} overdue ({formatCurrency(metrics.overdueAmount, currency)})
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Successfully Reconciled Records</div>
          <div className="font-mono text-2xl font-semibold text-emerald-700 mt-2 tabular-nums">
            {metrics.reconciledCount}
          </div>
          <div className="text-xs text-slate-500 mt-2">
            {metrics.partialCount} partial · {metrics.reviewCount} need review
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Unmatched Transactions</div>
          <div className="font-mono text-2xl font-semibold text-red-700 mt-2 tabular-nums">
            {metrics.unmatchedTxnCount}
          </div>
          <div className="text-xs text-slate-500 mt-2">
            {metrics.duplicateCount} duplicate alerts · Ledger net {formatCurrency(Math.abs(metrics.netLedgerBalance), currency)}
          </div>
        </div>
      </div>

      {/* 6 Advanced Accounts Payable & Controls Cards */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-slate-900">Accounts Payable &amp; Risk Controls</h2>
          <span className="text-[11px] text-slate-500">Click any metric to inspect queue</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => setActiveRoute('approvals')}
            className="text-left bg-white border border-slate-200 hover:border-indigo-300 rounded-xl p-4 transition-colors cursor-pointer"
          >
            <div className="text-xs font-medium text-slate-500">Pending Approvals</div>
            <div className="font-mono text-xl font-bold text-amber-700 mt-1 tabular-nums">{metrics.pendingApprovals}</div>
            <div className="text-[11px] text-slate-500 mt-1">Invoices awaiting manager sign-off</div>
          </button>

          <button
            type="button"
            onClick={() => setActiveRoute('vendors')}
            className="text-left bg-white border border-slate-200 hover:border-indigo-300 rounded-xl p-4 transition-colors cursor-pointer"
          >
            <div className="text-xs font-medium text-slate-500">Vendor Outstanding</div>
            <div className="font-mono text-xl font-bold text-indigo-700 mt-1 tabular-nums">
              {formatCurrency(metrics.vendorOutstanding, currency)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">Net of credit/debit notes across {vendors.length} vendors</div>
          </button>

          <button
            type="button"
            onClick={() => setActiveRoute('anomalies')}
            className="text-left bg-white border border-slate-200 hover:border-indigo-300 rounded-xl p-4 transition-colors cursor-pointer"
          >
            <div className="text-xs font-medium text-slate-500">Duplicate Invoice Alerts</div>
            <div className="font-mono text-xl font-bold text-red-700 mt-1 tabular-nums">{metrics.duplicateInvoiceAlerts}</div>
            <div className="text-[11px] text-slate-500 mt-1">Open flags queued for human review</div>
          </button>

          <button
            type="button"
            onClick={() => setActiveRoute('three_way')}
            className="text-left bg-white border border-slate-200 hover:border-indigo-300 rounded-xl p-4 transition-colors cursor-pointer"
          >
            <div className="text-xs font-medium text-slate-500">Purchase Order Mismatches</div>
            <div className="font-mono text-xl font-bold text-red-700 mt-1 tabular-nums">{metrics.poMismatches}</div>
            <div className="text-[11px] text-slate-500 mt-1">Qty, price, or amount 3-way variances</div>
          </button>

          <button
            type="button"
            onClick={() => setActiveRoute('invoices')}
            className="text-left bg-white border border-slate-200 hover:border-indigo-300 rounded-xl p-4 transition-colors cursor-pointer"
          >
            <div className="text-xs font-medium text-slate-500">Upcoming Payments (14d)</div>
            <div className="font-mono text-xl font-bold text-slate-900 mt-1 tabular-nums">
              {formatCurrency(metrics.upcomingPayments, currency)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">{metrics.upcomingCount} invoice(s) due soon</div>
          </button>

          <button
            type="button"
            onClick={() => setActiveRoute('reconciliation')}
            className="text-left bg-white border border-slate-200 hover:border-indigo-300 rounded-xl p-4 transition-colors cursor-pointer"
          >
            <div className="text-xs font-medium text-slate-500">Reconciliation Exceptions</div>
            <div className="font-mono text-xl font-bold text-amber-700 mt-1 tabular-nums">{metrics.reconciliationExceptions}</div>
            <div className="text-[11px] text-slate-500 mt-1">Mismatches, pending reviews &amp; duplicates</div>
          </button>
        </div>
      </section>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">Monthly Billing vs Settled Payments</h3>
              <p className="text-xs text-slate-500 mt-0.5">Aggregated by invoice issue date</p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-indigo-600" /> Billed
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" /> Settled
              </span>
            </div>
          </div>
          <div className="h-72 w-full">
            {monthlySeries.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-500">
                No invoice activity in the selected range.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={monthlySeries} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="billedFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4F46E5" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#4F46E5" stopOpacity={0.01} />
                    </linearGradient>
                    <linearGradient id="paidFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#16A34A" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#16A34A" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis
                    tickFormatter={(v) => formatCompactCurrency(v, currency)}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    width={64}
                  />
                  <Tooltip
                    formatter={(val: unknown, name: unknown) => [
                      formatCurrency(Number(val) || 0, currency),
                      name === 'billed' ? 'Invoiced' : 'Settled',
                    ]}
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: 'none',
                      borderRadius: '8px',
                      color: '#F8FAFC',
                      fontSize: '12px',
                    }}
                    itemStyle={{ color: '#F8FAFC' }}
                  />
                  <Area type="monotone" dataKey="billed" stroke="#4F46E5" strokeWidth={2} fill="url(#billedFill)" />
                  <Area type="monotone" dataKey="paid" stroke="#16A34A" strokeWidth={2} fill="url(#paidFill)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">Payment Status Breakdown</h3>
            <p className="text-xs text-slate-500 mt-0.5">Distribution across {metrics.totalInvoices} invoices</p>
          </div>
          <div className="h-52 w-full mt-2">
            {statusSeries.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-500">No data</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusSeries}
                    cx="50%"
                    cy="50%"
                    innerRadius={54}
                    outerRadius={80}
                    paddingAngle={2}
                    dataKey="value"
                  >
                    {statusSeries.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(val: unknown) => [`${val} invoice(s)`, 'Count']}
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: 'none',
                      borderRadius: '8px',
                      color: '#F8FAFC',
                      fontSize: '12px',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
          <div className="space-y-2 mt-2 pt-3 border-t border-slate-100">
            {statusSeries.map((s) => (
              <div key={s.name} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: s.color }} />
                  {s.name}
                </span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">{s.value}</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Reconciliation Summary Strip */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <div>
              <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                {metrics.reconciledCount} Matched
              </div>
              <div className="text-xs text-slate-500">Auto-approved or verified</div>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <Clock className="w-5 h-5 text-amber-600 shrink-0" />
            <div>
              <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                {metrics.reviewCount} Need Review
              </div>
              <div className="text-xs text-slate-500">Partial, TDS, or uncertain</div>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
            <div>
              <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                {metrics.duplicateCount} Duplicates · {metrics.unmatchedTxnCount} Unmatched Txns
              </div>
              <div className="text-xs text-slate-500">Investigate discrepancies</div>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setActiveRoute('reconciliation')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer whitespace-nowrap"
        >
          Open reconciliation workspace
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </section>

      {/* Recent Invoices & Recent Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900">Recent Invoices</h3>
            <button
              type="button"
              onClick={() => setActiveRoute('invoices')}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer"
            >
              View all
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs text-slate-500">
                  <th className="text-left font-medium px-5 py-2.5">Invoice</th>
                  <th className="text-left font-medium px-3 py-2.5">Vendor</th>
                  <th className="text-right font-medium px-3 py-2.5">Amount</th>
                  <th className="text-right font-medium px-5 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentInvoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-5 py-3">
                      <div className="font-mono text-xs font-medium text-slate-900">{inv.invoiceNumber}</div>
                      <div className="text-[11px] text-slate-500">{formatDate(inv.invoiceDate)}</div>
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-700 max-w-[180px] truncate">{inv.vendorName}</td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                      {formatCurrency(inv.totalAmount, inv.currency)}
                    </td>
                    <td className={`px-5 py-3 text-right text-xs font-medium whitespace-nowrap ${STATUS_TEXT[inv.status] || 'text-slate-600'}`}>
                      {inv.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900">Recent Bank Transactions</h3>
            <button
              type="button"
              onClick={() => setActiveRoute('bank')}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer"
            >
              View all
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs text-slate-500">
                  <th className="text-left font-medium px-5 py-2.5">Description</th>
                  <th className="text-right font-medium px-3 py-2.5">Amount</th>
                  <th className="text-right font-medium px-5 py-2.5">Match</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentTransactions.map((txn) => {
                  const isDebit = txn.debitAmount > 0;
                  const amt = isDebit ? txn.debitAmount : txn.creditAmount;
                  const matchClass =
                    txn.matchStatus === 'Matched'
                      ? 'text-emerald-700'
                      : txn.matchStatus === 'Partially Matched'
                        ? 'text-amber-700'
                        : txn.matchStatus === 'Mismatch'
                          ? 'text-red-700'
                          : 'text-slate-500';
                  return (
                    <tr key={txn.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-5 py-3 max-w-[230px]">
                        <div className="text-xs font-medium text-slate-800 truncate">{txn.description}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {txn.transactionId} · {formatDate(txn.transactionDate)}
                        </div>
                      </td>
                      <td className={`px-3 py-3 text-right font-mono text-xs font-medium tabular-nums whitespace-nowrap ${isDebit ? 'text-slate-900' : 'text-emerald-700'}`}>
                        {isDebit ? '-' : '+'}
                        {formatCurrency(amt, currency)}
                      </td>
                      <td className={`px-5 py-3 text-right text-xs font-medium whitespace-nowrap ${matchClass}`}>
                        {txn.isDuplicate ? 'Duplicate' : txn.matchStatus}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
