import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileText,
  Loader2,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { downloadSingleInvoicePdf } from '../lib/exportReports';
import { ConfirmDialog } from './ConfirmDialog';
import {
  computeInvoiceStatus,
  formatCurrency,
  formatDate,
  isValidGstin,
  todayIso,
} from '../lib/formatters';
import type { CurrencyCode, Invoice, InvoiceStatus } from '../types/finance';

interface EditableInvoiceDraft {
  id?: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  vendorName: string;
  customerName: string;
  gstin: string;
  subtotal: string;
  gstRate: string;
  taxAmount: string;
  totalAmount: string;
  paidAmount: string;
  currency: CurrencyCode;
  paymentTerms: string;
  category: string;
  status: InvoiceStatus;
  source: 'manual' | 'ai_extracted' | 'demo';
  fileName: string;
  poNumber: string;
  notes: string;
}

function emptyDraft(companyName: string, currency: CurrencyCode, gstRate: number): EditableInvoiceDraft {
  const today = todayIso();
  const due = new Date();
  due.setDate(due.getDate() + 30);
  return {
    invoiceNumber: '',
    invoiceDate: today,
    dueDate: due.toISOString().slice(0, 10),
    vendorName: '',
    customerName: companyName || '',
    gstin: '',
    subtotal: '0',
    gstRate: String(gstRate),
    taxAmount: '0',
    totalAmount: '0',
    paidAmount: '0',
    currency,
    paymentTerms: 'Net 30',
    category: 'IT Services',
    status: 'Unpaid',
    source: 'manual',
    fileName: '',
    poNumber: '',
    notes: '',
  };
}

function invoiceToDraft(inv: Invoice): EditableInvoiceDraft {
  return {
    id: inv.id,
    invoiceNumber: inv.invoiceNumber,
    invoiceDate: inv.invoiceDate,
    dueDate: inv.dueDate,
    vendorName: inv.vendorName,
    customerName: inv.customerName,
    gstin: inv.gstin,
    subtotal: String(inv.subtotal),
    gstRate: String(inv.gstRate),
    taxAmount: String(inv.taxAmount),
    totalAmount: String(inv.totalAmount),
    paidAmount: String(inv.paidAmount),
    currency: inv.currency,
    paymentTerms: inv.paymentTerms,
    category: inv.category,
    status: inv.status,
    source: inv.source,
    fileName: inv.fileName,
    poNumber: inv.poNumber || '',
    notes: inv.notes,
  };
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Could not read file ${file.name}`));
    reader.readAsDataURL(file);
  });
}

const STATUS_FILTERS: ('All' | InvoiceStatus)[] = [
  'All',
  'Paid',
  'Partially Paid',
  'Unpaid',
  'Overdue',
  'Pending Verification',
];

const STATUS_COLOR: Record<InvoiceStatus, string> = {
  Paid: 'text-emerald-700',
  'Partially Paid': 'text-amber-700',
  Unpaid: 'text-indigo-700',
  Overdue: 'text-red-700',
  'Pending Verification': 'text-slate-600',
};

export function InvoicesView() {
  const { invoices, purchaseOrders, profile, addInvoice, updateInvoice, deleteInvoice, setActiveRoute, showToast, aiConfigured } = useApp();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | InvoiceStatus>('All');
  const [vendorFilter, setVendorFilter] = useState('All');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [dragActive, setDragActive] = useState(false);

  const [extractingFiles, setExtractingFiles] = useState<string[]>([]);
  const [extractionQueue, setExtractionQueue] = useState<EditableInvoiceDraft[]>([]);
  const [extractionError, setExtractionError] = useState('');

  const [draft, setDraft] = useState<EditableInvoiceDraft | null>(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [viewingInvoice, setViewingInvoice] = useState<Invoice | null>(null);
  const [confirmDeleteInv, setConfirmDeleteInv] = useState<Invoice | null>(null);

  const vendorOptions = useMemo(
    () => Array.from(new Set(invoices.map((i) => i.vendorName).filter(Boolean))).sort(),
    [invoices]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices
      .filter((inv) => {
        if (statusFilter !== 'All' && inv.status !== statusFilter) return false;
        if (vendorFilter !== 'All' && inv.vendorName !== vendorFilter) return false;
        if (dateFrom && inv.invoiceDate < dateFrom) return false;
        if (dateTo && inv.invoiceDate > dateTo) return false;
        if (!q) return true;
        return (
          inv.invoiceNumber.toLowerCase().includes(q) ||
          inv.vendorName.toLowerCase().includes(q) ||
          inv.gstin.toLowerCase().includes(q) ||
          inv.category.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate));
  }, [invoices, search, statusFilter, vendorFilter, dateFrom, dateTo]);

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const allowed = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'];
    const valid = files.filter((f) => {
      if (!allowed.includes(f.type)) {
        showToast(`Unsupported file "${f.name}". Upload PDF, JPG, or PNG only.`, 'warning');
        return false;
      }
      if (f.size > 12 * 1024 * 1024) {
        showToast(`"${f.name}" exceeds the 12MB size limit.`, 'warning');
        return false;
      }
      return true;
    });

    if (valid.length === 0) return;
    setExtractionError('');
    setExtractingFiles(valid.map((f) => f.name));

    const extractedDrafts: EditableInvoiceDraft[] = [];

    for (const file of valid) {
      try {
        const base64Data = await readFileAsBase64(file);
        const resp = await fetch('/api/extract-invoice', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: file.name,
            mimeType: file.type,
            base64Data,
          }),
        });
        const payload = await resp.json();
        if (!resp.ok) {
          throw new Error(payload?.error || `Failed to extract ${file.name}`);
        }
        const d = payload.data;
        extractedDrafts.push({
          invoiceNumber: d.invoiceNumber || `INV-${Date.now().toString().slice(-5)}`,
          invoiceDate: d.invoiceDate || todayIso(),
          dueDate: d.dueDate || todayIso(),
          vendorName: d.vendorName || '',
          customerName: d.customerName || profile.companyName || '',
          gstin: d.gstin || '',
          subtotal: d.subtotal !== null && d.subtotal !== undefined ? String(d.subtotal) : '',
          gstRate: d.gstRate !== null && d.gstRate !== undefined ? String(d.gstRate) : '',
          taxAmount: d.taxAmount !== null && d.taxAmount !== undefined ? String(d.taxAmount) : '',
          totalAmount: d.totalAmount !== null && d.totalAmount !== undefined ? String(d.totalAmount) : '',
          paidAmount: '0',
          currency: (d.currency as CurrencyCode) || profile.currency,
          paymentTerms: d.paymentTerms || 'Net 30',
          category: d.category || 'General',
          status: 'Pending Verification',
          source: 'ai_extracted',
          fileName: file.name,
          poNumber: '',
          notes: d.notes || 'Extracted via Gemini OCR — please verify before saving.',
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : `Failed to process ${file.name}`;
        setExtractionError(message);
        showToast(message, 'error');
      }
    }

    setExtractingFiles([]);
    if (extractedDrafts.length > 0) {
      const [first, ...rest] = extractedDrafts;
      setDraft(first);
      setExtractionQueue(rest);
      showToast(
        `Extracted ${extractedDrafts.length} invoice${extractedDrafts.length > 1 ? 's' : ''}. Review and verify details before saving.`,
        'success'
      );
    }
  };

  const recalcFromSubtotal = (subStr: string, rateStr: string) => {
    const sub = Math.max(0, Number(subStr) || 0);
    const rate = Math.max(0, Math.min(100, Number(rateStr) || 0));
    const tax = Number(((sub * rate) / 100).toFixed(2));
    const total = Number((sub + tax).toFixed(2));
    return { taxAmount: String(tax), totalAmount: String(total) };
  };

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setFormError('');

    if (!draft.invoiceNumber.trim()) {
      setFormError('Invoice number is required.');
      return;
    }
    if (!draft.vendorName.trim()) {
      setFormError('Vendor name is required.');
      return;
    }
    if (draft.gstin && !isValidGstin(draft.gstin)) {
      setFormError('GSTIN format is invalid. Expected 15-character Indian GSTIN (e.g., 27AABCU9603R1ZM).');
      return;
    }
    const subtotal = Math.max(0, Number(draft.subtotal) || 0);
    const taxAmount = Math.max(0, Number(draft.taxAmount) || 0);
    const gstRate = Math.max(0, Math.min(100, Number(draft.gstRate) || 0));
    const totalAmount = Math.max(0, Number(draft.totalAmount) || 0);
    const paidAmount = Math.max(0, Number(draft.paidAmount) || 0);

    if (totalAmount <= 0) {
      setFormError('Total invoice amount must be greater than zero.');
      return;
    }
    if (draft.dueDate < draft.invoiceDate) {
      setFormError('Due date cannot be earlier than the invoice date.');
      return;
    }

    const computedStatus =
      draft.source === 'ai_extracted' && draft.status === 'Pending Verification'
        ? 'Unpaid'
        : computeInvoiceStatus({ totalAmount, paidAmount, dueDate: draft.dueDate, status: draft.status });

    setSaving(true);
    try {
      const payload = {
        invoiceNumber: draft.invoiceNumber.trim(),
        invoiceDate: draft.invoiceDate,
        dueDate: draft.dueDate,
        vendorName: draft.vendorName.trim(),
        customerName: draft.customerName.trim(),
        gstin: draft.gstin.trim().toUpperCase(),
        subtotal: Number(subtotal.toFixed(2)),
        taxAmount: Number(taxAmount.toFixed(2)),
        gstRate,
        totalAmount: Number(totalAmount.toFixed(2)),
        paidAmount: Number(paidAmount.toFixed(2)),
        currency: draft.currency,
        paymentTerms: draft.paymentTerms.trim() || 'Net 30',
        category: draft.category.trim() || 'General',
        status: computedStatus,
        source: draft.source,
        fileName: draft.fileName,
        poNumber: draft.poNumber.trim() || undefined,
        notes: draft.notes.trim(),
      };

      if (draft.id) {
        await updateInvoice(draft.id, payload);
      } else {
        await addInvoice(payload);
      }

      if (extractionQueue.length > 0) {
        const [next, ...rest] = extractionQueue;
        setDraft(next);
        setExtractionQueue(rest);
      } else {
        setDraft(null);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Drag-and-Drop AI OCR Upload Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          if (e.dataTransfer.files?.length) {
            handleFilesSelected(e.dataTransfer.files);
          }
        }}
        className={`bg-white border-2 border-dashed rounded-xl p-6 transition-colors ${
          dragActive ? 'border-indigo-600 bg-indigo-50/40' : 'border-slate-300 hover:border-slate-400'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              {extractingFiles.length > 0 ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <Upload className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">
                {extractingFiles.length > 0
                  ? `Extracting ${extractingFiles.length} file${extractingFiles.length > 1 ? 's' : ''} with Gemini OCR...`
                  : 'Upload invoices for automatic AI extraction'}
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Drag and drop multiple PDF, JPG, or PNG invoices (max 12MB each). Extracted GST, vendor, and totals open in an editable verification form.
              </p>
              {!aiConfigured && (
                <p className="text-xs text-amber-700 mt-1.5 font-medium">
                  AI extraction key not configured on server — manual entry remains fully available.
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={extractingFiles.length > 0}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Select Files
            </button>
            <button
              type="button"
              onClick={() => setActiveRoute('documents')}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              Side-by-Side OCR
            </button>
            <button
              type="button"
              onClick={() => {
                setFormError('');
                setDraft(emptyDraft(profile.companyName, profile.currency, profile.defaultGstRate));
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Manual
            </button>
          </div>
        </div>

        {extractionError && (
          <div className="mt-4 flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{extractionError}</span>
          </div>
        )}
      </div>

      {/* Filters & Search Toolbar */}
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice #, vendor, GSTIN..."
              className="w-full pl-9 pr-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
            />
          </div>
          <select
            value={vendorFilter}
            onChange={(e) => setVendorFilter(e.target.value)}
            aria-label="Filter by vendor"
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
          >
            <option value="All">All Vendors</option>
            {vendorOptions.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Filter invoices from date"
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Filter invoices to date"
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
          />
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-1 md:pb-0">
          {STATUS_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                statusFilter === st
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Invoices Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                <th className="text-left font-medium px-5 py-3">Invoice #</th>
                <th className="text-left font-medium px-3 py-3">Vendor</th>
                <th className="text-left font-medium px-3 py-3">Issue / Due</th>
                <th className="text-right font-medium px-3 py-3">GST</th>
                <th className="text-right font-medium px-3 py-3">Total</th>
                <th className="text-right font-medium px-3 py-3">Paid</th>
                <th className="text-left font-medium px-3 py-3">Status</th>
                <th className="text-right font-medium px-5 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-sm text-slate-500">
                    No invoices match your search or filter.
                  </td>
                </tr>
              ) : (
                filtered.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-5 py-3">
                      <div className="font-mono text-xs font-semibold text-slate-900">{inv.invoiceNumber}</div>
                      <div className="text-[11px] text-slate-500">
                        {inv.source === 'ai_extracted' ? 'AI Extracted' : inv.source === 'demo' ? 'Demo' : 'Manual'}
                        {inv.poNumber ? ` · ${inv.poNumber}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-3 max-w-[220px]">
                      <div className="text-xs font-medium text-slate-900 truncate">{inv.vendorName}</div>
                      <div className="text-[11px] font-mono text-slate-500 truncate">{inv.gstin || 'No GSTIN'}</div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-xs">
                      <div className="text-slate-700">{formatDate(inv.invoiceDate)}</div>
                      <div className="text-[11px] text-slate-500">Due {formatDate(inv.dueDate)}</div>
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatCurrency(inv.taxAmount, inv.currency)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      <div>{formatCurrency(inv.totalAmount, inv.currency)}</div>
                      {((inv.creditAdjustedAmount || 0) > 0 || (inv.debitAdjustedAmount || 0) > 0) && (
                        <div className="text-[10px] font-medium text-indigo-600">
                          Net {formatCurrency(Math.max(0, inv.totalAmount - (inv.creditAdjustedAmount || 0) + (inv.debitAdjustedAmount || 0)), inv.currency)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs text-emerald-700 tabular-nums whitespace-nowrap">
                      {formatCurrency(inv.paidAmount, inv.currency)}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className={`text-xs font-semibold ${STATUS_COLOR[inv.status]}`}>{inv.status}</div>
                      <div
                        className={`text-[10px] font-medium mt-0.5 ${
                          (inv.approvalStatus || 'Pending Approval') === 'Approved'
                            ? 'text-emerald-700'
                            : inv.approvalStatus === 'Rejected'
                              ? 'text-red-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {inv.approvalStatus || 'Pending Approval'}
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          title="View details"
                          onClick={() => setViewingInvoice(inv)}
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Edit invoice"
                          onClick={() => {
                            setFormError('');
                            setDraft(invoiceToDraft(inv));
                          }}
                          className="p-1.5 text-slate-500 hover:text-indigo-700 hover:bg-indigo-50 rounded-md cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Download PDF"
                          onClick={() => downloadSingleInvoicePdf(inv, profile.companyName)}
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Delete invoice"
                          onClick={() => setConfirmDeleteInv(inv)}
                          className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit / Verify Extracted Invoice Modal */}
      {draft && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl shadow-xl my-8 overflow-hidden animate-slide-up">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  {draft.id
                    ? `Edit Invoice ${draft.invoiceNumber}`
                    : draft.source === 'ai_extracted'
                      ? 'Verify AI-Extracted Invoice'
                      : 'Add New Invoice'}
                </h3>
                {draft.fileName && (
                  <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5" /> {draft.fileName}
                    {extractionQueue.length > 0 && ` · ${extractionQueue.length} more queued`}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setDraft(null);
                  setExtractionQueue([]);
                }}
                aria-label="Close modal"
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveDraft} className="p-6 space-y-4 max-h-[78vh] overflow-y-auto">
              {formError && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Number *</label>
                  <input
                    type="text"
                    value={draft.invoiceNumber}
                    onChange={(e) => setDraft({ ...draft, invoiceNumber: e.target.value })}
                    placeholder="INV-2026-201"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Vendor GSTIN</label>
                  <input
                    type="text"
                    value={draft.gstin}
                    onChange={(e) => setDraft({ ...draft, gstin: e.target.value.toUpperCase() })}
                    placeholder="27AABCU9603R1ZM"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Vendor Name *</label>
                  <input
                    type="text"
                    value={draft.vendorName}
                    onChange={(e) => setDraft({ ...draft, vendorName: e.target.value })}
                    placeholder="Tata Consultancy Services"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Customer Name</label>
                  <input
                    type="text"
                    value={draft.customerName}
                    onChange={(e) => setDraft({ ...draft, customerName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Date *</label>
                  <input
                    type="date"
                    value={draft.invoiceDate}
                    onChange={(e) => setDraft({ ...draft, invoiceDate: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Due Date *</label>
                  <input
                    type="date"
                    value={draft.dueDate}
                    onChange={(e) => setDraft({ ...draft, dueDate: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Subtotal</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={draft.subtotal}
                    onChange={(e) => {
                      const next = recalcFromSubtotal(e.target.value, draft.gstRate);
                      setDraft({ ...draft, subtotal: e.target.value, ...next });
                    }}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">GST Rate %</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={draft.gstRate}
                    onChange={(e) => {
                      const next = recalcFromSubtotal(draft.subtotal, e.target.value);
                      setDraft({ ...draft, gstRate: e.target.value, ...next });
                    }}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tax / GST Amt</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={draft.taxAmount}
                    onChange={(e) => {
                      const tax = Math.max(0, Number(e.target.value) || 0);
                      const sub = Math.max(0, Number(draft.subtotal) || 0);
                      setDraft({ ...draft, taxAmount: e.target.value, totalAmount: String((sub + tax).toFixed(2)) });
                    }}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Total Amount *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={draft.totalAmount}
                    onChange={(e) => setDraft({ ...draft, totalAmount: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono font-semibold border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Payment Terms</label>
                  <input
                    type="text"
                    value={draft.paymentTerms}
                    onChange={(e) => setDraft({ ...draft, paymentTerms: e.target.value })}
                    placeholder="Net 30"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <input
                    type="text"
                    value={draft.category}
                    onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Currency</label>
                  <select
                    value={draft.currency}
                    onChange={(e) => setDraft({ ...draft, currency: e.target.value as CurrencyCode })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-indigo-600"
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Purchase Order Number (Optional)</label>
                <input
                  type="text"
                  list="ledgerlens-po-options"
                  value={draft.poNumber}
                  onChange={(e) => setDraft({ ...draft, poNumber: e.target.value.toUpperCase() })}
                  placeholder="PO-2026-001"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                />
                <datalist id="ledgerlens-po-options">
                  {purchaseOrders.map((po) => (
                    <option key={po.id} value={po.poNumber}>
                      {po.vendorName} — {formatCurrency(po.totalAmount, po.currency)}
                    </option>
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={draft.notes}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setDraft(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {saving ? 'Saving...' : draft.id ? 'Update Invoice' : 'Verify & Save Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Invoice Detail Slide-over Modal */}
      {viewingInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex justify-end">
          <div className="bg-white w-full max-w-md h-full shadow-2xl flex flex-col animate-slide-up">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <div className="font-mono text-base font-bold text-slate-900">{viewingInvoice.invoiceNumber}</div>
                <div className={`text-xs font-semibold mt-0.5 ${STATUS_COLOR[viewingInvoice.status]}`}>
                  {viewingInvoice.status}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingInvoice(null)}
                aria-label="Close details"
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-sm">
              <div className="space-y-2 pb-4 border-b border-slate-100">
                <div className="text-xs text-slate-500">Vendor</div>
                <div className="font-semibold text-slate-900">{viewingInvoice.vendorName}</div>
                <div className="font-mono text-xs text-slate-600">GSTIN: {viewingInvoice.gstin || 'Not provided'}</div>
              </div>
              <div className="grid grid-cols-2 gap-4 pb-4 border-b border-slate-100">
                <div>
                  <div className="text-xs text-slate-500">Invoice Date</div>
                  <div className="font-medium text-slate-900 mt-0.5">{formatDate(viewingInvoice.invoiceDate)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Due Date</div>
                  <div className="font-medium text-slate-900 mt-0.5">{formatDate(viewingInvoice.dueDate)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Payment Terms</div>
                  <div className="font-medium text-slate-900 mt-0.5">{viewingInvoice.paymentTerms}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Category</div>
                  <div className="font-medium text-slate-900 mt-0.5">{viewingInvoice.category}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">PO Number</div>
                  <div className="font-mono text-xs font-medium text-slate-900 mt-0.5">
                    {viewingInvoice.poNumber || 'Not linked'}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Approval Status</div>
                  <div
                    className={`text-xs font-semibold mt-0.5 ${
                      (viewingInvoice.approvalStatus || 'Pending Approval') === 'Approved'
                        ? 'text-emerald-700'
                        : viewingInvoice.approvalStatus === 'Rejected'
                          ? 'text-red-700'
                          : 'text-amber-700'
                    }`}
                  >
                    {viewingInvoice.approvalStatus || 'Pending Approval'}
                  </div>
                </div>
                {viewingInvoice.rejectionReason && (
                  <div className="col-span-2 bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-xs text-red-800">
                    <span className="font-semibold">Rejection reason:</span> {viewingInvoice.rejectionReason}
                  </div>
                )}
              </div>
              <div className="space-y-2 pb-4 border-b border-slate-100">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">{formatCurrency(viewingInvoice.subtotal, viewingInvoice.currency, 2)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>GST ({viewingInvoice.gstRate}%)</span>
                  <span className="font-mono tabular-nums">{formatCurrency(viewingInvoice.taxAmount, viewingInvoice.currency, 2)}</span>
                </div>
                <div className="flex justify-between font-semibold text-slate-900 pt-2 border-t border-slate-100">
                  <span>Original Total</span>
                  <span className="font-mono tabular-nums">{formatCurrency(viewingInvoice.totalAmount, viewingInvoice.currency, 2)}</span>
                </div>
                {(viewingInvoice.creditAdjustedAmount || 0) > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Credit Note Adjustment</span>
                    <span className="font-mono tabular-nums">
                      -{formatCurrency(viewingInvoice.creditAdjustedAmount || 0, viewingInvoice.currency, 2)}
                    </span>
                  </div>
                )}
                {(viewingInvoice.debitAdjustedAmount || 0) > 0 && (
                  <div className="flex justify-between text-amber-700">
                    <span>Debit Note Adjustment</span>
                    <span className="font-mono tabular-nums">
                      +{formatCurrency(viewingInvoice.debitAdjustedAmount || 0, viewingInvoice.currency, 2)}
                    </span>
                  </div>
                )}
                {((viewingInvoice.creditAdjustedAmount || 0) > 0 || (viewingInvoice.debitAdjustedAmount || 0) > 0) && (
                  <div className="flex justify-between font-semibold text-slate-900">
                    <span>Adjusted Net Payable</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrency(
                        Math.max(
                          0,
                          viewingInvoice.totalAmount -
                            (viewingInvoice.creditAdjustedAmount || 0) +
                            (viewingInvoice.debitAdjustedAmount || 0)
                        ),
                        viewingInvoice.currency,
                        2
                      )}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-emerald-700 font-medium">
                  <span>Paid Amount</span>
                  <span className="font-mono tabular-nums">{formatCurrency(viewingInvoice.paidAmount, viewingInvoice.currency, 2)}</span>
                </div>
                <div className="flex justify-between text-indigo-700 font-semibold">
                  <span>Balance Pending</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(
                      Math.max(
                        0,
                        viewingInvoice.totalAmount -
                          (viewingInvoice.creditAdjustedAmount || 0) +
                          (viewingInvoice.debitAdjustedAmount || 0) -
                          viewingInvoice.paidAmount
                      ),
                      viewingInvoice.currency,
                      2
                    )}
                  </span>
                </div>
              </div>
              {viewingInvoice.notes && (
                <div>
                  <div className="text-xs text-slate-500 mb-1">Notes</div>
                  <p className="text-xs text-slate-700 leading-relaxed">{viewingInvoice.notes}</p>
                </div>
              )}
            </div>
            <div className="p-4 border-t border-slate-200 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => downloadSingleInvoicePdf(viewingInvoice, profile.companyName)}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Download PDF
              </button>
              <button
                type="button"
                onClick={() => {
                  const inv = viewingInvoice;
                  setViewingInvoice(null);
                  setDraft(invoiceToDraft(inv));
                }}
                className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Edit
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeleteInv)}
        title="Delete Invoice"
        description={`Are you sure you want to permanently delete invoice ${confirmDeleteInv?.invoiceNumber || ''} (${confirmDeleteInv?.vendorName || ''})? Related reconciliation matches will also be cleared.`}
        confirmLabel="Delete Invoice"
        onCancel={() => setConfirmDeleteInv(null)}
        onConfirm={async () => {
          if (confirmDeleteInv) await deleteInvoice(confirmDeleteInv.id);
          setConfirmDeleteInv(null);
        }}
      />
    </div>
  );
}
