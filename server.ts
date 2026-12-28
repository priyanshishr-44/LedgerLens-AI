import express, { type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.trim().length === 0) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const extractInvoiceSchema = z.object({
  fileName: z.string().min(1).max(200),
  mimeType: z.enum(['application/pdf', 'image/jpeg', 'image/jpg', 'image/png']),
  base64Data: z.string().min(20).max(18_000_000),
});

const validateApprovalSchema = z.object({
  role: z.enum(['Finance Executive', 'Finance Manager', 'Administrator']),
  action: z.enum(['approve_invoice', 'reject_invoice', 'approve_three_way', 'reject_three_way', 'void_note']),
  entityLabel: z.string().min(1).max(160),
  reason: z.string().max(400).optional(),
});

const recordListSchema = (maxItems: number) =>
  z.array(z.record(z.string(), z.unknown())).max(maxItems);

const assistantMessageSchema = z.object({
  question: z.string().trim().min(1).max(1500),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(8000),
      })
    )
    .max(20)
    .optional(),
  financialContext: z.object({
    currency: z
      .string()
      .max(10)
      .nullable()
      .optional()
      .transform((val) => (val && val.trim() ? val.trim().slice(0, 10) : 'INR')),
    companyName: z.string().max(160).nullable().optional(),
    asOfDate: z.string().max(30).nullable().optional(),
    summary: z.record(z.string(), z.union([z.number(), z.string(), z.boolean(), z.null()])).optional().default({}),
    invoices: recordListSchema(150).optional().default([]),
    transactions: recordListSchema(200).optional().default([]),
    paymentRecords: recordListSchema(200).optional().default([]),
    ledgerEntries: recordListSchema(200).optional().default([]),
    reconciliations: recordListSchema(200).optional().default([]),
    reconciliationRuns: recordListSchema(20).optional().default([]),
    vendors: recordListSchema(100).optional().default([]),
    purchaseOrders: recordListSchema(100).optional().default([]),
    grns: recordListSchema(100).optional().default([]),
    creditDebitNotes: recordListSchema(100).optional().default([]),
    anomalies: recordListSchema(100).optional().default([]),
  }),
});

const fieldStatusEnum = {
  type: 'string',
  enum: ['extracted', 'uncertain', 'missing'],
};

const INVOICE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    invoiceNumber: { type: 'string', description: 'Unique invoice number or empty string if absent.' },
    invoiceDate: { type: 'string', description: 'Invoice issue date in YYYY-MM-DD format, or empty string if missing.' },
    dueDate: { type: 'string', description: 'Payment due date in YYYY-MM-DD format, or empty string if missing.' },
    vendorName: { type: 'string', description: 'Legal or trading name of vendor/seller, or empty string if missing.' },
    customerName: { type: 'string', description: 'Name of buyer/customer, or empty string if missing.' },
    gstin: { type: 'string', description: 'Indian GSTIN (15 chars) of vendor if clearly visible, otherwise empty string.' },
    subtotal: { type: 'number', description: 'Taxable subtotal before GST/tax. Return 0 if explicitly printed as 0 or if missing.' },
    hasExplicitSubtotal: { type: 'boolean', description: 'True ONLY if a subtotal amount is visibly printed on the invoice (even if 0.00).' },
    taxAmount: { type: 'number', description: 'Total tax/GST amount (CGST+SGST or IGST). Return 0 if explicitly printed as 0.00 or if missing.' },
    hasExplicitTaxAmount: { type: 'boolean', description: 'True ONLY if a tax/GST/VAT amount line is visibly printed on the invoice (INCLUDING when explicitly printed as 0 or 0.00).' },
    gstRate: { type: 'number', description: 'Combined GST rate percentage (e.g., 0, 5, 12, 18, 28) if visibly printed, otherwise 0.' },
    hasExplicitGstRate: { type: 'boolean', description: 'True ONLY if a tax/GST percentage rate (e.g., 0%, 5%, 18%) is explicitly printed on the document. False if no percentage rate is printed.' },
    totalAmount: { type: 'number', description: 'Grand total invoice amount payable, or 0 if missing.' },
    hasExplicitTotalAmount: { type: 'boolean', description: 'True ONLY if a grand total / total due amount is visibly printed on the invoice (even if 0.00).' },
    paymentTerms: { type: 'string', description: 'Payment terms such as Net 30, Due on Receipt, or empty string if absent.' },
    currency: { type: 'string', description: 'Currency code: INR, USD, EUR, or GBP.' },
    category: { type: 'string', description: 'Expense category inferred from line items (e.g. Office Supplies, Cloud Hosting, IT Services).' },
    notes: { type: 'string', description: 'Brief extraction observations, especially highlighting explicit zero tax, missing rate %, blurry text, or math mismatches.' },
    fieldStatus: {
      type: 'object',
      description: 'Per-field extraction status: extracted (clearly printed, including explicit 0 or 0.00), uncertain (partially readable/ambiguous/derived), or missing (not printed anywhere on the document).',
      properties: {
        invoiceNumber: fieldStatusEnum,
        invoiceDate: fieldStatusEnum,
        dueDate: fieldStatusEnum,
        vendorName: fieldStatusEnum,
        customerName: fieldStatusEnum,
        gstin: fieldStatusEnum,
        subtotal: fieldStatusEnum,
        taxAmount: fieldStatusEnum,
        gstRate: fieldStatusEnum,
        totalAmount: fieldStatusEnum,
        paymentTerms: fieldStatusEnum,
      },
      required: [
        'invoiceNumber',
        'invoiceDate',
        'dueDate',
        'vendorName',
        'customerName',
        'gstin',
        'subtotal',
        'taxAmount',
        'gstRate',
        'totalAmount',
        'paymentTerms',
      ],
    },
  },
  required: [
    'invoiceNumber',
    'invoiceDate',
    'dueDate',
    'vendorName',
    'subtotal',
    'hasExplicitSubtotal',
    'taxAmount',
    'hasExplicitTaxAmount',
    'gstRate',
    'hasExplicitGstRate',
    'totalAmount',
    'hasExplicitTotalAmount',
    'currency',
    'fieldStatus',
  ],
};

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      app: 'LedgerLens',
      aiConfigured: getGeminiClient() !== null,
    });
  });

  // POST /api/extract-invoice — Structured OCR with explicit zero / uncertain / missing handling & math validation
  app.post('/api/extract-invoice', async (req: Request, res: Response) => {
    const parsed = extractInvoiceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid invoice upload payload. Please upload a PDF, JPG, JPEG, or PNG file under 12MB.',
        details: parsed.error.flatten(),
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'AI invoice extraction requires GEMINI_API_KEY in server configuration (Settings > Secrets). You can still review and enter fields manually.',
        code: 'AI_KEY_MISSING',
      });
      return;
    }

    const { fileName, mimeType, base64Data } = parsed.data;
    const normalizedMime = mimeType === 'image/jpg' ? 'image/jpeg' : mimeType;
    const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;

    try {
      const contentBlock =
        normalizedMime === 'application/pdf'
          ? { type: 'document' as const, mime_type: 'application/pdf', data: cleanBase64 }
          : { type: 'image' as const, mime_type: normalizedMime, data: cleanBase64 };

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction: `You are LedgerLens OCR, a strict financial document extraction engine.
Read ONLY what is visibly present on the uploaded invoice. NEVER invent, guess, or fabricate missing invoice numbers, GSTINs, dates, tax rates, or amounts.
CRITICAL RULES FOR ZERO VALUES VS MISSING VALUES:
1. If a tax/GST amount line IS visibly printed as "0", "0.00", "₹0", "NIL", etc., return taxAmount: 0, hasExplicitTaxAmount: true, and fieldStatus.taxAmount: "extracted".
2. If NO tax/GST amount line appears anywhere on the invoice, return taxAmount: 0, hasExplicitTaxAmount: false, and fieldStatus.taxAmount: "missing".
3. If a GST/tax percentage rate (e.g. "0%", "5%", "12%", "18%", "28%") IS visibly printed, return that exact number, hasExplicitGstRate: true, and fieldStatus.gstRate: "extracted".
4. If NO GST/tax percentage rate is visibly printed, return gstRate: 0, hasExplicitGstRate: false, and fieldStatus.gstRate: "missing" (DO NOT invent 18% or any other rate).
5. Apply the same explicit-presence rule to subtotal (hasExplicitSubtotal) and totalAmount (hasExplicitTotalAmount).
6. If any visible value is blurry, partially cut off, or ambiguous, mark its fieldStatus as "uncertain".
7. When CGST and SGST are shown separately, sum them into taxAmount and combined gstRate. Dates must use YYYY-MM-DD.`,
        input: [
          contentBlock,
          {
            type: 'text',
            text: `Extract structured financial fields, explicit numeric presence flags, and exact per-field status (extracted/uncertain/missing) from "${fileName}". Carefully check whether GST / Tax is explicitly printed as 0.00 versus completely absent, and verify whether a GST percentage rate is explicitly printed.`,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: INVOICE_JSON_SCHEMA,
        },
        generation_config: {
          thinking_level: 'low',
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Gemini returned an empty extraction result. Please verify document clarity.' });
        return;
      }

      const extracted = JSON.parse(rawText);
      const rawStatus = (extracted.fieldStatus || {}) as Record<string, string>;
      const safeTextStatus = (k: string, hasValue: boolean): 'extracted' | 'uncertain' | 'missing' => {
        if (!hasValue) return 'missing';
        const s = rawStatus[k];
        if (s === 'extracted' || s === 'uncertain' || s === 'missing') return s;
        return 'extracted';
      };

      const invoiceNumber = String(extracted.invoiceNumber || '').trim();
      const invoiceDate = String(extracted.invoiceDate || '').trim();
      const dueDate = String(extracted.dueDate || '').trim();
      const vendorName = String(extracted.vendorName || '').trim();
      const customerName = String(extracted.customerName || '').trim();
      const gstin = String(extracted.gstin || '').trim().toUpperCase();
      const paymentTerms = String(extracted.paymentTerms || '').trim();

      const hasExplicitSubtotal = Boolean(extracted.hasExplicitSubtotal);
      const hasExplicitTaxAmount = Boolean(extracted.hasExplicitTaxAmount);
      const hasExplicitGstRate = Boolean(extracted.hasExplicitGstRate);
      const hasExplicitTotalAmount = Boolean(extracted.hasExplicitTotalAmount);

      const rawSubtotal = Number.isFinite(Number(extracted.subtotal)) ? Math.max(0, round2(Number(extracted.subtotal))) : 0;
      const rawTaxAmount = Number.isFinite(Number(extracted.taxAmount)) ? Math.max(0, round2(Number(extracted.taxAmount))) : 0;
      const rawGstRate = Number.isFinite(Number(extracted.gstRate)) ? Math.min(100, Math.max(0, round2(Number(extracted.gstRate)))) : 0;
      const rawTotalAmount = Number.isFinite(Number(extracted.totalAmount)) ? Math.max(0, round2(Number(extracted.totalAmount))) : 0;

      // Preserve explicit zeros as real numbers; return null when genuinely missing
      const subtotal: number | null = hasExplicitSubtotal || rawSubtotal > 0 ? rawSubtotal : null;
      const totalAmount: number | null = hasExplicitTotalAmount || rawTotalAmount > 0 ? rawTotalAmount : null;
      const taxAmount: number | null = hasExplicitTaxAmount || rawTaxAmount > 0 ? rawTaxAmount : null;

      let gstRate: number | null = null;
      let gstRateStatus: 'extracted' | 'uncertain' | 'missing' = 'missing';
      let gstRateInferredZero = false;

      if (hasExplicitGstRate) {
        gstRate = rawGstRate;
        gstRateStatus = rawStatus.gstRate === 'uncertain' ? 'uncertain' : 'extracted';
      } else if (
        taxAmount === 0 &&
        hasExplicitTaxAmount &&
        subtotal !== null &&
        subtotal > 0 &&
        totalAmount !== null &&
        Math.abs(round2(subtotal + taxAmount - totalAmount)) <= 0.01
      ) {
        // Tax amount is explicitly ₹0.00 and subtotal == total, but no % rate was printed
        gstRate = 0;
        gstRateStatus = 'uncertain';
        gstRateInferredZero = true;
      } else {
        gstRate = null;
        gstRateStatus = 'missing';
      }

      const subtotalStatus: 'extracted' | 'uncertain' | 'missing' =
        subtotal === null ? 'missing' : rawStatus.subtotal === 'uncertain' ? 'uncertain' : 'extracted';
      const taxAmountStatus: 'extracted' | 'uncertain' | 'missing' =
        taxAmount === null ? 'missing' : rawStatus.taxAmount === 'uncertain' ? 'uncertain' : 'extracted';
      const totalAmountStatus: 'extracted' | 'uncertain' | 'missing' =
        totalAmount === null ? 'missing' : rawStatus.totalAmount === 'uncertain' ? 'uncertain' : 'extracted';

      const explicitZeroFields = {
        subtotal: subtotal === 0 && hasExplicitSubtotal,
        taxAmount: taxAmount === 0 && hasExplicitTaxAmount,
        gstRate: gstRate === 0 && hasExplicitGstRate,
        totalAmount: totalAmount === 0 && hasExplicitTotalAmount,
      };

      // Server-side mathematical validation: subtotal + taxAmount === totalAmount
      const hasMathInputs = subtotal !== null && totalAmount !== null;
      const effectiveTaxForCheck = taxAmount ?? 0;
      const expectedTotal = hasMathInputs ? round2(subtotal + effectiveTaxForCheck) : null;
      const difference = hasMathInputs && expectedTotal !== null ? round2(totalAmount - expectedTotal) : null;
      const mathValid = difference !== null ? Math.abs(difference) <= 0.01 : null;

      let taxRateWarning = '';
      if (subtotal !== null && subtotal > 0 && gstRate !== null && taxAmount !== null) {
        const expectedTax = round2((subtotal * gstRate) / 100);
        if (Math.abs(expectedTax - taxAmount) > Math.max(1, subtotal * 0.005)) {
          taxRateWarning = `GST Rate (${gstRate}%) on subtotal (${subtotal.toFixed(2)}) expects tax ${expectedTax.toFixed(2)}, but extracted tax is ${taxAmount.toFixed(2)}.`;
        }
      }

      const noteParts = [String(extracted.notes || '').trim()].filter(Boolean);
      if (explicitZeroFields.taxAmount && !noteParts.some((n) => n.toLowerCase().includes('zero'))) {
        noteParts.push('Tax / GST is explicitly stated as 0.00 on the document.');
      }
      if (gstRateInferredZero) {
        noteParts.push('GST Rate % is not printed on the document; 0% is inferred from explicit 0.00 tax and matching subtotal/total.');
      }
      if (mathValid === false && expectedTotal !== null && difference !== null) {
        noteParts.push(`Validation warning: Subtotal + Tax (${expectedTotal.toFixed(2)}) differs from Total (${totalAmount?.toFixed(2)}) by ${difference.toFixed(2)}.`);
      }

      res.json({
        success: true,
        fileName,
        data: {
          invoiceNumber,
          invoiceDate,
          dueDate,
          vendorName,
          customerName,
          gstin,
          subtotal,
          taxAmount,
          gstRate,
          totalAmount,
          paymentTerms,
          currency: ['INR', 'USD', 'EUR', 'GBP'].includes(String(extracted.currency || '').toUpperCase())
            ? String(extracted.currency).toUpperCase()
            : 'INR',
          category: String(extracted.category || 'General').trim(),
          notes: noteParts.join(' '),
          explicitZeroFields,
          inferredFields: {
            gstRate: gstRateInferredZero,
          },
          validation: {
            mathValid,
            expectedTotal,
            difference,
            taxRateWarning,
          },
          fieldStatus: {
            invoiceNumber: safeTextStatus('invoiceNumber', invoiceNumber.length > 0),
            invoiceDate: safeTextStatus('invoiceDate', invoiceDate.length > 0),
            dueDate: safeTextStatus('dueDate', dueDate.length > 0),
            vendorName: safeTextStatus('vendorName', vendorName.length > 0),
            customerName: safeTextStatus('customerName', customerName.length > 0),
            gstin: safeTextStatus('gstin', gstin.length > 0),
            subtotal: subtotalStatus,
            taxAmount: taxAmountStatus,
            gstRate: gstRateStatus,
            totalAmount: totalAmountStatus,
            paymentTerms: safeTextStatus('paymentTerms', paymentTerms.length > 0),
          },
        },
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unexpected extraction error';
      console.error('LedgerLens extraction failed:', message);
      if (message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')) {
        res.status(403).json({
          error: 'Gemini API key is invalid or unauthorized. Please check Settings > Secrets.',
          code: 'API_KEY_INVALID',
        });
        return;
      }
      if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
        res.status(429).json({
          error: 'Gemini API quota reached. Please try again shortly or check billing in Settings > Secrets.',
          code: 'QUOTA_EXCEEDED',
        });
        return;
      }
      res.status(502).json({
        error: `Failed to process document: ${message}`,
      });
    }
  });

  // POST /api/validate-approval — Server-side RBAC enforcement for AP approval & override actions
  app.post('/api/validate-approval', (req: Request, res: Response) => {
    const parsed = validateApprovalSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ allowed: false, error: 'Invalid approval validation payload.', details: parsed.error.flatten() });
      return;
    }

    const { role, action, entityLabel, reason } = parsed.data;
    const isRejection = action === 'reject_invoice' || action === 'reject_three_way';

    if (role === 'Finance Executive') {
      res.status(403).json({
        allowed: false,
        role,
        action,
        error: `Role "Finance Executive" is not authorized to perform "${action.replace(/_/g, ' ')}" on ${entityLabel}. Escalate to a Finance Manager or Administrator.`,
      });
      return;
    }

    if (isRejection && (!reason || reason.trim().length < 4)) {
      res.status(400).json({
        allowed: false,
        role,
        action,
        error: 'A clear rejection reason (at least 4 characters) is required for audit compliance.',
      });
      return;
    }

    res.json({
      allowed: true,
      role,
      action,
      entityLabel,
      checkedAt: new Date().toISOString(),
    });
  });

  // POST /api/assistant — Grounded AI Financial Assistant reading live LedgerLens records
  app.post('/api/assistant', async (req: Request, res: Response) => {
    const parsed = assistantMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      const issueSummary = parsed.error.issues
        .slice(0, 4)
        .map((iss) => `${iss.path.join('.') || 'body'}: ${iss.message}`)
        .join('; ');
      console.error('LedgerLens assistant invalid payload:', issueSummary);
      res.status(400).json({
        error: `Invalid assistant request payload (${issueSummary}).`,
        details: parsed.error.flatten(),
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'The LedgerLens AI Assistant requires GEMINI_API_KEY in server configuration (Settings > Secrets).',
        code: 'AI_KEY_MISSING',
      });
      return;
    }

    const { question, history = [], financialContext } = parsed.data;
    const contextJson = JSON.stringify(financialContext);

    try {
      const systemInstruction = `You are LedgerLens AI, a precision Accounts Payable analyst and reconciliation assistant.
You handle two types of questions seamlessly:
1. Live workspace questions: Retrieve and analyze ONLY the live application records provided in the JSON context (invoices, payment records, bank transactions, digital ledger entries, reconciliations, run history, vendors, purchase orders, GRNs, credit/debit notes, and flagged anomalies).
2. General accounting, finance, AP, GST, and reconciliation questions (e.g., "What is a three-way match?"): Explain clearly using standard accounting principles, and optionally connect the explanation to actual workspace records only when relevant records exist.

Rules:
- NEVER invent invoices, vendors, POs, GRNs, payment records, transaction IDs, ledger balances, or unsupported totals.
- NEVER label any record or transaction as "fraud". Frame anomalies strictly as items flagged for human review.
- Do not claim external GSTIN or bank verification has occurred unless explicitly provided.
- Format money cleanly using ${financialContext.currency === 'INR' ? '₹ with Indian grouping (e.g., ₹1,45,000)' : financialContext.currency}.
- Always cite exact Invoice Numbers, Payment Numbers, PO Numbers, GRN Numbers, Note Numbers, Ledger Entry Codes, Transaction IDs, Vendors, Dates, and Amounts from the provided records.
- Use conversation history to answer follow-up questions accurately.
- If the dataset lacks information required to answer a workspace question, explicitly explain what is missing instead of guessing.
- Keep responses concise, structured, and immediately actionable for an accountant or CFO.`;

      const transcript = history
        .filter((m) => m.content.trim().length > 0)
        .slice(-10)
        .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.trim().slice(0, 4000)}`)
        .join('\n\n');

      const prompt = `LIVE LEDGERLENS RECORDS (JSON):\n${contextJson}\n\n${
        transcript ? `CONVERSATION HISTORY:\n${transcript}\n\n` : ''
      }USER QUESTION:\n${question}`;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction: systemInstruction,
        input: prompt,
        generation_config: {
          thinking_level: 'low',
        },
      });

      const answer = interaction.output_text?.trim();
      if (!answer) {
        res.status(502).json({ error: 'The assistant returned an empty response. Please try again.' });
        return;
      }

      res.json({ success: true, answer });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Assistant query failed';
      console.error('LedgerLens assistant error:', message);
      if (message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')) {
        res.status(403).json({ error: 'Gemini API key is invalid or unauthorized. Please check Settings > Secrets.' });
        return;
      }
      if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
        res.status(429).json({ error: 'Gemini API quota reached. Please try again shortly.' });
        return;
      }
      res.status(502).json({ error: `Assistant request failed: ${message}` });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LedgerLens server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
