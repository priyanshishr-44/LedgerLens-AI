import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from '../lib/firebase';
import { computeMatchApprovalPlan, runReconciliationEngine } from '../lib/reconciliationEngine';
import { buildInvoiceLedgerKey, buildLedgerFromInvoice, buildNoteLedgerKey, syncLedgerEntries } from '../lib/ledgerEngine';
import { buildThreeWayKey, computeThreeWayMatches, type ThreeWayMatchResult } from '../lib/threeWayMatchEngine';
import { detectAnomalies } from '../lib/anomalyEngine';
import {
  buildPaymentRecordKey,
  isMisclassifiedBankTxn,
  validateBankTxnDirection,
} from '../lib/bankGuards';
import {
  buildDemoAuditLogs,
  buildDemoCreditDebitNotes,
  buildDemoDocuments,
  buildDemoGrns,
  buildDemoInvoices,
  buildDemoNotifications,
  buildDemoPurchaseOrders,
  buildDemoTransactions,
  buildDemoVendors,
} from '../lib/sampleData';
import { formatCurrency, makeSafeId, todayIso } from '../lib/formatters';
import type {
  AnomalyAlert,
  AnomalyReview,
  AnomalyReviewStatus,
  AppNotification,
  ApprovalStatus,
  AuditLogEntry,
  BankTransaction,
  CreditDebitNote,
  GoodsReceivedNote,
  Invoice,
  LedgerEntry,
  NavRoute,
  NotificationType,
  PaymentRecord,
  PurchaseOrder,
  ReconciliationRecord,
  ReconciliationRun,
  ThreeWayDecision,
  UploadedDocument,
  UserProfile,
  UserRole,
  Vendor,
} from '../types/finance';

interface ToastItem {
  id: string;
  message: string;
  tone: 'success' | 'error' | 'info' | 'warning';
}

interface AppContextValue {
  authReady: boolean;
  user: User | null;
  isDemoMode: boolean;
  emailNeedsVerification: boolean;
  loadingData: boolean;
  aiConfigured: boolean;

  activeRoute: NavRoute;
  setActiveRoute: (route: NavRoute) => void;
  activeRole: UserRole;
  setActiveRole: (role: UserRole) => Promise<void>;

  profile: UserProfile;
  invoices: Invoice[];
  documents: UploadedDocument[];
  transactions: BankTransaction[];
  paymentRecords: PaymentRecord[];
  ledgerEntries: LedgerEntry[];
  reconciliations: ReconciliationRecord[];
  reconciliationRuns: ReconciliationRun[];
  notifications: AppNotification[];
  unreadCount: number;

  // Upgraded AP platform collections & derived views
  vendors: Vendor[];
  purchaseOrders: PurchaseOrder[];
  grns: GoodsReceivedNote[];
  threeWayDecisions: ThreeWayDecision[];
  threeWayMatches: ThreeWayMatchResult[];
  creditDebitNotes: CreditDebitNote[];
  anomalyReviews: AnomalyReview[];
  anomalies: AnomalyAlert[];
  auditLogs: AuditLogEntry[];

  toasts: ToastItem[];
  showToast: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;

  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (name: string, email: string, password: string, companyName: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  enterDemoMode: () => void;
  logout: () => Promise<void>;

  saveProfile: (updates: Partial<UserProfile>) => Promise<void>;
  addInvoice: (inv: Omit<Invoice, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<Invoice>;
  updateInvoice: (id: string, updates: Partial<Invoice>) => Promise<void>;
  deleteInvoice: (id: string) => Promise<void>;
  decideInvoiceApproval: (invoiceId: string, status: Exclude<ApprovalStatus, 'Pending Approval'>, reason: string) => Promise<boolean>;

  addDocumentRecord: (docRec: Omit<UploadedDocument, 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<UploadedDocument>;
  updateDocumentRecord: (id: string, updates: Partial<UploadedDocument>) => Promise<void>;
  deleteDocumentRecord: (id: string) => Promise<void>;

  addTransactions: (txns: Omit<BankTransaction, 'ownerId' | 'createdAt' | 'updatedAt'>[], options?: { skipDuplicates?: boolean }) => Promise<number>;
  deleteTransaction: (id: string) => Promise<void>;
  moveMisclassifiedTxnToLedger: (txnId: string) => Promise<void>;

  addPaymentRecord: (payment: Omit<PaymentRecord, 'id' | 'ownerId' | 'paymentNumber' | 'createdAt' | 'updatedAt'>) => Promise<PaymentRecord | null>;
  deletePaymentRecord: (id: string) => Promise<void>;

  addLedgerEntry: (entry: Omit<LedgerEntry, 'id' | 'ownerId' | 'entryCode' | 'createdAt' | 'updatedAt'>) => Promise<LedgerEntry | null>;
  deleteLedgerEntry: (id: string) => Promise<void>;

  // AP entity actions
  addVendor: (vendor: Omit<Vendor, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<Vendor>;
  updateVendor: (id: string, updates: Partial<Vendor>) => Promise<void>;
  deleteVendor: (id: string) => Promise<void>;

  addPurchaseOrder: (po: Omit<PurchaseOrder, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<PurchaseOrder>;
  updatePurchaseOrder: (id: string, updates: Partial<PurchaseOrder>) => Promise<void>;
  deletePurchaseOrder: (id: string) => Promise<void>;

  addGrn: (grn: Omit<GoodsReceivedNote, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<GoodsReceivedNote>;
  deleteGrn: (id: string) => Promise<void>;

  decideThreeWayMatch: (result: ThreeWayMatchResult, decision: 'Approved' | 'Rejected', reason: string) => Promise<boolean>;

  addCreditDebitNote: (note: Omit<CreditDebitNote, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<CreditDebitNote>;
  voidCreditDebitNote: (id: string, reason: string) => Promise<boolean>;

  reviewAnomaly: (anomalyId: string, status: AnomalyReviewStatus, note: string) => Promise<void>;

  runAutoReconciliation: () => Promise<void>;
  approveMatch: (recId: string) => Promise<{ ok: boolean; error?: string }>;
  rejectMatch: (recId: string) => Promise<{ ok: boolean; error?: string }>;
  markMatchUnmatched: (recId: string) => Promise<{ ok: boolean; error?: string }>;

  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  deleteNotification: (id: string) => Promise<void>;
  loadSampleData: () => Promise<void>;
}

const DEMO_STORAGE_KEY = 'ledgerlens_demo_workspace_v1';

const DEFAULT_PROFILE: UserProfile = {
  ownerId: 'demo_user',
  displayName: 'Ananya Deshmukh',
  email: 'finance@aaravtech.in',
  companyName: 'Aarav Technologies Pvt Ltd',
  companyGstin: '27AADCA4821M1Z4',
  companyAddress: '14th Floor, Bandra Kurla Complex, Mumbai 400051',
  currency: 'INR',
  defaultGstRate: 18,
  fiscalYearStart: 'April',
  roleTitle: 'VP Finance',
  appRole: 'Finance Manager',
  notifyOverdue: true,
  notifyDuplicates: true,
  notifyMatches: true,
  notifyInvoices: true,
};

function sanitizeInvoicePayload(inv: Invoice, ownerId: string) {
  const payload: Record<string, unknown> = {
    ownerId,
    invoiceNumber: String(inv.invoiceNumber || 'INV-001').slice(0, 64),
    invoiceDate: String(inv.invoiceDate || todayIso()).slice(0, 20),
    dueDate: String(inv.dueDate || todayIso()).slice(0, 20),
    vendorName: String(inv.vendorName || 'Unknown Vendor').slice(0, 160),
    customerName: String(inv.customerName || '').slice(0, 160),
    gstin: String(inv.gstin || '').toUpperCase().slice(0, 20),
    subtotal: Number.isFinite(inv.subtotal) ? Math.max(0, Number(inv.subtotal)) : 0,
    taxAmount: Number.isFinite(inv.taxAmount) ? Math.max(0, Number(inv.taxAmount)) : 0,
    gstRate: Number.isFinite(inv.gstRate) ? Math.min(100, Math.max(0, Number(inv.gstRate))) : 0,
    totalAmount: Number.isFinite(inv.totalAmount) ? Math.max(0, Number(inv.totalAmount)) : 0,
    paidAmount: Number.isFinite(inv.paidAmount) ? Math.max(0, Number(inv.paidAmount)) : 0,
    currency: ['INR', 'USD', 'EUR', 'GBP'].includes(inv.currency) ? inv.currency : 'INR',
    paymentTerms: String(inv.paymentTerms || 'Net 30').slice(0, 80),
    category: String(inv.category || 'General').slice(0, 60),
    status: inv.status,
    source: inv.source,
    fileName: String(inv.fileName || '').slice(0, 200),
    documentId: String(inv.documentId || '').slice(0, 128),
    notes: String(inv.notes || '').slice(0, 1000),
    vendorId: String(inv.vendorId || '').slice(0, 128),
    poNumber: String(inv.poNumber || '').slice(0, 64),
    approvalStatus: inv.approvalStatus || 'Pending Approval',
    approvedBy: String(inv.approvedBy || '').slice(0, 120),
    approvedAt: String(inv.approvedAt || '').slice(0, 40),
    rejectionReason: String(inv.rejectionReason || '').slice(0, 400),
    creditAdjustedAmount: Number.isFinite(inv.creditAdjustedAmount) ? Math.max(0, Number(inv.creditAdjustedAmount)) : 0,
    debitAdjustedAmount: Number.isFinite(inv.debitAdjustedAmount) ? Math.max(0, Number(inv.debitAdjustedAmount)) : 0,
  };
  return payload;
}

function sanitizeDocumentPayload(d: UploadedDocument, ownerId: string) {
  return {
    ownerId,
    fileName: String(d.fileName || 'invoice.pdf').slice(0, 200),
    mimeType: String(d.mimeType || 'application/pdf').slice(0, 80),
    fileSizeBytes: Number.isFinite(d.fileSizeBytes) ? Math.max(0, Number(d.fileSizeBytes)) : 0,
    status: d.status,
    invoiceId: String(d.invoiceId || '').slice(0, 128),
    invoiceNumber: String(d.invoiceNumber || '').slice(0, 64),
    extractedCount: Math.max(0, Math.min(50, Number(d.extractedCount) || 0)),
    uncertainCount: Math.max(0, Math.min(50, Number(d.uncertainCount) || 0)),
    missingCount: Math.max(0, Math.min(50, Number(d.missingCount) || 0)),
    errorMessage: String(d.errorMessage || '').slice(0, 400),
    uploadedDate: String(d.uploadedDate || todayIso()).slice(0, 30),
  };
}

function sanitizeTxnPayload(txn: BankTransaction, ownerId: string) {
  return {
    ownerId,
    transactionId: String(txn.transactionId || txn.id).slice(0, 80),
    transactionDate: String(txn.transactionDate || todayIso()).slice(0, 20),
    description: String(txn.description || 'Bank Entry').slice(0, 400),
    debitAmount: Number.isFinite(txn.debitAmount) ? Math.max(0, Number(txn.debitAmount)) : 0,
    creditAmount: Number.isFinite(txn.creditAmount) ? Math.max(0, Number(txn.creditAmount)) : 0,
    transactionType: txn.debitAmount > 0 ? 'Debit' : 'Credit',
    referenceNumber: String(txn.referenceNumber || '').slice(0, 80),
    accountDetails: String(txn.accountDetails || '').slice(0, 120),
    isDuplicate: Boolean(txn.isDuplicate),
    duplicateOfId: String(txn.duplicateOfId || '').slice(0, 128),
    source: txn.source,
    matchStatus: txn.matchStatus,
  };
}

function sanitizeLedgerPayload(entry: LedgerEntry, ownerId: string) {
  return {
    ownerId,
    entryCode: String(entry.entryCode || 'LED-0001').slice(0, 40),
    date: String(entry.date || todayIso()).slice(0, 20),
    description: String(entry.description || 'Ledger Entry').slice(0, 400),
    invoiceId: String(entry.invoiceId || '').slice(0, 128),
    invoiceNumber: String(entry.invoiceNumber || '').slice(0, 80),
    counterparty: String(entry.counterparty || 'Unknown').slice(0, 160),
    debit: Number.isFinite(entry.debit) ? Math.max(0, Number(entry.debit)) : 0,
    credit: Number.isFinite(entry.credit) ? Math.max(0, Number(entry.credit)) : 0,
    referenceNumber: String(entry.referenceNumber || '').slice(0, 120),
    entryType: entry.entryType,
    source: entry.source,
    deduplicationKey: String(entry.deduplicationKey || entry.id).slice(0, 160),
    notes: String(entry.notes || '').slice(0, 600),
  };
}

function sanitizeRecPayload(rec: ReconciliationRecord, ownerId: string) {
  return {
    ownerId,
    invoiceId: String(rec.invoiceId || '').slice(0, 128),
    invoiceIds: rec.invoiceIds.slice(0, 25).map((s) => String(s).slice(0, 128)),
    invoiceNumber: String(rec.invoiceNumber || '').slice(0, 120),
    vendorName: String(rec.vendorName || '').slice(0, 160),
    invoiceAmount: Number.isFinite(rec.invoiceAmount) ? Math.max(0, Number(rec.invoiceAmount)) : 0,
    transactionId: String(rec.transactionId || '').slice(0, 128),
    transactionIds: rec.transactionIds.slice(0, 25).map((s) => String(s).slice(0, 128)),
    paymentRecordIds: (rec.paymentRecordIds || []).slice(0, 25).map((s) => String(s).slice(0, 128)),
    paymentAmount: Number.isFinite(rec.paymentAmount) ? Math.max(0, Number(rec.paymentAmount)) : 0,
    variance: Number.isFinite(rec.variance) ? Number(rec.variance) : 0,
    confidence: Number.isFinite(rec.confidence) ? Math.min(100, Math.max(0, Number(rec.confidence))) : 0,
    matchCategory: rec.matchCategory,
    matchType: rec.matchType,
    reviewStatus: rec.reviewStatus,
    matchStatus: rec.matchStatus,
    reasons: rec.reasons.slice(0, 20).map((r) => String(r).slice(0, 300)),
  };
}

function sanitizePaymentRecordPayload(p: PaymentRecord, ownerId: string) {
  return {
    ownerId,
    paymentNumber: String(p.paymentNumber || 'PAY-0001').slice(0, 40),
    paymentDate: String(p.paymentDate || todayIso()).slice(0, 20),
    invoiceId: String(p.invoiceId || '').slice(0, 128),
    invoiceNumber: String(p.invoiceNumber || '').slice(0, 80),
    vendorName: String(p.vendorName || 'Unknown').slice(0, 160),
    direction: p.direction === 'Inflow' ? 'Inflow' : 'Outflow',
    amount: Number.isFinite(p.amount) ? Math.max(0.01, Number(p.amount)) : 0.01,
    paymentMethod: p.paymentMethod || 'Bank Transfer',
    referenceNumber: String(p.referenceNumber || '').slice(0, 120),
    bankTransactionId: String(p.bankTransactionId || '').slice(0, 128),
    bankTxnRef: String(p.bankTxnRef || '').slice(0, 80),
    ledgerEntryId: String(p.ledgerEntryId || '').slice(0, 128),
    verificationStatus: p.verificationStatus || 'Pending Verification',
    source: p.source || 'bank_manual',
    notes: String(p.notes || '').slice(0, 600),
  };
}

function sanitizeVendorPayload(v: Vendor, ownerId: string) {
  return {
    ownerId,
    name: String(v.name || 'Vendor').slice(0, 160),
    gstin: String(v.gstin || '').toUpperCase().slice(0, 20),
    contactPerson: String(v.contactPerson || '').slice(0, 120),
    email: String(v.email || '').slice(0, 180),
    phone: String(v.phone || '').slice(0, 40),
    address: String(v.address || '').slice(0, 300),
    paymentTerms: String(v.paymentTerms || 'Net 30').slice(0, 80),
    bankAccountLast4: String(v.bankAccountLast4 || '').slice(0, 8),
    category: String(v.category || 'General').slice(0, 60),
    status: v.status === 'On Hold' ? 'On Hold' : 'Active',
    notes: String(v.notes || '').slice(0, 600),
    source: v.source,
  };
}

function sanitizePoPayload(po: PurchaseOrder, ownerId: string) {
  return {
    ownerId,
    poNumber: String(po.poNumber || 'PO-001').slice(0, 64),
    vendorId: String(po.vendorId || '').slice(0, 128),
    vendorName: String(po.vendorName || 'Vendor').slice(0, 160),
    poDate: String(po.poDate || todayIso()).slice(0, 20),
    expectedDeliveryDate: String(po.expectedDeliveryDate || '').slice(0, 20),
    status: po.status,
    currency: ['INR', 'USD', 'EUR', 'GBP'].includes(po.currency) ? po.currency : 'INR',
    lineItems: (po.lineItems || []).slice(0, 50),
    subtotal: Number.isFinite(po.subtotal) ? Math.max(0, Number(po.subtotal)) : 0,
    taxAmount: Number.isFinite(po.taxAmount) ? Math.max(0, Number(po.taxAmount)) : 0,
    totalAmount: Number.isFinite(po.totalAmount) ? Math.max(0, Number(po.totalAmount)) : 0,
    notes: String(po.notes || '').slice(0, 600),
    source: po.source,
  };
}

function sanitizeGrnPayload(grn: GoodsReceivedNote, ownerId: string) {
  return {
    ownerId,
    grnNumber: String(grn.grnNumber || 'GRN-001').slice(0, 64),
    poId: String(grn.poId || '').slice(0, 128),
    poNumber: String(grn.poNumber || '').slice(0, 64),
    vendorId: String(grn.vendorId || '').slice(0, 128),
    vendorName: String(grn.vendorName || 'Vendor').slice(0, 160),
    receivedDate: String(grn.receivedDate || todayIso()).slice(0, 20),
    receivedBy: String(grn.receivedBy || '').slice(0, 120),
    lineItems: (grn.lineItems || []).slice(0, 50),
    totalReceivedAmount: Number.isFinite(grn.totalReceivedAmount) ? Math.max(0, Number(grn.totalReceivedAmount)) : 0,
    notes: String(grn.notes || '').slice(0, 600),
    source: grn.source,
  };
}

function sanitizeNotePayload(n: CreditDebitNote, ownerId: string) {
  return {
    ownerId,
    noteNumber: String(n.noteNumber || 'NOTE-001').slice(0, 64),
    noteType: n.noteType,
    noteDate: String(n.noteDate || todayIso()).slice(0, 20),
    invoiceId: String(n.invoiceId || '').slice(0, 128),
    invoiceNumber: String(n.invoiceNumber || '').slice(0, 64),
    vendorName: String(n.vendorName || 'Vendor').slice(0, 160),
    amount: Number.isFinite(n.amount) ? Math.max(0, Number(n.amount)) : 0,
    taxAmount: Number.isFinite(n.taxAmount) ? Math.max(0, Number(n.taxAmount)) : 0,
    totalAmount: Number.isFinite(n.totalAmount) ? Math.max(0, Number(n.totalAmount)) : 0,
    reason: String(n.reason || '').slice(0, 300),
    status: n.status,
    fileName: String(n.fileName || '').slice(0, 200),
    notes: String(n.notes || '').slice(0, 600),
    source: n.source,
  };
}

function sanitizeAuditPayload(entry: AuditLogEntry, ownerId: string) {
  return {
    ownerId,
    actorName: String(entry.actorName || 'User').slice(0, 120),
    actorEmail: String(entry.actorEmail || '').slice(0, 180),
    actorRole: entry.actorRole,
    action: String(entry.action || 'ACTION').slice(0, 80),
    entityType: String(entry.entityType || 'Record').slice(0, 60),
    entityId: String(entry.entityId || '').slice(0, 128),
    entityLabel: String(entry.entityLabel || '').slice(0, 160),
    previousValue: String(entry.previousValue || '').slice(0, 500),
    newValue: String(entry.newValue || '').slice(0, 500),
    summary: String(entry.summary || '').slice(0, 400),
    timestampIso: String(entry.timestampIso || new Date().toISOString()).slice(0, 40),
  };
}

async function checkApprovalPermissionOnServer(
  role: UserRole,
  action: 'approve_invoice' | 'reject_invoice' | 'approve_three_way' | 'reject_three_way' | 'void_note',
  entityLabel: string,
  reason?: string
): Promise<{ allowed: boolean; error?: string }> {
  try {
    const res = await fetch('/api/validate-approval', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role, action, entityLabel, reason }),
    });
    const data = await res.json();
    if (!res.ok || !data?.allowed) {
      return { allowed: false, error: data?.error || 'Action not permitted for current role.' };
    }
    return { allowed: true };
  } catch {
    // Fallback client guard if API temporarily unreachable
    if (role === 'Finance Executive') {
      return {
        allowed: false,
        error: `Role "Finance Executive" is not authorized to perform "${action.replace(/_/g, ' ')}". Escalate to a Finance Manager or Administrator.`,
      };
    }
    return { allowed: true };
  }
}

function buildInitialDemoState() {
  const ownerId = 'demo_user';
  const rawInv = buildDemoInvoices(ownerId);
  const rawTxn = buildDemoTransactions(ownerId).map((t) => ({
    ...t,
    transactionType: (t.debitAmount > 0 ? 'Debit' : 'Credit') as 'Debit' | 'Credit',
  }));
  const result = runReconciliationEngine(ownerId, rawInv, rawTxn, []);
  let ledger = syncLedgerEntries(ownerId, result.updatedInvoices, result.reconciliations, result.updatedTransactions, []);
  const notes = buildDemoCreditDebitNotes(ownerId);

  // Post demo credit/debit notes into ledger once with deterministic keys
  for (const n of notes) {
    if (n.status !== 'Applied') continue;
    const key = buildNoteLedgerKey(n.noteNumber, n.invoiceNumber);
    if (!ledger.some((l) => l.deduplicationKey === key)) {
      ledger = [
        ...ledger,
        {
          id: `demo_led_${n.id}`,
          ownerId,
          entryCode: `LED-${String(ledger.length + 1).padStart(4, '0')}`,
          date: n.noteDate,
          description: `${n.noteType} ${n.noteNumber} linked to ${n.invoiceNumber} — ${n.vendorName}`,
          invoiceId: n.invoiceId,
          invoiceNumber: n.invoiceNumber,
          counterparty: n.vendorName,
          debit: n.noteType === 'Credit Note' ? Number(n.totalAmount.toFixed(2)) : 0,
          credit: n.noteType === 'Debit Note' ? Number(n.totalAmount.toFixed(2)) : 0,
          referenceNumber: n.noteNumber,
          entryType: n.noteType === 'Credit Note' ? 'credit_note' : 'debit_note',
          source: 'demo',
          deduplicationKey: key,
          notes: n.reason,
        },
      ];
    }
  }

  const docs = buildDemoDocuments(ownerId);
  const run: ReconciliationRun = {
    id: 'demo_run_initial',
    ownerId,
    runDate: new Date().toISOString(),
    totalChecked: rawInv.length,
    matchedCount: result.stats.exactMatches + result.stats.highConfidenceMatches,
    partialCount: result.stats.partialMatches,
    unmatchedCount: result.stats.unmatchedInvoices,
    mismatchCount: result.reconciliations.filter((r) => r.matchStatus === 'Mismatch').length,
    duplicateCount: result.stats.duplicateCount,
    accuracyPercent: result.stats.accuracyPercent,
    summaryNote: 'Initial demo reconciliation across 13 sample INR invoices (incl. 1 duplicate test record) and 18 bank transactions.',
  };

  return {
    profile: DEFAULT_PROFILE,
    invoices: result.updatedInvoices,
    documents: docs,
    transactions: result.updatedTransactions,
    paymentRecords: result.updatedPaymentRecords,
    ledgerEntries: ledger,
    reconciliations: result.reconciliations,
    reconciliationRuns: [run],
    notifications: buildDemoNotifications(ownerId),
    vendors: buildDemoVendors(ownerId),
    purchaseOrders: buildDemoPurchaseOrders(ownerId),
    grns: buildDemoGrns(ownerId),
    threeWayDecisions: [] as ThreeWayDecision[],
    creditDebitNotes: notes,
    anomalyReviews: [] as AnomalyReview[],
    auditLogs: buildDemoAuditLogs(ownerId),
  };
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [aiConfigured, setAiConfigured] = useState(true);
  const [activeRoute, setActiveRoute] = useState<NavRoute>('dashboard');

  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [documents, setDocuments] = useState<UploadedDocument[]>([]);
  const [transactions, setTransactions] = useState<BankTransaction[]>([]);
  const [paymentRecords, setPaymentRecords] = useState<PaymentRecord[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntry[]>([]);
  const [reconciliations, setReconciliations] = useState<ReconciliationRecord[]>([]);
  const [reconciliationRuns, setReconciliationRuns] = useState<ReconciliationRun[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [grns, setGrns] = useState<GoodsReceivedNote[]>([]);
  const [threeWayDecisions, setThreeWayDecisions] = useState<ThreeWayDecision[]>([]);
  const [creditDebitNotes, setCreditDebitNotes] = useState<CreditDebitNote[]>([]);
  const [anomalyReviews, setAnomalyReviews] = useState<AnomalyReview[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const activeRole: UserRole = profile.appRole || 'Finance Manager';

  const threeWayMatches = useMemo(
    () => computeThreeWayMatches(purchaseOrders, grns, invoices, threeWayDecisions),
    [purchaseOrders, grns, invoices, threeWayDecisions]
  );

  const anomalies = useMemo(
    () => detectAnomalies(invoices, documents, transactions, reconciliations, threeWayMatches, anomalyReviews),
    [invoices, documents, transactions, reconciliations, threeWayMatches, anomalyReviews]
  );

  const showToast = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    const id = makeSafeId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Persist demo workspace to localStorage
  useEffect(() => {
    if (!isDemoMode) return;
    try {
      const leanDocs = documents.map(({ previewDataUrl: _preview, ...rest }) => rest);
      localStorage.setItem(
        DEMO_STORAGE_KEY,
        JSON.stringify({
          profile,
          invoices,
          documents: leanDocs,
          transactions,
          paymentRecords,
          ledgerEntries,
          reconciliations,
          reconciliationRuns,
          notifications,
          vendors,
          purchaseOrders,
          grns,
          threeWayDecisions,
          creditDebitNotes,
          anomalyReviews,
          auditLogs,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [
    isDemoMode,
    profile,
    invoices,
    documents,
    transactions,
    paymentRecords,
    ledgerEntries,
    reconciliations,
    reconciliationRuns,
    notifications,
    vendors,
    purchaseOrders,
    grns,
    threeWayDecisions,
    creditDebitNotes,
    anomalyReviews,
    auditLogs,
  ]);

  useEffect(() => {
    testFirestoreConnection();
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => {
        if (typeof d?.aiConfigured === 'boolean') setAiConfigured(d.aiConfigured);
      })
      .catch(() => setAiConfigured(false));
  }, []);

  const loadUserWorkspace = useCallback(
    async (firebaseUser: User) => {
      setLoadingData(true);
      const uid = firebaseUser.uid;
      try {
        const profileRef = doc(db, 'users', uid);
        const profileSnap = await getDoc(profileRef);
        if (profileSnap.exists()) {
          const data = profileSnap.data() as UserProfile;
          setProfile({ ...DEFAULT_PROFILE, ...data, appRole: data.appRole || 'Finance Manager' });
        } else {
          const freshProfile: UserProfile = {
            ...DEFAULT_PROFILE,
            ownerId: uid,
            displayName: (firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Finance User').slice(0, 120),
            email: (firebaseUser.email || '').slice(0, 180),
            companyName: '',
            companyGstin: '',
            companyAddress: '',
            roleTitle: 'Finance Lead',
            appRole: 'Administrator',
          };
          setProfile(freshProfile);
          if (firebaseUser.emailVerified) {
            await setDoc(profileRef, {
              ...freshProfile,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }

        const [
          invSnap,
          docSnap,
          txnSnap,
          ledSnap,
          recSnap,
          runSnap,
          notifSnap,
          vndSnap,
          poSnap,
          grnSnap,
          twdSnap,
          noteSnap,
          anomSnap,
          auditSnap,
          payRecSnap,
        ] = await Promise.all([
          getDocs(query(collection(db, 'users', uid, 'invoices'), limit(200))),
          getDocs(query(collection(db, 'users', uid, 'documents'), limit(150))),
          getDocs(query(collection(db, 'users', uid, 'transactions'), limit(200))),
          getDocs(query(collection(db, 'users', uid, 'ledger'), limit(300))),
          getDocs(query(collection(db, 'users', uid, 'reconciliations'), limit(200))),
          getDocs(query(collection(db, 'users', uid, 'reconciliationRuns'), limit(50))),
          getDocs(query(collection(db, 'users', uid, 'notifications'), limit(100))),
          getDocs(query(collection(db, 'users', uid, 'vendors'), limit(200))),
          getDocs(query(collection(db, 'users', uid, 'purchaseOrders'), limit(200))),
          getDocs(query(collection(db, 'users', uid, 'grns'), limit(200))),
          getDocs(query(collection(db, 'users', uid, 'threeWayDecisions'), limit(200))),
          getDocs(query(collection(db, 'users', uid, 'creditDebitNotes'), limit(200))),
          getDocs(query(collection(db, 'users', uid, 'anomalyReviews'), limit(200))),
          getDocs(query(collection(db, 'users', uid, 'auditLogs'), limit(300))),
          getDocs(query(collection(db, 'users', uid, 'paymentRecords'), limit(250))),
        ]);

        setInvoices(invSnap.docs.map((d) => ({ ...(d.data() as Invoice), id: d.id })));
        setDocuments(docSnap.docs.map((d) => ({ ...(d.data() as UploadedDocument), id: d.id })));
        setTransactions(txnSnap.docs.map((d) => ({ ...(d.data() as BankTransaction), id: d.id })));
        setPaymentRecords(payRecSnap.docs.map((d) => ({ ...(d.data() as PaymentRecord), id: d.id })));
        setLedgerEntries(ledSnap.docs.map((d) => ({ ...(d.data() as LedgerEntry), id: d.id })));
        setReconciliations(recSnap.docs.map((d) => ({ ...(d.data() as ReconciliationRecord), id: d.id })));
        setReconciliationRuns(
          runSnap.docs
            .map((d) => ({ ...(d.data() as ReconciliationRun), id: d.id }))
            .sort((a, b) => b.runDate.localeCompare(a.runDate))
        );
        setNotifications(
          notifSnap.docs
            .map((d) => {
              const data = d.data() as AppNotification & { createdAt?: { toDate?: () => Date } };
              return {
                ...data,
                id: d.id,
                createdAtIso: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : new Date().toISOString(),
              };
            })
            .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))
        );
        setVendors(vndSnap.docs.map((d) => ({ ...(d.data() as Vendor), id: d.id })));
        setPurchaseOrders(poSnap.docs.map((d) => ({ ...(d.data() as PurchaseOrder), id: d.id })));
        setGrns(grnSnap.docs.map((d) => ({ ...(d.data() as GoodsReceivedNote), id: d.id })));
        setThreeWayDecisions(twdSnap.docs.map((d) => ({ ...(d.data() as ThreeWayDecision), id: d.id })));
        setCreditDebitNotes(noteSnap.docs.map((d) => ({ ...(d.data() as CreditDebitNote), id: d.id })));
        setAnomalyReviews(anomSnap.docs.map((d) => ({ ...(d.data() as AnomalyReview), id: d.id })));
        setAuditLogs(
          auditSnap.docs
            .map((d) => ({ ...(d.data() as AuditLogEntry), id: d.id }))
            .sort((a, b) => b.timestampIso.localeCompare(a.timestampIso))
        );
      } catch (err) {
        if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
          handleFirestoreError(err, OperationType.GET, `users/${uid}`);
        }
        showToast('Could not load saved workspace data.', 'error');
      } finally {
        setLoadingData(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        setIsDemoMode(false);
        loadUserWorkspace(firebaseUser);
      }
    });
    return unsub;
  }, [loadUserWorkspace]);

  const emailNeedsVerification = Boolean(user && !user.emailVerified && !isDemoMode);

  const pushNotification = useCallback(
    async (type: NotificationType, title: string, message: string, severity: AppNotification['severity']) => {
      const id = makeSafeId('notif');
      const ownerId = isDemoMode ? 'demo_user' : user?.uid || 'demo_user';
      const entry: AppNotification = {
        id,
        ownerId,
        type,
        title: title.slice(0, 120),
        message: message.slice(0, 400),
        read: false,
        severity,
        createdAtIso: new Date().toISOString(),
      };
      setNotifications((prev) => [entry, ...prev].slice(0, 100));

      if (!isDemoMode && user && user.emailVerified) {
        await setDoc(doc(db, 'users', user.uid, 'notifications', id), {
          ownerId: user.uid,
          type: entry.type,
          title: entry.title,
          message: entry.message,
          read: false,
          severity: entry.severity,
          createdAt: serverTimestamp(),
        }).catch((e) => console.error(e));
      }
    },
    [isDemoMode, user]
  );

  const logAudit = useCallback(
    async (input: {
      action: string;
      entityType: string;
      entityId: string;
      entityLabel: string;
      previousValue: string;
      newValue: string;
      summary: string;
    }) => {
      const id = makeSafeId('audit');
      const ownerId = isDemoMode ? 'demo_user' : user?.uid || 'demo_user';
      const entry: AuditLogEntry = {
        id,
        ownerId,
        actorName: profile.displayName || 'Finance User',
        actorEmail: profile.email || user?.email || '',
        actorRole: activeRole,
        action: input.action.slice(0, 80),
        entityType: input.entityType.slice(0, 60),
        entityId: input.entityId.slice(0, 128),
        entityLabel: input.entityLabel.slice(0, 160),
        previousValue: input.previousValue.slice(0, 500),
        newValue: input.newValue.slice(0, 500),
        summary: input.summary.slice(0, 400),
        timestampIso: new Date().toISOString(),
      };
      setAuditLogs((prev) => [entry, ...prev].slice(0, 300));

      if (!isDemoMode && user && user.emailVerified) {
        await setDoc(doc(db, 'users', user.uid, 'auditLogs', id), {
          ...sanitizeAuditPayload(entry, user.uid),
          createdAt: serverTimestamp(),
        }).catch((e) => console.error('Audit log write failed:', e));
      }
    },
    [isDemoMode, user, profile.displayName, profile.email, activeRole]
  );

  const loginWithGoogle = useCallback(async () => {
    const provider = new GoogleAuthProvider();
    await signInWithPopup(auth, provider);
    setActiveRoute('dashboard');
    showToast('Signed in with Google.', 'success');
  }, [showToast]);

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      setActiveRoute('dashboard');
      showToast('Signed in successfully.', 'success');
    },
    [showToast]
  );

  const registerWithEmail = useCallback(
    async (name: string, email: string, password: string, companyName: string) => {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateProfile(cred.user, { displayName: name.trim() });
      await sendEmailVerification(cred.user);
      setProfile((prev) => ({
        ...prev,
        ownerId: cred.user.uid,
        displayName: name.trim(),
        email: email.trim(),
        companyName: companyName.trim(),
        appRole: 'Administrator',
      }));
      setActiveRoute('dashboard');
      showToast('Account created! Please verify your email address before saving cloud records.', 'info');
    },
    [showToast]
  );

  const resetPassword = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) return;
    await sendEmailVerification(auth.currentUser);
    showToast('Verification email sent. Refresh once verified.', 'success');
  }, [showToast]);

  const enterDemoMode = useCallback(() => {
    try {
      const saved = localStorage.getItem(DEMO_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.invoices?.length) {
          const freshFallback = buildInitialDemoState();
          setProfile({ ...DEFAULT_PROFILE, ...(parsed.profile || {}) });
          setInvoices(parsed.invoices);
          setDocuments(parsed.documents || []);
          setTransactions(parsed.transactions || []);
          setPaymentRecords(parsed.paymentRecords || []);
          setLedgerEntries(parsed.ledgerEntries || []);
          setReconciliations(parsed.reconciliations || []);
          setReconciliationRuns(parsed.reconciliationRuns || []);
          setNotifications(parsed.notifications || []);
          setVendors(parsed.vendors?.length ? parsed.vendors : freshFallback.vendors);
          setPurchaseOrders(parsed.purchaseOrders?.length ? parsed.purchaseOrders : freshFallback.purchaseOrders);
          setGrns(parsed.grns?.length ? parsed.grns : freshFallback.grns);
          setThreeWayDecisions(parsed.threeWayDecisions || []);
          setCreditDebitNotes(parsed.creditDebitNotes?.length ? parsed.creditDebitNotes : freshFallback.creditDebitNotes);
          setAnomalyReviews(parsed.anomalyReviews || []);
          setAuditLogs(parsed.auditLogs?.length ? parsed.auditLogs : freshFallback.auditLogs);
          setIsDemoMode(true);
          setActiveRoute('dashboard');
          showToast('Loaded saved Demo Workspace.', 'info');
          return;
        }
      }
    } catch {
      // fall through
    }
    const fresh = buildInitialDemoState();
    setProfile(fresh.profile);
    setInvoices(fresh.invoices);
    setDocuments(fresh.documents);
    setTransactions(fresh.transactions);
    setPaymentRecords(fresh.paymentRecords);
    setLedgerEntries(fresh.ledgerEntries);
    setReconciliations(fresh.reconciliations);
    setReconciliationRuns(fresh.reconciliationRuns);
    setNotifications(fresh.notifications);
    setVendors(fresh.vendors);
    setPurchaseOrders(fresh.purchaseOrders);
    setGrns(fresh.grns);
    setThreeWayDecisions(fresh.threeWayDecisions);
    setCreditDebitNotes(fresh.creditDebitNotes);
    setAnomalyReviews(fresh.anomalyReviews);
    setAuditLogs(fresh.auditLogs);
    setIsDemoMode(true);
    setActiveRoute('dashboard');
    showToast('Demo Workspace active — sample Indian AP & reconciliation records loaded.', 'info');
  }, [showToast]);

  const logout = useCallback(async () => {
    if (isDemoMode) {
      setIsDemoMode(false);
    } else {
      await signOut(auth);
    }
    setInvoices([]);
    setDocuments([]);
    setTransactions([]);
    setPaymentRecords([]);
    setLedgerEntries([]);
    setReconciliations([]);
    setReconciliationRuns([]);
    setNotifications([]);
    setVendors([]);
    setPurchaseOrders([]);
    setGrns([]);
    setThreeWayDecisions([]);
    setCreditDebitNotes([]);
    setAnomalyReviews([]);
    setAuditLogs([]);
    setActiveRoute('dashboard');
    showToast(isDemoMode ? 'Exited Demo Workspace.' : 'Signed out safely.', 'success');
  }, [isDemoMode, showToast]);

  const ensureWriteAllowed = useCallback(() => {
    if (isDemoMode) return true;
    if (!user) {
      showToast('Please sign in first.', 'warning');
      return false;
    }
    if (!user.emailVerified) {
      showToast('Please verify your email address before saving changes.', 'warning');
      return false;
    }
    return true;
  }, [isDemoMode, user, showToast]);

  const saveProfile = useCallback(
    async (updates: Partial<UserProfile>) => {
      if (!ensureWriteAllowed()) return;
      const ownerId = isDemoMode ? 'demo_user' : user!.uid;
      const next: UserProfile = { ...profile, ...updates, ownerId };
      setProfile(next);

      if (!isDemoMode && user) {
        const ref = doc(db, 'users', user.uid);
        try {
          const snap = await getDoc(ref);
          const clean = {
            ownerId: user.uid,
            displayName: String(next.displayName || 'User').slice(0, 120),
            email: String(next.email || user.email || '').slice(0, 180),
            companyName: String(next.companyName || '').slice(0, 160),
            companyGstin: String(next.companyGstin || '').toUpperCase().slice(0, 20),
            companyAddress: String(next.companyAddress || '').slice(0, 300),
            currency: next.currency,
            defaultGstRate: Math.min(100, Math.max(0, Number(next.defaultGstRate) || 18)),
            fiscalYearStart: String(next.fiscalYearStart || 'April').slice(0, 20),
            roleTitle: String(next.roleTitle || '').slice(0, 100),
            appRole: (next.appRole || 'Finance Manager') as UserRole,
            notifyOverdue: Boolean(next.notifyOverdue),
            notifyDuplicates: Boolean(next.notifyDuplicates),
            notifyMatches: Boolean(next.notifyMatches),
            notifyInvoices: Boolean(next.notifyInvoices),
          };
          if (snap.exists()) {
            await updateDoc(ref, { ...clean, updatedAt: serverTimestamp() });
          } else {
            await setDoc(ref, { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
        }
      }
      showToast('Settings saved.', 'success');
    },
    [ensureWriteAllowed, isDemoMode, user, profile, showToast]
  );

  const setActiveRole = useCallback(
    async (role: UserRole) => {
      const prevRole = activeRole;
      if (prevRole === role) return;
      await saveProfile({ appRole: role });
      await logAudit({
        action: 'ROLE_SWITCHED',
        entityType: 'Workspace Role',
        entityId: profile.ownerId,
        entityLabel: profile.displayName,
        previousValue: prevRole,
        newValue: role,
        summary: `Active workspace role changed from ${prevRole} to ${role}.`,
      });
    },
    [activeRole, profile.ownerId, profile.displayName, saveProfile, logAudit]
  );

  const addInvoice = useCallback(
    async (invInput: Omit<Invoice, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>): Promise<Invoice> => {
      if (!ensureWriteAllowed()) throw new Error('Write not permitted');
      const ownerId = isDemoMode ? 'demo_user' : user!.uid;
      const id = makeSafeId('inv');
      const full: Invoice = {
        ...invInput,
        id,
        ownerId,
        approvalStatus: invInput.approvalStatus || 'Pending Approval',
        creditAdjustedAmount: invInput.creditAdjustedAmount || 0,
        debitAdjustedAmount: invInput.debitAdjustedAmount || 0,
      };

      setInvoices((prev) => [full, ...prev]);

      const autoLedger = buildLedgerFromInvoice(ownerId, full, ledgerEntries);
      if (autoLedger) {
        setLedgerEntries((prev) => [...prev, autoLedger]);
      }

      if (!isDemoMode && user) {
        try {
          const batch = writeBatch(db);
          batch.set(doc(db, 'users', user.uid, 'invoices', id), {
            ...sanitizeInvoicePayload(full, user.uid),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          if (autoLedger) {
            batch.set(doc(db, 'users', user.uid, 'ledger', autoLedger.id), {
              ...sanitizeLedgerPayload(autoLedger, user.uid),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/invoices/${id}`);
        }
      }

      await logAudit({
        action: 'INVOICE_CREATED',
        entityType: 'Invoice',
        entityId: id,
        entityLabel: full.invoiceNumber,
        previousValue: 'None',
        newValue: `${full.currency} ${full.totalAmount.toLocaleString('en-IN')} (${full.approvalStatus})`,
        summary: `Added invoice ${full.invoiceNumber} from ${full.vendorName} (${full.source}).`,
      });

      await pushNotification(
        invInput.source === 'ai_extracted' ? 'invoice_processed' : 'invoice_uploaded',
        invInput.source === 'ai_extracted' ? 'Invoice Verified & Booked to Ledger' : 'Invoice Added & Booked to Ledger',
        `${full.invoiceNumber} from ${full.vendorName} (${full.currency} ${full.totalAmount.toLocaleString('en-IN')}).`,
        'success'
      );
      showToast(`Invoice ${full.invoiceNumber} saved and booked to Digital Ledger.`, 'success');
      return full;
    },
    [ensureWriteAllowed, isDemoMode, user, ledgerEntries, logAudit, pushNotification, showToast]
  );

  const updateInvoice = useCallback(
    async (id: string, updates: Partial<Invoice>) => {
      if (!ensureWriteAllowed()) return;
      const existing = invoices.find((i) => i.id === id);
      if (!existing) return;
      const merged: Invoice = { ...existing, ...updates, id };
      setInvoices((prev) => prev.map((i) => (i.id === id ? merged : i)));

      if (!isDemoMode && user) {
        try {
          await updateDoc(doc(db, 'users', user.uid, 'invoices', id), {
            ...sanitizeInvoicePayload(merged, user.uid),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/invoices/${id}`);
        }
      }

      await logAudit({
        action: 'INVOICE_UPDATED',
        entityType: 'Invoice',
        entityId: id,
        entityLabel: merged.invoiceNumber,
        previousValue: `${existing.status} · ${existing.currency} ${existing.totalAmount}`,
        newValue: `${merged.status} · ${merged.currency} ${merged.totalAmount}`,
        summary: `Updated invoice ${merged.invoiceNumber} (${merged.vendorName}).`,
      });
      showToast(`Invoice ${merged.invoiceNumber} updated.`, 'success');
    },
    [ensureWriteAllowed, invoices, isDemoMode, user, logAudit, showToast]
  );

  const deleteInvoice = useCallback(
    async (id: string) => {
      if (!ensureWriteAllowed()) return;
      const target = invoices.find((i) => i.id === id);
      setInvoices((prev) => prev.filter((i) => i.id !== id));
      setReconciliations((prev) => prev.filter((r) => !r.invoiceIds.includes(id)));

      if (!isDemoMode && user) {
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'invoices', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/invoices/${id}`);
        }
      }
      if (target) {
        await logAudit({
          action: 'INVOICE_DELETED',
          entityType: 'Invoice',
          entityId: id,
          entityLabel: target.invoiceNumber,
          previousValue: `${target.vendorName} · ${target.totalAmount}`,
          newValue: 'Deleted',
          summary: `Deleted invoice ${target.invoiceNumber}.`,
        });
      }
      showToast(`Deleted invoice ${target?.invoiceNumber || ''}.`, 'info');
    },
    [ensureWriteAllowed, invoices, isDemoMode, user, logAudit, showToast]
  );

  const decideInvoiceApproval = useCallback(
    async (invoiceId: string, status: Exclude<ApprovalStatus, 'Pending Approval'>, reason: string): Promise<boolean> => {
      if (!ensureWriteAllowed()) return false;
      const target = invoices.find((i) => i.id === invoiceId);
      if (!target) return false;

      const check = await checkApprovalPermissionOnServer(
        activeRole,
        status === 'Approved' ? 'approve_invoice' : 'reject_invoice',
        target.invoiceNumber,
        reason
      );
      if (!check.allowed) {
        showToast(check.error || 'Approval action blocked.', 'error');
        return false;
      }

      const prevStatus = target.approvalStatus || 'Pending Approval';
      const nowIso = new Date().toISOString();
      const updated: Invoice = {
        ...target,
        approvalStatus: status,
        approvedBy: profile.displayName || 'Finance Manager',
        approvedAt: nowIso,
        rejectionReason: status === 'Rejected' ? reason.trim() : '',
      };

      setInvoices((prev) => prev.map((i) => (i.id === invoiceId ? updated : i)));

      if (!isDemoMode && user) {
        try {
          await updateDoc(doc(db, 'users', user.uid, 'invoices', invoiceId), {
            approvalStatus: status,
            approvedBy: updated.approvedBy,
            approvedAt: nowIso,
            rejectionReason: updated.rejectionReason || '',
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/invoices/${invoiceId}`);
        }
      }

      await logAudit({
        action: status === 'Approved' ? 'INVOICE_APPROVED' : 'INVOICE_REJECTED',
        entityType: 'Invoice',
        entityId: invoiceId,
        entityLabel: target.invoiceNumber,
        previousValue: prevStatus,
        newValue: status === 'Rejected' ? `Rejected (${reason.trim()})` : 'Approved',
        summary: `${status} invoice ${target.invoiceNumber} (${target.vendorName}) as ${activeRole}.`,
      });

      await pushNotification(
        'approval_updated',
        `Invoice ${status}: ${target.invoiceNumber}`,
        status === 'Approved'
          ? `${target.vendorName} (${target.currency} ${target.totalAmount.toLocaleString('en-IN')}) approved by ${profile.displayName}.`
          : `Rejected by ${profile.displayName}: ${reason.trim()}`,
        status === 'Approved' ? 'success' : 'warning'
      );

      showToast(`Invoice ${target.invoiceNumber} marked ${status}.`, status === 'Approved' ? 'success' : 'warning');
      return true;
    },
    [ensureWriteAllowed, invoices, activeRole, profile.displayName, isDemoMode, user, logAudit, pushNotification, showToast]
  );

  // Vendors CRUD
  const addVendor = useCallback(
    async (input: Omit<Vendor, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>): Promise<Vendor> => {
      if (!ensureWriteAllowed()) throw new Error('Write not permitted');
      const ownerId = isDemoMode ? 'demo_user' : user!.uid;
      const id = makeSafeId('vnd');
      const full: Vendor = { ...input, id, ownerId };
      setVendors((prev) => [full, ...prev]);

      if (!isDemoMode && user) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'vendors', id), {
            ...sanitizeVendorPayload(full, user.uid),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/vendors/${id}`);
        }
      }
      await logAudit({
        action: 'VENDOR_CREATED',
        entityType: 'Vendor',
        entityId: id,
        entityLabel: full.name,
        previousValue: 'None',
        newValue: `${full.status} · GSTIN: ${full.gstin || 'Not provided'}`,
        summary: `Registered vendor ${full.name}.`,
      });
      showToast(`Vendor "${full.name}" registered.`, 'success');
      return full;
    },
    [ensureWriteAllowed, isDemoMode, user, logAudit, showToast]
  );

  const updateVendor = useCallback(
    async (id: string, updates: Partial<Vendor>) => {
      if (!ensureWriteAllowed()) return;
      const existing = vendors.find((v) => v.id === id);
      if (!existing) return;
      const merged: Vendor = { ...existing, ...updates, id };
      setVendors((prev) => prev.map((v) => (v.id === id ? merged : v)));

      if (!isDemoMode && user) {
        try {
          await updateDoc(doc(db, 'users', user.uid, 'vendors', id), {
            ...sanitizeVendorPayload(merged, user.uid),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/vendors/${id}`);
        }
      }
      await logAudit({
        action: 'VENDOR_UPDATED',
        entityType: 'Vendor',
        entityId: id,
        entityLabel: merged.name,
        previousValue: `Status: ${existing.status}`,
        newValue: `Status: ${merged.status}`,
        summary: `Updated profile for vendor ${merged.name}.`,
      });
      showToast(`Updated vendor "${merged.name}".`, 'success');
    },
    [ensureWriteAllowed, vendors, isDemoMode, user, logAudit, showToast]
  );

  const deleteVendor = useCallback(
    async (id: string) => {
      if (!ensureWriteAllowed()) return;
      const target = vendors.find((v) => v.id === id);
      setVendors((prev) => prev.filter((v) => v.id !== id));
      if (!isDemoMode && user) {
        await deleteDoc(doc(db, 'users', user.uid, 'vendors', id)).catch(() => {});
      }
      if (target) {
        await logAudit({
          action: 'VENDOR_DELETED',
          entityType: 'Vendor',
          entityId: id,
          entityLabel: target.name,
          previousValue: target.status,
          newValue: 'Deleted',
          summary: `Removed vendor ${target.name}.`,
        });
      }
      showToast(`Removed vendor ${target?.name || ''}.`, 'info');
    },
    [ensureWriteAllowed, vendors, isDemoMode, user, logAudit, showToast]
  );

  // Purchase Orders CRUD
  const addPurchaseOrder = useCallback(
    async (input: Omit<PurchaseOrder, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>): Promise<PurchaseOrder> => {
      if (!ensureWriteAllowed()) throw new Error('Write not permitted');
      const ownerId = isDemoMode ? 'demo_user' : user!.uid;
      const id = makeSafeId('po');
      const full: PurchaseOrder = { ...input, id, ownerId };
      setPurchaseOrders((prev) => [full, ...prev]);

      if (!isDemoMode && user) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'purchaseOrders', id), {
            ...sanitizePoPayload(full, user.uid),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/purchaseOrders/${id}`);
        }
      }
      await logAudit({
        action: 'PO_CREATED',
        entityType: 'Purchase Order',
        entityId: id,
        entityLabel: full.poNumber,
        previousValue: 'None',
        newValue: `${full.vendorName} · ${full.currency} ${full.totalAmount}`,
        summary: `Created Purchase Order ${full.poNumber} for ${full.vendorName}.`,
      });
      showToast(`Purchase Order ${full.poNumber} created.`, 'success');
      return full;
    },
    [ensureWriteAllowed, isDemoMode, user, logAudit, showToast]
  );

  const updatePurchaseOrder = useCallback(
    async (id: string, updates: Partial<PurchaseOrder>) => {
      if (!ensureWriteAllowed()) return;
      const existing = purchaseOrders.find((p) => p.id === id);
      if (!existing) return;
      const merged: PurchaseOrder = { ...existing, ...updates, id };
      setPurchaseOrders((prev) => prev.map((p) => (p.id === id ? merged : p)));
      if (!isDemoMode && user) {
        try {
          await updateDoc(doc(db, 'users', user.uid, 'purchaseOrders', id), {
            ...sanitizePoPayload(merged, user.uid),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/purchaseOrders/${id}`);
        }
      }
      await logAudit({
        action: 'PO_UPDATED',
        entityType: 'Purchase Order',
        entityId: id,
        entityLabel: merged.poNumber,
        previousValue: existing.status,
        newValue: merged.status,
        summary: `Updated Purchase Order ${merged.poNumber}.`,
      });
      showToast(`Purchase Order ${merged.poNumber} updated.`, 'success');
    },
    [ensureWriteAllowed, purchaseOrders, isDemoMode, user, logAudit, showToast]
  );

  const deletePurchaseOrder = useCallback(
    async (id: string) => {
      if (!ensureWriteAllowed()) return;
      const target = purchaseOrders.find((p) => p.id === id);
      setPurchaseOrders((prev) => prev.filter((p) => p.id !== id));
      if (!isDemoMode && user) {
        await deleteDoc(doc(db, 'users', user.uid, 'purchaseOrders', id)).catch(() => {});
      }
      if (target) {
        await logAudit({
          action: 'PO_DELETED',
          entityType: 'Purchase Order',
          entityId: id,
          entityLabel: target.poNumber,
          previousValue: target.status,
          newValue: 'Deleted',
          summary: `Deleted Purchase Order ${target.poNumber}.`,
        });
      }
      showToast(`Deleted PO ${target?.poNumber || ''}.`, 'info');
    },
    [ensureWriteAllowed, purchaseOrders, isDemoMode, user, logAudit, showToast]
  );

  // GRNs CRUD
  const addGrn = useCallback(
    async (input: Omit<GoodsReceivedNote, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>): Promise<GoodsReceivedNote> => {
      if (!ensureWriteAllowed()) throw new Error('Write not permitted');
      const ownerId = isDemoMode ? 'demo_user' : user!.uid;
      const id = makeSafeId('grn');
      const full: GoodsReceivedNote = { ...input, id, ownerId };
      setGrns((prev) => [full, ...prev]);

      if (!isDemoMode && user) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'grns', id), {
            ...sanitizeGrnPayload(full, user.uid),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/grns/${id}`);
        }
      }
      await logAudit({
        action: 'GRN_RECORDED',
        entityType: 'GRN',
        entityId: id,
        entityLabel: full.grnNumber,
        previousValue: 'None',
        newValue: `Linked ${full.poNumber} · ₹${full.totalReceivedAmount}`,
        summary: `Recorded Goods Received Note ${full.grnNumber} against ${full.poNumber}.`,
      });
      showToast(`GRN ${full.grnNumber} recorded against ${full.poNumber}.`, 'success');
      return full;
    },
    [ensureWriteAllowed, isDemoMode, user, logAudit, showToast]
  );

  const deleteGrn = useCallback(
    async (id: string) => {
      if (!ensureWriteAllowed()) return;
      const target = grns.find((g) => g.id === id);
      setGrns((prev) => prev.filter((g) => g.id !== id));
      if (!isDemoMode && user) {
        await deleteDoc(doc(db, 'users', user.uid, 'grns', id)).catch(() => {});
      }
      if (target) {
        await logAudit({
          action: 'GRN_DELETED',
          entityType: 'GRN',
          entityId: id,
          entityLabel: target.grnNumber,
          previousValue: target.poNumber,
          newValue: 'Deleted',
          summary: `Deleted GRN ${target.grnNumber}.`,
        });
      }
      showToast(`Deleted GRN ${target?.grnNumber || ''}.`, 'info');
    },
    [ensureWriteAllowed, grns, isDemoMode, user, logAudit, showToast]
  );

  // Three-way manual override decision
  const decideThreeWayMatch = useCallback(
    async (result: ThreeWayMatchResult, decision: 'Approved' | 'Rejected', reason: string): Promise<boolean> => {
      if (!ensureWriteAllowed()) return false;
      const check = await checkApprovalPermissionOnServer(
        activeRole,
        decision === 'Approved' ? 'approve_three_way' : 'reject_three_way',
        `${result.po.poNumber} / ${result.invoice?.invoiceNumber || 'unbilled'}`,
        reason
      );
      if (!check.allowed) {
        showToast(check.error || 'Three-way review action blocked.', 'error');
        return false;
      }

      const ownerId = isDemoMode ? 'demo_user' : user!.uid;
      const key = buildThreeWayKey(result.po.poNumber, result.invoice?.invoiceNumber || 'unbilled');
      const nowIso = new Date().toISOString();
      const rec: ThreeWayDecision = {
        id: key,
        ownerId,
        poNumber: result.po.poNumber,
        invoiceNumber: result.invoice?.invoiceNumber || 'unbilled',
        decision,
        decidedBy: profile.displayName || 'Finance Manager',
        decidedByRole: activeRole,
        decidedAt: nowIso,
        reason: reason.trim(),
      };

      setThreeWayDecisions((prev) => {
        const filtered = prev.filter((d) => d.id !== key);
        return [rec, ...filtered];
      });

      if (!isDemoMode && user) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'threeWayDecisions', key), {
            ownerId: user.uid,
            poNumber: rec.poNumber,
            invoiceNumber: rec.invoiceNumber,
            decision: rec.decision,
            decidedBy: rec.decidedBy,
            decidedByRole: rec.decidedByRole,
            decidedAt: rec.decidedAt,
            reason: rec.reason,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/threeWayDecisions/${key}`);
        }
      }

      await logAudit({
        action: decision === 'Approved' ? 'THREE_WAY_APPROVED' : 'THREE_WAY_REJECTED',
        entityType: 'Three-Way Match',
        entityId: key,
        entityLabel: `${result.po.poNumber} ↔ ${result.invoice?.invoiceNumber || 'No Invoice'}`,
        previousValue: result.status,
        newValue: `${decision} (${reason.trim() || 'Reviewed'})`,
        summary: `${decision} 3-way match for ${result.po.poNumber} as ${activeRole}.`,
      });
      await pushNotification(
        'po_mismatch',
        `3-Way Match ${decision}: ${result.po.poNumber}`,
        `Manual decision recorded by ${profile.displayName}: ${reason.trim() || decision}.`,
        decision === 'Approved' ? 'success' : 'warning'
      );
      showToast(`3-Way Match for ${result.po.poNumber} marked ${decision}.`, decision === 'Approved' ? 'success' : 'warning');
      return true;
    },
    [ensureWriteAllowed, activeRole, isDemoMode, user, profile.displayName, logAudit, pushNotification, showToast]
  );

  // Credit / Debit notes
  const addCreditDebitNote = useCallback(
    async (input: Omit<CreditDebitNote, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>): Promise<CreditDebitNote> => {
      if (!ensureWriteAllowed()) throw new Error('Write not permitted');
      const ownerId = isDemoMode ? 'demo_user' : user!.uid;
      const id = makeSafeId('note');
      const full: CreditDebitNote = { ...input, id, ownerId };
      setCreditDebitNotes((prev) => [full, ...prev]);

      const targetInvoice = invoices.find((i) => i.id === full.invoiceId);
      let newLedgerEntry: LedgerEntry | null = null;
      let updatedInvoice: Invoice | null = null;

      if (full.status === 'Applied' && targetInvoice) {
        const key = buildNoteLedgerKey(full.noteNumber, full.invoiceNumber);
        if (!ledgerEntries.some((l) => l.deduplicationKey === key)) {
          newLedgerEntry = {
            id: makeSafeId('led'),
            ownerId,
            entryCode: `LED-${String(ledgerEntries.length + 1).padStart(4, '0')}`,
            date: full.noteDate,
            description: `${full.noteType} ${full.noteNumber} linked to ${full.invoiceNumber} — ${full.vendorName}`,
            invoiceId: full.invoiceId,
            invoiceNumber: full.invoiceNumber,
            counterparty: full.vendorName,
            debit: full.noteType === 'Credit Note' ? Number(full.totalAmount.toFixed(2)) : 0,
            credit: full.noteType === 'Debit Note' ? Number(full.totalAmount.toFixed(2)) : 0,
            referenceNumber: full.noteNumber,
            entryType: full.noteType === 'Credit Note' ? 'credit_note' : 'debit_note',
            source: 'auto_note',
            deduplicationKey: key,
            notes: full.reason || full.notes,
          };
          setLedgerEntries((prev) => [...prev, newLedgerEntry!]);
        }

        updatedInvoice = {
          ...targetInvoice,
          creditAdjustedAmount:
            full.noteType === 'Credit Note'
              ? Number(((targetInvoice.creditAdjustedAmount || 0) + full.totalAmount).toFixed(2))
              : targetInvoice.creditAdjustedAmount || 0,
          debitAdjustedAmount:
            full.noteType === 'Debit Note'
              ? Number(((targetInvoice.debitAdjustedAmount || 0) + full.totalAmount).toFixed(2))
              : targetInvoice.debitAdjustedAmount || 0,
        };
        setInvoices((prev) => prev.map((i) => (i.id === targetInvoice.id ? updatedInvoice! : i)));
      }

      if (!isDemoMode && user) {
        try {
          const batch = writeBatch(db);
          batch.set(doc(db, 'users', user.uid, 'creditDebitNotes', id), {
            ...sanitizeNotePayload(full, user.uid),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          if (newLedgerEntry) {
            batch.set(doc(db, 'users', user.uid, 'ledger', newLedgerEntry.id), {
              ...sanitizeLedgerPayload(newLedgerEntry, user.uid),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          if (updatedInvoice) {
            batch.update(doc(db, 'users', user.uid, 'invoices', updatedInvoice.id), {
              creditAdjustedAmount: updatedInvoice.creditAdjustedAmount || 0,
              debitAdjustedAmount: updatedInvoice.debitAdjustedAmount || 0,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/creditDebitNotes/${id}`);
        }
      }

      await logAudit({
        action: full.noteType === 'Credit Note' ? 'CREDIT_NOTE_ADDED' : 'DEBIT_NOTE_ADDED',
        entityType: full.noteType,
        entityId: id,
        entityLabel: full.noteNumber,
        previousValue: targetInvoice ? `Invoice ${targetInvoice.invoiceNumber}` : 'N/A',
        newValue: `${full.status} · ₹${full.totalAmount.toLocaleString('en-IN')}`,
        summary: `Recorded ${full.noteType} ${full.noteNumber} linked to ${full.invoiceNumber}.`,
      });
      await pushNotification(
        'note_applied',
        `${full.noteType} Recorded: ${full.noteNumber}`,
        `Linked to ${full.invoiceNumber} (${full.vendorName}) for ₹${full.totalAmount.toLocaleString('en-IN')}.`,
        'info'
      );
      showToast(`${full.noteType} ${full.noteNumber} saved & synced with Digital Ledger.`, 'success');
      return full;
    },
    [ensureWriteAllowed, isDemoMode, user, invoices, ledgerEntries, logAudit, pushNotification, showToast]
  );

  const voidCreditDebitNote = useCallback(
    async (id: string, reason: string): Promise<boolean> => {
      if (!ensureWriteAllowed()) return false;
      const target = creditDebitNotes.find((n) => n.id === id);
      if (!target || target.status === 'Voided') return false;

      const check = await checkApprovalPermissionOnServer(activeRole, 'void_note', target.noteNumber, reason);
      if (!check.allowed) {
        showToast(check.error || 'Only Finance Managers or Administrators can void notes.', 'error');
        return false;
      }

      const wasApplied = target.status === 'Applied';
      setCreditDebitNotes((prev) =>
        prev.map((n) => (n.id === id ? { ...n, status: 'Voided', notes: `${n.notes} [Voided: ${reason}]`.trim() } : n))
      );

      let updatedInv: Invoice | null = null;
      if (wasApplied) {
        const inv = invoices.find((i) => i.id === target.invoiceId);
        if (inv) {
          updatedInv = {
            ...inv,
            creditAdjustedAmount:
              target.noteType === 'Credit Note'
                ? Math.max(0, Number(((inv.creditAdjustedAmount || 0) - target.totalAmount).toFixed(2)))
                : inv.creditAdjustedAmount || 0,
            debitAdjustedAmount:
              target.noteType === 'Debit Note'
                ? Math.max(0, Number(((inv.debitAdjustedAmount || 0) - target.totalAmount).toFixed(2)))
                : inv.debitAdjustedAmount || 0,
          };
          setInvoices((prev) => prev.map((i) => (i.id === inv.id ? updatedInv! : i)));
        }
      }

      if (!isDemoMode && user) {
        try {
          const batch = writeBatch(db);
          batch.update(doc(db, 'users', user.uid, 'creditDebitNotes', id), {
            status: 'Voided',
            updatedAt: serverTimestamp(),
          });
          if (updatedInv) {
            batch.update(doc(db, 'users', user.uid, 'invoices', updatedInv.id), {
              creditAdjustedAmount: updatedInv.creditAdjustedAmount || 0,
              debitAdjustedAmount: updatedInv.debitAdjustedAmount || 0,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/creditDebitNotes/${id}`);
        }
      }

      await logAudit({
        action: 'NOTE_VOIDED',
        entityType: target.noteType,
        entityId: id,
        entityLabel: target.noteNumber,
        previousValue: target.status,
        newValue: `Voided (${reason})`,
        summary: `Voided ${target.noteType} ${target.noteNumber} linked to ${target.invoiceNumber}.`,
      });
      showToast(`${target.noteType} ${target.noteNumber} voided.`, 'warning');
      return true;
    },
    [ensureWriteAllowed, creditDebitNotes, activeRole, invoices, isDemoMode, user, logAudit, showToast]
  );

  // Anomaly human review
  const reviewAnomaly = useCallback(
    async (anomalyId: string, status: AnomalyReviewStatus, note: string) => {
      if (!ensureWriteAllowed()) return;
      const ownerId = isDemoMode ? 'demo_user' : user!.uid;
      const existingAlert = anomalies.find((a) => a.id === anomalyId);
      const prevStatus = existingAlert?.reviewStatus || 'Open';
      const nowIso = new Date().toISOString();
      const review: AnomalyReview = {
        id: anomalyId,
        ownerId,
        anomalyId,
        status,
        note: note.trim().slice(0, 500),
        reviewedBy: profile.displayName || 'Finance User',
        reviewedAt: nowIso,
      };
      setAnomalyReviews((prev) => [review, ...prev.filter((r) => r.anomalyId !== anomalyId)]);

      if (!isDemoMode && user) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'anomalyReviews', anomalyId), {
            ownerId: user.uid,
            anomalyId,
            status,
            note: review.note,
            reviewedBy: review.reviewedBy,
            reviewedAt: nowIso,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/anomalyReviews/${anomalyId}`);
        }
      }

      await logAudit({
        action: 'ANOMALY_REVIEWED',
        entityType: 'Anomaly Alert',
        entityId: anomalyId,
        entityLabel: existingAlert?.title || anomalyId,
        previousValue: prevStatus,
        newValue: status,
        summary: `Marked anomaly "${existingAlert?.entityRef || anomalyId}" as ${status}. ${note.trim()}`.trim(),
      });
      showToast(`Alert marked ${status}.`, 'success');
    },
    [ensureWriteAllowed, isDemoMode, user, anomalies, profile.displayName, logAudit, showToast]
  );

  const addDocumentRecord = useCallback(
    async (docRec: Omit<UploadedDocument, 'ownerId' | 'createdAt' | 'updatedAt'>): Promise<UploadedDocument> => {
      const ownerId = isDemoMode ? 'demo_user' : user?.uid || 'demo_user';
      const full: UploadedDocument = { ...docRec, ownerId };
      setDocuments((prev) => [full, ...prev]);

      if (!isDemoMode && user && user.emailVerified) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'documents', full.id), {
            ...sanitizeDocumentPayload(full, user.uid),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/documents/${full.id}`);
        }
      }
      return full;
    },
    [isDemoMode, user]
  );

  const updateDocumentRecord = useCallback(
    async (id: string, updates: Partial<UploadedDocument>) => {
      setDocuments((prev) => prev.map((d) => (d.id === id ? { ...d, ...updates } : d)));
      if (!isDemoMode && user && user.emailVerified) {
        const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
        if (updates.status !== undefined) clean.status = updates.status;
        if (updates.invoiceId !== undefined) clean.invoiceId = updates.invoiceId.slice(0, 128);
        if (updates.invoiceNumber !== undefined) clean.invoiceNumber = updates.invoiceNumber.slice(0, 64);
        if (updates.extractedCount !== undefined) clean.extractedCount = updates.extractedCount;
        if (updates.uncertainCount !== undefined) clean.uncertainCount = updates.uncertainCount;
        if (updates.missingCount !== undefined) clean.missingCount = updates.missingCount;
        if (updates.errorMessage !== undefined) clean.errorMessage = updates.errorMessage.slice(0, 400);
        await updateDoc(doc(db, 'users', user.uid, 'documents', id), clean).catch((e) => console.error(e));
      }
    },
    [isDemoMode, user]
  );

  const deleteDocumentRecord = useCallback(
    async (id: string) => {
      if (!ensureWriteAllowed()) return;
      setDocuments((prev) => prev.filter((d) => d.id !== id));
      if (!isDemoMode && user) {
        await deleteDoc(doc(db, 'users', user.uid, 'documents', id)).catch((e) => console.error(e));
      }
      showToast('Document record deleted.', 'info');
    },
    [ensureWriteAllowed, isDemoMode, user, showToast]
  );

  const addTransactions = useCallback(
    async (
      txnsInput: Omit<BankTransaction, 'ownerId' | 'createdAt' | 'updatedAt'>[],
      options?: { skipDuplicates?: boolean }
    ): Promise<number> => {
      if (!ensureWriteAllowed()) return 0;
      const ownerId = isDemoMode ? 'demo_user' : user!.uid;
      const existingIds = new Set(transactions.map((t) => t.id));
      const existingFingerprints = new Set(
        transactions.map((t) =>
          [
            t.transactionDate,
            t.debitAmount > 0 ? 'D' : 'C',
            (t.debitAmount > 0 ? t.debitAmount : t.creditAmount).toFixed(2),
            (t.referenceNumber || '').trim().toLowerCase().replace(/[^a-z0-9]/g, ''),
            (t.description || '').trim().toLowerCase().replace(/[^a-z0-9]/g, ''),
          ].join('|')
        )
      );
      let rejectedBookings = 0;
      let rejectedDirection = 0;
      let skippedDupCount = 0;

      const fullList: BankTransaction[] = [];
      for (const t of txnsInput) {
        if (existingIds.has(t.id)) continue;
        if (isMisclassifiedBankTxn({ ...t, source: t.source })) {
          rejectedBookings += 1;
          continue;
        }
        const dir = validateBankTxnDirection(t.debitAmount, t.creditAmount);
        if (!dir.valid || !dir.type) {
          rejectedDirection += 1;
          continue;
        }
        const fp = [
          t.transactionDate,
          dir.type === 'Debit' ? 'D' : 'C',
          (t.debitAmount > 0 ? t.debitAmount : t.creditAmount).toFixed(2),
          (t.referenceNumber || '').trim().toLowerCase().replace(/[^a-z0-9]/g, ''),
          (t.description || '').trim().toLowerCase().replace(/[^a-z0-9]/g, ''),
        ].join('|');
        if (options?.skipDuplicates && (t.isDuplicate || existingFingerprints.has(fp))) {
          skippedDupCount += 1;
          continue;
        }
        existingFingerprints.add(fp);
        fullList.push({
          ...t,
          ownerId,
          transactionType: dir.type,
        });
      }

      if (skippedDupCount > 0) {
        showToast(
          `Skipped ${skippedDupCount} duplicate transaction${skippedDupCount > 1 ? 's' : ''} to preserve existing bank records.`,
          'info'
        );
      }

      if (rejectedBookings > 0) {
        showToast(
          `Blocked ${rejectedBookings} invoice booking entr${rejectedBookings > 1 ? 'ies' : 'y'} from Bank Transactions. Invoice bookings belong exclusively in the Digital Ledger.`,
          'warning'
        );
      }
      if (rejectedDirection > 0) {
        showToast(
          `Skipped ${rejectedDirection} row(s) with invalid debit/credit direction (each bank entry must be strictly Debit OR Credit).`,
          'warning'
        );
      }
      if (fullList.length === 0) return 0;

      setTransactions((prev) => [...fullList, ...prev]);

      if (!isDemoMode && user) {
        const batch = writeBatch(db);
        for (const txn of fullList.slice(0, 400)) {
          batch.set(doc(db, 'users', user.uid, 'transactions', txn.id), {
            ...sanitizeTxnPayload(txn, user.uid),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/transactions`);
        }
      }

      const dupCount = fullList.filter((t) => t.isDuplicate).length;
      if (dupCount > 0) {
        await pushNotification(
          'duplicate_detected',
          `${dupCount} Potential Duplicate Transaction${dupCount > 1 ? 's' : ''} Flagged`,
          `Flagged ${dupCount} bank entries for human review during statement import.`,
          'error'
        );
      }
      await logAudit({
        action: 'BANK_TRANSACTIONS_IMPORTED',
        entityType: 'Bank Statement',
        entityId: makeSafeId('imp'),
        entityLabel: `${fullList.length} entries`,
        previousValue: 'Prior statement',
        newValue: `+${fullList.length} transactions (${dupCount} flagged)`,
        summary: `Imported ${fullList.length} actual bank transactions.`,
      });
      showToast(`Imported ${fullList.length} bank transaction${fullList.length > 1 ? 's' : ''}.`, 'success');
      return fullList.length;
    },
    [ensureWriteAllowed, isDemoMode, user, transactions, logAudit, pushNotification, showToast]
  );

  const deleteTransaction = useCallback(
    async (id: string) => {
      if (!ensureWriteAllowed()) return;
      setTransactions((prev) => prev.filter((t) => t.id !== id));
      if (!isDemoMode && user) {
        await deleteDoc(doc(db, 'users', user.uid, 'transactions', id)).catch((e) => console.error(e));
      }
      showToast('Transaction deleted.', 'info');
    },
    [ensureWriteAllowed, isDemoMode, user, showToast]
  );

  const moveMisclassifiedTxnToLedger = useCallback(
    async (txnId: string) => {
      if (!ensureWriteAllowed()) return;
      const target = transactions.find((t) => t.id === txnId);
      if (!target) return;
      const ownerId = isDemoMode ? 'demo_user' : user!.uid;
      const amt = target.creditAmount > 0 ? target.creditAmount : target.debitAmount;
      const refInv = (target.referenceNumber || target.transactionId || target.id).trim();
      const dedupKey = buildInvoiceLedgerKey(refInv);

      let createdLedger: LedgerEntry | null = null;
      if (!ledgerEntries.some((l) => l.deduplicationKey === dedupKey || (l.invoiceNumber && l.invoiceNumber === target.referenceNumber && Math.abs(l.credit - amt) <= 1))) {
        createdLedger = {
          id: makeSafeId('led'),
          ownerId,
          entryCode: `LED-${String(ledgerEntries.length + 1).padStart(4, '0')}`,
          date: target.transactionDate,
          description: target.description.replace(/\s+/g, ' ').trim(),
          invoiceId: '',
          invoiceNumber: target.referenceNumber || '',
          counterparty: target.description.replace(/^invoice\s+booked\s*[—–\-:]\s*/i, '').slice(0, 120) || 'Vendor',
          debit: 0,
          credit: Number(amt.toFixed(2)),
          referenceNumber: target.referenceNumber || target.transactionId,
          entryType: 'invoice',
          source: 'auto_invoice',
          deduplicationKey: dedupKey,
          notes: `Moved from misclassified bank credit entry ${target.transactionId} to keep invoice bookings exclusively in the Digital Ledger.`,
        };
        setLedgerEntries((prev) => [...prev, createdLedger!]);
      }

      setTransactions((prev) => prev.filter((t) => t.id !== txnId));

      if (!isDemoMode && user) {
        const batch = writeBatch(db);
        if (createdLedger) {
          batch.set(doc(db, 'users', user.uid, 'ledger', createdLedger.id), {
            ...sanitizeLedgerPayload(createdLedger, user.uid),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        batch.delete(doc(db, 'users', user.uid, 'transactions', txnId));
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/transactions/${txnId}`);
        }
      }

      await logAudit({
        action: 'MOVED_BOOKING_TO_LEDGER',
        entityType: 'Bank Transaction',
        entityId: txnId,
        entityLabel: target.transactionId,
        previousValue: `Misclassified bank credit (${amt})`,
        newValue: createdLedger ? `Ledger only (${createdLedger.entryCode})` : 'Removed duplicate bank copy (already in Ledger)',
        summary: `Removed misclassified invoice booking ${target.transactionId} from Bank Transactions and preserved it in Digital Ledger.`,
      });
      showToast(
        createdLedger
          ? `Moved ${target.transactionId} to Digital Ledger only (${createdLedger.entryCode}).`
          : `Removed erroneous bank entry ${target.transactionId} — already recorded in Digital Ledger.`,
        'success'
      );
    },
    [ensureWriteAllowed, isDemoMode, user, transactions, ledgerEntries, logAudit, showToast]
  );

  const addPaymentRecord = useCallback(
    async (
      paymentInput: Omit<PaymentRecord, 'id' | 'ownerId' | 'paymentNumber' | 'createdAt' | 'updatedAt'>
    ): Promise<PaymentRecord | null> => {
      if (!ensureWriteAllowed()) return null;
      const ownerId = isDemoMode ? 'demo_user' : user!.uid;
      if (paymentInput.bankTransactionId && paymentInput.invoiceId) {
        const pairKey = buildPaymentRecordKey(paymentInput.bankTransactionId, paymentInput.invoiceId);
        if (paymentRecords.some((p) => p.id === pairKey)) {
          showToast('Payment record already linked to this invoice and bank transaction.', 'info');
          return paymentRecords.find((p) => p.id === pairKey) || null;
        }
      }
      // Enforce verification rule: NEVER mark Verified without a linked bank transaction
      const hasBankTxn = Boolean(paymentInput.bankTransactionId);
      const safeStatus: PaymentRecord['verificationStatus'] =
        hasBankTxn ? paymentInput.verificationStatus : 'Pending Verification';

      const id =
        paymentInput.bankTransactionId && paymentInput.invoiceId
          ? buildPaymentRecordKey(paymentInput.bankTransactionId, paymentInput.invoiceId)
          : makeSafeId('pay');

      const full: PaymentRecord = {
        ...paymentInput,
        id,
        ownerId,
        paymentNumber: `PAY-${String(paymentRecords.length + 1).padStart(4, '0')}`,
        verificationStatus: safeStatus,
      };
      setPaymentRecords((prev) => [full, ...prev]);

      if (!isDemoMode && user) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'paymentRecords', full.id), {
            ...sanitizePaymentRecordPayload(full, user.uid),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/paymentRecords/${full.id}`);
        }
      }
      return full;
    },
    [ensureWriteAllowed, isDemoMode, user, paymentRecords, showToast]
  );

  const deletePaymentRecord = useCallback(
    async (id: string) => {
      if (!ensureWriteAllowed()) return;
      setPaymentRecords((prev) => prev.filter((p) => p.id !== id));
      if (!isDemoMode && user) {
        await deleteDoc(doc(db, 'users', user.uid, 'paymentRecords', id)).catch((e) => console.error(e));
      }
      showToast('Payment record removed.', 'info');
    },
    [ensureWriteAllowed, isDemoMode, user, showToast]
  );

  const addLedgerEntry = useCallback(
    async (
      entryInput: Omit<LedgerEntry, 'id' | 'ownerId' | 'entryCode' | 'createdAt' | 'updatedAt'>
    ): Promise<LedgerEntry | null> => {
      if (!ensureWriteAllowed()) return null;
      if (ledgerEntries.some((e) => e.deduplicationKey === entryInput.deduplicationKey)) {
        showToast('Duplicate ledger entry prevented (already exists).', 'warning');
        return null;
      }
      const ownerId = isDemoMode ? 'demo_user' : user!.uid;
      const entry: LedgerEntry = {
        ...entryInput,
        id: makeSafeId('led'),
        ownerId,
        entryCode: `LED-${String(ledgerEntries.length + 1).padStart(4, '0')}`,
      };
      setLedgerEntries((prev) => [...prev, entry]);

      if (!isDemoMode && user) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'ledger', entry.id), {
            ...sanitizeLedgerPayload(entry, user.uid),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/ledger/${entry.id}`);
        }
      }
      showToast(`Ledger entry ${entry.entryCode} recorded.`, 'success');
      return entry;
    },
    [ensureWriteAllowed, ledgerEntries, isDemoMode, user, showToast]
  );

  const deleteLedgerEntry = useCallback(
    async (id: string) => {
      if (!ensureWriteAllowed()) return;
      setLedgerEntries((prev) => prev.filter((e) => e.id !== id));
      if (!isDemoMode && user) {
        await deleteDoc(doc(db, 'users', user.uid, 'ledger', id)).catch((e) => console.error(e));
      }
      showToast('Ledger entry removed.', 'info');
    },
    [ensureWriteAllowed, isDemoMode, user, showToast]
  );

  const runAutoReconciliation = useCallback(async () => {
    if (!ensureWriteAllowed()) return;
    if (invoices.length === 0) {
      showToast('Add or upload invoices before running reconciliation.', 'warning');
      return;
    }
    const ownerId = isDemoMode ? 'demo_user' : user!.uid;
    const oldRecIds = reconciliations.map((r) => r.id);
    const result = runReconciliationEngine(ownerId, invoices, transactions, paymentRecords);
    const syncedLedger = syncLedgerEntries(
      ownerId,
      result.updatedInvoices,
      result.reconciliations,
      result.updatedTransactions,
      ledgerEntries
    );
    const existingLedgerIds = new Set(ledgerEntries.map((e) => e.id));
    const newLedgerEntries = syncedLedger.filter((e) => !existingLedgerIds.has(e.id));

    const matchedCount = result.stats.exactMatches + result.stats.highConfidenceMatches;
    const mismatchCount = result.reconciliations.filter((r) => r.matchStatus === 'Mismatch').length;
    const runRecord: ReconciliationRun = {
      id: makeSafeId('run'),
      ownerId,
      runDate: new Date().toISOString(),
      totalChecked: invoices.length,
      matchedCount,
      partialCount: result.stats.partialMatches,
      unmatchedCount: result.stats.unmatchedInvoices,
      mismatchCount,
      duplicateCount: result.stats.duplicateCount,
      accuracyPercent: result.stats.accuracyPercent,
      summaryNote: `Checked ${invoices.length} invoices vs actual bank debits (${result.updatedPaymentRecords.length} payment records, ${newLedgerEntries.length} new ledger entries).`,
    };

    setReconciliations(result.reconciliations);
    setInvoices(result.updatedInvoices);
    setTransactions(result.updatedTransactions);
    setPaymentRecords(result.updatedPaymentRecords);
    setLedgerEntries(syncedLedger);
    setReconciliationRuns((prev) => [runRecord, ...prev].slice(0, 50));

    if (!isDemoMode && user && user.emailVerified) {
      const batch = writeBatch(db);
      for (const oldId of oldRecIds) {
        batch.delete(doc(db, 'users', user.uid, 'reconciliations', oldId));
      }
      for (const rec of result.reconciliations.slice(0, 120)) {
        batch.set(doc(db, 'users', user.uid, 'reconciliations', rec.id), {
          ...sanitizeRecPayload(rec, user.uid),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      const prSlice = result.updatedPaymentRecords.slice(0, 120);
      const prSnaps = await Promise.all(
        prSlice.map((pr) => getDoc(doc(db, 'users', user.uid, 'paymentRecords', pr.id)))
      );
      prSlice.forEach((pr, i) => {
        const ref = doc(db, 'users', user.uid, 'paymentRecords', pr.id);
        if (prSnaps[i].exists()) {
          batch.update(ref, {
            paymentDate: pr.paymentDate,
            invoiceId: pr.invoiceId,
            invoiceNumber: pr.invoiceNumber,
            vendorName: pr.vendorName,
            direction: pr.direction,
            amount: pr.amount,
            paymentMethod: pr.paymentMethod,
            referenceNumber: pr.referenceNumber,
            bankTransactionId: pr.bankTransactionId,
            bankTxnRef: pr.bankTxnRef,
            ledgerEntryId: pr.ledgerEntryId,
            verificationStatus: pr.verificationStatus,
            source: pr.source,
            notes: pr.notes,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(ref, {
            ...sanitizePaymentRecordPayload(pr, user.uid),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });
      for (const inv of result.updatedInvoices.slice(0, 120)) {
        batch.update(doc(db, 'users', user.uid, 'invoices', inv.id), {
          paidAmount: inv.paidAmount,
          status: inv.status,
          updatedAt: serverTimestamp(),
        });
      }
      for (const txn of result.updatedTransactions.slice(0, 120)) {
        batch.update(doc(db, 'users', user.uid, 'transactions', txn.id), {
          isDuplicate: txn.isDuplicate,
          duplicateOfId: txn.duplicateOfId,
          matchStatus: txn.matchStatus,
          updatedAt: serverTimestamp(),
        });
      }
      for (const le of newLedgerEntries.slice(0, 80)) {
        batch.set(doc(db, 'users', user.uid, 'ledger', le.id), {
          ...sanitizeLedgerPayload(le, user.uid),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      batch.set(doc(db, 'users', user.uid, 'reconciliationRuns', runRecord.id), {
        ownerId: user.uid,
        runDate: runRecord.runDate,
        totalChecked: runRecord.totalChecked,
        matchedCount: runRecord.matchedCount,
        partialCount: runRecord.partialCount,
        unmatchedCount: runRecord.unmatchedCount,
        mismatchCount: runRecord.mismatchCount,
        duplicateCount: runRecord.duplicateCount,
        accuracyPercent: runRecord.accuracyPercent,
        summaryNote: runRecord.summaryNote,
        createdAt: serverTimestamp(),
      });
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/reconciliations`);
      }
    }

    await logAudit({
      action: 'RECONCILIATION_RUN',
      entityType: 'Reconciliation',
      entityId: runRecord.id,
      entityLabel: `${runRecord.accuracyPercent}% match accuracy`,
      previousValue: 'Prior run',
      newValue: `${matchedCount} matched, ${result.stats.duplicateCount} flagged duplicates`,
      summary: runRecord.summaryNote,
    });
    await pushNotification(
      'reconciliation_completed',
      'Reconciliation Completed',
      `${matchedCount} matched, ${result.stats.partialMatches} partial, ${result.stats.duplicateCount} duplicates flagged. Digital Ledger synced (+${newLedgerEntries.length} entries).`,
      'success'
    );
    showToast(
      `Reconciliation done: ${matchedCount} matched · ${result.stats.possibleMatches} review · +${newLedgerEntries.length} ledger entries.`,
      'success'
    );
  }, [ensureWriteAllowed, isDemoMode, user, invoices, transactions, paymentRecords, reconciliations, ledgerEntries, logAudit, pushNotification, showToast]);

  const mutateMatchReview = useCallback(
    async (recId: string, action: 'approve' | 'reject' | 'unmatched'): Promise<{ ok: boolean; error?: string }> => {
      if (!ensureWriteAllowed()) {
        return { ok: false, error: 'Please sign in with a verified account before updating matches.' };
      }
      const target = reconciliations.find((r) => r.id === recId);
      if (!target) {
        const msg = 'Reconciliation record not found. Please refresh the page and try again.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
      const ownerId = isDemoMode ? 'demo_user' : user!.uid;
      const currency = profile.currency || 'INR';

      let updatedRec: ReconciliationRecord;
      let nextRecs: ReconciliationRecord[];
      let touchedInvoices: Invoice[];
      let nextInvoices: Invoice[];
      let touchedTxns: BankTransaction[];
      let nextTxns: BankTransaction[];
      let touchedPaymentRecords: PaymentRecord[];
      let nextPaymentRecords: PaymentRecord[];
      let nextLedgerEntries: LedgerEntry[] = ledgerEntries;
      let newLedgerEntries: LedgerEntry[] = [];
      let remainingBalance = 0;

      if (action === 'approve') {
        const plan = computeMatchApprovalPlan(
          ownerId,
          target,
          invoices,
          transactions,
          paymentRecords,
          reconciliations
        );
        if (!plan.ok || !plan.updatedRec) {
          const msg = plan.error || 'Could not validate this match for approval.';
          showToast(msg, plan.alreadyApproved ? 'info' : 'warning');
          return { ok: false, error: msg };
        }
        updatedRec = plan.updatedRec;
        nextRecs = reconciliations.map((r) => (r.id === recId ? updatedRec : r));
        touchedInvoices = plan.touchedInvoices;
        nextInvoices = plan.nextInvoices;
        touchedTxns = plan.touchedTxns;
        nextTxns = plan.nextTransactions;
        touchedPaymentRecords = plan.touchedPaymentRecords;
        nextPaymentRecords = plan.nextPaymentRecords;
        remainingBalance = plan.remainingBalance;

        const synced = syncLedgerEntries(ownerId, nextInvoices, nextRecs, nextTxns, ledgerEntries);
        const existingLedgerKeys = new Set(ledgerEntries.map((e) => e.deduplicationKey));
        const existingLedgerIds = new Set(ledgerEntries.map((e) => e.id));
        newLedgerEntries = synced.filter(
          (e) => !existingLedgerIds.has(e.id) && !existingLedgerKeys.has(e.deduplicationKey)
        );
        nextLedgerEntries = synced;
      } else {
        updatedRec =
          action === 'reject'
            ? { ...target, reviewStatus: 'rejected', matchStatus: 'Mismatch' }
            : { ...target, reviewStatus: 'unmatched', matchStatus: 'Unmatched', transactionIds: [], transactionId: '', paymentAmount: 0, variance: -target.invoiceAmount };
        nextRecs = reconciliations.map((r) => (r.id === recId ? updatedRec : r));

        const today = todayIso();
        touchedInvoices = [];
        nextInvoices = invoices.map((inv) => {
          if (!target.invoiceIds.includes(inv.id)) return inv;
          const next: Invoice = {
            ...inv,
            paidAmount: 0,
            status: inv.dueDate && inv.dueDate < today ? 'Overdue' : 'Unpaid',
          };
          touchedInvoices.push(next);
          return next;
        });

        touchedTxns = [];
        nextTxns = transactions.map((txn) => {
          if (!target.transactionIds.includes(txn.id)) return txn;
          const next: BankTransaction = {
            ...txn,
            matchStatus: action === 'reject' ? 'Mismatch' : 'Unmatched',
          };
          touchedTxns.push(next);
          return next;
        });

        const linkedPayIds = target.paymentRecordIds || [];
        touchedPaymentRecords = [];
        nextPaymentRecords = paymentRecords.map((p) => {
          if (!linkedPayIds.includes(p.id) && !(target.transactionIds.includes(p.bankTransactionId) && target.invoiceIds.includes(p.invoiceId))) {
            return p;
          }
          const nextPr: PaymentRecord =
            action === 'reject'
              ? { ...p, verificationStatus: 'Rejected' }
              : { ...p, bankTransactionId: '', bankTxnRef: '', verificationStatus: 'Pending Verification' };
          touchedPaymentRecords.push(nextPr);
          return nextPr;
        });
      }

      const matchedCount = nextRecs.filter((r) => r.matchStatus === 'Matched').length;
      const partialCount = nextRecs.filter((r) => r.matchStatus === 'Partially Matched').length;
      const unmatchedCount = nextRecs.filter((r) => r.matchStatus === 'Unmatched').length;
      const mismatchCount = nextRecs.filter((r) => r.matchStatus === 'Mismatch' && r.matchType !== 'duplicate').length;
      const duplicateCount = nextRecs.filter((r) => r.matchType === 'duplicate').length;
      const accuracyPercent = nextInvoices.length > 0 ? Math.min(100, Math.round(((matchedCount + partialCount) / nextInvoices.length) * 100)) : 0;

      const historyNote =
        action === 'approve'
          ? `Approved ${updatedRec.matchStatus.toLowerCase()} ${target.invoiceNumber}: ${formatCurrency(updatedRec.paymentAmount, currency)} verified${remainingBalance > 0 ? ` (${formatCurrency(remainingBalance, currency)} remaining)` : ''}.`
          : action === 'reject'
            ? `Rejected match for ${target.invoiceNumber} (marked as Mismatch).`
            : `Unlinked and marked ${target.invoiceNumber} as Unmatched.`;

      const historyEntry: ReconciliationRun = {
        id: makeSafeId('run'),
        ownerId,
        runDate: new Date().toISOString(),
        totalChecked: nextInvoices.length,
        matchedCount,
        partialCount,
        unmatchedCount,
        mismatchCount,
        duplicateCount,
        accuracyPercent,
        summaryNote: historyNote.slice(0, 300),
      };

      // Persist to Firestore FIRST so any failure leaves local state consistent and surfaces a clear error
      if (!isDemoMode && user && user.emailVerified) {
        try {
          const recRef = doc(db, 'users', user.uid, 'reconciliations', recId);
          const recSnap = await getDoc(recRef);
          const prSnaps = await Promise.all(
            touchedPaymentRecords.map((pr) => getDoc(doc(db, 'users', user.uid, 'paymentRecords', pr.id)))
          );

          const batch = writeBatch(db);
          if (recSnap.exists()) {
            batch.update(recRef, {
              reviewStatus: updatedRec.reviewStatus,
              matchStatus: updatedRec.matchStatus,
              invoiceAmount: updatedRec.invoiceAmount,
              transactionIds: updatedRec.transactionIds,
              transactionId: updatedRec.transactionId,
              paymentRecordIds: updatedRec.paymentRecordIds || [],
              paymentAmount: updatedRec.paymentAmount,
              variance: updatedRec.variance,
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.set(recRef, {
              ...sanitizeRecPayload(updatedRec, user.uid),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          touchedPaymentRecords.forEach((pr, idx) => {
            const prRef = doc(db, 'users', user.uid, 'paymentRecords', pr.id);
            const cleanPr = sanitizePaymentRecordPayload(pr, user.uid);
            if (prSnaps[idx].exists()) {
              // Preserve immutable createdAt and ownerId on existing payment record docs
              batch.update(prRef, {
                paymentDate: cleanPr.paymentDate,
                invoiceId: cleanPr.invoiceId,
                invoiceNumber: cleanPr.invoiceNumber,
                vendorName: cleanPr.vendorName,
                direction: cleanPr.direction,
                amount: cleanPr.amount,
                paymentMethod: cleanPr.paymentMethod,
                referenceNumber: cleanPr.referenceNumber,
                bankTransactionId: cleanPr.bankTransactionId,
                bankTxnRef: cleanPr.bankTxnRef,
                ledgerEntryId: cleanPr.ledgerEntryId,
                verificationStatus: cleanPr.verificationStatus,
                source: cleanPr.source,
                notes: cleanPr.notes,
                updatedAt: serverTimestamp(),
              });
            } else {
              batch.set(prRef, {
                ...cleanPr,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          });

          for (const inv of touchedInvoices) {
            batch.update(doc(db, 'users', user.uid, 'invoices', inv.id), {
              paidAmount: inv.paidAmount,
              status: inv.status,
              updatedAt: serverTimestamp(),
            });
          }
          for (const txn of touchedTxns) {
            batch.update(doc(db, 'users', user.uid, 'transactions', txn.id), {
              matchStatus: txn.matchStatus,
              updatedAt: serverTimestamp(),
            });
          }
          for (const le of newLedgerEntries) {
            batch.set(doc(db, 'users', user.uid, 'ledger', le.id), {
              ...sanitizeLedgerPayload(le, user.uid),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          batch.set(doc(db, 'users', user.uid, 'reconciliationRuns', historyEntry.id), {
            ownerId: user.uid,
            runDate: historyEntry.runDate,
            totalChecked: historyEntry.totalChecked,
            matchedCount: historyEntry.matchedCount,
            partialCount: historyEntry.partialCount,
            unmatchedCount: historyEntry.unmatchedCount,
            mismatchCount: historyEntry.mismatchCount,
            duplicateCount: historyEntry.duplicateCount,
            accuracyPercent: historyEntry.accuracyPercent,
            summaryNote: historyEntry.summaryNote,
            createdAt: serverTimestamp(),
          });

          await batch.commit();
        } catch (err) {
          console.error('Match review save failed:', err);
          const rawMsg = err instanceof Error ? err.message : String(err);
          const friendly = rawMsg.includes('permission') || rawMsg.includes('PERMISSION_DENIED')
            ? 'Permission denied while saving approval. Please verify you are signed in with your verified account and try again.'
            : `Failed to save match ${action} in database: ${rawMsg}`;
          showToast(friendly, 'error');
          return { ok: false, error: friendly };
        }
      }

      // Commit React state immediately after persistence succeeds
      setReconciliations(nextRecs);
      setInvoices(nextInvoices);
      setTransactions(nextTxns);
      setPaymentRecords(nextPaymentRecords);
      if (action === 'approve') {
        setLedgerEntries(nextLedgerEntries);
      }
      setReconciliationRuns((prev) => [historyEntry, ...prev].slice(0, 50));

      await logAudit({
        action: action === 'approve' ? 'MATCH_APPROVED' : action === 'reject' ? 'MATCH_REJECTED' : 'MATCH_UNMATCHED',
        entityType: 'Reconciliation Match',
        entityId: recId,
        entityLabel: target.invoiceNumber,
        previousValue: target.reviewStatus,
        newValue: updatedRec.reviewStatus,
        summary: historyNote,
      });

      if (action === 'approve') {
        await pushNotification(
          'payment_matched',
          updatedRec.matchStatus === 'Partially Matched' ? 'Partial Match Approved' : 'Match Approved & Posted to Ledger',
          historyNote,
          'success'
        );
        showToast(
          updatedRec.matchStatus === 'Partially Matched'
            ? `Approved ${target.invoiceNumber} (Partially Matched · ${formatCurrency(updatedRec.paymentAmount, currency)} paid, ${formatCurrency(remainingBalance, currency)} remaining).`
            : `Approved ${target.invoiceNumber} and verified payment record.`,
          'success'
        );
      } else if (action === 'reject') {
        await pushNotification('mismatch_detected', 'Match Rejected', `Marked ${target.invoiceNumber} as mismatch requiring audit.`, 'warning');
        showToast(`Rejected match for ${target.invoiceNumber}.`, 'warning');
      } else {
        showToast(`Marked ${target.invoiceNumber} as unmatched.`, 'info');
      }

      return { ok: true };
    },
    [ensureWriteAllowed, reconciliations, invoices, transactions, paymentRecords, ledgerEntries, profile.currency, isDemoMode, user, logAudit, pushNotification, showToast]
  );

  const approveMatch = useCallback((id: string) => mutateMatchReview(id, 'approve'), [mutateMatchReview]);
  const rejectMatch = useCallback((id: string) => mutateMatchReview(id, 'reject'), [mutateMatchReview]);
  const markMatchUnmatched = useCallback((id: string) => mutateMatchReview(id, 'unmatched'), [mutateMatchReview]);

  const markNotificationRead = useCallback(
    async (id: string) => {
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      if (!isDemoMode && user && user.emailVerified) {
        await updateDoc(doc(db, 'users', user.uid, 'notifications', id), { read: true }).catch(() => {});
      }
    },
    [isDemoMode, user]
  );

  const markAllNotificationsRead = useCallback(async () => {
    const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id);
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    if (!isDemoMode && user && user.emailVerified && unreadIds.length > 0) {
      const batch = writeBatch(db);
      for (const nid of unreadIds.slice(0, 100)) {
        batch.update(doc(db, 'users', user.uid, 'notifications', nid), { read: true });
      }
      await batch.commit().catch(() => {});
    }
    showToast('All notifications marked read.', 'success');
  }, [notifications, isDemoMode, user, showToast]);

  const deleteNotification = useCallback(
    async (id: string) => {
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      if (!isDemoMode && user && user.emailVerified) {
        await deleteDoc(doc(db, 'users', user.uid, 'notifications', id)).catch(() => {});
      }
    },
    [isDemoMode, user]
  );

  const loadSampleData = useCallback(async () => {
    if (!ensureWriteAllowed()) return;
    const ownerId = isDemoMode ? 'demo_user' : user!.uid;
    const fresh = buildInitialDemoState();
    const remap = <T extends { ownerId: string }>(items: T[]) => items.map((i) => ({ ...i, ownerId }));

    const nextInvoices = remap(fresh.invoices);
    const nextDocs = remap(fresh.documents);
    const nextTxns = remap(fresh.transactions);
    const nextPayRecs = remap(fresh.paymentRecords);
    const nextLedger = remap(fresh.ledgerEntries);
    const nextRecs = remap(fresh.reconciliations);
    const nextRuns = remap(fresh.reconciliationRuns);
    const nextNotifs = remap(fresh.notifications);
    const nextVendors = remap(fresh.vendors);
    const nextPos = remap(fresh.purchaseOrders);
    const nextGrns = remap(fresh.grns);
    const nextNotes = remap(fresh.creditDebitNotes);
    const nextAudits = remap(fresh.auditLogs);

    setInvoices(nextInvoices);
    setDocuments(nextDocs);
    setTransactions(nextTxns);
    setPaymentRecords(nextPayRecs);
    setLedgerEntries(nextLedger);
    setReconciliations(nextRecs);
    setReconciliationRuns(nextRuns);
    setNotifications(nextNotifs);
    setVendors(nextVendors);
    setPurchaseOrders(nextPos);
    setGrns(nextGrns);
    setThreeWayDecisions([]);
    setCreditDebitNotes(nextNotes);
    setAnomalyReviews([]);
    setAuditLogs(nextAudits);

    if (!isDemoMode && user && user.emailVerified) {
      const batch = writeBatch(db);
      for (const inv of nextInvoices) {
        batch.set(doc(db, 'users', user.uid, 'invoices', inv.id), { ...sanitizeInvoicePayload(inv, user.uid), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      for (const d of nextDocs) {
        batch.set(doc(db, 'users', user.uid, 'documents', d.id), { ...sanitizeDocumentPayload(d, user.uid), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      for (const t of nextTxns) {
        batch.set(doc(db, 'users', user.uid, 'transactions', t.id), { ...sanitizeTxnPayload(t, user.uid), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      for (const pr of nextPayRecs) {
        batch.set(doc(db, 'users', user.uid, 'paymentRecords', pr.id), { ...sanitizePaymentRecordPayload(pr, user.uid), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      for (const le of nextLedger) {
        batch.set(doc(db, 'users', user.uid, 'ledger', le.id), { ...sanitizeLedgerPayload(le, user.uid), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      for (const r of nextRecs) {
        batch.set(doc(db, 'users', user.uid, 'reconciliations', r.id), { ...sanitizeRecPayload(r, user.uid), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      for (const run of nextRuns) {
        batch.set(doc(db, 'users', user.uid, 'reconciliationRuns', run.id), {
          ownerId: user.uid,
          runDate: run.runDate,
          totalChecked: run.totalChecked,
          matchedCount: run.matchedCount,
          partialCount: run.partialCount,
          unmatchedCount: run.unmatchedCount,
          mismatchCount: run.mismatchCount,
          duplicateCount: run.duplicateCount,
          accuracyPercent: run.accuracyPercent,
          summaryNote: run.summaryNote,
          createdAt: serverTimestamp(),
        });
      }
      for (const n of nextNotifs) {
        batch.set(doc(db, 'users', user.uid, 'notifications', n.id), {
          ownerId: user.uid,
          type: n.type,
          title: n.title,
          message: n.message,
          read: n.read,
          severity: n.severity,
          createdAt: serverTimestamp(),
        });
      }
      for (const v of nextVendors) {
        batch.set(doc(db, 'users', user.uid, 'vendors', v.id), { ...sanitizeVendorPayload(v, user.uid), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      for (const p of nextPos) {
        batch.set(doc(db, 'users', user.uid, 'purchaseOrders', p.id), { ...sanitizePoPayload(p, user.uid), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      for (const g of nextGrns) {
        batch.set(doc(db, 'users', user.uid, 'grns', g.id), { ...sanitizeGrnPayload(g, user.uid), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      for (const note of nextNotes) {
        batch.set(doc(db, 'users', user.uid, 'creditDebitNotes', note.id), { ...sanitizeNotePayload(note, user.uid), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      for (const a of nextAudits) {
        batch.set(doc(db, 'users', user.uid, 'auditLogs', a.id), { ...sanitizeAuditPayload(a, user.uid), createdAt: serverTimestamp() });
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
      }
    }
    showToast('Loaded LedgerLens AP demo dataset (13 invoices, 11 vendors, 4 POs, 3 GRNs, 2 notes, 18 transactions).', 'success');
  }, [ensureWriteAllowed, isDemoMode, user, showToast]);

  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  const value: AppContextValue = {
    authReady,
    user,
    isDemoMode,
    emailNeedsVerification,
    loadingData,
    aiConfigured,
    activeRoute,
    setActiveRoute,
    activeRole,
    setActiveRole,
    profile,
    invoices,
    documents,
    transactions,
    paymentRecords,
    ledgerEntries,
    reconciliations,
    reconciliationRuns,
    notifications,
    unreadCount,
    vendors,
    purchaseOrders,
    grns,
    threeWayDecisions,
    threeWayMatches,
    creditDebitNotes,
    anomalyReviews,
    anomalies,
    auditLogs,
    toasts,
    showToast,
    dismissToast,
    loginWithGoogle,
    loginWithEmail,
    registerWithEmail,
    resetPassword,
    resendVerificationEmail,
    enterDemoMode,
    logout,
    saveProfile,
    addInvoice,
    updateInvoice,
    deleteInvoice,
    decideInvoiceApproval,
    addDocumentRecord,
    updateDocumentRecord,
    deleteDocumentRecord,
    addTransactions,
    deleteTransaction,
    moveMisclassifiedTxnToLedger,
    addPaymentRecord,
    deletePaymentRecord,
    addLedgerEntry,
    deleteLedgerEntry,
    addVendor,
    updateVendor,
    deleteVendor,
    addPurchaseOrder,
    updatePurchaseOrder,
    deletePurchaseOrder,
    addGrn,
    deleteGrn,
    decideThreeWayMatch,
    addCreditDebitNote,
    voidCreditDebitNote,
    reviewAnomaly,
    runAutoReconciliation,
    approveMatch,
    rejectMatch,
    markMatchUnmatched,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    loadSampleData,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
