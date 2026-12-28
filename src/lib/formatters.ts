import type { CurrencyCode, Invoice, InvoiceStatus } from '../types/finance';

const CURRENCY_LOCALE: Record<CurrencyCode, string> = {
  INR: 'en-IN',
  USD: 'en-US',
  EUR: 'de-DE',
  GBP: 'en-GB',
};

export function formatCurrency(amount: number, currency: CurrencyCode = 'INR', decimals = 0): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat(CURRENCY_LOCALE[currency] || 'en-IN', {
      style: 'currency',
      currency,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(safe);
  } catch {
    const symbol = currency === 'INR' ? '₹' : currency === 'USD' ? '$' : currency === 'EUR' ? '€' : '£';
    return `${symbol}${safe.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
  }
}

export function formatCompactCurrency(amount: number, currency: CurrencyCode = 'INR'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const symbol = currency === 'INR' ? '₹' : currency === 'USD' ? '$' : currency === 'EUR' ? '€' : '£';
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  if (currency === 'INR') {
    if (abs >= 1_00_00_000) return `${sign}${symbol}${(abs / 1_00_00_000).toFixed(2)}Cr`;
    if (abs >= 1_00_000) return `${sign}${symbol}${(abs / 1_00_000).toFixed(2)}L`;
    if (abs >= 1_000) return `${sign}${symbol}${(abs / 1_000).toFixed(1)}K`;
  } else {
    if (abs >= 1_000_000) return `${sign}${symbol}${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 1_000) return `${sign}${symbol}${(abs / 1_000).toFixed(1)}K`;
  }
  return `${sign}${symbol}${abs.toFixed(0)}`;
}

export function formatDate(dateStr: string): string {
  if (!dateStr) return '—';
  const parsed = new Date(`${dateStr.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function daysBetween(dateA: string, dateB: string): number {
  const a = new Date(`${dateA.slice(0, 10)}T00:00:00`).getTime();
  const b = new Date(`${dateB.slice(0, 10)}T00:00:00`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 999;
  return Math.abs(Math.round((a - b) / (1000 * 60 * 60 * 24)));
}

export function isOverdue(dueDate: string, status: InvoiceStatus, refDate: string = todayIso()): boolean {
  if (status === 'Paid') return false;
  if (!dueDate) return false;
  return dueDate.slice(0, 10) < refDate;
}

export function makeSafeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'id';
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${cleanPrefix}_${ts}_${rand}`;
}

export function isValidGstin(gstin: string): boolean {
  if (!gstin) return true;
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(gstin.trim().toUpperCase());
}

export function computeInvoiceStatus(invoice: Pick<Invoice, 'totalAmount' | 'paidAmount' | 'dueDate' | 'status'>): InvoiceStatus {
  if (invoice.status === 'Pending Verification' && invoice.paidAmount <= 0) {
    return 'Pending Verification';
  }
  const tolerance = 1;
  if (invoice.totalAmount > 0 && invoice.paidAmount >= invoice.totalAmount - tolerance) {
    return 'Paid';
  }
  if (invoice.paidAmount > 0 && invoice.paidAmount < invoice.totalAmount - tolerance) {
    return 'Partially Paid';
  }
  if (invoice.dueDate && invoice.dueDate < todayIso()) {
    return 'Overdue';
  }
  return 'Unpaid';
}

export function sanitizeCsvCell(value: unknown): string {
  const s = String(value ?? '');
  const trimmed = s.replace(/\r?\n/g, ' ');
  // Guard against spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function getMonthKey(dateStr: string): string {
  return dateStr && dateStr.length >= 7 ? dateStr.slice(0, 7) : 'Unknown';
}

export function formatMonthLabel(monthKey: string): string {
  const parts = monthKey.split('-');
  if (parts.length !== 2) return monthKey;
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, 1);
  if (Number.isNaN(date.getTime())) return monthKey;
  return date.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
}
