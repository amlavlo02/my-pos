export interface CartLineInput {
  productId: number;
  variationId?: number | null;
  unitPrice: number;
  quantity: number;
  lineDiscount?: number;
  availableStock: number;
}

export interface PaymentEntryInput {
  method: string;
  amount: number;
  reference?: string;
}

export interface SaleTotalsResult {
  subtotal: number;
  itemDiscountTotal: number;
  orderDiscount: number;
  taxableAmount: number;
  taxAmount: number;
  grandTotal: number;
  paidAmount: number;
  dueAmount: number;
  changeAmount: number;
  paymentStatus: 'paid' | 'partial' | 'due';
}

export function roundMoney(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function calculateSaleTotals(params: {
  items: CartLineInput[];
  discountType: 'fixed' | 'percent';
  discountValue: number;
  taxRatePercent: number;
  payments: PaymentEntryInput[];
  pointsRedeemedAmount?: number;
}): SaleTotalsResult {
  let subtotal = 0;
  let itemDiscountTotal = 0;

  for (const item of params.items) {
    if (item.quantity <= 0) {
      throw new Error(`Invalid quantity for product ${item.productId}`);
    }
    if (item.unitPrice < 0) {
      throw new Error(`Invalid unit price for product ${item.productId}`);
    }
    const lineGross = roundMoney(item.unitPrice * item.quantity);
    const lineDisc = Math.min(lineGross, Math.max(0, roundMoney(item.lineDiscount || 0)));
    subtotal += lineGross;
    itemDiscountTotal += lineDisc;
  }

  subtotal = roundMoney(subtotal);
  itemDiscountTotal = roundMoney(itemDiscountTotal);

  const afterItemDisc = Math.max(0, roundMoney(subtotal - itemDiscountTotal));
  const rawOrderDiscount =
    params.discountType === 'percent'
      ? (afterItemDisc * Math.min(100, Math.max(0, params.discountValue))) / 100
      : Math.max(0, params.discountValue);
  const orderDiscount = Math.min(afterItemDisc, roundMoney(rawOrderDiscount));

  const redeemAmt = Math.min(
    Math.max(0, roundMoney(params.pointsRedeemedAmount || 0)),
    Math.max(0, roundMoney(afterItemDisc - orderDiscount)),
  );

  const taxableAmount = Math.max(0, roundMoney(afterItemDisc - orderDiscount - redeemAmt));
  const taxAmount = roundMoney((taxableAmount * Math.max(0, params.taxRatePercent)) / 100);
  const grandTotal = roundMoney(taxableAmount + taxAmount);

  let rawPaid = 0;
  for (const p of params.payments) {
    if (p.amount < 0) {
      throw new Error(`Invalid payment amount for ${p.method}`);
    }
    rawPaid += roundMoney(p.amount);
  }
  rawPaid = roundMoney(rawPaid);

  const paidAmount = Math.min(grandTotal, rawPaid);
  const dueAmount = Math.max(0, roundMoney(grandTotal - paidAmount));
  const changeAmount = Math.max(0, roundMoney(rawPaid - grandTotal));

  let paymentStatus: 'paid' | 'partial' | 'due' = 'due';
  if (dueAmount === 0 && grandTotal >= 0) {
    paymentStatus = 'paid';
  } else if (paidAmount > 0) {
    paymentStatus = 'partial';
  }

  return {
    subtotal,
    itemDiscountTotal,
    orderDiscount: roundMoney(orderDiscount + redeemAmt),
    taxableAmount,
    taxAmount,
    grandTotal,
    paidAmount,
    dueAmount,
    changeAmount,
    paymentStatus,
  };
}

export function calculateEarnedPoints(params: {
  grandTotal: number;
  earnPerAmount: number;
  pointsPerUnit: number;
  isWalkIn: boolean;
}): number {
  if (params.isWalkIn || params.grandTotal <= 0 || params.earnPerAmount <= 0 || params.pointsPerUnit <= 0) {
    return 0;
  }
  return Math.floor(params.grandTotal / params.earnPerAmount) * params.pointsPerUnit;
}

export function calculateRedeemValue(params: {
  pointsToRedeem: number;
  availablePoints: number;
  valuePerPoint: number;
  maxRedeemableAmount: number;
}): { validPoints: number; discountValue: number } {
  if (params.pointsToRedeem <= 0 || params.availablePoints <= 0 || params.valuePerPoint <= 0) {
    return { validPoints: 0, discountValue: 0 };
  }
  const cappedByBalance = Math.min(Math.floor(params.pointsToRedeem), Math.floor(params.availablePoints));
  const maxPointsByOrder = Math.floor(params.maxRedeemableAmount / params.valuePerPoint);
  const validPoints = Math.max(0, Math.min(cappedByBalance, maxPointsByOrder));
  return {
    validPoints,
    discountValue: roundMoney(validPoints * params.valuePerPoint),
  };
}

export function validateStockAvailability(
  items: Array<{ productName: string; requestedQty: number; availableStock: number }>,
): { valid: boolean; error?: string } {
  for (const item of items) {
    if (item.requestedQty <= 0) {
      return { valid: false, error: `Quantity for ${item.productName} must be greater than zero.` };
    }
    if (item.requestedQty > item.availableStock) {
      return {
        valid: false,
        error: `Insufficient stock for ${item.productName}: requested ${item.requestedQty}, available ${item.availableStock}.`,
      };
    }
  }
  return { valid: true };
}

export type DoDiStatus = 'DO_ISSUED' | 'DI_DISPATCHED' | 'DI_RECEIVED' | 'CANCELLED';
export type ToTiStatus = 'TO_REQUESTED' | 'TO_APPROVED' | 'TI_IN_TRANSIT' | 'TI_RECEIVED' | 'CANCELLED';

const DO_DI_TRANSITIONS: Record<DoDiStatus, DoDiStatus[]> = {
  DO_ISSUED: ['DI_DISPATCHED', 'CANCELLED'],
  DI_DISPATCHED: ['DI_RECEIVED', 'CANCELLED'],
  DI_RECEIVED: [],
  CANCELLED: [],
};

const TO_TI_TRANSITIONS: Record<ToTiStatus, ToTiStatus[]> = {
  TO_REQUESTED: ['TO_APPROVED', 'CANCELLED'],
  TO_APPROVED: ['TI_IN_TRANSIT', 'CANCELLED'],
  TI_IN_TRANSIT: ['TI_RECEIVED', 'CANCELLED'],
  TI_RECEIVED: [],
  CANCELLED: [],
};

export function canTransitionDoDi(current: DoDiStatus, next: DoDiStatus): boolean {
  return DO_DI_TRANSITIONS[current]?.includes(next) ?? false;
}

export function canTransitionToTi(current: ToTiStatus, next: ToTiStatus): boolean {
  return TO_TI_TRANSITIONS[current]?.includes(next) ?? false;
}

export function formatCurrency(amount: number, symbol = '৳'): string {
  const num = Number(amount || 0);
  const formatted = num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${symbol} ${formatted}`;
}

export function formatDateValue(isoDate: string, format = 'DD/MM/YYYY'): string {
  if (!isoDate) return '—';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  if (format === 'YYYY-MM-DD') return `${yyyy}-${mm}-${dd}`;
  if (format === 'MM/DD/YYYY') return `${mm}/${dd}/${yyyy}`;
  return `${dd}/${mm}/${yyyy}`;
}

export function encodeBarcodeBars(code: string): number[] {
  const clean = (code || '000000').trim();
  const bars: number[] = [2, 1, 2, 1];
  for (let i = 0; i < clean.length; i++) {
    const ch = clean.charCodeAt(i);
    bars.push(1 + (ch % 3));
    bars.push(1 + ((ch >> 2) % 2));
    bars.push(1 + ((ch >> 4) % 3));
    bars.push(1);
  }
  bars.push(2, 1, 2);
  return bars;
}
