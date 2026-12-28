import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Building2,
  ClipboardCheck,
  FileMinus2,
  FileScan,
  FileText,
  GitCompareArrows,
  History,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Settings,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrency } from '../lib/formatters';
import type { NavRoute } from '../types/finance';

const AVATAR_IMG = '/src/assets/images/avatar_accountant_1798461105673.jpg';

const NAV_GROUPS: { label: string; items: { id: NavRoute; label: string; icon: React.ComponentType<{ className?: string }> }[] }[] = [
  {
    label: 'Core Operations',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'invoices', label: 'Invoice Management', icon: FileText },
      { id: 'documents', label: 'Document Processing', icon: FileScan },
      { id: 'ledger', label: 'Ledger', icon: BookOpen },
      { id: 'bank', label: 'Bank Transactions', icon: Landmark },
      { id: 'reconciliation', label: 'Reconciliation', icon: GitCompareArrows },
    ],
  },
  {
    label: 'AP & Controls',
    items: [
      { id: 'vendors', label: 'Vendors', icon: Building2 },
      { id: 'three_way', label: '3-Way Matching', icon: ClipboardCheck },
      { id: 'approvals', label: 'Approvals', icon: UserCheck },
      { id: 'notes', label: 'Credit / Debit Notes', icon: FileMinus2 },
      { id: 'anomalies', label: 'Duplicate & Anomalies', icon: ShieldAlert },
      { id: 'audit', label: 'Audit Trail', icon: History },
    ],
  },
  {
    label: 'System',
    items: [
      { id: 'reports', label: 'Reports', icon: BarChart3 },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

const ROUTE_TITLES: Record<NavRoute, { title: string; subtitle: string }> = {
  dashboard: { title: 'Dashboard', subtitle: 'Live overview of AP controls, invoices, ledger balance, and reconciliation health' },
  invoices: { title: 'Invoice Management', subtitle: 'Filter, edit, link POs, verify, and manage all structured invoice records' },
  documents: { title: 'Document Processing', subtitle: 'Upload PDF/JPG/PNG invoices for OCR extraction and side-by-side review' },
  ledger: { title: 'Digital Ledger', subtitle: 'Debit, credit, note adjustments, and running payable balances' },
  bank: { title: 'Bank Transactions', subtitle: 'Import CSV/XLS/XLSX statements and flag duplicate transactions' },
  reconciliation: { title: 'Reconciliation', subtitle: 'Confidence-scored matching engine with manual approval and history' },
  vendors: { title: 'Vendor Management', subtitle: 'Supplier profiles, unverified GSTIN records, outstanding balances, and vendor ledgers' },
  three_way: { title: 'Three-Way Matching', subtitle: 'Compare Purchase Orders, GRNs, and Supplier Invoices for quantity and price accuracy' },
  approvals: { title: 'Invoice Approval Workflow', subtitle: 'Role-based approval queue with server-enforced permissions and activity tracking' },
  notes: { title: 'Credit & Debit Notes', subtitle: 'Issue or attach notes linked to original invoices and auto-adjust ledger balances' },
  anomalies: { title: 'Duplicate & Anomaly Detection', subtitle: 'Rule-based checks flagging items for human review — never auto-labeled as fraud' },
  audit: { title: 'Audit Trail', subtitle: 'Append-only searchable log of user actions, timestamps, and value changes' },
  reports: { title: 'Reports', subtitle: 'Export invoices, ledger, payments, and reconciliation to CSV, Excel, or PDF' },
  assistant: { title: 'AI Financial Assistant', subtitle: 'Ask questions backed directly by your live LedgerLens AP & reconciliation records' },
  notifications: { title: 'Notifications', subtitle: 'Alerts for uploads, approvals, PO mismatches, duplicates, and reconciliations' },
  settings: { title: 'Settings', subtitle: 'Profile, role, company GSTIN, currency (INR), and alert preferences' },
};

function LedgerLensLogo({ dark = true }: { dark?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 shrink-0">
      <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-xs">
        <svg viewBox="0 0 24 24" className="w-4.5 h-4.5 text-white" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="5.5" />
          <path d="M15 15l4.5 4.5" />
          <path d="M8 10.5h5" />
          <path d="M8 8.2h3.5" />
        </svg>
      </div>
      <span className={`font-display font-bold text-base tracking-tight whitespace-nowrap ${dark ? 'text-white' : 'text-slate-900'}`}>
        LedgerLens
      </span>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    activeRoute,
    setActiveRoute,
    profile,
    user,
    isDemoMode,
    emailNeedsVerification,
    resendVerificationEmail,
    unreadCount,
    invoices,
    transactions,
    ledgerEntries,
    vendors,
    purchaseOrders,
    activeRole,
    logout,
    toasts,
    dismissToast,
  } = useApp();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  const meta = ROUTE_TITLES[activeRoute];
  const currency = profile.currency || 'INR';

  const searchResults = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return null;
    const invHits = invoices
      .filter((i) => i.invoiceNumber.toLowerCase().includes(q) || i.vendorName.toLowerCase().includes(q) || i.gstin.toLowerCase().includes(q))
      .slice(0, 3);
    const vndHits = vendors
      .filter((v) => v.name.toLowerCase().includes(q) || v.gstin.toLowerCase().includes(q))
      .slice(0, 3);
    const poHits = purchaseOrders
      .filter((p) => p.poNumber.toLowerCase().includes(q) || p.vendorName.toLowerCase().includes(q))
      .slice(0, 3);
    const txnHits = transactions
      .filter((t) => t.transactionId.toLowerCase().includes(q) || t.description.toLowerCase().includes(q) || t.referenceNumber.toLowerCase().includes(q))
      .slice(0, 3);
    const ledHits = ledgerEntries
      .filter((l) => l.entryCode.toLowerCase().includes(q) || l.description.toLowerCase().includes(q) || l.invoiceNumber.toLowerCase().includes(q))
      .slice(0, 3);
    return {
      invHits,
      vndHits,
      poHits,
      txnHits,
      ledHits,
      total: invHits.length + vndHits.length + poHits.length + txnHits.length + ledHits.length,
    };
  }, [globalSearch, invoices, vendors, purchaseOrders, transactions, ledgerEntries]);

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#0F172A] text-slate-200 select-none">
      <div className="h-16 px-5 flex items-center justify-between border-b border-white/10">
        <button
          type="button"
          onClick={() => {
            setActiveRoute('dashboard');
            setMobileOpen(false);
          }}
          className="cursor-pointer"
        >
          <LedgerLensLogo dark />
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation"
          className="lg:hidden p-1.5 text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-4 overflow-y-auto" aria-label="Primary navigation">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="space-y-1">
            <div className="px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              {group.label}
            </div>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = activeRoute === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveRoute(item.id);
                    setMobileOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-300 hover:bg-white/8 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}

        <div className="pt-3 mt-3 border-t border-white/10">
          <button
            type="button"
            onClick={() => {
              setActiveRoute('assistant');
              setMobileOpen(false);
            }}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeRoute === 'assistant'
                ? 'bg-violet-600 text-white'
                : 'text-violet-200 hover:bg-white/8 hover:text-white'
            }`}
          >
            <Bot className="w-4 h-4 shrink-0" />
            <span className="truncate">AI Assistant</span>
          </button>
        </div>
      </nav>

      <div className="p-3 border-t border-white/10 space-y-2.5">
        {isDemoMode && (
          <div className="px-3 py-2 rounded-lg bg-violet-950/75 border border-violet-500/30 text-xs text-violet-100 leading-relaxed">
            <div className="font-semibold text-white">Demo Mode</div>
            <div className="text-violet-200/90 mt-0.5">Sample INR data stored locally.</div>
          </div>
        )}
        <button
          type="button"
          onClick={logout}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>{isDemoMode ? 'Exit Demo Workspace' : 'Sign out'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] h-full z-10">{SidebarContent}</aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Navigation Bar: Logo (mobile) / Search / Notifications / Profile */}
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0 flex-1 max-w-xl">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="lg:hidden">
              <LedgerLensLogo dark={false} />
            </div>

            {/* Global Search */}
            <div className="hidden sm:block relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={globalSearch}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search invoices, ledger, or transactions..."
                className="w-full pl-9 pr-3.5 py-2 text-xs bg-slate-100/80 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-indigo-600 transition-colors"
              />
              {searchFocused && searchResults && (
                <div className="absolute top-full left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden z-40">
                  {searchResults.total === 0 ? (
                    <div className="px-4 py-3 text-xs text-slate-500">No matching records for "{globalSearch}".</div>
                  ) : (
                    <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                      {searchResults.invHits.map((inv) => (
                        <button
                          key={inv.id}
                          type="button"
                          onMouseDown={() => {
                            setActiveRoute('invoices');
                            setGlobalSearch('');
                          }}
                          className="w-full px-4 py-2.5 text-left hover:bg-slate-50 flex items-center justify-between text-xs cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-slate-900">{inv.invoiceNumber}</div>
                            <div className="text-slate-500 truncate">Invoice · {inv.vendorName}</div>
                          </div>
                          <span className="font-mono font-medium text-slate-800 ml-2 shrink-0">
                            {formatCurrency(inv.totalAmount, currency)}
                          </span>
                        </button>
                      ))}
                      {searchResults.ledHits.map((le) => (
                        <button
                          key={le.id}
                          type="button"
                          onMouseDown={() => {
                            setActiveRoute('ledger');
                            setGlobalSearch('');
                          }}
                          className="w-full px-4 py-2.5 text-left hover:bg-slate-50 flex items-center justify-between text-xs cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-indigo-700">{le.entryCode}</div>
                            <div className="text-slate-500 truncate">Ledger · {le.description}</div>
                          </div>
                          <span className="font-mono font-medium text-slate-800 ml-2 shrink-0">
                            {formatCurrency(le.debit || le.credit, currency)}
                          </span>
                        </button>
                      ))}
                      {searchResults.vndHits.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onMouseDown={() => {
                            setActiveRoute('vendors');
                            setGlobalSearch('');
                          }}
                          className="w-full px-4 py-2.5 text-left hover:bg-slate-50 flex items-center justify-between text-xs cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">{v.name}</div>
                            <div className="text-slate-500 truncate">Vendor · {v.gstin || 'No GSTIN'}</div>
                          </div>
                          <span className="text-[11px] font-medium text-indigo-700 ml-2 shrink-0">{v.status}</span>
                        </button>
                      ))}
                      {searchResults.poHits.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onMouseDown={() => {
                            setActiveRoute('three_way');
                            setGlobalSearch('');
                          }}
                          className="w-full px-4 py-2.5 text-left hover:bg-slate-50 flex items-center justify-between text-xs cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-slate-900">{p.poNumber}</div>
                            <div className="text-slate-500 truncate">PO · {p.vendorName}</div>
                          </div>
                          <span className="font-mono font-medium text-slate-800 ml-2 shrink-0">
                            {formatCurrency(p.totalAmount, p.currency)}
                          </span>
                        </button>
                      ))}
                      {searchResults.txnHits.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onMouseDown={() => {
                            setActiveRoute('bank');
                            setGlobalSearch('');
                          }}
                          className="w-full px-4 py-2.5 text-left hover:bg-slate-50 flex items-center justify-between text-xs cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-slate-900">{t.transactionId}</div>
                            <div className="text-slate-500 truncate">Bank · {t.description}</div>
                          </div>
                          <span className="font-mono font-medium text-slate-800 ml-2 shrink-0">
                            {formatCurrency(t.debitAmount || t.creditAmount, currency)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setActiveRoute('notifications')}
              aria-label={`Notifications (${unreadCount} unread)`}
              className="relative p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              <Bell className="w-4.5 h-4.5" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-indigo-600 text-[10px] font-mono font-semibold text-white flex items-center justify-center">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveRoute('settings')}
              className="flex items-center gap-2.5 pl-2 pr-1 py-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <img
                src={user?.photoURL || AVATAR_IMG}
                alt={profile.displayName || 'User profile'}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover bg-slate-200"
              />
              <div className="hidden md:block text-left leading-tight">
                <div className="text-xs font-semibold text-slate-900 max-w-[130px] truncate">
                  {profile.displayName || user?.displayName || 'Finance Lead'}
                </div>
                <div className="text-[11px] text-slate-500 max-w-[140px] truncate">
                  {activeRole}
                </div>
              </div>
            </button>
          </div>
        </header>

        {emailNeedsVerification && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Please verify your email ({user?.email}) to save cloud records in Firestore.</span>
            </div>
            <button
              type="button"
              onClick={resendVerificationEmail}
              className="font-semibold underline hover:no-underline cursor-pointer whitespace-nowrap"
            >
              Resend verification
            </button>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          <div className="mb-6">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">{meta.title}</h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">{meta.subtitle}</p>
          </div>
          {children}
        </main>
      </div>

      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
        {toasts.map((t) => {
          const style =
            t.tone === 'success'
              ? 'bg-slate-900 text-white border-emerald-500/40'
              : t.tone === 'error'
                ? 'bg-red-700 text-white border-red-800'
                : t.tone === 'warning'
                  ? 'bg-amber-700 text-white border-amber-800'
                  : 'bg-slate-900 text-white border-slate-700';
          return (
            <div
              key={t.id}
              className={`pointer-events-auto flex items-start justify-between gap-3 px-4 py-3 rounded-lg border shadow-lg text-xs font-medium animate-slide-up ${style}`}
            >
              <span className="leading-relaxed">{t.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                aria-label="Dismiss"
                className="text-white/75 hover:text-white shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
