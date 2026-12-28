import React, { useEffect, useState } from 'react';
import { Database, Save } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { isValidGstin } from '../lib/formatters';
import type { CurrencyCode, UserRole } from '../types/finance';

export function SettingsView() {
  const { profile, activeRole, saveProfile, loadSampleData, isDemoMode, showToast } = useApp();

  const [displayName, setDisplayName] = useState(profile.displayName);
  const [roleTitle, setRoleTitle] = useState(profile.roleTitle || '');
  const [appRole, setAppRole] = useState<UserRole>(activeRole || 'Finance Manager');
  const [companyName, setCompanyName] = useState(profile.companyName || '');
  const [companyGstin, setCompanyGstin] = useState(profile.companyGstin || '');
  const [companyAddress, setCompanyAddress] = useState(profile.companyAddress || '');
  const [currency, setCurrency] = useState<CurrencyCode>(profile.currency || 'INR');
  const [defaultGstRate, setDefaultGstRate] = useState(String(profile.defaultGstRate ?? 18));
  const [fiscalYearStart, setFiscalYearStart] = useState(profile.fiscalYearStart || 'April');
  const [notifyOverdue, setNotifyOverdue] = useState(profile.notifyOverdue);
  const [notifyDuplicates, setNotifyDuplicates] = useState(profile.notifyDuplicates);
  const [notifyMatches, setNotifyMatches] = useState(profile.notifyMatches);
  const [notifyInvoices, setNotifyInvoices] = useState(profile.notifyInvoices);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDisplayName(profile.displayName);
    setRoleTitle(profile.roleTitle || '');
    setAppRole(profile.appRole || activeRole || 'Finance Manager');
    setCompanyName(profile.companyName || '');
    setCompanyGstin(profile.companyGstin || '');
    setCompanyAddress(profile.companyAddress || '');
    setCurrency(profile.currency || 'INR');
    setDefaultGstRate(String(profile.defaultGstRate ?? 18));
    setFiscalYearStart(profile.fiscalYearStart || 'April');
    setNotifyOverdue(profile.notifyOverdue);
    setNotifyDuplicates(profile.notifyDuplicates);
    setNotifyMatches(profile.notifyMatches);
    setNotifyInvoices(profile.notifyInvoices);
  }, [profile, activeRole]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      showToast('Display name cannot be empty.', 'warning');
      return;
    }
    if (companyGstin && !isValidGstin(companyGstin)) {
      showToast('Please enter a valid 15-character Indian GSTIN.', 'warning');
      return;
    }
    setSaving(true);
    try {
      await saveProfile({
        displayName: displayName.trim(),
        roleTitle: roleTitle.trim(),
        appRole,
        companyName: companyName.trim(),
        companyGstin: companyGstin.trim().toUpperCase(),
        companyAddress: companyAddress.trim(),
        currency,
        defaultGstRate: Math.min(100, Math.max(0, Number(defaultGstRate) || 18)),
        fiscalYearStart,
        notifyOverdue,
        notifyDuplicates,
        notifyMatches,
        notifyInvoices,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6 animate-fade-in">
      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Profile */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="font-display text-base font-semibold text-slate-900">User Profile</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Role / Title</label>
              <input
                type="text"
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                placeholder="Finance Controller"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Workflow Approval Role</label>
              <select
                value={appRole}
                onChange={(e) => setAppRole(e.target.value as UserRole)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
              >
                <option value="Finance Executive">Finance Executive</option>
                <option value="Finance Manager">Finance Manager</option>
                <option value="Administrator">Administrator</option>
              </select>
              <p className="text-[11px] text-slate-500 mt-1">
                Finance Executives can record invoices, vendors, POs, GRNs, and notes, but cannot approve/reject invoices, override 3-way matches, or void notes (enforced on server via <span className="font-mono">POST /api/validate-approval</span>).
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email Address</label>
              <input
                type="email"
                value={profile.email}
                readOnly
                className="w-full px-3 py-2 text-sm bg-slate-50 text-slate-500 border border-slate-200 rounded-lg"
              />
            </div>
          </div>
        </section>

        {/* Company & GST */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="font-display text-base font-semibold text-slate-900">Company &amp; GST Configuration</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Company Legal Name</label>
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Aarav Technologies Pvt Ltd"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Company GSTIN</label>
              <input
                type="text"
                value={companyGstin}
                onChange={(e) => setCompanyGstin(e.target.value.toUpperCase())}
                placeholder="27AADCA4821M1Z4"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Registered Address</label>
              <input
                type="text"
                value={companyAddress}
                onChange={(e) => setCompanyAddress(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Default Currency</label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
              >
                <option value="INR">INR (₹) — Indian Rupee</option>
                <option value="USD">USD ($) — US Dollar</option>
                <option value="EUR">EUR (€) — Euro</option>
                <option value="GBP">GBP (£) — British Pound</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Default GST Rate (%)</label>
              <select
                value={defaultGstRate}
                onChange={(e) => setDefaultGstRate(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
              >
                <option value="0">0% (Exempt)</option>
                <option value="5">5%</option>
                <option value="12">12%</option>
                <option value="18">18% (Standard Services)</option>
                <option value="28">28%</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Fiscal Year Start</label>
              <select
                value={fiscalYearStart}
                onChange={(e) => setFiscalYearStart(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600"
              >
                <option value="April">April (India FY)</option>
                <option value="January">January (Calendar Year)</option>
              </select>
            </div>
          </div>
        </section>

        {/* Notification Preferences */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <h3 className="font-display text-base font-semibold text-slate-900">Notification Preferences</h3>
          {(
            [
              { label: 'Overdue invoice alerts', val: notifyOverdue, set: setNotifyOverdue },
              { label: 'Duplicate bank transaction warnings', val: notifyDuplicates, set: setNotifyDuplicates },
              { label: 'Reconciliation match & approval updates', val: notifyMatches, set: setNotifyMatches },
              { label: 'Invoice upload & extraction alerts', val: notifyInvoices, set: setNotifyInvoices },
            ] as const
          ).map((item) => (
            <label key={item.label} className="flex items-center justify-between py-2 border-b border-slate-100 last:border-b-0 cursor-pointer">
              <span className="text-sm text-slate-700">{item.label}</span>
              <input
                type="checkbox"
                checked={item.val}
                onChange={(e) => item.set(e.target.checked)}
                className="w-4 h-4 accent-indigo-600 cursor-pointer"
              />
            </label>
          ))}
        </section>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      {/* Workspace Data Utility */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900">Sample Indian Business Data</h3>
          <p className="text-xs text-slate-500 mt-1">
            {isDemoMode
              ? 'Reset Demo Workspace with 13 sample invoices (incl. 1 duplicate test record), 11 vendors, 4 POs, 3 GRNs, 2 credit/debit notes & 18 transactions.'
              : 'Load 13 clearly labeled sample INR invoices (incl. 1 duplicate test record), 11 vendors, 4 POs, 3 GRNs, 2 credit/debit notes & 18 transactions.'}
          </p>
        </div>
        <button
          type="button"
          onClick={loadSampleData}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
        >
          <Database className="w-3.5 h-3.5" />
          {isDemoMode ? 'Reset Sample Data' : 'Load Sample Data'}
        </button>
      </section>
    </div>
  );
}
