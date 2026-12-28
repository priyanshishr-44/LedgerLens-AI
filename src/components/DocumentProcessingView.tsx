import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileScan,
  FileText,
  HelpCircle,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ConfirmDialog } from './ConfirmDialog';
import { PdfCanvasViewer } from './PdfCanvasViewer';
import { formatCurrency, formatDate, isValidGstin, makeSafeId, todayIso } from '../lib/formatters';
import type { CurrencyCode, FieldExtractionStatus, FieldStatusMap, UploadedDocument } from '../types/finance';

interface ExtractedFormState {
  documentId: string;
  fileName: string;
  mimeType: string;
  previewDataUrl: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  vendorName: string;
  customerName: string;
  gstin: string;
  subtotal: string;
  taxAmount: string;
  gstRate: string;
  totalAmount: string;
  paymentTerms: string;
  currency: CurrencyCode;
  category: string;
  notes: string;
  fieldStatus: FieldStatusMap;
  explicitZeroFields: {
    subtotal: boolean;
    taxAmount: boolean;
    gstRate: boolean;
    totalAmount: boolean;
  };
  inferredFields: {
    gstRate: boolean;
  };
}

const DEFAULT_FIELD_STATUS: FieldStatusMap = {
  invoiceNumber: 'missing',
  invoiceDate: 'missing',
  dueDate: 'missing',
  vendorName: 'missing',
  customerName: 'missing',
  gstin: 'missing',
  subtotal: 'missing',
  taxAmount: 'missing',
  gstRate: 'missing',
  totalAmount: 'missing',
  paymentTerms: 'missing',
};

const EMPTY_EXPLICIT_ZERO = {
  subtotal: false,
  taxAmount: false,
  gstRate: false,
  totalAmount: false,
};

function FieldBadge({
  status,
  explicitZero,
  inferred,
}: {
  status: FieldExtractionStatus;
  explicitZero?: boolean;
  inferred?: boolean;
}) {
  if (status === 'extracted') {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
        <CheckCircle2 className="w-3 h-3" />
        {explicitZero ? 'Explicit Zero' : 'Extracted'}
      </span>
    );
  }
  if (status === 'uncertain') {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700">
        <HelpCircle className="w-3 h-3" />
        {inferred ? 'Inferred (Not Printed)' : 'Uncertain'}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500">
      <AlertCircle className="w-3 h-3" /> Missing
    </span>
  );
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export function DocumentProcessingView() {
  const {
    documents,
    profile,
    aiConfigured,
    addDocumentRecord,
    updateDocumentRecord,
    deleteDocumentRecord,
    addInvoice,
    showToast,
  } = useApp();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [extractError, setExtractError] = useState('');
  const [activeDoc, setActiveDoc] = useState<ExtractedFormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<UploadedDocument | null>(null);
  const [previewOnlyDoc, setPreviewOnlyDoc] = useState<UploadedDocument | null>(null);

  const counts = useMemo(() => {
    if (!activeDoc) return { extracted: 0, uncertain: 0, missing: 0 };
    const vals = Object.values(activeDoc.fieldStatus);
    return {
      extracted: vals.filter((v) => v === 'extracted').length,
      uncertain: vals.filter((v) => v === 'uncertain').length,
      missing: vals.filter((v) => v === 'missing').length,
    };
  }, [activeDoc]);

  const mathValidation = useMemo(() => {
    if (!activeDoc) return null;
    const hasSubtotal = activeDoc.subtotal.trim() !== '';
    const hasTax = activeDoc.taxAmount.trim() !== '';
    const hasTotal = activeDoc.totalAmount.trim() !== '';
    const hasRate = activeDoc.gstRate.trim() !== '';

    const sub = hasSubtotal ? Number(activeDoc.subtotal) : NaN;
    const tax = hasTax ? Number(activeDoc.taxAmount) : NaN;
    const tot = hasTotal ? Number(activeDoc.totalAmount) : NaN;
    const rate = hasRate ? Number(activeDoc.gstRate) : NaN;

    const warnings: string[] = [];
    let isMatched: boolean | null = null;
    let summaryText = '';

    if (hasSubtotal && hasTotal && Number.isFinite(sub) && Number.isFinite(tot)) {
      const effectiveTax = hasTax && Number.isFinite(tax) ? tax : 0;
      const expected = Math.round((sub + effectiveTax + Number.EPSILON) * 100) / 100;
      const diff = Math.round((tot - expected + Number.EPSILON) * 100) / 100;

      if (Math.abs(diff) <= 0.01) {
        isMatched = true;
        summaryText = `Subtotal (${formatCurrency(sub, activeDoc.currency, 2)}) + Tax (${formatCurrency(effectiveTax, activeDoc.currency, 2)}) = Total (${formatCurrency(tot, activeDoc.currency, 2)})`;
      } else {
        isMatched = false;
        warnings.push(
          `Amount mismatch: Subtotal (${formatCurrency(sub, activeDoc.currency, 2)}) + Tax (${formatCurrency(effectiveTax, activeDoc.currency, 2)}) = ${formatCurrency(expected, activeDoc.currency, 2)}, which differs from Total (${formatCurrency(tot, activeDoc.currency, 2)}) by ${formatCurrency(Math.abs(diff), activeDoc.currency, 2)}.`
        );
      }
    }

    if (hasSubtotal && hasTax && hasRate && Number.isFinite(sub) && sub > 0 && Number.isFinite(tax) && Number.isFinite(rate)) {
      const expectedTax = Math.round(((sub * rate) / 100 + Number.EPSILON) * 100) / 100;
      if (Math.abs(expectedTax - tax) > Math.max(1, sub * 0.005)) {
        warnings.push(
          `GST rate (${rate}%) on subtotal (${formatCurrency(sub, activeDoc.currency, 2)}) calculates ${formatCurrency(expectedTax, activeDoc.currency, 2)} tax, but Tax Amount is ${formatCurrency(tax, activeDoc.currency, 2)}.`
        );
      }
    }

    return { isMatched, summaryText, warnings };
  }, [activeDoc]);

  const handleFile = async (file: File) => {
    const allowed = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'];
    if (!allowed.includes(file.type)) {
      showToast('Unsupported format. Upload PDF, JPG, JPEG, or PNG files only.', 'warning');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      showToast('File size must be under 12MB.', 'warning');
      return;
    }

    setExtractError('');
    setFormError('');
    setProcessing(true);

    const docId = makeSafeId('doc');
    let previewDataUrl = '';
    try {
      previewDataUrl = await readAsDataUrl(file);
      const resp = await fetch('/api/extract-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type,
          base64Data: previewDataUrl,
        }),
      });
      const payload = await resp.json();
      if (!resp.ok) {
        throw new Error(payload?.error || 'OCR extraction failed.');
      }

      const d = payload.data;
      const fs: FieldStatusMap = { ...DEFAULT_FIELD_STATUS, ...(d.fieldStatus || {}) };
      const fsVals = Object.values(fs);

      await addDocumentRecord({
        id: docId,
        fileName: file.name,
        mimeType: file.type,
        fileSizeBytes: file.size,
        status: 'processed',
        invoiceId: '',
        invoiceNumber: d.invoiceNumber || '',
        extractedCount: fsVals.filter((v) => v === 'extracted').length,
        uncertainCount: fsVals.filter((v) => v === 'uncertain').length,
        missingCount: fsVals.filter((v) => v === 'missing').length,
        errorMessage: '',
        uploadedDate: todayIso(),
        previewDataUrl,
      });

      setActiveDoc({
        documentId: docId,
        fileName: file.name,
        mimeType: file.type,
        previewDataUrl,
        invoiceNumber: d.invoiceNumber || '',
        invoiceDate: d.invoiceDate || '',
        dueDate: d.dueDate || '',
        vendorName: d.vendorName || '',
        customerName: d.customerName || '',
        gstin: d.gstin || '',
        subtotal: d.subtotal !== null && d.subtotal !== undefined ? String(d.subtotal) : '',
        taxAmount: d.taxAmount !== null && d.taxAmount !== undefined ? String(d.taxAmount) : '',
        gstRate: d.gstRate !== null && d.gstRate !== undefined ? String(d.gstRate) : '',
        totalAmount: d.totalAmount !== null && d.totalAmount !== undefined ? String(d.totalAmount) : '',
        paymentTerms: d.paymentTerms || '',
        currency: (d.currency as CurrencyCode) || profile.currency || 'INR',
        category: d.category || 'General',
        notes: d.notes || '',
        fieldStatus: fs,
        explicitZeroFields: { ...EMPTY_EXPLICIT_ZERO, ...(d.explicitZeroFields || {}) },
        inferredFields: { gstRate: Boolean(d.inferredFields?.gstRate) },
      });
      showToast(`Processed "${file.name}". Review extracted, uncertain, and missing fields before confirming.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Document processing failed.';
      setExtractError(msg);
      await addDocumentRecord({
        id: docId,
        fileName: file.name,
        mimeType: file.type,
        fileSizeBytes: file.size,
        status: 'failed',
        invoiceId: '',
        invoiceNumber: '',
        extractedCount: 0,
        uncertainCount: 0,
        missingCount: 11,
        errorMessage: msg.slice(0, 400),
        uploadedDate: todayIso(),
        previewDataUrl,
      });
      // Still let user inspect the uploaded file and manually fill missing fields without fabricating anything
      setActiveDoc({
        documentId: docId,
        fileName: file.name,
        mimeType: file.type,
        previewDataUrl,
        invoiceNumber: '',
        invoiceDate: '',
        dueDate: '',
        vendorName: '',
        customerName: profile.companyName || '',
        gstin: '',
        subtotal: '',
        taxAmount: '',
        gstRate: '',
        totalAmount: '',
        paymentTerms: '',
        currency: profile.currency || 'INR',
        category: 'General',
        notes: 'AI extraction unavailable — enter visible details directly from the preview on the left.',
        fieldStatus: { ...DEFAULT_FIELD_STATUS },
        explicitZeroFields: { ...EMPTY_EXPLICIT_ZERO },
        inferredFields: { gstRate: false },
      });
    } finally {
      setProcessing(false);
    }
  };

  const handleConfirmAndSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDoc) return;
    setFormError('');

    if (!activeDoc.invoiceNumber.trim()) {
      setFormError('Invoice Number is required before confirming.');
      return;
    }
    if (!activeDoc.vendorName.trim()) {
      setFormError('Vendor Name is required before confirming.');
      return;
    }
    if (!activeDoc.invoiceDate) {
      setFormError('Invoice Date is required (YYYY-MM-DD).');
      return;
    }
    if (!activeDoc.dueDate) {
      setFormError('Due Date is required (YYYY-MM-DD).');
      return;
    }
    if (activeDoc.gstin && !isValidGstin(activeDoc.gstin)) {
      setFormError('GSTIN format is invalid (expected 15-character Indian GSTIN).');
      return;
    }
    const total = Number(activeDoc.totalAmount) || 0;
    if (total <= 0) {
      setFormError('Total Amount must be greater than zero.');
      return;
    }

    setSaving(true);
    try {
      const created = await addInvoice({
        invoiceNumber: activeDoc.invoiceNumber.trim(),
        invoiceDate: activeDoc.invoiceDate,
        dueDate: activeDoc.dueDate,
        vendorName: activeDoc.vendorName.trim(),
        customerName: activeDoc.customerName.trim(),
        gstin: activeDoc.gstin.trim().toUpperCase(),
        subtotal: Math.max(0, Number(activeDoc.subtotal) || 0),
        taxAmount: Math.max(0, Number(activeDoc.taxAmount) || 0),
        gstRate: Math.min(100, Math.max(0, Number(activeDoc.gstRate) || 0)),
        totalAmount: total,
        paidAmount: 0,
        currency: activeDoc.currency,
        paymentTerms: activeDoc.paymentTerms.trim() || 'Net 30',
        category: activeDoc.category.trim() || 'General',
        status: activeDoc.dueDate < todayIso() ? 'Overdue' : 'Unpaid',
        source: 'ai_extracted',
        fileName: activeDoc.fileName,
        documentId: activeDoc.documentId,
        notes: activeDoc.notes.trim(),
      });

      await updateDocumentRecord(activeDoc.documentId, {
        status: 'verified',
        invoiceId: created.id,
        invoiceNumber: created.invoiceNumber,
      });

      setActiveDoc(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          const f = e.dataTransfer.files?.[0];
          if (f) handleFile(f);
        }}
        className={`bg-white border-2 border-dashed rounded-xl p-7 transition-colors ${
          dragActive ? 'border-indigo-600 bg-indigo-50/40' : 'border-slate-300 hover:border-slate-400'
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-slate-900 to-indigo-900 text-white flex items-center justify-center shrink-0">
              {processing ? <Loader2 className="w-5 h-5 animate-spin" /> : <FileScan className="w-5 h-5" />}
            </div>
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">
                {processing ? 'Running Gemini OCR & field confidence check...' : 'Upload invoice document for processing'}
              </h3>
              <p className="text-xs text-slate-500 mt-1 max-w-xl leading-relaxed">
                Supports PDF, JPG, JPEG, and PNG (max 12MB). Fields are strictly classified as <strong className="text-emerald-700">Extracted</strong>, <strong className="text-amber-700">Uncertain</strong>, or <strong className="text-slate-600">Missing</strong> — missing fields are never invented.
              </p>
              {!aiConfigured && (
                <p className="text-xs font-medium text-amber-700 mt-1.5">
                  AI OCR key not configured on the server. Uploaded documents open beside a blank manual entry form.
                </p>
              )}
            </div>
          </div>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={processing}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Select Document
            </button>
          </div>
        </div>
        {extractError && (
          <div className="mt-4 flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{extractError}</span>
          </div>
        )}
      </div>

      {/* Side-by-Side Document Preview & Structured Extraction Review */}
      {activeDoc && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Original Document Viewer */}
          <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col min-h-[540px]">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-4 h-4 text-slate-600 shrink-0" />
                <span className="text-xs font-semibold text-slate-800 truncate">{activeDoc.fileName}</span>
              </div>
              <span className="text-[11px] font-mono text-slate-500">{activeDoc.mimeType}</span>
            </div>
            <div className="flex-1 bg-slate-100 flex items-center justify-center overflow-hidden">
              {activeDoc.previewDataUrl ? (
                activeDoc.mimeType === 'application/pdf' ? (
                  <PdfCanvasViewer
                    src={activeDoc.previewDataUrl}
                    fileName={activeDoc.fileName}
                    heightClassName="h-[540px]"
                  />
                ) : (
                  <div className="p-2 flex items-center justify-center w-full h-full">
                    <img
                      src={activeDoc.previewDataUrl}
                      alt={`Uploaded invoice ${activeDoc.fileName}`}
                      className="max-h-[540px] w-auto object-contain rounded shadow-sm bg-white"
                    />
                  </div>
                )
              ) : (
                <div className="text-xs text-slate-500 p-8 text-center">Preview unavailable.</div>
              )}
            </div>
          </section>

          {/* Right: Structured Verification Form */}
          <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-slate-900">Review Extracted Data</h3>
              <div className="flex items-center gap-3 text-[11px] font-medium">
                <span className="text-emerald-700">{counts.extracted} Extracted</span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="text-amber-700">{counts.uncertain} Uncertain</span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="text-slate-500">{counts.missing} Missing</span>
              </div>
            </div>

            <form onSubmit={handleConfirmAndSave} className="p-5 space-y-3.5 overflow-y-auto">
              {formError && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{formError}</div>
              )}

              {/* Live Mathematical Validation Strip */}
              {mathValidation && mathValidation.warnings.length > 0 && (
                <div role="alert" className="text-xs text-amber-900 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2.5 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-amber-800">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Calculation Verification Warning</span>
                  </div>
                  {mathValidation.warnings.map((w, idx) => (
                    <p key={idx} className="text-[11px] leading-relaxed pl-5">
                      {w}
                    </p>
                  ))}
                </div>
              )}

              {mathValidation && mathValidation.isMatched === true && mathValidation.warnings.length === 0 && (
                <div className="flex items-center gap-2 text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                  <span className="font-mono">{mathValidation.summaryText}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700">Invoice Number *</label>
                    <FieldBadge status={activeDoc.fieldStatus.invoiceNumber} />
                  </div>
                  <input
                    type="text"
                    value={activeDoc.invoiceNumber}
                    onChange={(e) => setActiveDoc({ ...activeDoc, invoiceNumber: e.target.value })}
                    placeholder="Missing — enter value"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700">GSTIN</label>
                    <FieldBadge status={activeDoc.fieldStatus.gstin} />
                  </div>
                  <input
                    type="text"
                    value={activeDoc.gstin}
                    onChange={(e) => setActiveDoc({ ...activeDoc, gstin: e.target.value.toUpperCase() })}
                    placeholder="Not found"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700">Vendor Name *</label>
                    <FieldBadge status={activeDoc.fieldStatus.vendorName} />
                  </div>
                  <input
                    type="text"
                    value={activeDoc.vendorName}
                    onChange={(e) => setActiveDoc({ ...activeDoc, vendorName: e.target.value })}
                    placeholder="Missing — enter vendor"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700">Customer Name</label>
                    <FieldBadge status={activeDoc.fieldStatus.customerName} />
                  </div>
                  <input
                    type="text"
                    value={activeDoc.customerName}
                    onChange={(e) => setActiveDoc({ ...activeDoc, customerName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700">Invoice Date *</label>
                    <FieldBadge status={activeDoc.fieldStatus.invoiceDate} />
                  </div>
                  <input
                    type="date"
                    value={activeDoc.invoiceDate}
                    onChange={(e) => setActiveDoc({ ...activeDoc, invoiceDate: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700">Due Date *</label>
                    <FieldBadge status={activeDoc.fieldStatus.dueDate} />
                  </div>
                  <input
                    type="date"
                    value={activeDoc.dueDate}
                    onChange={(e) => setActiveDoc({ ...activeDoc, dueDate: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700">Subtotal</label>
                    <FieldBadge
                      status={activeDoc.fieldStatus.subtotal}
                      explicitZero={activeDoc.explicitZeroFields.subtotal}
                    />
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={activeDoc.subtotal}
                    onChange={(e) => setActiveDoc({ ...activeDoc, subtotal: e.target.value })}
                    placeholder="Not found"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700">GST Rate %</label>
                    <FieldBadge
                      status={activeDoc.fieldStatus.gstRate}
                      explicitZero={activeDoc.explicitZeroFields.gstRate}
                      inferred={activeDoc.inferredFields.gstRate}
                    />
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={activeDoc.gstRate}
                    onChange={(e) =>
                      setActiveDoc({
                        ...activeDoc,
                        gstRate: e.target.value,
                        inferredFields: { gstRate: false },
                      })
                    }
                    placeholder="Not printed"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                  {activeDoc.inferredFields.gstRate && (
                    <p className="text-[10px] text-amber-700 mt-1">
                      Rate % not printed — 0% inferred from explicit 0.00 tax.
                    </p>
                  )}
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700">Tax / GST Amount</label>
                    <FieldBadge
                      status={activeDoc.fieldStatus.taxAmount}
                      explicitZero={activeDoc.explicitZeroFields.taxAmount}
                    />
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={activeDoc.taxAmount}
                    onChange={(e) => setActiveDoc({ ...activeDoc, taxAmount: e.target.value })}
                    placeholder="Not found"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                  {activeDoc.explicitZeroFields.taxAmount && activeDoc.taxAmount === '0' && (
                    <p className="text-[10px] text-emerald-700 mt-1">
                      Explicitly stated as 0.00 on invoice.
                    </p>
                  )}
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700">Total Amount *</label>
                    <FieldBadge
                      status={activeDoc.fieldStatus.totalAmount}
                      explicitZero={activeDoc.explicitZeroFields.totalAmount}
                    />
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={activeDoc.totalAmount}
                    onChange={(e) => setActiveDoc({ ...activeDoc, totalAmount: e.target.value })}
                    placeholder="Not found"
                    className="w-full px-3 py-2 text-sm font-mono font-semibold border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700">Payment Terms</label>
                    <FieldBadge status={activeDoc.fieldStatus.paymentTerms} />
                  </div>
                  <input
                    type="text"
                    value={activeDoc.paymentTerms}
                    onChange={(e) => setActiveDoc({ ...activeDoc, paymentTerms: e.target.value })}
                    placeholder="e.g. Net 30"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Extraction Notes</label>
                <textarea
                  rows={2}
                  value={activeDoc.notes}
                  onChange={(e) => setActiveDoc({ ...activeDoc, notes: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setActiveDoc(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Discard Draft
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {saving ? 'Confirming...' : 'Confirm & Book to Ledger'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Uploaded Documents Archive Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-slate-900">Uploaded Documents ({documents.length})</h3>
          <span className="text-xs text-slate-500">Metadata stored in Firestore; previews held in session</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/60 text-xs text-slate-500">
                <th className="text-left font-medium px-5 py-3">Document</th>
                <th className="text-left font-medium px-3 py-3">Linked Invoice</th>
                <th className="text-left font-medium px-3 py-3">Field Breakdown</th>
                <th className="text-left font-medium px-3 py-3">Uploaded</th>
                <th className="text-left font-medium px-3 py-3">Status</th>
                <th className="text-right font-medium px-5 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {documents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-xs text-slate-500">
                    No uploaded invoice documents yet. Drop a PDF, JPG, or PNG above to begin OCR processing.
                  </td>
                </tr>
              ) : (
                documents.map((docItem) => (
                  <tr key={docItem.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3">
                      <div className="text-xs font-medium text-slate-900">{docItem.fileName}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {(docItem.fileSizeBytes / 1024).toFixed(0)} KB · {docItem.mimeType}
                      </div>
                    </td>
                    <td className="px-3 py-3 font-mono text-xs text-slate-800">{docItem.invoiceNumber || '—'}</td>
                    <td className="px-3 py-3 text-xs whitespace-nowrap">
                      <span className="text-emerald-700 font-medium">{docItem.extractedCount} ok</span>
                      <span className="text-slate-300 mx-1.5">·</span>
                      <span className="text-amber-700 font-medium">{docItem.uncertainCount} uncertain</span>
                      <span className="text-slate-300 mx-1.5">·</span>
                      <span className="text-slate-500">{docItem.missingCount} missing</span>
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-600 whitespace-nowrap">{formatDate(docItem.uploadedDate)}</td>
                    <td className="px-3 py-3 text-xs font-semibold capitalize">
                      <span
                        className={
                          docItem.status === 'verified'
                            ? 'text-emerald-700'
                            : docItem.status === 'failed'
                              ? 'text-red-700'
                              : 'text-indigo-700'
                        }
                      >
                        {docItem.status}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      {docItem.previewDataUrl && (
                        <button
                          type="button"
                          onClick={() => setPreviewOnlyDoc(docItem)}
                          title="View original document"
                          className="p-1.5 text-slate-500 hover:text-indigo-700 hover:bg-indigo-50 rounded-md cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(docItem)}
                        title="Delete document record"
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
      </section>

      {previewOnlyDoc?.previewDataUrl && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" onClick={() => setPreviewOnlyDoc(null)}>
          <div className="bg-white rounded-xl max-w-3xl w-full max-h-[90vh] overflow-hidden shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">{previewOnlyDoc.fileName}</span>
              <button type="button" onClick={() => setPreviewOnlyDoc(null)} className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer">
                Close
              </button>
            </div>
            <div className="bg-slate-100 flex items-center justify-center overflow-hidden">
              {previewOnlyDoc.mimeType === 'application/pdf' ? (
                <PdfCanvasViewer
                  src={previewOnlyDoc.previewDataUrl}
                  fileName={previewOnlyDoc.fileName}
                  heightClassName="h-[72vh]"
                />
              ) : (
                <div className="p-3">
                  <img src={previewOnlyDoc.previewDataUrl} alt={previewOnlyDoc.fileName} className="max-h-[72vh] w-auto object-contain rounded bg-white" />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete document record?"
        description={`Remove "${deleteTarget?.fileName}" from your document archive? This will not delete already confirmed invoices or ledger entries.`}
        onConfirm={async () => {
          if (deleteTarget) await deleteDocumentRecord(deleteTarget.id);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
