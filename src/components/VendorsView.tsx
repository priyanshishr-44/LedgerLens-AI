import React, { useMemo, useState } from 'react';
import {
  Building2,
  Edit3,
  FileText,
  Mail,
  Phone,
  Plus,
  Search,
  Trash2,
  X,
  BookOpen,
  CreditCard,
  ShieldAlert,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ConfirmDialog } from './ConfirmDialog';
import { formatCurrency, formatDate, isValidGstin, todayIso } from '../lib/formatters';
import type { Vendor } from '../types/finance';

export function VendorsView() {
  const {
    profile,
    vendors,
    invoices,
    ledgerEntries,
    transactions,
    addVendor,
    updateVendor,
    deleteVendor,
    showToast,
  } = useApp();
  const currency = profile.currency || 'INR';

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Active' | 'On Hold'>('All');
  const [selectedVendorId, setSelectedVendorId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'invoices' | 'payments' | 'ledger'>('invoices');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Vendor | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Vendor | null>(null);

  const [form, setForm] = useState({
    name: '',
    gstin: '',
    contactPerson: '',
    email: '',
    phone: '',
    address: '',
    paymentTerms: 'Net 30',
    bankAccountLast4: '',
    category: 'IT Services',
    status: 'Active' as 'Active' | 'On Hold',
    notes: '',
  });

  const vendorStats = useMemo(() => {
    const map = new Map<
      string,
      { invoiceCount: number; totalBilled: number; totalPaid: number; totalPending: number; credits: number; debits: number }
    >();
    for (const v of vendors) {
      const matchInvoices = invoices.filter(
        (i) => i.vendorId === v.id || i.vendorName.trim().toLowerCase() === v.name.trim().toLowerCase()
      );
      let totalBilled = 0;
      let totalPaid = 0;
      let credits = 0;
      let debits = 0;
      for (const inv of matchInvoices) {
        if (inv.approvalStatus === 'Rejected') continue;
        totalBilled += inv.totalAmount + (inv.debitAdjustedAmount || 0) - (inv.creditAdjustedAmount || 0);
        totalPaid += inv.paidAmount;
        credits += inv.creditAdjustedAmount || 0;
        debits += inv.debitAdjustedAmount || 0;
      }
      map.set(v.id, {
        invoiceCount: matchInvoices.length,
        totalBilled: Math.max(0, totalBilled),
        totalPaid,
        totalPending: Math.max(0, totalBilled - totalPaid),
        credits,
        debits,
      });
    }
    return map;
  }, [vendors, invoices]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vendors.filter((v) => {
      if (statusFilter !== 'All' && v.status !== statusFilter) return false;
      if (!q) return true;
      return (
        v.name.toLowerCase().includes(q) ||
        v.gstin.toLowerCase().includes(q) ||
        v.contactPerson.toLowerCase().includes(q) ||
        v.category.toLowerCase().includes(q)
      );
    });
  }, [vendors, search, statusFilter]);

  const selectedVendor = useMemo(
    () => vendors.find((v) => v.id === selectedVendorId) || null,
    [vendors, selectedVendorId]
  );

  const selectedVendorData = useMemo(() => {
    if (!selectedVendor) return { invs: [], txns: [], leds: [] };
    const nameKey = selectedVendor.name.trim().toLowerCase();
    const shortKey = nameKey.split(' ')[0];
    const invs = invoices.filter(
      (i) => i.vendorId === selectedVendor.id || i.vendorName.trim().toLowerCase() === nameKey
    );
    const invNums = new Set(invs.map((i) => i.invoiceNumber.toLowerCase()));
    const txns = transactions.filter(
      (t) =>
        (t.referenceNumber && invNums.has(t.referenceNumber.toLowerCase())) ||
        (shortKey.length >= 4 && t.description.toLowerCase().includes(shortKey))
    );
    const leds = ledgerEntries
      .filter((l) => l.counterparty.trim().toLowerCase() === nameKey || invNums.has(l.invoiceNumber.toLowerCase()))
      .sort((a, b) => b.date.localeCompare(a.date));
    return { invs, txns, leds };
  }, [selectedVendor, invoices, transactions, ledgerEntries]);

  const totals = useMemo(() => {
    let billed = 0;
    let paid = 0;
    let pending = 0;
    for (const st of vendorStats.values()) {
      billed += st.totalBilled;
      paid += st.totalPaid;
      pending += st.totalPending;
    }
    return { billed, paid, pending };
  }, [vendorStats]);

  function openCreate() {
    setEditing(null);
    setForm({
      name: '',
      gstin: '',
      contactPerson: '',
      email: '',
      phone: '',
      address: '',
      paymentTerms: 'Net 30',
      bankAccountLast4: '',
      category: 'IT Services',
      status: 'Active',
      notes: '',
    });
    setModalOpen(true);
  }

  function openEdit(v: Vendor) {
    setEditing(v);
    setForm({
      name: v.name,
      gstin: v.gstin,
      contactPerson: v.contactPerson,
      email: v.email,
      phone: v.phone,
      address: v.address,
      paymentTerms: v.paymentTerms,
      bankAccountLast4: v.bankAccountLast4,
      category: v.category,
      status: v.status,
      notes: v.notes,
    });
    setModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      showToast('Vendor name is required.', 'warning');
      return;
    }
    if (form.gstin.trim() && !isValidGstin(form.gstin)) {
      showToast('GSTIN format appears invalid (expected 15-character Indian GSTIN).', 'warning');
      return;
    }
    if (editing) {
      await updateVendor(editing.id, {
        ...form,
        name: form.name.trim(),
        gstin: form.gstin.trim().toUpperCase(),
      });
    } else {
      await addVendor({
        ...form,
        name: form.name.trim(),
        gstin: form.gstin.trim().toUpperCase(),
        source: 'manual',
      });
    }
    setModalOpen(false);
  }

  return (
    <div className="space-y-5">
      {/* Unverified GSTIN Notice */}
      <div className="bg-amber-50/80 border border-amber-200 rounded-xl px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900">
        <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold">GSTIN & Bank Details Notice:</span> LedgerLens checks GSTIN syntax locally only. External GST portal and bank account verification are not connected in this workspace.
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Registered Vendors</div>
          <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">{vendors.length}</div>
          <div className="text-[11px] text-slate-500 mt-1">
            {vendors.filter((v) => v.status === 'Active').length} active · {vendors.filter((v) => v.status === 'On Hold').length} on hold
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Total Net Billed</div>
          <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {formatCurrency(totals.billed, currency)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Excludes rejected invoices; net of notes</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Total Paid to Vendors</div>
          <div className="font-mono text-2xl font-bold text-emerald-700 tabular-nums mt-1">
            {formatCurrency(totals.paid, currency)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Settled via matched payments</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Vendor Outstanding</div>
          <div className="font-mono text-2xl font-bold text-indigo-700 tabular-nums mt-1">
            {formatCurrency(totals.pending, currency)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Balance payable across all vendors</div>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search vendor name, GSTIN, or category..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-600"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'All' | 'Active' | 'On Hold')}
            className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-600"
          >
            <option value="All">All Statuses</option>
            <option value="Active">Active</option>
            <option value="On Hold">On Hold</option>
          </select>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Register Vendor
        </button>
      </div>

      {/* Vendors Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-3 px-4">Vendor</th>
                <th className="py-3 px-4">GSTIN (Unverified)</th>
                <th className="py-3 px-4">Contact</th>
                <th className="py-3 px-4 text-right">Invoices</th>
                <th className="py-3 px-4 text-right">Total Paid</th>
                <th className="py-3 px-4 text-right">Pending</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    No vendors found. Register a vendor or load the sample AP dataset from Settings.
                  </td>
                </tr>
              ) : (
                filtered.map((v) => {
                  const st = vendorStats.get(v.id) || { invoiceCount: 0, totalBilled: 0, totalPaid: 0, totalPending: 0, credits: 0, debits: 0 };
                  return (
                    <tr
                      key={v.id}
                      onClick={() => {
                        setSelectedVendorId(v.id);
                        setDetailTab('invoices');
                      }}
                      className="hover:bg-indigo-50/40 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{v.name}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {v.category} · {v.paymentTerms}
                          {v.source === 'demo' && ' · Demo'}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700">{v.gstin || '—'}</td>
                      <td className="py-3 px-4">
                        <div className="text-slate-800">{v.contactPerson || '—'}</div>
                        <div className="text-[11px] text-slate-500">{v.email || '—'}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">{st.invoiceCount}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                        {formatCurrency(st.totalPaid, currency)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatCurrency(st.totalPending, currency)}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-block text-[11px] font-medium ${
                            v.status === 'Active' ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {v.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(v)}
                            aria-label={`Edit ${v.name}`}
                            className="p-1.5 text-slate-500 hover:text-indigo-600 rounded hover:bg-slate-100 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(v)}
                            aria-label={`Delete ${v.name}`}
                            className="p-1.5 text-slate-500 hover:text-red-600 rounded hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Vendor Detail Drawer */}
      {selectedVendor && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]" onClick={() => setSelectedVendorId(null)} />
          <div className="relative z-10 w-full max-w-2xl bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <Building2 className="w-5 h-5 text-indigo-600" />
                  <h2 className="font-display text-lg font-bold text-slate-900">{selectedVendor.name}</h2>
                </div>
                <div className="text-xs text-slate-500 mt-1 flex flex-wrap gap-x-4 gap-y-1">
                  <span className="font-mono">GSTIN: {selectedVendor.gstin || 'Not provided'} (Unverified)</span>
                  {selectedVendor.email && (
                    <span className="inline-flex items-center gap-1">
                      <Mail className="w-3 h-3" /> {selectedVendor.email}
                    </span>
                  )}
                  {selectedVendor.phone && (
                    <span className="inline-flex items-center gap-1">
                      <Phone className="w-3 h-3" /> {selectedVendor.phone}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedVendorId(null)}
                aria-label="Close drawer"
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 grid grid-cols-3 gap-4 text-xs">
              <div>
                <div className="text-slate-500">Total Net Billed</div>
                <div className="font-mono font-bold text-slate-900 mt-0.5">
                  {formatCurrency(vendorStats.get(selectedVendor.id)?.totalBilled || 0, currency)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Total Paid</div>
                <div className="font-mono font-bold text-emerald-700 mt-0.5">
                  {formatCurrency(vendorStats.get(selectedVendor.id)?.totalPaid || 0, currency)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Outstanding Payable</div>
                <div className="font-mono font-bold text-indigo-700 mt-0.5">
                  {formatCurrency(vendorStats.get(selectedVendor.id)?.totalPending || 0, currency)}
                </div>
              </div>
            </div>

            {/* Tabs */}
            <div className="px-6 border-b border-slate-200 flex items-center gap-6 text-xs font-medium">
              <button
                type="button"
                onClick={() => setDetailTab('invoices')}
                className={`py-3 border-b-2 inline-flex items-center gap-1.5 cursor-pointer ${
                  detailTab === 'invoices' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <FileText className="w-3.5 h-3.5" /> Invoices ({selectedVendorData.invs.length})
              </button>
              <button
                type="button"
                onClick={() => setDetailTab('payments')}
                className={`py-3 border-b-2 inline-flex items-center gap-1.5 cursor-pointer ${
                  detailTab === 'payments' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5" /> Payment History ({selectedVendorData.txns.length})
              </button>
              <button
                type="button"
                onClick={() => setDetailTab('ledger')}
                className={`py-3 border-b-2 inline-flex items-center gap-1.5 cursor-pointer ${
                  detailTab === 'ledger' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" /> Vendor Ledger ({selectedVendorData.leds.length})
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-3 text-xs">
              {selectedVendor.notes && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-slate-600">
                  {selectedVendor.notes}
                </div>
              )}

              {detailTab === 'invoices' && (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                  {selectedVendorData.invs.length === 0 ? (
                    <div className="p-6 text-center text-slate-500">No invoices linked to this vendor yet.</div>
                  ) : (
                    selectedVendorData.invs.map((inv) => {
                      const net = inv.totalAmount + (inv.debitAdjustedAmount || 0) - (inv.creditAdjustedAmount || 0);
                      return (
                        <div key={inv.id} className="p-3.5 flex items-center justify-between gap-3">
                          <div>
                            <div className="font-mono font-semibold text-slate-900">{inv.invoiceNumber}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {formatDate(inv.invoiceDate)} · Due {formatDate(inv.dueDate)} · {inv.approvalStatus || 'Pending Approval'}
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums">
                            <div className="font-semibold text-slate-900">{formatCurrency(net, inv.currency)}</div>
                            <div className="text-[11px] text-slate-500">{inv.status}</div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {detailTab === 'payments' && (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                  {selectedVendorData.txns.length === 0 ? (
                    <div className="p-6 text-center text-slate-500">No bank payment records matched to this vendor.</div>
                  ) : (
                    selectedVendorData.txns.map((t) => (
                      <div key={t.id} className="p-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-mono font-semibold text-slate-900">{t.transactionId}</div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">{t.description}</div>
                          <div className="text-[11px] text-slate-400">{formatDate(t.transactionDate)} · {t.matchStatus}</div>
                        </div>
                        <div className="font-mono tabular-nums font-semibold text-slate-900 shrink-0">
                          {formatCurrency(t.debitAmount || t.creditAmount, currency)}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {detailTab === 'ledger' && (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                  {selectedVendorData.leds.length === 0 ? (
                    <div className="p-6 text-center text-slate-500">No ledger entries recorded for this vendor.</div>
                  ) : (
                    selectedVendorData.leds.map((l) => (
                      <div key={l.id} className="p-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-mono font-semibold text-indigo-700">{l.entryCode} · {l.entryType.replace('_', ' ')}</div>
                          <div className="text-[11px] text-slate-600 truncate mt-0.5">{l.description}</div>
                          <div className="text-[11px] text-slate-400">{formatDate(l.date)} · Ref {l.referenceNumber}</div>
                        </div>
                        <div className="font-mono tabular-nums text-right shrink-0">
                          {l.debit > 0 && <div className="text-emerald-700 font-semibold">Dr {formatCurrency(l.debit, currency)}</div>}
                          {l.credit > 0 && <div className="text-slate-900 font-semibold">Cr {formatCurrency(l.credit, currency)}</div>}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Vendor Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900">
                {editing ? 'Edit Vendor Profile' : 'Register New Vendor'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Vendor Legal Name *</label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">GSTIN (syntax only)</label>
                  <input
                    value={form.gstin}
                    onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
                    placeholder="27AAAAA0000A1Z5"
                    maxLength={15}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as 'Active' | 'On Hold' })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-indigo-600"
                  >
                    <option value="Active">Active</option>
                    <option value="On Hold">On Hold</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Contact Person</label>
                  <input
                    value={form.contactPerson}
                    onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Payment Terms</label>
                  <input
                    value={form.paymentTerms}
                    onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Category</label>
                  <input
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Bank Account Last 4</label>
                  <input
                    value={form.bankAccountLast4}
                    maxLength={4}
                    onChange={(e) => setForm({ ...form, bankAccountLast4: e.target.value.replace(/\D/g, '') })}
                    placeholder="4821"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Address</label>
                  <input
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Notes</label>
                  <textarea
                    rows={2}
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 cursor-pointer"
                >
                  {editing ? 'Save Changes' : 'Register Vendor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Vendor"
        description={`Are you sure you want to remove "${deleteTarget?.name || ''}"? Linked invoices remain intact (${todayIso()}).`}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (deleteTarget) await deleteVendor(deleteTarget.id);
          setDeleteTarget(null);
          if (selectedVendorId === deleteTarget?.id) setSelectedVendorId(null);
        }}
      />
    </div>
  );
}
