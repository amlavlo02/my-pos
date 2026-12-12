import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSaleTotals,
  calculateEarnedPoints,
  calculateRedeemValue,
  validateStockAvailability,
  canTransitionDoDi,
  canTransitionToTi,
  formatCurrency,
  formatDateValue,
} from './posCalculations';

test('calculateSaleTotals handles multiple items, percent discount, tax, and split payment change', () => {
  const result = calculateSaleTotals({
    items: [
      { productId: 1, unitPrice: 120, quantity: 2, availableStock: 10 },
      { productId: 2, unitPrice: 60, quantity: 1, lineDiscount: 10, availableStock: 5 },
    ],
    discountType: 'percent',
    discountValue: 10,
    taxRatePercent: 5,
    payments: [
      { method: 'Cash', amount: 200 },
      { method: 'bKash', amount: 100 },
    ],
  });

  // Gross = 240 + 60 = 300; itemDisc = 10 -> afterItem = 290
  // orderDisc 10% of 290 = 29 -> taxable = 261; tax 5% = 13.05; grandTotal = 274.05
  // paid = 300 -> paidAmount = 274.05, due = 0, change = 25.95
  assert.equal(result.subtotal, 300);
  assert.equal(result.itemDiscountTotal, 10);
  assert.equal(result.orderDiscount, 29);
  assert.equal(result.taxAmount, 13.05);
  assert.equal(result.grandTotal, 274.05);
  assert.equal(result.paidAmount, 274.05);
  assert.equal(result.dueAmount, 0);
  assert.equal(result.changeAmount, 25.95);
  assert.equal(result.paymentStatus, 'paid');
});

test('calculateSaleTotals handles partial payment and due status', () => {
  const result = calculateSaleTotals({
    items: [{ productId: 1, unitPrice: 500, quantity: 1, availableStock: 5 }],
    discountType: 'fixed',
    discountValue: 50,
    taxRatePercent: 0,
    payments: [{ method: 'Cash', amount: 200 }],
  });

  assert.equal(result.grandTotal, 450);
  assert.equal(result.paidAmount, 200);
  assert.equal(result.dueAmount, 250);
  assert.equal(result.paymentStatus, 'partial');
});

test('reward points earn and redeem respect caps and walk-in exclusions', () => {
  assert.equal(
    calculateEarnedPoints({ grandTotal: 550, earnPerAmount: 100, pointsPerUnit: 2, isWalkIn: false }),
    10,
  );
  assert.equal(
    calculateEarnedPoints({ grandTotal: 550, earnPerAmount: 100, pointsPerUnit: 2, isWalkIn: true }),
    0,
  );
  const redeem = calculateRedeemValue({
    pointsToRedeem: 120,
    availablePoints: 80,
    valuePerPoint: 1.5,
    maxRedeemableAmount: 100,
  });
  assert.equal(redeem.validPoints, 66);
  assert.equal(redeem.discountValue, 99);
});

test('stock availability and DO-DI / TO-TI state machines validate strictly', () => {
  const ok = validateStockAvailability([{ productName: 'Juice', requestedQty: 3, availableStock: 5 }]);
  assert.equal(ok.valid, true);
  const fail = validateStockAvailability([{ productName: 'Juice', requestedQty: 6, availableStock: 5 }]);
  assert.equal(fail.valid, false);

  assert.equal(canTransitionDoDi('DO_ISSUED', 'DI_DISPATCHED'), true);
  assert.equal(canTransitionDoDi('DO_ISSUED', 'DI_RECEIVED'), false);
  assert.equal(canTransitionToTi('TO_REQUESTED', 'TO_APPROVED'), true);
  assert.equal(canTransitionToTi('TI_RECEIVED', 'CANCELLED'), false);
});

test('currency and date formatters output consistent values', () => {
  assert.equal(formatCurrency(1250.5, '৳'), '৳ 1,250.50');
  assert.equal(formatDateValue('2026-12-11T10:00:00Z', 'DD/MM/YYYY'), '11/12/2026');
});
