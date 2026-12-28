import type {
  GoodsReceivedNote,
  Invoice,
  PurchaseOrder,
  ThreeWayDecision,
  ThreeWayStatus,
} from '../types/finance';

export interface ThreeWayMatchResult {
  key: string; // deterministic decision id
  po: PurchaseOrder;
  grns: GoodsReceivedNote[];
  invoice: Invoice | null;
  poSubtotal: number;
  poTotal: number;
  grnTotal: number;
  invoiceSubtotal: number;
  invoiceTotal: number;
  orderedQty: number;
  receivedQty: number;
  qtyVariance: number;
  priceVarianceDetected: boolean;
  amountVariance: number;
  status: ThreeWayStatus;
  autoStatus: ThreeWayStatus;
  discrepancies: string[];
  decision: ThreeWayDecision | null;
}

export function buildThreeWayKey(poNumber: string, invoiceNumber: string): string {
  const cleanPo = poNumber.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const cleanInv = (invoiceNumber || 'none').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  return `twd_${cleanPo}_${cleanInv}`.slice(0, 120);
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function computeThreeWayMatches(
  purchaseOrders: PurchaseOrder[],
  grns: GoodsReceivedNote[],
  invoices: Invoice[],
  decisions: ThreeWayDecision[]
): ThreeWayMatchResult[] {
  const results: ThreeWayMatchResult[] = [];
  const decisionById = new Map(decisions.map((d) => [d.id, d]));

  for (const po of purchaseOrders) {
    const linkedGrns = grns.filter(
      (g) => g.poId === po.id || g.poNumber.trim().toLowerCase() === po.poNumber.trim().toLowerCase()
    );
    const linkedInvoices = invoices.filter(
      (i) => (i.poNumber || '').trim().toLowerCase() === po.poNumber.trim().toLowerCase()
    );

    const invoice = linkedInvoices[0] || null;
    const key = buildThreeWayKey(po.poNumber, invoice?.invoiceNumber || 'unbilled');
    const decision = decisionById.get(key) || null;

    const orderedQty = po.lineItems.reduce((s, l) => s + l.quantity, 0);
    const receivedQty = linkedGrns.reduce(
      (s, g) => s + g.lineItems.reduce((ls, item) => ls + item.receivedQty, 0),
      0
    );
    const grnTotal = round2(linkedGrns.reduce((s, g) => s + g.totalReceivedAmount, 0));
    const poSubtotal = round2(po.subtotal);
    const poTotal = round2(po.totalAmount);
    const invoiceSubtotal = invoice ? round2(invoice.subtotal) : 0;
    const invoiceTotal = invoice ? round2(invoice.totalAmount) : 0;

    const discrepancies: string[] = [];
    let qtyVariance = 0;
    let priceVarianceDetected = false;
    let amountVariance = 0;
    let autoStatus: ThreeWayStatus = 'Matched';

    if (linkedGrns.length === 0 && !invoice) {
      autoStatus = 'Incomplete';
      discrepancies.push('Awaiting Goods Received Note (GRN) and Supplier Invoice.');
    } else if (linkedGrns.length === 0) {
      autoStatus = 'Incomplete';
      discrepancies.push(`Invoice ${invoice?.invoiceNumber} received without a matching GRN.`);
    } else if (!invoice) {
      autoStatus = 'Incomplete';
      discrepancies.push(`Goods received (${receivedQty}/${orderedQty} units), awaiting supplier invoice.`);
    } else {
      // Compare Quantity: PO vs GRN
      qtyVariance = round2(receivedQty - orderedQty);
      if (Math.abs(qtyVariance) > 0.001) {
        discrepancies.push(
          `Quantity mismatch: PO ordered ${orderedQty} units, GRN received ${receivedQty} units (variance: ${qtyVariance > 0 ? '+' : ''}${qtyVariance}).`
        );
      }

      // Compare Unit Price: PO vs GRN line items (by matching description index/name)
      for (const poLine of po.lineItems) {
        for (const g of linkedGrns) {
          const matchLine = g.lineItems.find(
            (gl) => gl.description.trim().toLowerCase() === poLine.description.trim().toLowerCase()
          );
          if (matchLine && Math.abs(matchLine.unitPrice - poLine.unitPrice) > 0.01) {
            priceVarianceDetected = true;
            discrepancies.push(
              `Unit price variance on "${poLine.description}": PO ₹${poLine.unitPrice.toFixed(2)} vs GRN ₹${matchLine.unitPrice.toFixed(2)}.`
            );
          }
        }
      }

      // Compare Amount: Invoice subtotal vs GRN total (and Invoice total vs PO total)
      const invVsGrn = round2(invoiceSubtotal - grnTotal);
      const invVsPo = round2(invoiceTotal - poTotal);
      amountVariance = invVsPo;

      if (Math.abs(invVsGrn) > 1 && Math.abs(qtyVariance) <= 0.001) {
        priceVarianceDetected = true;
        discrepancies.push(
          `Price/amount variance: Invoice subtotal (${invoiceSubtotal.toFixed(2)}) differs from GRN value (${grnTotal.toFixed(2)}) by ${invVsGrn > 0 ? '+' : ''}${invVsGrn.toFixed(2)}.`
        );
      }

      if (Math.abs(invVsPo) > 1) {
        discrepancies.push(
          `Total amount variance: Invoice (${invoiceTotal.toFixed(2)}) differs from PO (${poTotal.toFixed(2)}) by ${invVsPo > 0 ? '+' : ''}${invVsPo.toFixed(2)}.`
        );
      }

      if (Math.abs(qtyVariance) > 0.001) {
        autoStatus = 'Quantity Mismatch';
      } else if (priceVarianceDetected) {
        autoStatus = 'Price Mismatch';
      } else if (Math.abs(invVsPo) > 1) {
        autoStatus = 'Amount Mismatch';
      } else {
        autoStatus = 'Matched';
      }
    }

    const finalStatus: ThreeWayStatus = decision ? decision.decision : autoStatus;

    results.push({
      key,
      po,
      grns: linkedGrns,
      invoice,
      poSubtotal,
      poTotal,
      grnTotal,
      invoiceSubtotal,
      invoiceTotal,
      orderedQty,
      receivedQty,
      qtyVariance,
      priceVarianceDetected,
      amountVariance,
      status: finalStatus,
      autoStatus,
      discrepancies,
      decision,
    });
  }

  return results;
}
