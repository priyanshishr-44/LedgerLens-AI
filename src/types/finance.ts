export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP';

export type UserRole = 'Finance Executive' | 'Finance Manager' | 'Administrator';

export type FieldExtractionStatus = 'extracted' | 'uncertain' | 'missing';

export interface FieldStatusMap {
  invoiceNumber: FieldExtractionStatus;
  invoiceDate: FieldExtractionStatus;
  dueDate: FieldExtractionStatus;
  vendorName: FieldExtractionStatus;
  customerName: FieldExtractionStatus;
  gstin: FieldExtractionStatus;
  subtotal: FieldExtractionStatus;
  taxAmount: FieldExtractionStatus;
  gstRate: FieldExtractionStatus;
  totalAmount: FieldExtractionStatus;
  paymentTerms: FieldExtractionStatus;
}

export type InvoiceStatus =
  | 'Paid'
  | 'Unpaid'
  | 'Partially Paid'
  | 'Overdue'
  | 'Pending Verification';

export type ApprovalStatus = 'Pending Approval' | 'Approved' | 'Rejected';

export type MatchStatus =
  | 'Matched'
  | 'Partially Matched'
  | 'Mismatch'
  | 'Unmatched';

export type MatchCategory =
  | 'Exact Match'
  | 'High Confidence'
  | 'Possible Match'
  | 'Unmatched';

export type MatchType =
  | 'one_to_one'
  | 'one_to_many'
  | 'many_to_one'
  | 'partial'
  | 'duplicate'
  | 'unmatched';

export type ReviewStatus =
  | 'auto_approved'
  | 'approved'
  | 'pending_review'
  | 'rejected'
  | 'unmatched';

export interface UserProfile {
  ownerId: string;
  displayName: string;
  email: string;
  companyName: string;
  companyGstin: string;
  companyAddress: string;
  currency: CurrencyCode;
  defaultGstRate: number;
  fiscalYearStart: string;
  roleTitle: string;
  appRole?: UserRole;
  notifyOverdue: boolean;
  notifyDuplicates: boolean;
  notifyMatches: boolean;
  notifyInvoices: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Invoice {
  id: string;
  ownerId: string;
  invoiceNumber: string;
  invoiceDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  vendorId?: string;
  vendorName: string;
  customerName: string;
  gstin: string;
  subtotal: number;
  taxAmount: number;
  gstRate: number;
  totalAmount: number;
  paidAmount: number;
  currency: CurrencyCode;
  paymentTerms: string;
  category: string;
  status: InvoiceStatus;
  source: 'manual' | 'ai_extracted' | 'demo';
  fileName: string;
  documentId?: string;
  poNumber?: string;
  approvalStatus?: ApprovalStatus;
  approvedBy?: string;
  approvedAt?: string;
  rejectionReason?: string;
  creditAdjustedAmount?: number;
  debitAdjustedAmount?: number;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Vendor {
  id: string;
  ownerId: string;
  name: string;
  gstin: string;
  contactPerson: string;
  email: string;
  phone: string;
  address: string;
  paymentTerms: string;
  bankAccountLast4: string;
  category: string;
  status: 'Active' | 'On Hold';
  notes: string;
  source: 'manual' | 'auto_created' | 'demo';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export interface PurchaseOrder {
  id: string;
  ownerId: string;
  poNumber: string;
  vendorId: string;
  vendorName: string;
  poDate: string; // YYYY-MM-DD
  expectedDeliveryDate: string;
  status: 'Open' | 'Partially Received' | 'Closed' | 'Cancelled';
  currency: CurrencyCode;
  lineItems: LineItem[];
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  notes: string;
  source: 'manual' | 'demo';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GrnLineItem {
  description: string;
  orderedQty: number;
  receivedQty: number;
  unitPrice: number;
  acceptedAmount: number;
}

export interface GoodsReceivedNote {
  id: string;
  ownerId: string;
  grnNumber: string;
  poId: string;
  poNumber: string;
  vendorId: string;
  vendorName: string;
  receivedDate: string; // YYYY-MM-DD
  receivedBy: string;
  lineItems: GrnLineItem[];
  totalReceivedAmount: number;
  notes: string;
  source: 'manual' | 'demo';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ThreeWayStatus =
  | 'Matched'
  | 'Quantity Mismatch'
  | 'Price Mismatch'
  | 'Amount Mismatch'
  | 'Incomplete'
  | 'Approved'
  | 'Rejected';

export interface ThreeWayDecision {
  id: string; // deterministic: twd_<poNumber>_<invNumber>
  ownerId: string;
  poNumber: string;
  invoiceNumber: string;
  decision: 'Approved' | 'Rejected';
  decidedBy: string;
  decidedByRole: UserRole;
  decidedAt: string;
  reason: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CreditDebitNote {
  id: string;
  ownerId: string;
  noteNumber: string;
  noteType: 'Credit Note' | 'Debit Note';
  noteDate: string; // YYYY-MM-DD
  invoiceId: string;
  invoiceNumber: string;
  vendorName: string;
  amount: number;
  taxAmount: number;
  totalAmount: number;
  reason: string;
  status: 'Applied' | 'Draft' | 'Voided';
  fileName: string;
  notes: string;
  source: 'manual' | 'demo';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AnomalyType =
  | 'duplicate_invoice_number'
  | 'repeated_upload'
  | 'duplicate_payment'
  | 'unusual_amount_difference'
  | 'po_variance';

export type AnomalyReviewStatus = 'Open' | 'Reviewed' | 'Dismissed' | 'Escalated';

export interface AnomalyAlert {
  id: string;
  type: AnomalyType;
  severity: 'High' | 'Medium' | 'Low';
  title: string;
  description: string;
  entityType: 'invoice' | 'document' | 'transaction' | 'reconciliation' | 'purchase_order';
  entityRef: string;
  amount: number;
  detectedDate: string;
  reviewStatus: AnomalyReviewStatus;
  reviewNote: string;
  reviewedBy: string;
}

export interface AnomalyReview {
  id: string; // matches anomaly id
  ownerId: string;
  anomalyId: string;
  status: AnomalyReviewStatus;
  note: string;
  reviewedBy: string;
  reviewedAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLogEntry {
  id: string;
  ownerId: string;
  actorName: string;
  actorEmail: string;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  entityLabel: string;
  previousValue: string;
  newValue: string;
  summary: string;
  timestampIso: string;
  createdAt?: unknown;
}

export interface UploadedDocument {
  id: string;
  ownerId: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  status: 'processed' | 'verified' | 'failed' | 'pending';
  invoiceId: string;
  invoiceNumber: string;
  extractedCount: number;
  uncertainCount: number;
  missingCount: number;
  errorMessage: string;
  uploadedDate: string;
  previewDataUrl?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BankTransaction {
  id: string;
  ownerId: string;
  transactionId: string;
  transactionDate: string; // YYYY-MM-DD
  description: string;
  debitAmount: number;
  creditAmount: number;
  transactionType?: 'Debit' | 'Credit';
  referenceNumber: string;
  accountDetails: string;
  isDuplicate: boolean;
  duplicateOfId: string;
  source: 'csv_upload' | 'excel_upload' | 'manual' | 'demo';
  matchStatus: MatchStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LedgerEntry {
  id: string;
  ownerId: string;
  entryCode: string;
  date: string; // YYYY-MM-DD
  description: string;
  invoiceId: string;
  invoiceNumber: string;
  counterparty: string;
  debit: number;
  credit: number;
  referenceNumber: string;
  entryType: 'invoice' | 'payment' | 'adjustment' | 'credit_note' | 'debit_note';
  source: 'auto_invoice' | 'auto_reconciliation' | 'auto_note' | 'manual' | 'demo';
  deduplicationKey: string;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PaymentDirection = 'Outflow' | 'Inflow';
export type PaymentVerificationStatus = 'Pending Verification' | 'Verified' | 'Rejected';

export interface PaymentRecord {
  id: string;
  ownerId: string;
  paymentNumber: string; // e.g., PAY-0001
  paymentDate: string; // YYYY-MM-DD
  invoiceId: string;
  invoiceNumber: string;
  vendorName: string;
  direction: PaymentDirection; // 'Outflow' = company pays vendor (Bank Debit), 'Inflow' = money received (Bank Credit)
  amount: number;
  paymentMethod: 'NEFT' | 'RTGS' | 'IMPS' | 'UPI' | 'Bank Transfer' | 'Cheque' | 'Card' | 'Other';
  referenceNumber: string;
  bankTransactionId: string; // linked BankTransaction.id when backed by actual bank movement
  bankTxnRef: string; // linked BankTransaction.transactionId for display
  ledgerEntryId: string; // linked LedgerEntry.id if posted
  verificationStatus: PaymentVerificationStatus; // Verified ONLY when backed by an actual bank transaction or explicitly verified
  source: 'reconciliation' | 'bank_manual' | 'ledger_manual' | 'demo';
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReconciliationRecord {
  id: string;
  ownerId: string;
  invoiceId: string;
  invoiceIds: string[];
  invoiceNumber: string;
  vendorName: string;
  invoiceAmount: number;
  transactionId: string;
  transactionIds: string[];
  paymentRecordIds?: string[];
  paymentAmount: number;
  variance: number;
  confidence: number;
  matchCategory: MatchCategory;
  matchType: MatchType;
  reviewStatus: ReviewStatus;
  matchStatus: MatchStatus;
  reasons: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReconciliationRun {
  id: string;
  ownerId: string;
  runDate: string; // ISO string
  totalChecked: number;
  matchedCount: number;
  partialCount: number;
  unmatchedCount: number;
  mismatchCount: number;
  duplicateCount: number;
  accuracyPercent: number;
  summaryNote: string;
  createdAt?: unknown;
}

export type NotificationType =
  | 'invoice_uploaded'
  | 'invoice_processed'
  | 'payment_matched'
  | 'invoice_overdue'
  | 'duplicate_detected'
  | 'reconciliation_completed'
  | 'mismatch_detected'
  | 'approval_updated'
  | 'po_mismatch'
  | 'note_applied';

export interface AppNotification {
  id: string;
  ownerId: string;
  type: NotificationType;
  title: string;
  message: string;
  read: boolean;
  severity: 'info' | 'success' | 'warning' | 'error';
  createdAtIso: string;
  createdAt?: unknown;
}

export type NavRoute =
  | 'dashboard'
  | 'invoices'
  | 'documents'
  | 'ledger'
  | 'bank'
  | 'reconciliation'
  | 'vendors'
  | 'three_way'
  | 'approvals'
  | 'notes'
  | 'anomalies'
  | 'audit'
  | 'reports'
  | 'assistant'
  | 'notifications'
  | 'settings';
