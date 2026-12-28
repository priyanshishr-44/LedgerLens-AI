import React, { useMemo, useRef, useState } from 'react';
import { AlertCircle, Bot, Loader2, Send, User } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrency } from '../lib/formatters';
import type { CurrencyCode } from '../types/finance';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  error?: boolean;
}

const SUGGESTED_QUESTIONS = [
  'Which POs have 3-way match discrepancies?',
  'Which invoices are pending approval?',
  'Summarize open anomalies flagged for review.',
  'Which invoices are overdue?',
  'Which transactions are unmatched?',
  'What is our total pending payment balance?',
  'Which vendors have the highest pending exposure?',
  'Summarize active credit and debit notes.',
];

export function AssistantView() {
  const {
    invoices,
    transactions,
    paymentRecords,
    ledgerEntries,
    reconciliations,
    reconciliationRuns,
    vendors,
    purchaseOrders,
    grns,
    creditDebitNotes,
    anomalies,
    profile,
    aiConfigured,
  } = useApp();
  const rawCurrency = typeof profile.currency === 'string' ? profile.currency.trim() : '';
  const currency: CurrencyCode =
    rawCurrency === 'USD' || rawCurrency === 'EUR' || rawCurrency === 'GBP' || rawCurrency === 'INR'
      ? rawCurrency
      : 'INR';

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content: `Hello ${profile.displayName || 'there'}. I am LedgerLens AI, grounded in your live AP records (${invoices.length} invoices, ${vendors.length} vendors, ${purchaseOrders.length} POs, ${grns.length} GRNs, ${creditDebitNotes.length} credit/debit notes, ${anomalies.length} flagged review items, ${ledgerEntries.length} ledger entries, and ${transactions.length} bank transactions). Ask about 3-way mismatches, pending approvals, anomalies for human review, overdue bills, or vendor exposure.`,
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const financialContext = useMemo(() => {
    const num = (v: unknown): number => {
      const n = Number(v);
      return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
    };
    const str = (v: unknown, max = 300): string =>
      v === null || v === undefined ? '' : String(v).slice(0, max);
    const list = <T,>(arr: T[] | undefined | null): T[] =>
      Array.isArray(arr) ? arr.filter((item): item is T => Boolean(item) && typeof item === 'object') : [];

    const safeInvoices = list(invoices);
    const safeTransactions = list(transactions);
    const safePayments = list(paymentRecords);
    const safeLedger = list(ledgerEntries);
    const safeReconciliations = list(reconciliations);
    const safeRuns = list(reconciliationRuns);
    const safeVendors = list(vendors);
    const safePos = list(purchaseOrders);
    const safeGrns = list(grns);
    const safeNotes = list(creditDebitNotes);
    const safeAnomalies = list(anomalies);

    const totalBilled = num(safeInvoices.reduce((s, i) => s + num(i.totalAmount), 0));
    const totalPaid = num(safeInvoices.reduce((s, i) => s + num(i.paidAmount), 0));
    const totalPending = num(safeInvoices.reduce((s, i) => s + Math.max(0, num(i.totalAmount) - num(i.paidAmount)), 0));
    const totalNetOutstanding = num(
      safeInvoices.reduce(
        (s, i) => s + Math.max(0, num(i.totalAmount) - num(i.creditAdjustedAmount) + num(i.debitAdjustedAmount) - num(i.paidAmount)),
        0
      )
    );
    const overdueCount = safeInvoices.filter((i) => i.status === 'Overdue').length;
    const partiallyPaidCount = safeInvoices.filter((i) => i.status === 'Partially Paid').length;
    const pendingApprovalCount = safeInvoices.filter(
      (i) => (i.approvalStatus || 'Pending Approval') === 'Pending Approval'
    ).length;
    const duplicateCount = safeTransactions.filter((t) => Boolean(t.isDuplicate)).length;
    const unmatchedTxnCount = safeTransactions.filter((t) => !t.isDuplicate && t.matchStatus === 'Unmatched').length;
    const openAnomalyCount = safeAnomalies.filter((a) => a.reviewStatus === 'Open').length;
    const verifiedPaymentCount = safePayments.filter((p) => p.verificationStatus === 'Verified').length;
    const pendingPaymentCount = safePayments.filter((p) => p.verificationStatus === 'Pending Verification').length;

    return {
      currency,
      companyName: str(profile.companyName || 'Active Workspace', 160),
      asOfDate: new Date().toISOString().slice(0, 10),
      summary: {
        invoiceCount: safeInvoices.length,
        totalBilled,
        totalPaid,
        totalPending,
        totalNetOutstanding,
        overdueCount,
        partiallyPaidCount,
        pendingApprovalCount,
        vendorCount: safeVendors.length,
        poCount: safePos.length,
        grnCount: safeGrns.length,
        creditDebitNoteCount: safeNotes.length,
        openAnomalyCount,
        ledgerEntryCount: safeLedger.length,
        transactionCount: safeTransactions.length,
        paymentRecordCount: safePayments.length,
        verifiedPaymentCount,
        pendingPaymentCount,
        duplicateCount,
        unmatchedTxnCount,
        reconciliationCount: safeReconciliations.length,
        reconciliationRunCount: safeRuns.length,
      },
      invoices: safeInvoices.slice(0, 100).map((i) => ({
        invoiceNumber: str(i.invoiceNumber, 80),
        vendorName: str(i.vendorName, 160),
        poNumber: str(i.poNumber, 64),
        approvalStatus: str(i.approvalStatus || 'Pending Approval', 40),
        rejectionReason: str(i.rejectionReason, 300),
        invoiceDate: str(i.invoiceDate, 30),
        dueDate: str(i.dueDate, 30),
        subtotal: num(i.subtotal),
        taxAmount: num(i.taxAmount),
        gstRate: num(i.gstRate),
        totalAmount: num(i.totalAmount),
        creditAdjustedAmount: num(i.creditAdjustedAmount),
        debitAdjustedAmount: num(i.debitAdjustedAmount),
        paidAmount: num(i.paidAmount),
        pendingAmount: Math.max(
          0,
          num(num(i.totalAmount) - num(i.creditAdjustedAmount) + num(i.debitAdjustedAmount) - num(i.paidAmount))
        ),
        status: str(i.status, 40),
        category: str(i.category, 80),
      })),
      vendors: safeVendors.slice(0, 100).map((v) => ({
        name: str(v.name, 160),
        gstin: str(v.gstin, 30),
        category: str(v.category, 80),
        email: str(v.email, 160),
        status: str(v.status, 30),
        gstinVerification: 'unverified (no external GST integration configured)',
      })),
      purchaseOrders: safePos.slice(0, 100).map((po) => ({
        poNumber: str(po.poNumber, 64),
        vendorName: str(po.vendorName, 160),
        poDate: str(po.poDate, 30),
        totalAmount: num(po.totalAmount),
        status: str(po.status, 40),
        lineItemCount: Array.isArray(po.lineItems) ? po.lineItems.length : 0,
      })),
      grns: safeGrns.slice(0, 100).map((g) => ({
        grnNumber: str(g.grnNumber, 64),
        poNumber: str(g.poNumber, 64),
        vendorName: str(g.vendorName, 160),
        receivedDate: str(g.receivedDate, 30),
        receivedBy: str(g.receivedBy, 120),
        totalReceivedAmount: num(g.totalReceivedAmount),
        itemsReceived: Array.isArray(g.lineItems)
          ? g.lineItems.map((it) => ({ description: str(it?.description, 160), qty: num(it?.receivedQty) }))
          : [],
      })),
      creditDebitNotes: safeNotes.slice(0, 100).map((n) => ({
        noteNumber: str(n.noteNumber, 64),
        noteType: str(n.noteType, 30),
        invoiceNumber: str(n.invoiceNumber, 64),
        vendorName: str(n.vendorName, 160),
        amount: num(n.amount),
        totalAmount: num(n.totalAmount || n.amount),
        status: str(n.status, 30),
        reason: str(n.reason, 240),
      })),
      anomalies: safeAnomalies.slice(0, 100).map((a) => ({
        type: str(a.type, 60),
        severity: str(a.severity, 30),
        title: str(a.title, 180),
        description: str(a.description, 320),
        entityType: str(a.entityType, 60),
        entityRef: str(a.entityRef, 120),
        amount: num(a.amount),
        reviewStatus: str(a.reviewStatus, 40),
      })),
      paymentRecords: safePayments.slice(0, 150).map((p) => ({
        paymentNumber: str(p.paymentNumber, 40),
        paymentDate: str(p.paymentDate, 30),
        invoiceNumber: str(p.invoiceNumber, 80),
        vendorName: str(p.vendorName, 160),
        direction: str(p.direction, 20),
        amount: num(p.amount),
        paymentMethod: str(p.paymentMethod, 40),
        referenceNumber: str(p.referenceNumber, 120),
        bankTxnRef: str(p.bankTxnRef, 80),
        verificationStatus: str(p.verificationStatus, 40),
        source: str(p.source, 40),
        notes: str(p.notes, 300),
      })),
      ledgerEntries: safeLedger.slice(0, 120).map((l) => ({
        entryCode: str(l.entryCode, 40),
        date: str(l.date, 30),
        description: str(l.description, 260),
        invoiceNumber: str(l.invoiceNumber, 80),
        counterparty: str(l.counterparty, 160),
        debit: num(l.debit),
        credit: num(l.credit),
        referenceNumber: str(l.referenceNumber, 120),
        entryType: str(l.entryType, 30),
      })),
      transactions: safeTransactions.slice(0, 120).map((t) => ({
        transactionId: str(t.transactionId, 80),
        transactionDate: str(t.transactionDate, 30),
        description: str(t.description, 260),
        debitAmount: num(t.debitAmount),
        creditAmount: num(t.creditAmount),
        transactionType: t.transactionType || (num(t.debitAmount) > 0 ? 'Debit' : 'Credit'),
        referenceNumber: str(t.referenceNumber, 80),
        isDuplicate: Boolean(t.isDuplicate),
        duplicateOfId: str(t.duplicateOfId, 80),
        matchStatus: str(t.matchStatus, 40),
      })),
      reconciliations: safeReconciliations.slice(0, 120).map((r) => ({
        invoiceNumber: str(r.invoiceNumber, 120),
        vendorName: str(r.vendorName, 160),
        invoiceAmount: num(r.invoiceAmount),
        paymentAmount: num(r.paymentAmount),
        variance: num(r.variance),
        confidence: num(r.confidence),
        matchType: str(r.matchType, 30),
        matchStatus: str(r.matchStatus, 40),
        reviewStatus: str(r.reviewStatus, 40),
        reasons: Array.isArray(r.reasons) ? r.reasons.slice(0, 10).map((rs) => str(rs, 260)) : [],
      })),
      reconciliationRuns: safeRuns.slice(0, 15).map((run) => ({
        runDate: str(run.runDate, 40),
        totalChecked: num(run.totalChecked),
        matchedCount: num(run.matchedCount),
        partialCount: num(run.partialCount),
        unmatchedCount: num(run.unmatchedCount),
        mismatchCount: num(run.mismatchCount),
        duplicateCount: num(run.duplicateCount),
        accuracyPercent: num(run.accuracyPercent),
        summaryNote: str(run.summaryNote, 300),
      })),
    };
  }, [
    invoices,
    transactions,
    paymentRecords,
    ledgerEntries,
    reconciliations,
    reconciliationRuns,
    vendors,
    purchaseOrders,
    grns,
    creditDebitNotes,
    anomalies,
    profile.companyName,
    currency,
  ]);

  const askQuestion = async (text: string) => {
    const q = text.trim().slice(0, 1500);
    if (!q || loading) return;

    const userMsg: ChatMessage = { id: `u_${Date.now()}`, role: 'user', content: q };
    const priorHistory = messages
      .filter((m) => m.id !== 'welcome' && !m.error && typeof m.content === 'string' && m.content.trim().length > 0)
      .slice(-10)
      .map((m) => ({
        role: m.role === 'user' ? ('user' as const) : ('assistant' as const),
        content: m.content.trim().slice(0, 4000),
      }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);

    try {
      const resp = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          history: priorHistory,
          financialContext,
        }),
      });

      const rawText = await resp.text();
      let data: { answer?: string; error?: string; details?: { formErrors?: string[]; fieldErrors?: Record<string, string[]> } } | null = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }

      if (!resp.ok) {
        const detailParts: string[] = [];
        if (data?.details?.fieldErrors) {
          for (const [k, errs] of Object.entries(data.details.fieldErrors)) {
            if (Array.isArray(errs) && errs.length > 0) detailParts.push(`${k}: ${errs[0]}`);
          }
        }
        const errMessage = data?.error
          ? detailParts.length > 0
            ? `${data.error} (${detailParts.join('; ')})`
            : data.error
          : `Assistant request failed (HTTP ${resp.status}).`;
        throw new Error(errMessage);
      }

      const answer = typeof data?.answer === 'string' ? data.answer.trim() : '';
      if (!answer) {
        throw new Error('The AI assistant returned an empty response. Please try again.');
      }

      setMessages((prev) => [
        ...prev,
        { id: `a_${Date.now()}`, role: 'assistant', content: answer },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Assistant request failed.';
      setMessages((prev) => [
        ...prev,
        { id: `e_${Date.now()}`, role: 'assistant', content: msg, error: true },
      ]);
    } finally {
      setLoading(false);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 80);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-fade-in">
      {/* Main Chat Container */}
      <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl flex flex-col h-[calc(100vh-11rem)] min-h-[520px] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
              <Bot className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">LedgerLens AI</h3>
              <p className="text-[11px] text-slate-500">
                Grounded in {invoices.length} invoices, {vendors.length} vendors, {purchaseOrders.length} POs &amp; {anomalies.length} review flags
              </p>
            </div>
          </div>
          {!aiConfigured && (
            <span className="text-xs font-medium text-amber-700">API key not configured</span>
          )}
        </div>

        {/* Message List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex gap-3 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              {m.role === 'assistant' && (
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                    m.error ? 'bg-red-100 text-red-700' : 'bg-slate-900 text-white'
                  }`}
                >
                  {m.error ? <AlertCircle className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
                </div>
              )}
              <div
                className={`max-w-[82%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'bg-indigo-600 text-white'
                    : m.error
                      ? 'bg-red-50 border border-red-200 text-red-800'
                      : 'bg-slate-100 text-slate-800'
                }`}
              >
                {m.content}
              </div>
              {m.role === 'user' && (
                <div className="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0 mt-0.5">
                  <User className="w-3.5 h-3.5" />
                </div>
              )}
            </div>
          ))}
          {loading && (
            <div className="flex gap-3 items-center text-xs text-slate-500">
              <div className="w-7 h-7 rounded-lg bg-slate-900 text-white flex items-center justify-center">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              </div>
              <span>Analyzing your live financial data...</span>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            askQuestion(input);
          }}
          className="p-4 border-t border-slate-200 flex items-center gap-2.5 bg-white"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about overdue invoices, duplicates, vendor balances..."
            className="flex-1 px-4 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-indigo-600"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </section>

      {/* Sidebar Context & Suggested Questions */}
      <aside className="lg:col-span-4 space-y-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h4 className="font-display text-sm font-semibold text-slate-900">Live Dataset Snapshot</h4>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Total Billed</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {formatCurrency(financialContext.summary.totalBilled, currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Settled / Paid</span>
              <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                {formatCurrency(financialContext.summary.totalPaid, currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Pending Balance</span>
              <span className="font-mono font-semibold text-indigo-700 tabular-nums">
                {formatCurrency(financialContext.summary.totalPending, currency)}
              </span>
            </div>
            <div className="flex justify-between pt-2 border-t border-slate-100">
              <span className="text-slate-500">Overdue Invoices</span>
              <span className="font-mono font-semibold text-red-700 tabular-nums">
                {financialContext.summary.overdueCount}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Duplicate Transactions</span>
              <span className="font-mono font-semibold text-red-700 tabular-nums">
                {financialContext.summary.duplicateCount}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Pending Approvals</span>
              <span className="font-mono font-semibold text-amber-700 tabular-nums">
                {financialContext.summary.pendingApprovalCount}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Open Review Flags</span>
              <span className="font-mono font-semibold text-red-700 tabular-nums">
                {financialContext.summary.openAnomalyCount}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Vendors / POs</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {financialContext.summary.vendorCount} / {financialContext.summary.poCount}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Ledger Entries</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {financialContext.summary.ledgerEntryCount}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Unmatched Transactions</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {financialContext.summary.unmatchedTxnCount}
              </span>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h4 className="font-display text-sm font-semibold text-slate-900 mb-3">Suggested Prompts</h4>
          <div className="space-y-1.5">
            {SUGGESTED_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => askQuestion(q)}
                disabled={loading}
                className="w-full text-left px-3 py-2 text-xs text-slate-700 bg-slate-50 hover:bg-indigo-50 hover:text-indigo-800 border border-slate-200/80 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
}
