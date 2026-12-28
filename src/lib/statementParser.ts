import * as XLSX from 'xlsx';
import type { BankTransaction } from '../types/finance';
import { makeSafeId } from './formatters';
import { isInvoiceBookingNarration, validateBankTxnDirection } from './bankGuards';

export interface ColumnMapping {
  date: string;
  description: string;
  debit: string;
  credit: string;
  amount: string;
  directionType: string;
  reference: string;
  transactionId: string;
  account: string;
}

export type PreviewRowStatus = 'ready' | 'duplicate' | 'skipped_booking' | 'invalid';

export interface StatementPreviewRow {
  rowNumber: number;
  status: PreviewRowStatus;
  reason: string;
  transaction?: BankTransaction;
  rawDate: string;
  rawDescription: string;
  rawReference: string;
  rawDebit: string;
  rawCredit: string;
}

export interface ParsedStatementSheet {
  fileName: string;
  source: 'csv_upload' | 'excel_upload';
  headers: string[];
  rows: Record<string, unknown>[];
  headerRowIndex: number;
  mapping: ColumnMapping;
  autoMappedComplete: boolean;
  missingRequiredFields: string[];
}

export interface StatementParseResult {
  transactions: BankTransaction[];
  previewRows: StatementPreviewRow[];
  warnings: string[];
  rowsParsed: number;
  readyCount: number;
  duplicateCount: number;
  skippedBookingRows: number;
  invalidCount: number;
}

const NON_BANK_LEDGER_TYPES = new Set(['invoice', 'credit_note', 'debit_note', 'adjustment']);
const BANK_DIRECTION_TOKEN_RE = /\b(dr|cr|debit|credit|withdrawal|deposit|neft|rtgs|imps|upi|ach|ecs|cheque|chq|atm|pos|transfer|paid\s*out|paid\s*in)\b/i;

const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function normalizeHeader(value: string): string {
  return String(value ?? '')
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function normalizeToken(text: string): string {
  return String(text ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function daysBetween(a: string, b: string): number {
  const da = new Date(`${a}T00:00:00Z`).getTime();
  const db = new Date(`${b}T00:00:00Z`).getTime();
  if (Number.isNaN(da) || Number.isNaN(db)) return 999;
  return Math.abs(Math.round((da - db) / 86400000));
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1990 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseStrictDateValue(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = raw.getMonth() + 1;
    const d = raw.getDate();
    return isValidCalendarDate(y, m, d) ? formatYmd(y, m, d) : null;
  }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw > 25000 && raw < 75000) {
      const epoch = new Date(Date.UTC(1899, 11, 30));
      const date = new Date(epoch.getTime() + Math.floor(raw) * 86400000);
      const y = date.getUTCFullYear();
      const m = date.getUTCMonth() + 1;
      const d = date.getUTCDate();
      return isValidCalendarDate(y, m, d) ? formatYmd(y, m, d) : null;
    }
    return null;
  }

  const s = String(raw).replace(/^\uFEFF/, '').trim();
  if (!s || s === '-' || s === '—' || /^(n\/?a|null|none|invalid)$/i.test(s)) {
    return null;
  }

  // ISO format: YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD (with optional time)
  const iso = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})(?:[T\s].*)?$/);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    return isValidCalendarDate(y, m, d) ? formatYmd(y, m, d) : null;
  }

  // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, DD/MM/YY (falls back to MM/DD/YYYY only when second part > 12)
  const dmy = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})(?:\s+\d{1,2}:\d{2}.*)?$/);
  if (dmy) {
    const p1 = Number(dmy[1]);
    const p2 = Number(dmy[2]);
    const yRaw = Number(dmy[3]);
    const year = dmy[3].length === 2 ? 2000 + yRaw : yRaw;
    if (p2 > 12 && p1 >= 1 && p1 <= 12) {
      return isValidCalendarDate(year, p1, p2) ? formatYmd(year, p1, p2) : null;
    }
    return isValidCalendarDate(year, p2, p1) ? formatYmd(year, p2, p1) : null;
  }

  // DD MMM YYYY / DD-MMM-YY (e.g., 12 Dec 2026, 05-Jan-26)
  const dMonY = s.match(/^(\d{1,2})[\s\-\/,]+([A-Za-z]{3,9})[\s\-\/,]+(\d{2,4})(?:\s+.*)?$/);
  if (dMonY) {
    const day = Number(dMonY[1]);
    const month = MONTH_MAP[dMonY[2].toLowerCase()];
    const year = dMonY[3].length === 2 ? 2000 + Number(dMonY[3]) : Number(dMonY[3]);
    if (month && isValidCalendarDate(year, month, day)) {
      return formatYmd(year, month, day);
    }
    return null;
  }

  // MMM DD, YYYY (e.g., Dec 12, 2026)
  const monDY = s.match(/^([A-Za-z]{3,9})[\s\-]+(\d{1,2}),?\s+(\d{4})(?:\s+.*)?$/);
  if (monDY) {
    const month = MONTH_MAP[monDY[1].toLowerCase()];
    const day = Number(monDY[2]);
    const year = Number(monDY[3]);
    if (month && isValidCalendarDate(year, month, day)) {
      return formatYmd(year, month, day);
    }
    return null;
  }

  return null;
}

export function parseAmountValue(raw: unknown): { value: number; valid: boolean; isNegative: boolean; isDr: boolean; isCr: boolean } {
  if (raw === null || raw === undefined) {
    return { value: 0, valid: true, isNegative: false, isDr: false, isCr: false };
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return { value: 0, valid: false, isNegative: false, isDr: false, isCr: false };
    return { value: Math.abs(raw), valid: true, isNegative: raw < 0, isDr: false, isCr: false };
  }
  const original = String(raw).trim();
  if (!original || original === '-' || original === '—' || original.toLowerCase() === 'nil' || original.toLowerCase() === 'n/a') {
    return { value: 0, valid: true, isNegative: false, isDr: false, isCr: false };
  }
  const isDr = /\bdr\b/i.test(original);
  const isCr = /\bcr\b/i.test(original);
  const isParenNeg = /^\(.*\)$/.test(original);
  const cleaned = original
    .replace(/[₹$€£,\s()]/g, '')
    .replace(/(dr|cr)\.?$/i, '')
    .replace(/^rs\.?/i, '')
    .replace(/^inr/i, '')
    .trim();
  if (!cleaned || cleaned === '-') {
    return { value: 0, valid: true, isNegative: false, isDr, isCr };
  }
  const num = Number(cleaned);
  if (!Number.isFinite(num)) {
    return { value: 0, valid: false, isNegative: false, isDr, isCr };
  }
  return {
    value: Math.abs(num),
    valid: true,
    isNegative: isParenNeg || num < 0,
    isDr,
    isCr,
  };
}

function findMatchingHeader(headers: string[], exactAliases: string[], partialAliases: string[], excluded: Set<string>): string {
  const candidates = headers.filter((h) => h && !excluded.has(h));
  for (const alias of exactAliases) {
    const match = candidates.find((h) => normalizeHeader(h) === alias);
    if (match) return match;
  }
  for (const alias of partialAliases) {
    const match = candidates.find((h) => {
      const n = normalizeHeader(h);
      return n.includes(alias);
    });
    if (match) return match;
  }
  return '';
}

export function autoDetectColumnMapping(headers: string[]): ColumnMapping {
  const used = new Set<string>();

  const date = findMatchingHeader(
    headers,
    [
      'transactiondate',
      'txndate',
      'transdate',
      'date',
      'valuedate',
      'valuedt',
      'postingdate',
      'txndt',
      'bookingdate',
      'entrydate',
      'dt',
    ],
    ['transactiondate', 'txndate', 'valuedate', 'postingdate', 'bookingdate', 'date'],
    used
  );
  if (date) used.add(date);

  const description = findMatchingHeader(
    headers,
    [
      'descriptionnarration',
      'narration',
      'description',
      'particulars',
      'particular',
      'transactionremarks',
      'remarks',
      'details',
      'transactiondetails',
      'txndescription',
      'memo',
    ],
    ['narration', 'particular', 'description', 'remark', 'memo'],
    used
  );
  if (description) used.add(description);

  const debit = findMatchingHeader(
    headers,
    [
      'debitamount',
      'debitamt',
      'debitinr',
      'debit',
      'withdrawalamount',
      'withdrawalamt',
      'withdrawal',
      'withdraw',
      'dramount',
      'dramt',
      'dr',
      'paidout',
      'moneyout',
      'outflow',
    ],
    ['debit', 'withdrawal', 'paidout', 'moneyout'],
    used
  );
  if (debit) used.add(debit);

  const credit = findMatchingHeader(
    headers,
    [
      'creditamount',
      'creditamt',
      'creditinr',
      'credit',
      'depositamount',
      'depositamt',
      'deposit',
      'cramount',
      'cramt',
      'cr',
      'paidin',
      'moneyin',
      'inflow',
    ],
    ['credit', 'deposit', 'paidin', 'moneyin'],
    used
  );
  if (credit) used.add(credit);

  const reference = findMatchingHeader(
    headers,
    [
      'referenceutr',
      'referencenumber',
      'refnumber',
      'refno',
      'ref',
      'reference',
      'utrnumber',
      'utrno',
      'utr',
      'chqrefno',
      'chequerefno',
      'chequenumber',
      'chequeno',
      'chqno',
      'instrumentno',
      'rrn',
    ],
    ['utr', 'chqref', 'chequeno', 'referenceno', 'refno', 'reference'],
    used
  );
  if (reference) used.add(reference);

  const transactionId = findMatchingHeader(
    headers,
    ['transactionid', 'txnid', 'transid', 'banktxnid', 'bankrefid', 'srno', 'serialno', 'slno', 'id', 'entryid'],
    ['transactionid', 'txnid', 'transid'],
    used
  );
  if (transactionId) used.add(transactionId);

  const amount =
    debit || credit
      ? ''
      : findMatchingHeader(
          headers,
          ['transactionamount', 'txnamount', 'amount', 'amountinr', 'value'],
          ['amount'],
          used
        );
  if (amount) used.add(amount);

  const directionType = findMatchingHeader(
    headers,
    ['drcr', 'crdr', 'transactiontype', 'txntype', 'direction', 'type', 'entrytype'],
    ['drcr', 'crdr', 'txntype', 'transactiontype'],
    used
  );
  if (directionType) used.add(directionType);

  const account = findMatchingHeader(
    headers,
    ['accountdetails', 'accountname', 'accountnumber', 'accountno', 'bankaccount', 'account'],
    ['accountno', 'accountdetail', 'bankaccount'],
    used
  );

  return {
    date,
    description,
    debit,
    credit,
    amount,
    directionType,
    reference,
    transactionId,
    account,
  };
}

export function getMissingRequiredMappingFields(mapping: ColumnMapping): string[] {
  const missing: string[] = [];
  if (!mapping.date) missing.push('Date');
  if (!mapping.description) missing.push('Description / Narration');
  if (!mapping.debit && !mapping.credit && !mapping.amount) {
    missing.push('Debit or Credit (or Amount)');
  }
  return missing;
}

const BANK_HEADER_KEYWORDS = [
  'date', 'txndate', 'transactiondate', 'valuedate', 'valuedt', 'postingdate',
  'description', 'narration', 'particular', 'particulars', 'remark', 'remarks', 'memo',
  'debit', 'credit', 'withdrawal', 'deposit', 'paidout', 'paidin', 'amount',
  'utr', 'ref', 'reference', 'chq', 'cheque', 'balance', 'txnid', 'transactionid',
];

function detectHeaderRowIndex(matrix: unknown[][]): number {
  let bestIdx = 0;
  let bestScore = 0;
  const maxScan = Math.min(matrix.length, 25);

  for (let i = 0; i < maxScan; i += 1) {
    const row = matrix[i] || [];
    const nonEmptyCells = row.map((c) => String(c ?? '').trim()).filter(Boolean);
    if (nonEmptyCells.length < 2) continue;

    // A data row containing an ISO/DMY date or pure numeric amount is very unlikely to be a header row
    const dataLikeCount = nonEmptyCells.filter((cell) => {
      if (parseStrictDateValue(cell)) return true;
      if (/^[₹$€£+\-().,\d\s]+$/.test(cell) && /\d/.test(cell)) return true;
      return false;
    }).length;
    if (dataLikeCount >= 2) continue;

    let score = 0;
    let exactHits = 0;
    for (const cell of nonEmptyCells) {
      const norm = normalizeHeader(cell);
      if (!norm || /^\d+$/.test(norm) || cell.length > 35) continue;
      if (BANK_HEADER_KEYWORDS.some((kw) => norm === kw)) {
        score += 3;
        exactHits += 1;
      } else if (BANK_HEADER_KEYWORDS.some((kw) => norm.includes(kw))) {
        score += 1.5;
      }
    }
    if (exactHits >= 1 && score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestScore >= 3 ? bestIdx : 0;
}

/**
 * Accurately detects whether an uploaded file is a Digital Ledger Export (NOT a bank statement).
 * Uses strict combined header + row value evidence to avoid false positives on genuine bank CSVs.
 */
export function isDigitalLedgerExport(headers: string[], rows: Record<string, unknown>[]): boolean {
  if (!headers.length || !rows.length) return false;

  const normMap = new Map<string, string>();
  for (const h of headers) {
    normMap.set(normalizeHeader(h), h);
  }

  const entryIdHeader =
    normMap.get('entryid') ||
    normMap.get('entrycode') ||
    normMap.get('ledgerid') ||
    normMap.get('ledgerentryid') ||
    normMap.get('voucherid') ||
    '';
  const invoiceHeader =
    normMap.get('invoice') ||
    normMap.get('invoiceno') ||
    normMap.get('invoicenumber') ||
    normMap.get('invno') ||
    normMap.get('invnumber') ||
    '';
  const counterpartyHeader =
    normMap.get('vendorcustomer') ||
    normMap.get('counterparty') ||
    normMap.get('ledgeraccount') ||
    '';
  const balanceHeader =
    normMap.get('balance') ||
    normMap.get('runningbalance') ||
    '';
  const typeHeader =
    normMap.get('entrytype') ||
    normMap.get('ledgertype') ||
    normMap.get('vouchertype') ||
    normMap.get('type') ||
    '';
  const descHeader =
    normMap.get('description') ||
    normMap.get('narration') ||
    normMap.get('particulars') ||
    normMap.get('details') ||
    normMap.get('remarks') ||
    '';
  const idFallbackHeader = entryIdHeader || normMap.get('transactionid') || normMap.get('id') || '';

  let nonEmptyRows = 0;
  let ledgerCodeRows = 0;
  let ledgerTypeRows = 0;
  let invoiceBookingRows = 0;
  let bankDirectionRows = 0;

  for (const row of rows) {
    const vals = Object.values(row).map((v) => String(v ?? '').trim());
    if (vals.every((v) => !v)) continue;
    nonEmptyRows += 1;

    const idVal = idFallbackHeader ? String(row[idFallbackHeader] ?? '').trim() : '';
    const typeVal = typeHeader ? String(row[typeHeader] ?? '').trim().toLowerCase() : '';
    const descVal = descHeader ? String(row[descHeader] ?? '').trim() : '';

    if (/^LED-\d+/i.test(idVal)) {
      ledgerCodeRows += 1;
    }
    if (NON_BANK_LEDGER_TYPES.has(typeVal)) {
      ledgerTypeRows += 1;
    }
    if (isInvoiceBookingNarration(descVal)) {
      invoiceBookingRows += 1;
    }
    if (typeVal && BANK_DIRECTION_TOKEN_RE.test(typeVal) && !NON_BANK_LEDGER_TYPES.has(typeVal)) {
      bankDirectionRows += 1;
    }
  }

  if (nonEmptyRows === 0) return false;

  // Signature 1: Exact LedgerLens Digital Ledger Export headers + at least one ledger row value and no bank direction values
  const hasLedgerLensHeaders =
    Boolean(entryIdHeader) &&
    (Boolean(invoiceHeader) || Boolean(counterpartyHeader)) &&
    Boolean(balanceHeader) &&
    Boolean(typeHeader);

  if (
    hasLedgerLensHeaders &&
    bankDirectionRows === 0 &&
    (ledgerCodeRows > 0 || ledgerTypeRows > 0 || invoiceBookingRows > 0)
  ) {
    return true;
  }

  // Signature 2: Majority of rows are unmistakably ledger booking/adjustment entries (not bank movements)
  const ledgerEvidenceRows = Math.max(ledgerCodeRows, ledgerTypeRows, invoiceBookingRows);
  if (
    bankDirectionRows === 0 &&
    ledgerEvidenceRows >= Math.ceil(nonEmptyRows * 0.6) &&
    (Boolean(entryIdHeader) || ledgerCodeRows > 0 || invoiceBookingRows > 0)
  ) {
    return true;
  }

  return false;
}

function isSupportedSpreadsheetFile(file: File): { ok: boolean; source?: 'csv_upload' | 'excel_upload'; error?: string } {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.csv')) return { ok: true, source: 'csv_upload' };
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) return { ok: true, source: 'excel_upload' };
  return {
    ok: false,
    error: `Unsupported file format ("${file.name}"). Please upload a .csv, .xlsx, or .xls bank statement file.`,
  };
}

/**
 * Reads a CSV/Excel bank statement into headers, raw rows, and auto-detected column mappings
 * without rejecting minor formatting issues so the user can inspect/remap columns before importing.
 */
export async function readBankStatementSheet(file: File): Promise<ParsedStatementSheet> {
  const format = isSupportedSpreadsheetFile(file);
  if (!format.ok || !format.source) {
    throw new Error(format.error || 'Unsupported file format.');
  }
  if (file.size === 0) {
    throw new Error('The uploaded file is empty. Please select a bank statement containing transaction rows.');
  }

  let workbook: XLSX.WorkBook;
  try {
    if (format.source === 'csv_upload') {
      const rawText = (await file.text()).replace(/^\uFEFF/, '');
      if (!rawText.trim()) {
        throw new Error('The uploaded CSV file contains no data.');
      }
      // Read CSV with raw: true so DD/MM/YYYY strings are never auto-flipped to MM/DD/YYYY by SheetJS.
      workbook = XLSX.read(rawText, { type: 'string', raw: true });
    } else {
      const buffer = await file.arrayBuffer();
      workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('no data')) throw err;
    throw new Error('Could not read the uploaded file. Ensure it is a valid, uncorrupted .csv, .xlsx, or .xls bank statement.');
  }

  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('No worksheet found inside the uploaded statement file.');
  }

  const sheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  if (!matrix || matrix.length === 0) {
    throw new Error('The uploaded bank statement appears to be empty.');
  }

  const headerRowIndex = detectHeaderRowIndex(matrix);
  const rawHeaderRow = matrix[headerRowIndex] || [];
  const usedHeaderNames = new Map<string, number>();
  const headers: string[] = rawHeaderRow.map((cell, idx) => {
    const cleaned = String(cell ?? '').replace(/^\uFEFF/, '').trim();
    const base = cleaned || `Column ${idx + 1}`;
    const count = usedHeaderNames.get(base) || 0;
    usedHeaderNames.set(base, count + 1);
    return count === 0 ? base : `${base} (${count + 1})`;
  });

  const rows: Record<string, unknown>[] = [];
  for (let i = headerRowIndex + 1; i < matrix.length; i += 1) {
    const rowArr = matrix[i] || [];
    const hasAnyValue = rowArr.some((v) => String(v ?? '').trim() !== '');
    if (!hasAnyValue) continue;
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < headers.length; c += 1) {
      obj[headers[c]] = rowArr[c] ?? '';
    }
    rows.push(obj);
  }

  if (headers.length < 2 || rows.length === 0) {
    throw new Error('Could not find transaction rows in this file. Ensure your bank statement has column headers (Date, Description/Narration, Debit, Credit) followed by transaction rows.');
  }

  if (isDigitalLedgerExport(headers, rows)) {
    throw new Error(
      'This file is a Digital Ledger export, not a bank statement. Invoice booking entries belong exclusively in the Digital Ledger — please upload an actual bank statement CSV/Excel file.'
    );
  }

  const mapping = autoDetectColumnMapping(headers);
  const missingRequiredFields = getMissingRequiredMappingFields(mapping);

  return {
    fileName: file.name,
    source: format.source,
    headers,
    rows,
    headerRowIndex,
    mapping,
    autoMappedComplete: missingRequiredFields.length === 0,
    missingRequiredFields,
  };
}

function findDuplicateReason(
  candidate: BankTransaction,
  pool: BankTransaction[],
  explicitId: boolean
): string {
  const candAmt = candidate.debitAmount > 0 ? candidate.debitAmount : candidate.creditAmount;
  const candIsDebit = candidate.debitAmount > 0;
  const candRef = normalizeToken(candidate.referenceNumber);
  const candDesc = normalizeToken(candidate.description);
  const candIdNorm = normalizeToken(candidate.transactionId);

  for (const prev of pool) {
    const prevIsDebit = prev.debitAmount > 0;
    const prevAmt = prevIsDebit ? prev.debitAmount : prev.creditAmount;
    const prevRef = normalizeToken(prev.referenceNumber);
    const prevDesc = normalizeToken(prev.description);
    const prevIdNorm = normalizeToken(prev.transactionId);

    if (explicitId && candIdNorm && prevIdNorm && candIdNorm === prevIdNorm) {
      return prev.transactionId;
    }

    if (candIsDebit !== prevIsDebit) continue;
    if (Math.abs(candAmt - prevAmt) > 0.01) continue;

    const gap = daysBetween(prev.transactionDate, candidate.transactionDate);
    if (gap <= 7 && candRef && prevRef && candRef === prevRef) {
      return prev.transactionId;
    }
    if (gap <= 2 && candDesc && prevDesc && candDesc === prevDesc) {
      return prev.transactionId;
    }
  }
  return '';
}

/**
 * Evaluates raw spreadsheet rows against a column mapping and returns a complete preview
 * with exact validation, invoice-booking skip, and duplicate statuses.
 */
export function buildStatementPreview(
  rawRows: Record<string, unknown>[],
  ownerId: string,
  source: 'csv_upload' | 'excel_upload',
  mapping: ColumnMapping,
  existingTransactions: BankTransaction[] = [],
  headerRowOffset = 1
): StatementParseResult {
  const previewRows: StatementPreviewRow[] = [];
  const warnings: string[] = [];
  const readyOrDupTxns: BankTransaction[] = [];
  const seenPool: BankTransaction[] = [...existingTransactions];

  let readyCount = 0;
  let duplicateCount = 0;
  let skippedBookingRows = 0;
  let invalidCount = 0;

  rawRows.forEach((row, idx) => {
    const rowNumber = headerRowOffset + idx + 1;
    const rawDate = mapping.date ? String(row[mapping.date] ?? '').trim() : '';
    const rawDesc = mapping.description ? String(row[mapping.description] ?? '').trim() : '';
    const rawRef = mapping.reference ? String(row[mapping.reference] ?? '').trim() : '';
    const rawId = mapping.transactionId ? String(row[mapping.transactionId] ?? '').trim() : '';
    const rawDebitCell = mapping.debit ? row[mapping.debit] : '';
    const rawCreditCell = mapping.credit ? row[mapping.credit] : '';
    const rawAmountCell = mapping.amount ? row[mapping.amount] : '';
    const rawType = mapping.directionType ? String(row[mapping.directionType] ?? '').trim().toLowerCase() : '';
    const rawAccount = mapping.account ? String(row[mapping.account] ?? '').trim() : '';

    const rawDebitStr = String(rawDebitCell ?? '').trim();
    const rawCreditStr = String(rawCreditCell ?? '').trim();

    // Skip invoice booking / ledger-only entries
    if (
      isInvoiceBookingNarration(rawDesc) ||
      NON_BANK_LEDGER_TYPES.has(rawType) ||
      /^LED-\d+/i.test(rawId)
    ) {
      skippedBookingRows += 1;
      const reason = 'Invoice booking / ledger entry (belongs exclusively in Digital Ledger)';
      warnings.push(`Row ${rowNumber}: Skipped "${rawDesc || rawId}" — ${reason}.`);
      previewRows.push({
        rowNumber,
        status: 'skipped_booking',
        reason,
        rawDate,
        rawDescription: rawDesc || rawId,
        rawReference: rawRef,
        rawDebit: rawDebitStr,
        rawCredit: rawCreditStr,
      });
      return;
    }

    // Validate date
    const parsedDate = mapping.date ? parseStrictDateValue(row[mapping.date]) : null;
    if (!parsedDate) {
      invalidCount += 1;
      const reason = mapping.date ? `Invalid or missing date ("${rawDate || 'empty'}")` : 'Date column not mapped';
      warnings.push(`Row ${rowNumber}: ${reason}.`);
      previewRows.push({
        rowNumber,
        status: 'invalid',
        reason,
        rawDate,
        rawDescription: rawDesc,
        rawReference: rawRef,
        rawDebit: rawDebitStr,
        rawCredit: rawCreditStr,
      });
      return;
    }

    // Parse debit & credit amounts
    let debitAmount = 0;
    let creditAmount = 0;
    let amountValid = true;

    if (mapping.debit || mapping.credit) {
      const drParsed = parseAmountValue(rawDebitCell);
      const crParsed = parseAmountValue(rawCreditCell);
      if (!drParsed.valid || !crParsed.valid) {
        amountValid = false;
      } else {
        debitAmount = drParsed.value;
        creditAmount = crParsed.value;
      }
    } else if (mapping.amount) {
      const amtParsed = parseAmountValue(rawAmountCell);
      if (!amtParsed.valid) {
        amountValid = false;
      } else if (amtParsed.value > 0) {
        const isDebitType = /\b(dr|debit|withdrawal|paid\s*out|outflow)\b/i.test(rawType);
        const isCreditType = /\b(cr|credit|deposit|paid\s*in|inflow)\b/i.test(rawType);
        if (amtParsed.isDr || amtParsed.isNegative || (isDebitType && !isCreditType)) {
          debitAmount = amtParsed.value;
        } else if (amtParsed.isCr || (isCreditType && !isDebitType)) {
          creditAmount = amtParsed.value;
        } else {
          // Ambiguous single amount without Dr/Cr indicator
          debitAmount = amtParsed.value;
        }
      }
    }

    if (!amountValid) {
      invalidCount += 1;
      const reason = 'Non-numeric debit or credit amount';
      warnings.push(`Row ${rowNumber}: ${reason}.`);
      previewRows.push({
        rowNumber,
        status: 'invalid',
        reason,
        rawDate: parsedDate,
        rawDescription: rawDesc,
        rawReference: rawRef,
        rawDebit: rawDebitStr,
        rawCredit: rawCreditStr,
      });
      return;
    }

    const dirCheck = validateBankTxnDirection(debitAmount, creditAmount);
    if (!dirCheck.valid || !dirCheck.type) {
      invalidCount += 1;
      const reason = dirCheck.error || 'Enter a valid debit or credit amount greater than zero.';
      warnings.push(`Row ${rowNumber}: ${reason}`);
      previewRows.push({
        rowNumber,
        status: 'invalid',
        reason,
        rawDate: parsedDate,
        rawDescription: rawDesc,
        rawReference: rawRef,
        rawDebit: rawDebitStr,
        rawCredit: rawCreditStr,
      });
      return;
    }

    const hasExplicitId = Boolean(rawId);
    const txn: BankTransaction = {
      id: makeSafeId('txn'),
      ownerId,
      transactionId: (rawId || `TXN-${parsedDate.replace(/-/g, '')}-${idx + 1}`).slice(0, 80),
      transactionDate: parsedDate,
      description: (rawDesc || rawRef || 'Bank Transaction').slice(0, 400),
      debitAmount: Number(debitAmount.toFixed(2)),
      creditAmount: Number(creditAmount.toFixed(2)),
      transactionType: dirCheck.type,
      referenceNumber: rawRef.slice(0, 80),
      accountDetails: (rawAccount || 'Imported Account').slice(0, 120),
      isDuplicate: false,
      duplicateOfId: '',
      source,
      matchStatus: 'Unmatched',
    };

    const dupOf = findDuplicateReason(txn, seenPool, hasExplicitId);
    if (dupOf) {
      txn.isDuplicate = true;
      txn.duplicateOfId = dupOf;
      duplicateCount += 1;
      previewRows.push({
        rowNumber,
        status: 'duplicate',
        reason: `Duplicate of ${dupOf}`,
        transaction: txn,
        rawDate: parsedDate,
        rawDescription: txn.description,
        rawReference: txn.referenceNumber,
        rawDebit: txn.debitAmount > 0 ? String(txn.debitAmount) : '',
        rawCredit: txn.creditAmount > 0 ? String(txn.creditAmount) : '',
      });
    } else {
      readyCount += 1;
      previewRows.push({
        rowNumber,
        status: 'ready',
        reason: 'Valid bank transaction',
        transaction: txn,
        rawDate: parsedDate,
        rawDescription: txn.description,
        rawReference: txn.referenceNumber,
        rawDebit: txn.debitAmount > 0 ? String(txn.debitAmount) : '',
        rawCredit: txn.creditAmount > 0 ? String(txn.creditAmount) : '',
      });
    }

    seenPool.push(txn);
    readyOrDupTxns.push(txn);
  });

  return {
    transactions: readyOrDupTxns,
    previewRows,
    warnings,
    rowsParsed: readyOrDupTxns.length,
    readyCount,
    duplicateCount,
    skippedBookingRows,
    invalidCount,
  };
}

/**
 * Direct row parser (used in unit tests and programmatic imports).
 */
export function parseBankStatementRows(
  rawRows: Record<string, unknown>[],
  ownerId: string,
  source: 'csv_upload' | 'excel_upload' = 'csv_upload',
  existingTransactions: BankTransaction[] = [],
  customMapping?: ColumnMapping
): StatementParseResult {
  if (!rawRows || rawRows.length === 0) {
    throw new Error('The uploaded bank statement appears to be empty.');
  }

  const headers = Object.keys(rawRows[0] || {});
  if (isDigitalLedgerExport(headers, rawRows)) {
    throw new Error(
      'This file is a Digital Ledger export, not a bank statement. Invoice booking entries belong exclusively in the Digital Ledger — please upload an actual bank statement CSV/Excel file.'
    );
  }

  const mapping = customMapping || autoDetectColumnMapping(headers);
  const result = buildStatementPreview(rawRows, ownerId, source, mapping, existingTransactions, 1);

  if (result.transactions.length === 0) {
    if (result.skippedBookingRows > 0 && result.invalidCount === 0) {
      throw new Error(
        `No valid bank transactions found. ${result.skippedBookingRows} invoice booking/ledger row(s) were rejected because invoice bookings belong exclusively in the Digital Ledger.`
      );
    }
    throw new Error(
      'Could not extract any valid transactions. Verify your columns include a valid Date, Description/Narration, and Debit or Credit amount.'
    );
  }

  return result;
}

export async function parseBankStatementFile(
  file: File,
  ownerId: string,
  existingTransactions: BankTransaction[] = []
): Promise<StatementParseResult> {
  const sheet = await readBankStatementSheet(file);
  const result = buildStatementPreview(
    sheet.rows,
    ownerId,
    sheet.source,
    sheet.mapping,
    existingTransactions,
    sheet.headerRowIndex + 1
  );
  if (result.transactions.length === 0) {
    if (result.skippedBookingRows > 0 && result.invalidCount === 0) {
      throw new Error(
        `No valid bank transactions found. ${result.skippedBookingRows} invoice booking/ledger row(s) were rejected because invoice bookings belong exclusively in the Digital Ledger.`
      );
    }
    throw new Error(
      'Could not extract any valid transactions. Please map your Date, Description/Narration, and Debit/Credit columns.'
    );
  }
  return result;
}

export function downloadSampleCsvTemplate(): void {
  const header = 'Transaction Date,Narration,Debit,Credit,UTR Number,Transaction ID,Account Details';
  const rows = [
    '2026-12-12,"NEFT/INFOSYS CLOUD SOLUTIONS/INV-2026-101",118000,0,INV-2026-101,HDFC-2026-9001,HDFC Current ****4821',
    '2026-12-14,"RTGS/MAHINDRA LOGISTICS/COMBINED PAY",153400,0,NEFT-ML-8821,HDFC-2026-9002,HDFC Current ****4821',
    '2026-12-18,"IMPS/BLUE DART EXPRESS/PARTIAL INV-2026-106",42000,0,INV-2026-106,HDFC-2026-9003,HDFC Current ****4821',
    '2026-12-19,"NEFT/NORTHSTAR CLIENT RECEIPT",0,85000,UTR99887766,HDFC-2026-9004,HDFC Current ****4821',
  ];
  const csv = [header, ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'ledgerlens_bank_statement_template.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
