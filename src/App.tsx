import { Loader2, ShieldCheck } from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthView } from './components/AuthView';
import { AppShell } from './components/AppShell';
import { DashboardView } from './components/DashboardView';
import { InvoicesView } from './components/InvoicesView';
import { DocumentProcessingView } from './components/DocumentProcessingView';
import { LedgerView } from './components/LedgerView';
import { BankTransactionsView } from './components/BankTransactionsView';
import { ReconciliationView } from './components/ReconciliationView';
import { AssistantView } from './components/AssistantView';
import { ReportsView } from './components/ReportsView';
import { NotificationsView } from './components/NotificationsView';
import { SettingsView } from './components/SettingsView';
import { VendorsView } from './components/VendorsView';
import { ThreeWayMatchView } from './components/ThreeWayMatchView';
import { ApprovalsView } from './components/ApprovalsView';
import { NotesView } from './components/NotesView';
import { AnomaliesView } from './components/AnomaliesView';
import { AuditTrailView } from './components/AuditTrailView';

function LedgerLensRoot() {
  const { authReady, user, isDemoMode, activeRoute } = useApp();

  if (!authReady && !isDemoMode) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-3 text-slate-600">
        <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center">
          <ShieldCheck className="w-5 h-5" />
        </div>
        <div className="flex items-center gap-2 text-sm font-medium">
          <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
          <span>Loading LedgerLens...</span>
        </div>
      </div>
    );
  }

  if (!user && !isDemoMode) {
    return <AuthView />;
  }

  return (
    <AppShell>
      {activeRoute === 'dashboard' && <DashboardView />}
      {activeRoute === 'invoices' && <InvoicesView />}
      {activeRoute === 'documents' && <DocumentProcessingView />}
      {activeRoute === 'ledger' && <LedgerView />}
      {activeRoute === 'bank' && <BankTransactionsView />}
      {activeRoute === 'reconciliation' && <ReconciliationView />}
      {activeRoute === 'vendors' && <VendorsView />}
      {activeRoute === 'three_way' && <ThreeWayMatchView />}
      {activeRoute === 'approvals' && <ApprovalsView />}
      {activeRoute === 'notes' && <NotesView />}
      {activeRoute === 'anomalies' && <AnomaliesView />}
      {activeRoute === 'audit' && <AuditTrailView />}
      {activeRoute === 'reports' && <ReportsView />}
      {activeRoute === 'assistant' && <AssistantView />}
      {activeRoute === 'notifications' && <NotificationsView />}
      {activeRoute === 'settings' && <SettingsView />}
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <LedgerLensRoot />
      </AppProvider>
    </ErrorBoundary>
  );
}
