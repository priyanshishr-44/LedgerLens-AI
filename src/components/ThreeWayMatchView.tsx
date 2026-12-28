import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  FileSpreadsheet,
  PackageCheck,
  Plus,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ConfirmDialog } from './ConfirmDialog';
import { formatCurrency, formatDate, todayIso } from '../lib/formatters';
import type { ThreeWayMatchResult } from '../lib/threeWayMatchEngine';
import type { GoodsReceivedNote, PurchaseOrder } from '../types/finance';

export function ThreeWayMatchView() {
  const {
    profile,
    activeRole,
    vendors,
    purchaseOrders,
    grns,
    threeWayMatches,
    addPurchaseOrder,
    deletePurchaseOrder,
    addGrn,
    deleteGrn,
    decideThreeWayMatch,
    showToast,
  } = useApp();
  const currency = profile.currency || 'INR';

  const [tab, setTab] = useState<'matches' | 'pos' | 'grns'>('matches');
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [grnModalOpen, setGrnModalOpen] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<{ result: ThreeWayMatchResult; decision: 'Approved' | 'Rejected' } | null>(null);
  const [reviewReason, setReviewReason] = useState('');
  const [deletePo, setDeletePo] = useState<PurchaseOrder | null>(null);
  const [deleteGrnTarget, setDeleteGrnTarget] = useState<GoodsReceivedNote | null>(null);

  const [poForm, setPoForm] = useState({
    poNumber: `PO-${new Date().getFullYear()}-${String(purchaseOrders.length + 1).padStart(3, '0')}`,
    vendorId: '',
    vendorName: '',
    poDate: todayIso(),
    expectedDeliveryDate: todayIso(),
    description: '',
    quantity: 1,
    unitPrice: 0,
    gstRate: 18,
    notes: '',
  });

  const [grnForm, setGrnForm] = useState({
    grnNumber: `GRN-${new Date().getFullYear()}-${String(grns.length + 1).padStart(3, '0')}`,
    poId: '',
    receivedDate: todayIso(),
    receivedBy: profile.displayName || 'Warehouse Lead',
    receivedQty: 1,
    unitPrice: 0,
    notes: '',
  });

  const summary = useMemo(() => {
    const matched = threeWayMatches.filter((m) => m.status === 'Matched' || m.status === 'Approved').length;
    const mismatches = threeWayMatches.filter(
      (m) => m.status === 'Quantity Mismatch' || m.status === 'Price Mismatch' || m.status === 'Amount Mismatch'
    ).length;
    const incomplete = threeWayMatches.filter((m) => m.status === 'Incomplete').length;
    return { matched, mismatches, incomplete };
  }, [threeWayMatches]);

  async function handleCreatePo(e: React.FormEvent) {
    e.preventDefault();
    const vendor = vendors.find((v) => v.id === poForm.vendorId);
    const vName = vendor?.name || poForm.vendorName.trim();
    if (!poForm.poNumber.trim() || !vName || poForm.quantity <= 0) {
      showToast('Enter PO number, vendor, and valid quantity.', 'warning');
      return;
    }
    const subtotal = Number((poForm.quantity * poForm.unitPrice).toFixed(2));
    const taxAmount = Number(((subtotal * poForm.gstRate) / 100).toFixed(2));
    await addPurchaseOrder({
      poNumber: poForm.poNumber.trim(),
      vendorId: vendor?.id || '',
      vendorName: vName,
      poDate: poForm.poDate,
      expectedDeliveryDate: poForm.expectedDeliveryDate,
      status: 'Open',
      currency,
      lineItems: [
        {
          description: poForm.description.trim() || 'Goods / Services',
          quantity: poForm.quantity,
          unitPrice: poForm.unitPrice,
          amount: subtotal,
        },
      ],
      subtotal,
      taxAmount,
      totalAmount: Number((subtotal + taxAmount).toFixed(2)),
      notes: poForm.notes.trim(),
      source: 'manual',
    });
    setPoModalOpen(false);
  }

  async function handleCreateGrn(e: React.FormEvent) {
    e.preventDefault();
    const po = purchaseOrders.find((p) => p.id === grnForm.poId);
    if (!po) {
      showToast('Select a Purchase Order to link this GRN.', 'warning');
      return;
    }
    const firstLine = po.lineItems[0] || { description: 'PO Line Item', quantity: grnForm.receivedQty, unitPrice: grnForm.unitPrice };
    const acceptedAmount = Number((grnForm.receivedQty * grnForm.unitPrice).toFixed(2));
    await addGrn({
      grnNumber: grnForm.grnNumber.trim(),
      poId: po.id,
      poNumber: po.poNumber,
      vendorId: po.vendorId,
      vendorName: po.vendorName,
      receivedDate: grnForm.receivedDate,
      receivedBy: grnForm.receivedBy.trim(),
      lineItems: [
        {
          description: firstLine.description,
          orderedQty: firstLine.quantity,
          receivedQty: grnForm.receivedQty,
          unitPrice: grnForm.unitPrice,
          acceptedAmount,
        },
      ],
      totalReceivedAmount: acceptedAmount,
      notes: grnForm.notes.trim(),
      source: 'manual',
    });
    setGrnModalOpen(false);
  }

  function statusClass(status: ThreeWayMatchResult['status']) {
    if (status === 'Matched' || status === 'Approved') return 'text-emerald-700';
    if (status === 'Incomplete') return 'text-slate-600';
    return 'text-red-700';
  }

  return (
    <div className="space-y-5">
      {/* KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Purchase Orders</div>
          <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">{purchaseOrders.length}</div>
          <div className="text-[11px] text-slate-500 mt-1">{grns.length} GRNs recorded</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Matched / Approved</div>
          <div className="font-mono text-2xl font-bold text-emerald-700 tabular-nums mt-1">{summary.matched}</div>
          <div className="text-[11px] text-slate-500 mt-1">Cleared for AP settlement</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Discrepancies</div>
          <div className="font-mono text-2xl font-bold text-red-600 tabular-nums mt-1">{summary.mismatches}</div>
          <div className="text-[11px] text-slate-500 mt-1">Qty, price, or total variance</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Incomplete Chains</div>
          <div className="font-mono text-2xl font-bold text-amber-700 tabular-nums mt-1">{summary.incomplete}</div>
          <div className="text-[11px] text-slate-500 mt-1">Awaiting GRN or Invoice</div>
        </div>
      </div>

      {/* Tabs + Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2 text-xs font-medium">
          <button
            type="button"
            onClick={() => setTab('matches')}
            className={`px-3.5 py-2 rounded-lg inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'matches' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5" /> 3-Way Match ({threeWayMatches.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('pos')}
            className={`px-3.5 py-2 rounded-lg inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'pos' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Purchase Orders ({purchaseOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('grns')}
            className={`px-3.5 py-2 rounded-lg inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'grns' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <PackageCheck className="w-3.5 h-3.5" /> GRNs ({grns.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPoForm((p) => ({
                ...p,
                poNumber: `PO-${new Date().getFullYear()}-${String(purchaseOrders.length + 1).padStart(3, '0')}`,
              }));
              setPoModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> New PO
          </button>
          <button
            type="button"
            onClick={() => {
              const firstPo = purchaseOrders[0];
              setGrnForm({
                grnNumber: `GRN-${new Date().getFullYear()}-${String(grns.length + 1).padStart(3, '0')}`,
                poId: firstPo?.id || '',
                receivedDate: todayIso(),
                receivedBy: profile.displayName || 'Warehouse Lead',
                receivedQty: firstPo?.lineItems[0]?.quantity || 1,
                unitPrice: firstPo?.lineItems[0]?.unitPrice || 0,
                notes: '',
              });
              setGrnModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Record GRN
          </button>
        </div>
      </div>

      {/* Matches Tab */}
      {tab === 'matches' && (
        <div className="space-y-4">
          {threeWayMatches.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
              No Purchase Orders created yet. Add a PO, record a GRN, and link an invoice PO number to run 3-way matching.
            </div>
          ) : (
            threeWayMatches.map((m) => (
              <div key={m.key} className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-mono font-bold text-sm text-slate-900">{m.po.poNumber}</span>
                      <span className="text-xs text-slate-500">{m.po.vendorName}</span>
                      <span className={`text-xs font-semibold ${statusClass(m.status)}`}>{m.status}</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4 text-xs">
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[11px] font-semibold uppercase text-slate-500">Purchase Order</div>
                        <div className="font-mono text-sm font-bold text-slate-900 mt-1">
                          {formatCurrency(m.poTotal, m.po.currency)}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Subtotal {formatCurrency(m.poSubtotal, m.po.currency)} · Qty {m.orderedQty}
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[11px] font-semibold uppercase text-slate-500">
                          GRN ({m.grns.length > 0 ? m.grns.map((g) => g.grnNumber).join(', ') : 'Missing'})
                        </div>
                        <div className="font-mono text-sm font-bold text-slate-900 mt-1">
                          {m.grns.length > 0 ? formatCurrency(m.grnTotal, m.po.currency) : '—'}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {m.grns.length > 0 ? `Received Qty ${m.receivedQty}` : 'Not received yet'}
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[11px] font-semibold uppercase text-slate-500">
                          Invoice ({m.invoice?.invoiceNumber || 'Not Linked'})
                        </div>
                        <div className="font-mono text-sm font-bold text-slate-900 mt-1">
                          {m.invoice ? formatCurrency(m.invoiceTotal, m.invoice.currency) : '—'}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {m.invoice ? `Subtotal ${formatCurrency(m.invoiceSubtotal, m.invoice.currency)}` : 'Link PO# on invoice'}
                        </div>
                      </div>
                    </div>

                    {m.discrepancies.length > 0 && (
                      <div className="mt-3 p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-1 text-xs text-amber-900">
                        {m.discrepancies.map((d, i) => (
                          <div key={i} className="flex items-start gap-2">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                            <span>{d}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {m.decision && (
                      <div className="mt-2.5 text-[11px] text-slate-500">
                        Manual decision: <strong className="text-slate-800">{m.decision.decision}</strong> by {m.decision.decidedBy} ({m.decision.decidedByRole}) on {formatDate(m.decision.decidedAt)} — {m.decision.reason || 'Reviewed'}
                      </div>
                    )}
                  </div>

                  <div className="flex sm:flex-col gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setReviewReason('');
                        setReviewTarget({ result: m, decision: 'Approved' });
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReviewReason('');
                        setReviewTarget({ result: m, decision: 'Rejected' });
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* POs Tab */}
      {tab === 'pos' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-3 px-4">PO Number</th>
                  <th className="py-3 px-4">Vendor</th>
                  <th className="py-3 px-4">PO Date</th>
                  <th className="py-3 px-4 text-right">Qty</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {purchaseOrders.map((po) => (
                  <tr key={po.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900">{po.poNumber}</td>
                    <td className="py-3 px-4 text-slate-800">{po.vendorName}</td>
                    <td className="py-3 px-4 text-slate-600">{formatDate(po.poDate)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{po.lineItems.reduce((s, l) => s + l.quantity, 0)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatCurrency(po.totalAmount, po.currency)}
                    </td>
                    <td className="py-3 px-4 text-slate-700">{po.status}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setDeletePo(po)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* GRNs Tab */}
      {tab === 'grns' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-3 px-4">GRN Number</th>
                  <th className="py-3 px-4">Linked PO</th>
                  <th className="py-3 px-4">Vendor</th>
                  <th className="py-3 px-4">Received Date</th>
                  <th className="py-3 px-4 text-right">Received Qty</th>
                  <th className="py-3 px-4 text-right">Accepted Value</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {grns.map((g) => (
                  <tr key={g.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900">{g.grnNumber}</td>
                    <td className="py-3 px-4 font-mono text-indigo-700">{g.poNumber}</td>
                    <td className="py-3 px-4 text-slate-800">{g.vendorName}</td>
                    <td className="py-3 px-4 text-slate-600">{formatDate(g.receivedDate)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {g.lineItems.reduce((s, l) => s + l.receivedQty, 0)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatCurrency(g.totalReceivedAmount, currency)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setDeleteGrnTarget(g)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* New PO Modal */}
      {poModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900">Create Purchase Order</h3>
              <button type="button" onClick={() => setPoModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCreatePo} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">PO Number *</label>
                  <input required value={poForm.poNumber} onChange={(e) => setPoForm({ ...poForm, poNumber: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">PO Date</label>
                  <input type="date" value={poForm.poDate} onChange={(e) => setPoForm({ ...poForm, poDate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
                <div className="col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Vendor</label>
                  <select value={poForm.vendorId} onChange={(e) => setPoForm({ ...poForm, vendorId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                    <option value="">Select vendor or type below...</option>
                    {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select>
                </div>
                {!poForm.vendorId && (
                  <div className="col-span-2">
                    <input placeholder="Vendor Name" value={poForm.vendorName} onChange={(e) => setPoForm({ ...poForm, vendorName: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                  </div>
                )}
                <div className="col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Item / Service Description</label>
                  <input value={poForm.description} onChange={(e) => setPoForm({ ...poForm, description: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Quantity</label>
                  <input type="number" min="1" step="1" value={poForm.quantity} onChange={(e) => setPoForm({ ...poForm, quantity: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Unit Price ({currency})</label>
                  <input type="number" min="0" step="0.01" value={poForm.unitPrice} onChange={(e) => setPoForm({ ...poForm, unitPrice: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">GST Rate (%)</label>
                  <input type="number" min="0" max="100" value={poForm.gstRate} onChange={(e) => setPoForm({ ...poForm, gstRate: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div className="flex flex-col justify-end text-right">
                  <span className="text-[11px] text-slate-500">PO Total</span>
                  <span className="font-mono font-bold text-sm text-slate-900">
                    {formatCurrency(poForm.quantity * poForm.unitPrice * (1 + poForm.gstRate / 100), currency)}
                  </span>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setPoModalOpen(false)} className="px-4 py-2 border border-slate-300 rounded-lg cursor-pointer">Cancel</button>
                <button type="submit" className="px-4 py-2 bg-indigo-600 text-white font-semibold rounded-lg hover:bg-indigo-700 cursor-pointer">Create PO</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New GRN Modal */}
      {grnModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900">Record Goods Received Note (GRN)</h3>
              <button type="button" onClick={() => setGrnModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCreateGrn} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">GRN Number *</label>
                  <input required value={grnForm.grnNumber} onChange={(e) => setGrnForm({ ...grnForm, grnNumber: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Received Date</label>
                  <input type="date" value={grnForm.receivedDate} onChange={(e) => setGrnForm({ ...grnForm, receivedDate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
                <div className="col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Link to Purchase Order *</label>
                  <select
                    required
                    value={grnForm.poId}
                    onChange={(e) => {
                      const sel = purchaseOrders.find((p) => p.id === e.target.value);
                      setGrnForm({
                        ...grnForm,
                        poId: e.target.value,
                        receivedQty: sel?.lineItems[0]?.quantity || 1,
                        unitPrice: sel?.lineItems[0]?.unitPrice || 0,
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Select PO...</option>
                    {purchaseOrders.map((p) => (
                      <option key={p.id} value={p.id}>{p.poNumber} — {p.vendorName}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Received Quantity</label>
                  <input type="number" min="0" step="1" value={grnForm.receivedQty} onChange={(e) => setGrnForm({ ...grnForm, receivedQty: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Accepted Unit Price</label>
                  <input type="number" min="0" step="0.01" value={grnForm.unitPrice} onChange={(e) => setGrnForm({ ...grnForm, unitPrice: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono" />
                </div>
                <div className="col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Received By</label>
                  <input value={grnForm.receivedBy} onChange={(e) => setGrnForm({ ...grnForm, receivedBy: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setGrnModalOpen(false)} className="px-4 py-2 border border-slate-300 rounded-lg cursor-pointer">Cancel</button>
                <button type="submit" className="px-4 py-2 bg-indigo-600 text-white font-semibold rounded-lg hover:bg-indigo-700 cursor-pointer">Record GRN</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manual Review Override Modal */}
      {reviewTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl p-5 space-y-4 text-xs">
            <h3 className="font-display text-base font-semibold text-slate-900">
              {reviewTarget.decision === 'Approved' ? 'Approve 3-Way Match' : 'Reject 3-Way Match'}
            </h3>
            <p className="text-slate-600">
              Recording decision for <strong>{reviewTarget.result.po.poNumber}</strong> as <strong>{activeRole}</strong>. This action is validated by the backend role check and logged in the Audit Trail.
            </p>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                {reviewTarget.decision === 'Rejected' ? 'Rejection Reason (required) *' : 'Review Note (optional)'}
              </label>
              <textarea
                rows={3}
                value={reviewReason}
                onChange={(e) => setReviewReason(e.target.value)}
                placeholder="Document variance explanation or sign-off note..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReviewTarget(null)} className="px-4 py-2 border border-slate-300 rounded-lg cursor-pointer">Cancel</button>
              <button
                type="button"
                onClick={async () => {
                  const ok = await decideThreeWayMatch(reviewTarget.result, reviewTarget.decision, reviewReason);
                  if (ok) setReviewTarget(null);
                }}
                className={`px-4 py-2 text-white font-semibold rounded-lg cursor-pointer ${
                  reviewTarget.decision === 'Approved' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                Confirm {reviewTarget.decision}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deletePo)}
        title="Delete Purchase Order"
        description={`Delete ${deletePo?.poNumber || ''}? Linked GRNs and invoices will remain in the system.`}
        onCancel={() => setDeletePo(null)}
        onConfirm={async () => {
          if (deletePo) await deletePurchaseOrder(deletePo.id);
          setDeletePo(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteGrnTarget)}
        title="Delete GRN"
        description={`Delete ${deleteGrnTarget?.grnNumber || ''}? This will recalculate 3-way match status for ${deleteGrnTarget?.poNumber || ''}.`}
        onCancel={() => setDeleteGrnTarget(null)}
        onConfirm={async () => {
          if (deleteGrnTarget) await deleteGrn(deleteGrnTarget.id);
          setDeleteGrnTarget(null);
        }}
      />
    </div>
  );
}
