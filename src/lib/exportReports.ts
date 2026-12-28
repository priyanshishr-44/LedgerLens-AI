import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { BankTransaction, CurrencyCode, Invoice, LedgerEntry, ReconciliationRecord } from '../types/finance';
import { formatCurrency, formatDate, sanitizeCsvCell } from './formatters';
import { computeRunningBalances } from './ledgerEngine';

export type ExportFormat = 'csv' | 'pdf' | 'xlsx';

function downloadCsv(filename: string, headers: string[], rows: unknown[][]): void {
  const lines = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map((r) => r.map(sanitizeCsvCell).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function downloadExcel(filename: string, sheetName: string, headers: string[], rows: unknown[][]): void {
  const aoa = [headers, ...rows];
  const sheet = XLSX.utils.aoa_to_sheet(aoa);
  sheet['!cols'] = headers.map((h) => ({ wch: Math.max(14, Math.min(34, h.length + 6)) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename);
}

function createPdfDoc(title: string, subtitle: string, companyName: string): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 64, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text('LEDGERLENS', 40, 32);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(`${companyName || 'Financial Workspace'}  |  Generated ${new Date().toLocaleDateString('en-IN')}`, 40, 48);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.text(title, 40, 96);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text(subtitle, 40, 114);
  return doc;
}

export function exportInvoicesReport(
  format: ExportFormat,
  invoices: Invoice[],
  title: string,
  filenameBase: string,
  currency: CurrencyCode,
  companyName: string
): void {
  const headers = ['Invoice #', 'Date', 'Due Date', 'Vendor', 'GSTIN', 'Subtotal', 'GST', 'Total', 'Paid', 'Pending', 'Status'];
  const rows = invoices.map((inv) => [
    inv.invoiceNumber,
    inv.invoiceDate,
    inv.dueDate,
    inv.vendorName,
    inv.gstin || '-',
    inv.subtotal,
    inv.taxAmount,
    inv.totalAmount,
    inv.paidAmount,
    Math.max(0, inv.totalAmount - inv.paidAmount),
    inv.status,
  ]);

  if (format === 'csv') {
    downloadCsv(`${filenameBase}.csv`, headers, rows);
    return;
  }
  if (format === 'xlsx') {
    downloadExcel(`${filenameBase}.xlsx`, title, headers, rows);
    return;
  }

  const doc = createPdfDoc(title, `${invoices.length} invoices included`, companyName);
  autoTable(doc, {
    startY: 130,
    head: [headers],
    body: invoices.map((inv) => [
      inv.invoiceNumber,
      formatDate(inv.invoiceDate),
      formatDate(inv.dueDate),
      inv.vendorName,
      inv.gstin || '—',
      formatCurrency(inv.subtotal, currency),
      formatCurrency(inv.taxAmount, currency),
      formatCurrency(inv.totalAmount, currency),
      formatCurrency(inv.paidAmount, currency),
      formatCurrency(Math.max(0, inv.totalAmount - inv.paidAmount), currency),
      inv.status,
    ]),
    styles: { fontSize: 8, cellPadding: 5 },
    headStyles: { fillColor: [15, 23, 42], textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });
  doc.save(`${filenameBase}.pdf`);
}

export function exportLedgerReport(
  format: ExportFormat,
  entries: LedgerEntry[],
  currency: CurrencyCode,
  companyName: string
): void {
  const withBal = computeRunningBalances(entries);
  const headers = ['Entry ID', 'Date', 'Description', 'Invoice #', 'Vendor / Customer', 'Debit', 'Credit', 'Balance', 'Reference #', 'Type'];
  const rows = withBal.map((e) => [
    e.entryCode,
    e.date,
    e.description,
    e.invoiceNumber || '-',
    e.counterparty,
    e.debit,
    e.credit,
    e.balance,
    e.referenceNumber || '-',
    e.entryType,
  ]);

  if (format === 'csv') {
    downloadCsv('ledgerlens_digital_ledger.csv', headers, rows);
    return;
  }
  if (format === 'xlsx') {
    downloadExcel('ledgerlens_digital_ledger.xlsx', 'Digital Ledger', headers, rows);
    return;
  }

  const doc = createPdfDoc('Digital Ledger Report', `${withBal.length} entries with running payable balance`, companyName);
  autoTable(doc, {
    startY: 130,
    head: [['Entry ID', 'Date', 'Description', 'Invoice #', 'Counterparty', 'Debit', 'Credit', 'Balance', 'Ref #']],
    body: withBal.map((e) => [
      e.entryCode,
      formatDate(e.date),
      e.description.slice(0, 42),
      e.invoiceNumber || '—',
      e.counterparty.slice(0, 24),
      e.debit > 0 ? formatCurrency(e.debit, currency) : '—',
      e.credit > 0 ? formatCurrency(e.credit, currency) : '—',
      formatCurrency(e.balance, currency),
      e.referenceNumber || '—',
    ]),
    styles: { fontSize: 7.5, cellPadding: 4.5 },
    headStyles: { fillColor: [79, 70, 229], textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });
  doc.save('ledgerlens_digital_ledger.pdf');
}

export function exportPaymentReport(
  format: ExportFormat,
  transactions: BankTransaction[],
  currency: CurrencyCode,
  companyName: string
): void {
  const headers = ['Transaction ID', 'Date', 'Type', 'Description', 'Debit', 'Credit', 'Reference #', 'Account', 'Match Status', 'Duplicate'];
  const rows = transactions.map((t) => [
    t.transactionId,
    t.transactionDate,
    t.debitAmount > 0 ? 'Debit' : 'Credit',
    t.description,
    t.debitAmount,
    t.creditAmount,
    t.referenceNumber || '-',
    t.accountDetails,
    t.matchStatus,
    t.isDuplicate ? `Yes (${t.duplicateOfId})` : 'No',
  ]);

  if (format === 'csv') {
    downloadCsv('ledgerlens_payment_report.csv', headers, rows);
    return;
  }
  if (format === 'xlsx') {
    downloadExcel('ledgerlens_payment_report.xlsx', 'Payments', headers, rows);
    return;
  }

  const doc = createPdfDoc('Payment & Bank Transaction Report', `${transactions.length} bank transactions`, companyName);
  autoTable(doc, {
    startY: 130,
    head: [['Txn ID', 'Date', 'Type', 'Description', 'Debit', 'Credit', 'Reference', 'Status']],
    body: transactions.map((t) => [
      t.transactionId,
      formatDate(t.transactionDate),
      t.debitAmount > 0 ? 'Debit' : 'Credit',
      t.description.slice(0, 40),
      t.debitAmount > 0 ? formatCurrency(t.debitAmount, currency) : '—',
      t.creditAmount > 0 ? formatCurrency(t.creditAmount, currency) : '—',
      t.referenceNumber || '—',
      t.isDuplicate ? 'Duplicate' : t.matchStatus,
    ]),
    styles: { fontSize: 8, cellPadding: 5 },
    headStyles: { fillColor: [15, 23, 42], textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });
  doc.save('ledgerlens_payment_report.pdf');
}

export function exportReconciliationReport(
  format: ExportFormat,
  reconciliations: ReconciliationRecord[],
  currency: CurrencyCode,
  companyName: string
): void {
  const headers = ['Invoice Number', 'Vendor', 'Invoice Amount', 'Payment Amount', 'Difference', 'Confidence %', 'Match Type', 'Match Status', 'Review State', 'Reasons'];
  const rows = reconciliations.map((r) => [
    r.invoiceNumber,
    r.vendorName,
    r.invoiceAmount,
    r.paymentAmount,
    r.variance,
    r.confidence,
    r.matchType,
    r.matchStatus,
    r.reviewStatus,
    r.reasons.join(' | '),
  ]);

  if (format === 'csv') {
    downloadCsv('ledgerlens_reconciliation_report.csv', headers, rows);
    return;
  }
  if (format === 'xlsx') {
    downloadExcel('ledgerlens_reconciliation_report.xlsx', 'Reconciliation', headers, rows);
    return;
  }

  const doc = createPdfDoc(
    'Reconciliation Results Report',
    `${reconciliations.length} records evaluated with confidence scores and match explanations`,
    companyName
  );
  autoTable(doc, {
    startY: 130,
    head: [['Invoice #', 'Vendor', 'Invoice Amt', 'Payment Amt', 'Difference', 'Conf.', 'Status', 'Review']],
    body: reconciliations.map((r) => [
      r.invoiceNumber,
      r.vendorName,
      formatCurrency(r.invoiceAmount, currency),
      formatCurrency(r.paymentAmount, currency),
      formatCurrency(r.variance, currency),
      `${r.confidence}%`,
      r.matchStatus,
      r.reviewStatus.replace('_', ' '),
    ]),
    styles: { fontSize: 8, cellPadding: 5 },
    headStyles: { fillColor: [79, 70, 229], textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });
  doc.save('ledgerlens_reconciliation_report.pdf');
}

export function exportUnmatchedTransactionsReport(
  format: ExportFormat,
  transactions: BankTransaction[],
  currency: CurrencyCode,
  companyName: string
): void {
  const headers = ['Transaction ID', 'Date', 'Description', 'Debit', 'Credit', 'Reference', 'Duplicate', 'Status'];
  const rows = transactions.map((t) => [
    t.transactionId,
    t.transactionDate,
    t.description,
    t.debitAmount,
    t.creditAmount,
    t.referenceNumber || '-',
    t.isDuplicate ? `Yes (${t.duplicateOfId})` : 'No',
    t.matchStatus,
  ]);

  if (format === 'csv') {
    downloadCsv('ledgerlens_unmatched_transactions.csv', headers, rows);
    return;
  }
  if (format === 'xlsx') {
    downloadExcel('ledgerlens_unmatched_transactions.xlsx', 'Unmatched Txns', headers, rows);
    return;
  }

  const doc = createPdfDoc(
    'Unmatched Bank Transactions Report',
    `${transactions.length} transactions requiring reconciliation or audit`,
    companyName
  );
  autoTable(doc, {
    startY: 130,
    head: [headers],
    body: transactions.map((t) => [
      t.transactionId,
      formatDate(t.transactionDate),
      t.description,
      t.debitAmount > 0 ? formatCurrency(t.debitAmount, currency) : '—',
      t.creditAmount > 0 ? formatCurrency(t.creditAmount, currency) : '—',
      t.referenceNumber || '—',
      t.isDuplicate ? 'Yes' : 'No',
      t.matchStatus,
    ]),
    styles: { fontSize: 8, cellPadding: 5 },
    headStyles: { fillColor: [15, 23, 42], textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });
  doc.save('ledgerlens_unmatched_transactions.pdf');
}

export function downloadSingleInvoicePdf(inv: Invoice, companyName: string): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 595, 92, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(20);
  doc.setFont('helvetica', 'bold');
  doc.text('LEDGERLENS INVOICE', 40, 44);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'normal');
  doc.text(`#${inv.invoiceNumber}`, 40, 66);
  doc.text(`Status: ${inv.status}`, 440, 44);
  doc.text(`Issued: ${formatDate(inv.invoiceDate)}`, 440, 64);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text('FROM (VENDOR)', 40, 130);
  doc.text('BILL TO (CUSTOMER)', 310, 130);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text(inv.vendorName, 40, 148);
  doc.text(inv.customerName || companyName || '—', 310, 148);
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`GSTIN: ${inv.gstin || 'Not provided'}`, 40, 166);
  doc.text(`Due Date: ${formatDate(inv.dueDate)}`, 310, 166);
  doc.text(`Payment Terms: ${inv.paymentTerms || 'Net 30'}`, 310, 182);

  autoTable(doc, {
    startY: 215,
    head: [['Category', 'Subtotal', 'GST Rate', 'GST Amount', 'Total Amount']],
    body: [
      [
        inv.category || 'Invoice Services',
        formatCurrency(inv.subtotal, inv.currency, 2),
        `${inv.gstRate}%`,
        formatCurrency(inv.taxAmount, inv.currency, 2),
        formatCurrency(inv.totalAmount, inv.currency, 2),
      ],
    ],
    headStyles: { fillColor: [79, 70, 229], textColor: 255 },
    styles: { fontSize: 10, cellPadding: 8 },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 280;
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(`Paid Amount: ${formatCurrency(inv.paidAmount, inv.currency, 2)}`, 360, finalY + 34);
  doc.setFont('helvetica', 'bold');
  doc.text(`Balance Due: ${formatCurrency(Math.max(0, inv.totalAmount - inv.paidAmount), inv.currency, 2)}`, 360, finalY + 54);
  if (inv.notes) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.setFontSize(9);
    doc.text(`Notes: ${inv.notes}`, 40, finalY + 95, { maxWidth: 500 });
  }
  doc.save(`${inv.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
}
