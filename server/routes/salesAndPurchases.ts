import { Router } from 'express';
import { db, withTransaction } from '../db.ts';
import { type AuthenticatedRequest, requireAuth, requirePermission, writeAuditLog } from '../auth.ts';
import { calculateEarnedPoints, calculateSaleTotals, roundMoney } from '../../src/utils/posCalculations.ts';

export const salesAndPurchasesRouter = Router();

function getSettingNum(key: string, fallback: number): number {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  const parsed = row ? Number(row.value) : NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
}

// Dashboard Real-Time Aggregations
salesAndPurchasesRouter.get('/dashboard', requireAuth, requirePermission('dashboard', 'view'), (_req, res) => {
  const today = new Date().toISOString().slice(0, 10);

  const todaySales = db
    .prepare(`SELECT COALESCE(SUM(grand_total), 0) as total, COUNT(*) as count FROM sales WHERE sale_date = ? AND status != 'cancelled'`)
    .get(today) as { total: number; count: number };

  const totalSales = db
    .prepare(`SELECT COALESCE(SUM(grand_total), 0) as total, COALESCE(SUM(due_amount), 0) as due FROM sales WHERE status != 'cancelled'`)
    .get() as { total: number; due: number };

  const totalPurchase = db
    .prepare(`SELECT COALESCE(SUM(grand_total), 0) as total, COALESCE(SUM(due_amount), 0) as due FROM purchases WHERE status != 'cancelled'`)
    .get() as { total: number; due: number };

  const counts = {
    products: (db.prepare(`SELECT COUNT(*) as c FROM products WHERE status = 'active'`).get() as { c: number }).c,
    categories: (db.prepare(`SELECT COUNT(*) as c FROM categories WHERE status = 'active'`).get() as { c: number }).c,
    customers: (db.prepare(`SELECT COUNT(*) as c FROM customers WHERE is_walk_in = 0`).get() as { c: number }).c,
    suppliers: (db.prepare(`SELECT COUNT(*) as c FROM suppliers`).get() as { c: number }).c,
    totalStock: (db.prepare(`SELECT COALESCE(SUM(current_stock), 0) as s FROM products WHERE status = 'active'`).get() as { s: number }).s,
    expenses: (db.prepare(`SELECT COALESCE(SUM(amount), 0) as e FROM expenses`).get() as { e: number }).e,
    todayTx: (db.prepare(`SELECT COUNT(*) as c FROM transactions WHERE tx_date = ?`).get(today) as { c: number }).c,
  };

  const grossProfitRow = db
    .prepare(
      `SELECT COALESCE(SUM((si.unit_price - si.cost_price) * (si.quantity - si.returned_qty)), 0) as gp
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       WHERE s.status != 'cancelled'`,
    )
    .get() as { gp: number };

  const totalDamages = (db.prepare(`SELECT COALESCE(SUM(damage_amount), 0) as d FROM damages WHERE status = 'approved'`).get() as { d: number }).d;
  const totalProfit = roundMoney(grossProfitRow.gp - counts.expenses - totalDamages);

  const lowStockProducts = db
    .prepare(
      `SELECT p.id, p.product_code, p.name, p.current_stock, p.min_stock, c.name as category_name
       FROM products p JOIN categories c ON c.id = p.category_id
       WHERE p.status = 'active' AND p.current_stock > 0 AND p.current_stock <= p.min_stock
       ORDER BY p.current_stock ASC LIMIT 10`,
    )
    .all();

  const outOfStockProducts = db
    .prepare(
      `SELECT p.id, p.product_code, p.name, p.current_stock, p.min_stock, c.name as category_name
       FROM products p JOIN categories c ON c.id = p.category_id
       WHERE p.status = 'active' AND p.current_stock <= 0
       ORDER BY p.name ASC LIMIT 10`,
    )
    .all();

  const trendingProducts = db
    .prepare(
      `SELECT p.id, p.name, p.product_code, p.selling_price, p.current_stock,
        COALESCE(SUM(si.quantity - si.returned_qty), 0) as units_sold,
        COALESCE(SUM(si.total_price), 0) as revenue
       FROM sale_items si
       JOIN products p ON p.id = si.product_id
       JOIN sales s ON s.id = si.sale_id
       WHERE s.status != 'cancelled'
       GROUP BY p.id
       ORDER BY units_sold DESC LIMIT 6`,
    )
    .all();

  const recentSales = db
    .prepare(
      `SELECT s.id, s.invoice_no, s.sale_date, s.grand_total, s.paid_amount, s.due_amount, s.payment_status, s.status,
        c.name as customer_name, u.full_name as cashier_name
       FROM sales s
       JOIN customers c ON c.id = s.customer_id
       JOIN users u ON u.id = s.cashier_id
       ORDER BY s.id DESC LIMIT 8`,
    )
    .all();

  const recentTransactions = db
    .prepare(`SELECT * FROM transactions ORDER BY id DESC LIMIT 8`)
    .all();

  const attendanceSummary = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM employees WHERE status = 'active') as total_staff,
        COALESCE(SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END), 0) as present_count,
        COALESCE(SUM(CASE WHEN status = 'late' THEN 1 ELSE 0 END), 0) as late_count,
        COALESCE(SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END), 0) as absent_count,
        COALESCE(SUM(CASE WHEN status = 'leave' THEN 1 ELSE 0 END), 0) as leave_count
       FROM attendance WHERE attendance_date = ?`,
    )
    .get(today);

  const dailySalesChart = db
    .prepare(
      `SELECT sale_date as label, COALESCE(SUM(grand_total), 0) as sales, COUNT(*) as orders
       FROM sales WHERE status != 'cancelled'
       GROUP BY sale_date ORDER BY sale_date DESC LIMIT 14`,
    )
    .all()
    .reverse();

  const monthlySalesChart = db
    .prepare(
      `SELECT substr(sale_date, 1, 7) as label, COALESCE(SUM(grand_total), 0) as sales
       FROM sales WHERE status != 'cancelled'
       GROUP BY substr(sale_date, 1, 7) ORDER BY label ASC LIMIT 12`,
    )
    .all();

  const purchaseChart = db
    .prepare(
      `SELECT purchase_date as label, COALESCE(SUM(grand_total), 0) as purchases
       FROM purchases WHERE status != 'cancelled'
       GROUP BY purchase_date ORDER BY purchase_date DESC LIMIT 14`,
    )
    .all()
    .reverse();

  const categorySales = db
    .prepare(
      `SELECT c.name as category, COALESCE(SUM(si.total_price), 0) as revenue, COALESCE(SUM(si.quantity), 0) as units
       FROM sale_items si
       JOIN products p ON p.id = si.product_id
       JOIN categories c ON c.id = p.category_id
       JOIN sales s ON s.id = si.sale_id
       WHERE s.status != 'cancelled'
       GROUP BY c.id ORDER BY revenue DESC`,
    )
    .all();

  res.json({
    metrics: {
      todaySales: roundMoney(todaySales.total),
      todayOrders: todaySales.count,
      totalSales: roundMoney(totalSales.total),
      totalPurchase: roundMoney(totalPurchase.total),
      totalProducts: counts.products,
      totalCategories: counts.categories,
      totalCustomers: counts.customers,
      totalSuppliers: counts.suppliers,
      totalStock: counts.totalStock,
      totalExpenses: roundMoney(counts.expenses),
      totalProfit,
      totalDue: roundMoney(totalSales.due),
      todayTransactions: counts.todayTx,
    },
    lowStockProducts,
    outOfStockProducts,
    trendingProducts,
    recentSales,
    recentTransactions,
    attendanceSummary,
    charts: {
      dailySalesChart,
      monthlySalesChart,
      purchaseChart,
      categorySales,
    },
  });
});

// Customers
salesAndPurchasesRouter.get('/customers', requireAuth, requirePermission('customers', 'view'), (_req, res) => {
  const customers = db.prepare('SELECT * FROM customers ORDER BY is_walk_in DESC, id DESC').all();
  res.json({ customers });
});

salesAndPurchasesRouter.get('/customers/:id/ledger', requireAuth, requirePermission('customers', 'view'), (req, res) => {
  const id = Number(req.params.id);
  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  if (!customer) {
    res.status(404).json({ error: 'Customer not found.' });
    return;
  }
  const sales = db.prepare('SELECT * FROM sales WHERE customer_id = ? ORDER BY id DESC').all(id);
  const payments = db
    .prepare(`SELECT * FROM payments WHERE party_type = 'customer' AND party_id = ? ORDER BY id DESC`)
    .all(id);
  const rewardHistory = db.prepare('SELECT * FROM reward_points WHERE customer_id = ? ORDER BY id DESC').all(id);
  res.json({ customer, sales, payments, rewardHistory });
});

salesAndPurchasesRouter.post('/customers', requireAuth, requirePermission('customers', 'add'), (req: AuthenticatedRequest, res) => {
  const { name, phone, email, address, customerType, openingBalance, creditLimit } = req.body ?? {};
  if (!name || !String(name).trim()) {
    res.status(400).json({ error: 'Customer name is required.' });
    return;
  }
  const code = `CUS-${Date.now().toString().slice(-6)}`;
  const openBal = Math.max(0, Number(openingBalance || 0));
  const resCust = db
    .prepare(
      `INSERT INTO customers (customer_code, name, phone, email, address, customer_type, opening_balance, current_due, credit_limit)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      code,
      String(name).trim(),
      String(phone ?? '').trim(),
      String(email ?? '').trim(),
      String(address ?? '').trim(),
      ['retail', 'wholesale', 'corporate', 'vip'].includes(customerType) ? customerType : 'retail',
      openBal,
      openBal,
      Math.max(0, Number(creditLimit || 0)),
    );
  const id = Number(resCust.lastInsertRowid);
  writeAuditLog({
    userId: req.user?.id,
    username: req.user?.username,
    module: 'customers',
    action: 'create',
    entityType: 'customer',
    entityId: id,
    details: `Created customer ${name} (${code})`,
    ip: req.ip,
  });
  const created = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  res.status(201).json({ id, customer: created });
});

salesAndPurchasesRouter.put('/customers/:id', requireAuth, requirePermission('customers', 'edit'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const { name, phone, email, address, customerType, creditLimit } = req.body ?? {};
  const existing = db.prepare('SELECT id, is_walk_in FROM customers WHERE id = ?').get(id) as { id: number; is_walk_in: number } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Customer not found.' });
    return;
  }
  db.prepare(
    `UPDATE customers SET
      name = COALESCE(?, name),
      phone = COALESCE(?, phone),
      email = COALESCE(?, email),
      address = COALESCE(?, address),
      customer_type = COALESCE(?, customer_type),
      credit_limit = COALESCE(?, credit_limit)
     WHERE id = ?`,
  ).run(
    name ? String(name).trim() : null,
    phone !== undefined ? String(phone).trim() : null,
    email !== undefined ? String(email).trim() : null,
    address !== undefined ? String(address).trim() : null,
    ['retail', 'wholesale', 'corporate', 'vip'].includes(customerType) ? customerType : null,
    creditLimit !== undefined ? Math.max(0, Number(creditLimit)) : null,
    id,
  );
  writeAuditLog({
    userId: req.user?.id,
    username: req.user?.username,
    module: 'customers',
    action: 'update',
    entityType: 'customer',
    entityId: id,
    ip: req.ip,
  });
  res.json({ ok: true });
});

salesAndPurchasesRouter.delete('/customers/:id', requireAuth, requirePermission('customers', 'delete'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT is_walk_in FROM customers WHERE id = ?').get(id) as { is_walk_in: number } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Customer not found.' });
    return;
  }
  if (existing.is_walk_in === 1) {
    res.status(400).json({ error: 'Walk-in Customer cannot be deleted.' });
    return;
  }
  const hasSales = db.prepare('SELECT COUNT(*) as c FROM sales WHERE customer_id = ?').get(id) as { c: number };
  if (hasSales.c > 0) {
    res.status(400).json({ error: 'Cannot delete customer with existing sales invoices.' });
    return;
  }
  db.prepare('DELETE FROM customers WHERE id = ?').run(id);
  res.json({ ok: true });
});

salesAndPurchasesRouter.post('/customers/:id/collect-due', requireAuth, requirePermission('payments', 'add'), (req: AuthenticatedRequest, res) => {
  const customerId = Number(req.params.id);
  const { amount, method, referenceNo, notes } = req.body ?? {};
  const amt = roundMoney(Number(amount || 0));
  if (amt <= 0) {
    res.status(400).json({ error: 'Payment amount must be greater than zero.' });
    return;
  }

  try {
    withTransaction(() => {
      const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId) as
        | { id: number; name: string; current_due: number }
        | undefined;
      if (!cust) throw new Error('Customer not found.');
      if (amt > cust.current_due) {
        throw new Error(`Amount exceeds customer current due (${cust.current_due}).`);
      }

      const today = new Date().toISOString().slice(0, 10);
      const payRef = `PAY-${Date.now().toString().slice(-7)}`;
      const txRef = `TX-${Date.now().toString().slice(-7)}`;

      db.prepare('UPDATE customers SET current_due = ROUND(MAX(0, current_due - ?), 2) WHERE id = ?').run(amt, customerId);

      // Apply due reduction to oldest unpaid/partial sales
      let remaining = amt;
      const dueSales = db
        .prepare(`SELECT id, paid_amount, due_amount, grand_total FROM sales WHERE customer_id = ? AND due_amount > 0 AND status != 'cancelled' ORDER BY id ASC`)
        .all(customerId) as Array<{ id: number; paid_amount: number; due_amount: number; grand_total: number }>;
      for (const s of dueSales) {
        if (remaining <= 0) break;
        const apply = Math.min(remaining, s.due_amount);
        const newDue = roundMoney(s.due_amount - apply);
        const newPaid = roundMoney(s.paid_amount + apply);
        db.prepare('UPDATE sales SET paid_amount = ?, due_amount = ?, payment_status = ? WHERE id = ?').run(
          newPaid,
          newDue,
          newDue === 0 ? 'paid' : 'partial',
          s.id,
        );
        remaining = roundMoney(remaining - apply);
      }

      db.prepare(
        `INSERT INTO payments (payment_ref, direction, party_type, party_id, method, amount, reference_no, payment_date, notes, created_by)
         VALUES (?, 'in', 'customer', ?, ?, ?, ?, ?, ?, ?)`,
      ).run(payRef, customerId, String(method || 'Cash'), amt, String(referenceNo ?? ''), today, String(notes ?? 'Customer due collection'), req.user!.id);

      db.prepare(
        `INSERT INTO transactions (tx_ref, tx_type, category, amount, payment_method, reference_no, party_name, status, description, tx_date, created_by)
         VALUES (?, 'PAYMENT_RECEIVED', 'Due Collection', ?, ?, ?, ?, 'completed', ?, ?, ?)`,
      ).run(txRef, amt, String(method || 'Cash'), payRef, cust.name, String(notes ?? 'Customer due collected'), today, req.user!.id);

      writeAuditLog({
        userId: req.user?.id,
        username: req.user?.username,
        module: 'payments',
        action: 'collect_due',
        entityType: 'customer',
        entityId: customerId,
        details: `Collected ${amt} from ${cust.name}`,
        ip: req.ip,
      });
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Due collection failed.' });
  }
});

// Suppliers
salesAndPurchasesRouter.get('/suppliers', requireAuth, requirePermission('suppliers', 'view'), (_req, res) => {
  const suppliers = db.prepare('SELECT * FROM suppliers ORDER BY id DESC').all();
  res.json({ suppliers });
});

salesAndPurchasesRouter.get('/suppliers/:id/ledger', requireAuth, requirePermission('suppliers', 'view'), (req, res) => {
  const id = Number(req.params.id);
  const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id);
  if (!supplier) {
    res.status(404).json({ error: 'Supplier not found.' });
    return;
  }
  const purchases = db.prepare('SELECT * FROM purchases WHERE supplier_id = ? ORDER BY id DESC').all(id);
  const payments = db
    .prepare(`SELECT * FROM payments WHERE party_type = 'supplier' AND party_id = ? ORDER BY id DESC`)
    .all(id);
  res.json({ supplier, purchases, payments });
});

salesAndPurchasesRouter.post('/suppliers', requireAuth, requirePermission('suppliers', 'add'), (req: AuthenticatedRequest, res) => {
  const { name, contactPerson, phone, email, address, openingBalance } = req.body ?? {};
  if (!name || !String(name).trim()) {
    res.status(400).json({ error: 'Supplier name is required.' });
    return;
  }
  const code = `SUP-${Date.now().toString().slice(-6)}`;
  const openBal = Math.max(0, Number(openingBalance || 0));
  const result = db
    .prepare(
      `INSERT INTO suppliers (supplier_code, name, contact_person, phone, email, address, opening_balance, current_due)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      code,
      String(name).trim(),
      String(contactPerson ?? '').trim(),
      String(phone ?? '').trim(),
      String(email ?? '').trim(),
      String(address ?? '').trim(),
      openBal,
      openBal,
    );
  const id = Number(result.lastInsertRowid);
  writeAuditLog({
    userId: req.user?.id,
    username: req.user?.username,
    module: 'suppliers',
    action: 'create',
    entityType: 'supplier',
    entityId: id,
    details: `Created supplier ${name}`,
    ip: req.ip,
  });
  res.status(201).json({ id });
});

salesAndPurchasesRouter.put('/suppliers/:id', requireAuth, requirePermission('suppliers', 'edit'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const { name, contactPerson, phone, email, address } = req.body ?? {};
  const existing = db.prepare('SELECT id FROM suppliers WHERE id = ?').get(id);
  if (!existing) {
    res.status(404).json({ error: 'Supplier not found.' });
    return;
  }
  db.prepare(
    `UPDATE suppliers SET
      name = COALESCE(?, name),
      contact_person = COALESCE(?, contact_person),
      phone = COALESCE(?, phone),
      email = COALESCE(?, email),
      address = COALESCE(?, address)
     WHERE id = ?`,
  ).run(
    name ? String(name).trim() : null,
    contactPerson !== undefined ? String(contactPerson).trim() : null,
    phone !== undefined ? String(phone).trim() : null,
    email !== undefined ? String(email).trim() : null,
    address !== undefined ? String(address).trim() : null,
    id,
  );
  res.json({ ok: true });
});

salesAndPurchasesRouter.delete('/suppliers/:id', requireAuth, requirePermission('suppliers', 'delete'), (req, res) => {
  const id = Number(req.params.id);
  const hasPur = db.prepare('SELECT COUNT(*) as c FROM purchases WHERE supplier_id = ?').get(id) as { c: number };
  if (hasPur.c > 0) {
    res.status(400).json({ error: 'Cannot delete supplier with purchase history.' });
    return;
  }
  db.prepare('DELETE FROM suppliers WHERE id = ?').run(id);
  res.json({ ok: true });
});

salesAndPurchasesRouter.post('/suppliers/:id/pay', requireAuth, requirePermission('payments', 'add'), (req: AuthenticatedRequest, res) => {
  const supplierId = Number(req.params.id);
  const { amount, method, referenceNo, notes } = req.body ?? {};
  const amt = roundMoney(Number(amount || 0));
  if (amt <= 0) {
    res.status(400).json({ error: 'Payment amount must be greater than zero.' });
    return;
  }
  try {
    withTransaction(() => {
      const sup = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(supplierId) as
        | { id: number; name: string; current_due: number }
        | undefined;
      if (!sup) throw new Error('Supplier not found.');
      if (amt > sup.current_due) {
        throw new Error(`Payment exceeds supplier due (${sup.current_due}).`);
      }

      const today = new Date().toISOString().slice(0, 10);
      const payRef = `PAY-${Date.now().toString().slice(-7)}`;
      const txRef = `TX-${Date.now().toString().slice(-7)}`;
      db.prepare('UPDATE suppliers SET current_due = ROUND(MAX(0, current_due - ?), 2) WHERE id = ?').run(amt, supplierId);

      let rem = amt;
      const duePurchases = db
        .prepare(`SELECT id, paid_amount, due_amount FROM purchases WHERE supplier_id = ? AND due_amount > 0 AND status != 'cancelled' ORDER BY id ASC`)
        .all(supplierId) as Array<{ id: number; paid_amount: number; due_amount: number }>;
      for (const p of duePurchases) {
        if (rem <= 0) break;
        const apply = Math.min(rem, p.due_amount);
        const newDue = roundMoney(p.due_amount - apply);
        const newPaid = roundMoney(p.paid_amount + apply);
        db.prepare('UPDATE purchases SET paid_amount = ?, due_amount = ?, payment_status = ? WHERE id = ?').run(
          newPaid,
          newDue,
          newDue === 0 ? 'paid' : 'partial',
          p.id,
        );
        rem = roundMoney(rem - apply);
      }

      db.prepare(
        `INSERT INTO payments (payment_ref, direction, party_type, party_id, method, amount, reference_no, payment_date, notes, created_by)
         VALUES (?, 'out', 'supplier', ?, ?, ?, ?, ?, ?, ?)`,
      ).run(payRef, supplierId, String(method || 'Bank Transfer'), amt, String(referenceNo ?? ''), today, String(notes ?? 'Supplier payment'), req.user!.id);

      db.prepare(
        `INSERT INTO transactions (tx_ref, tx_type, category, amount, payment_method, reference_no, party_name, status, description, tx_date, created_by)
         VALUES (?, 'PAYMENT_SENT', 'Supplier Payment', ?, ?, ?, ?, 'completed', ?, ?, ?)`,
      ).run(txRef, amt, String(method || 'Bank Transfer'), payRef, sup.name, String(notes ?? 'Supplier due payment'), today, req.user!.id);
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Supplier payment failed.' });
  }
});

// POS Held Sales
salesAndPurchasesRouter.get('/held-sales', requireAuth, requirePermission('pos', 'view'), (_req, res) => {
  const held = db
    .prepare(
      `SELECT hs.*, c.name as customer_name, u.full_name as cashier_name
       FROM held_sales hs
       JOIN customers c ON c.id = hs.customer_id
       JOIN users u ON u.id = hs.cashier_id
       ORDER BY hs.id DESC`,
    )
    .all();
  res.json({ heldSales: held });
});

salesAndPurchasesRouter.post('/held-sales', requireAuth, requirePermission('pos', 'add'), (req: AuthenticatedRequest, res) => {
  const { customerId, items, discountType, discountValue, notes } = req.body ?? {};
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Cannot hold an empty cart.' });
    return;
  }
  const ref = `HOLD-${Date.now().toString().slice(-6)}`;
  const cid = Number(customerId || 1);
  const result = db
    .prepare(
      `INSERT INTO held_sales (hold_ref, customer_id, cashier_id, items_json, discount_type, discount_value, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(ref, cid, req.user!.id, JSON.stringify(items), discountType === 'percent' ? 'percent' : 'fixed', Number(discountValue || 0), String(notes ?? ''));
  res.status(201).json({ id: Number(result.lastInsertRowid), holdRef: ref });
});

salesAndPurchasesRouter.delete('/held-sales/:id', requireAuth, requirePermission('pos', 'view'), (req, res) => {
  db.prepare('DELETE FROM held_sales WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// Sales List & Details & Creation
salesAndPurchasesRouter.get('/sales', requireAuth, requirePermission('sales', 'view'), (_req, res) => {
  const sales = db
    .prepare(
      `SELECT s.*, c.name as customer_name, c.phone as customer_phone, c.customer_code, u.full_name as cashier_name, l.name as location_name
       FROM sales s
       JOIN customers c ON c.id = s.customer_id
       JOIN users u ON u.id = s.cashier_id
       JOIN locations l ON l.id = s.location_id
       ORDER BY s.id DESC`,
    )
    .all();
  res.json({ sales });
});

salesAndPurchasesRouter.get('/sales/:id', requireAuth, requirePermission('sales', 'view'), (req, res) => {
  const id = Number(req.params.id);
  const sale = db
    .prepare(
      `SELECT s.*, c.name as customer_name, c.phone as customer_phone, c.address as customer_address, c.customer_code, u.full_name as cashier_name, l.name as location_name
       FROM sales s
       JOIN customers c ON c.id = s.customer_id
       JOIN users u ON u.id = s.cashier_id
       JOIN locations l ON l.id = s.location_id
       WHERE s.id = ?`,
    )
    .get(id);
  if (!sale) {
    res.status(404).json({ error: 'Sale invoice not found.' });
    return;
  }
  const items = db
    .prepare(
      `SELECT si.*, p.product_code, p.barcode, pv.variation_value
       FROM sale_items si
       JOIN products p ON p.id = si.product_id
       LEFT JOIN product_variations pv ON pv.id = si.variation_id
       WHERE si.sale_id = ?`,
    )
    .all(id);
  const payments = db.prepare('SELECT * FROM payments WHERE sale_id = ?').all(id);
  res.json({ sale, items, payments });
});

salesAndPurchasesRouter.post('/sales', requireAuth, requirePermission('pos', 'add'), (req: AuthenticatedRequest, res) => {
  const { customerId, locationId, items, discountType, discountValue, taxRate, payments, pointsToRedeem, heldSaleId, notes } = req.body ?? {};
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'At least one item is required to complete a sale.' });
    return;
  }

  try {
    const result = withTransaction(() => {
      const custId = Number(customerId || 1);
      const locId = Number(locationId || 1);
      const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(custId) as
        | { id: number; name: string; is_walk_in: number; reward_points: number; current_due: number; credit_limit: number }
        | undefined;
      if (!customer) throw new Error('Selected customer does not exist.');

      const resolvedItems: Array<{
        productId: number;
        variationId: number | null;
        productName: string;
        quantity: number;
        unitPrice: number;
        costPrice: number;
        lineDiscount: number;
        availableStock: number;
      }> = [];

      for (const raw of items as Array<Record<string, unknown>>) {
        const pid = Number(raw.productId);
        const vid = raw.variationId ? Number(raw.variationId) : null;
        const qty = Number(raw.quantity);
        if (!pid || qty <= 0) throw new Error('Invalid item quantity.');

        const prod = db.prepare('SELECT * FROM products WHERE id = ?').get(pid) as
          | { id: number; name: string; purchase_price: number; selling_price: number; current_stock: number; status: string }
          | undefined;
        if (!prod || prod.status !== 'active') throw new Error(`Product #${pid} is unavailable.`);

        let unitPrice = prod.selling_price;
        let costPrice = prod.purchase_price;
        let avail = prod.current_stock;
        let displayName = prod.name;

        if (vid) {
          const v = db.prepare('SELECT * FROM product_variations WHERE id = ? AND product_id = ?').get(vid, pid) as
            | { id: number; variation_value: string; purchase_price: number; selling_price: number; stock: number }
            | undefined;
          if (!v) throw new Error(`Product variation #${vid} not found.`);
          unitPrice = v.selling_price;
          costPrice = v.purchase_price;
          avail = v.stock;
          displayName = `${prod.name} (${v.variation_value})`;
        }

        if (avail < qty) {
          throw new Error(`Insufficient stock for ${displayName}. Available: ${avail}, requested: ${qty}.`);
        }

        resolvedItems.push({
          productId: pid,
          variationId: vid,
          productName: displayName,
          quantity: qty,
          unitPrice: raw.unitPrice !== undefined ? Math.max(0, Number(raw.unitPrice)) : unitPrice,
          costPrice,
          lineDiscount: Math.max(0, Number(raw.lineDiscount || 0)),
          availableStock: avail,
        });
      }

      const redeemValPerPoint = getSettingNum('reward_redeem_value', 1);
      const ptsToRedeem = customer.is_walk_in ? 0 : Math.min(customer.reward_points, Math.max(0, Math.floor(Number(pointsToRedeem || 0))));
      const redeemDiscountAmt = roundMoney(ptsToRedeem * redeemValPerPoint);

      const payEntries = Array.isArray(payments)
        ? (payments as Array<{ method: string; amount: number; reference?: string }>).filter((p) => Number(p.amount) > 0)
        : [];

      const totals = calculateSaleTotals({
        items: resolvedItems,
        discountType: discountType === 'percent' ? 'percent' : 'fixed',
        discountValue: Number(discountValue || 0),
        taxRatePercent: taxRate !== undefined ? Number(taxRate) : getSettingNum('default_tax_rate', 5),
        payments: payEntries,
        pointsRedeemedAmount: redeemDiscountAmt,
      });

      if (customer.is_walk_in && totals.dueAmount > 0) {
        throw new Error('Walk-in customers cannot leave an unpaid due balance.');
      }

      const today = new Date().toISOString().slice(0, 10);
      const countToday = (db.prepare('SELECT COUNT(*) as c FROM sales WHERE sale_date = ?').get(today) as { c: number }).c;
      const invoiceNo = `INV-${today.replace(/-/g, '')}-${String(countToday + 1).padStart(4, '0')}-${Math.floor(10 + Math.random() * 89)}`;

      const earnAmount = getSettingNum('reward_earn_amount', 100);
      const earnPoints = getSettingNum('reward_earn_points', 1);
      const pointsEarned = calculateEarnedPoints({
        grandTotal: totals.grandTotal,
        earnPerAmount: earnAmount,
        pointsPerUnit: earnPoints,
        isWalkIn: Boolean(customer.is_walk_in),
      });

      const saleRes = db
        .prepare(
          `INSERT INTO sales (
            invoice_no, customer_id, cashier_id, location_id, sale_date, subtotal, discount_amount, discount_type,
            tax_rate, tax_amount, grand_total, paid_amount, due_amount, change_amount, payment_status, status,
            points_earned, points_redeemed, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?)`,
        )
        .run(
          invoiceNo,
          custId,
          req.user!.id,
          locId,
          today,
          totals.subtotal,
          roundMoney(totals.itemDiscountTotal + totals.orderDiscount),
          discountType === 'percent' ? 'percent' : 'fixed',
          taxRate !== undefined ? Number(taxRate) : getSettingNum('default_tax_rate', 5),
          totals.taxAmount,
          totals.grandTotal,
          totals.paidAmount,
          totals.dueAmount,
          totals.changeAmount,
          totals.paymentStatus,
          pointsEarned,
          ptsToRedeem,
          String(notes ?? '').trim(),
        );
      const saleId = Number(saleRes.lastInsertRowid);

      const insItem = db.prepare(
        `INSERT INTO sale_items (sale_id, product_id, variation_id, product_name, quantity, unit_price, cost_price, line_discount, total_price)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const insStockTx = db.prepare(
        `INSERT INTO stock_transactions (product_id, variation_id, location_id, tx_type, quantity_change, balance_after, reference_type, reference_id, reference_no, notes, created_by)
         VALUES (?, ?, ?, 'SALE_OUT', ?, ?, 'sale', ?, ?, 'POS sale deduction', ?)`,
      );

      for (const item of resolvedItems) {
        const lineTotal = roundMoney(item.unitPrice * item.quantity - item.lineDiscount);
        insItem.run(
          saleId,
          item.productId,
          item.variationId,
          item.productName,
          item.quantity,
          item.unitPrice,
          item.costPrice,
          item.lineDiscount,
          lineTotal,
        );

        db.prepare(`UPDATE products SET current_stock = ROUND(current_stock - ?, 4), updated_at = datetime('now') WHERE id = ?`).run(
          item.quantity,
          item.productId,
        );
        db.prepare(
          `INSERT INTO location_stocks (location_id, product_id, quantity) VALUES (?, ?, 0)
           ON CONFLICT(location_id, product_id) DO UPDATE SET quantity = MAX(0, quantity - ?)`,
        ).run(locId, item.productId, item.quantity);

        if (item.variationId) {
          db.prepare('UPDATE product_variations SET stock = MAX(0, stock - ?) WHERE id = ?').run(item.quantity, item.variationId);
        }

        const updatedProd = db.prepare('SELECT current_stock FROM products WHERE id = ?').get(item.productId) as { current_stock: number };
        insStockTx.run(item.productId, item.variationId, locId, -item.quantity, updatedProd.current_stock, saleId, invoiceNo, req.user!.id);
      }

      // Payments & Transactions
      let allocated = 0;
      for (const p of payEntries) {
        const remainingNeed = roundMoney(totals.paidAmount - allocated);
        if (remainingNeed <= 0) break;
        const applied = Math.min(roundMoney(p.amount), remainingNeed);
        allocated = roundMoney(allocated + applied);
        const payRef = `PAY-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 89)}`;
        db.prepare(
          `INSERT INTO payments (payment_ref, direction, party_type, party_id, sale_id, method, amount, reference_no, payment_date, notes, created_by)
           VALUES (?, 'in', 'customer', ?, ?, ?, ?, ?, ?, 'POS Sale Payment', ?)`,
        ).run(payRef, custId, saleId, String(p.method), applied, String(p.reference ?? ''), today, req.user!.id);

        const txRef = `TX-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 89)}`;
        db.prepare(
          `INSERT INTO transactions (tx_ref, tx_type, category, amount, payment_method, reference_no, party_name, location_from_id, status, description, tx_date, created_by)
           VALUES (?, 'PAYMENT_RECEIVED', 'Sales Receipt', ?, ?, ?, ?, ?, 'completed', ?, ?, ?)`,
        ).run(txRef, applied, String(p.method), invoiceNo, customer.name, locId, `POS checkout ${invoiceNo}`, today, req.user!.id);
      }

      if (totals.dueAmount > 0) {
        db.prepare('UPDATE customers SET current_due = ROUND(current_due + ?, 2) WHERE id = ?').run(totals.dueAmount, custId);
      }

      // Reward Points update
      if (!customer.is_walk_in && (ptsToRedeem > 0 || pointsEarned > 0)) {
        let balance = customer.reward_points;
        if (ptsToRedeem > 0) {
          balance -= ptsToRedeem;
          db.prepare(
            `INSERT INTO reward_points (customer_id, sale_id, tx_type, points, balance_after, description)
             VALUES (?, ?, 'redeem', ?, ?, ?)`,
          ).run(custId, saleId, -ptsToRedeem, balance, `Redeemed on ${invoiceNo}`);
        }
        if (pointsEarned > 0) {
          balance += pointsEarned;
          db.prepare(
            `INSERT INTO reward_points (customer_id, sale_id, tx_type, points, balance_after, description)
             VALUES (?, ?, 'earn', ?, ?, ?)`,
          ).run(custId, saleId, pointsEarned, balance, `Earned on ${invoiceNo}`);
        }
        db.prepare('UPDATE customers SET reward_points = ? WHERE id = ?').run(balance, custId);
      }

      if (heldSaleId) {
        db.prepare('DELETE FROM held_sales WHERE id = ?').run(Number(heldSaleId));
      }

      writeAuditLog({
        userId: req.user?.id,
        username: req.user?.username,
        module: 'pos',
        action: 'create_sale',
        entityType: 'sale',
        entityId: saleId,
        details: `Completed sale ${invoiceNo} for ${totals.grandTotal}`,
        ip: req.ip,
      });

      return { saleId, invoiceNo, totals };
    });

    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to complete sale.' });
  }
});

// Sales Return / Refund & Cancel
salesAndPurchasesRouter.post('/sales/:id/return', requireAuth, requirePermission('sales', 'edit'), (req: AuthenticatedRequest, res) => {
  const saleId = Number(req.params.id);
  const { items, refundMethod, notes } = req.body ?? {};
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Select items and quantities to return.' });
    return;
  }

  try {
    const refundTotal = withTransaction(() => {
      const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId) as
        | { id: number; invoice_no: string; customer_id: number; location_id: number; status: string; due_amount: number; paid_amount: number }
        | undefined;
      if (!sale) throw new Error('Sale not found.');
      if (sale.status === 'cancelled' || sale.status === 'returned') {
        throw new Error(`Sale is already ${sale.status}.`);
      }

      let totalRefund = 0;
      for (const r of items as Array<{ saleItemId: number; returnQty: number }>) {
        const si = db.prepare('SELECT * FROM sale_items WHERE id = ? AND sale_id = ?').get(Number(r.saleItemId), saleId) as
          | { id: number; product_id: number; variation_id: number | null; quantity: number; returned_qty: number; unit_price: number }
          | undefined;
        if (!si) throw new Error(`Sale item #${r.saleItemId} not found.`);
        const retQty = Number(r.returnQty);
        const maxReturnable = si.quantity - si.returned_qty;
        if (retQty <= 0 || retQty > maxReturnable) {
          throw new Error(`Invalid return quantity for item #${si.id}. Max returnable: ${maxReturnable}.`);
        }

        const lineRefund = roundMoney(retQty * si.unit_price);
        totalRefund = roundMoney(totalRefund + lineRefund);

        db.prepare('UPDATE sale_items SET returned_qty = returned_qty + ? WHERE id = ?').run(retQty, si.id);
        db.prepare(`UPDATE products SET current_stock = current_stock + ?, updated_at = datetime('now') WHERE id = ?`).run(
          retQty,
          si.product_id,
        );
        db.prepare(
          `INSERT INTO location_stocks (location_id, product_id, quantity) VALUES (?, ?, ?)
           ON CONFLICT(location_id, product_id) DO UPDATE SET quantity = quantity + ?`,
        ).run(sale.location_id, si.product_id, retQty, retQty);

        if (si.variation_id) {
          db.prepare('UPDATE product_variations SET stock = stock + ? WHERE id = ?').run(retQty, si.variation_id);
        }

        const pRow = db.prepare('SELECT current_stock FROM products WHERE id = ?').get(si.product_id) as { current_stock: number };
        db.prepare(
          `INSERT INTO stock_transactions (product_id, variation_id, location_id, tx_type, quantity_change, balance_after, reference_type, reference_id, reference_no, notes, created_by)
           VALUES (?, ?, ?, 'SALE_RETURN', ?, ?, 'sale_return', ?, ?, ?, ?)`,
        ).run(si.product_id, si.variation_id, sale.location_id, retQty, pRow.current_stock, saleId, sale.invoice_no, String(notes ?? 'Sales return'), req.user!.id);
      }

      const remainingUnreturned = db
        .prepare('SELECT COUNT(*) as c FROM sale_items WHERE sale_id = ? AND quantity > returned_qty')
        .get(saleId) as { c: number };
      const newStatus = remainingUnreturned.c === 0 ? 'returned' : 'partial_return';

      // Reduce due first, then issue cash/method refund
      const dueOffset = Math.min(sale.due_amount, totalRefund);
      const cashRefund = roundMoney(totalRefund - dueOffset);
      if (dueOffset > 0) {
        db.prepare('UPDATE customers SET current_due = ROUND(MAX(0, current_due - ?), 2) WHERE id = ?').run(dueOffset, sale.customer_id);
      }

      db.prepare('UPDATE sales SET status = ?, due_amount = ROUND(MAX(0, due_amount - ?), 2), payment_status = ? WHERE id = ?').run(
        newStatus,
        dueOffset,
        newStatus === 'returned' ? 'refunded' : sale.due_amount - dueOffset === 0 ? 'paid' : 'partial',
        saleId,
      );

      if (cashRefund > 0) {
        const today = new Date().toISOString().slice(0, 10);
        const payRef = `REF-${Date.now().toString().slice(-6)}`;
        db.prepare(
          `INSERT INTO payments (payment_ref, direction, party_type, party_id, sale_id, method, amount, reference_no, payment_date, notes, created_by)
           VALUES (?, 'out', 'refund', ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(payRef, sale.customer_id, saleId, String(refundMethod || 'Cash'), cashRefund, sale.invoice_no, today, String(notes ?? 'Sale refund'), req.user!.id);

        db.prepare(
          `INSERT INTO transactions (tx_ref, tx_type, category, amount, payment_method, reference_no, party_name, status, description, tx_date, created_by)
           VALUES (?, 'CASH_OUT', 'Sales Refund', ?, ?, ?, 'Customer Refund', 'completed', ?, ?, ?)`,
        ).run(`TX-${Date.now().toString().slice(-6)}`, cashRefund, String(refundMethod || 'Cash'), sale.invoice_no, `Refund for ${sale.invoice_no}`, today, req.user!.id);
      }

      writeAuditLog({
        userId: req.user?.id,
        username: req.user?.username,
        module: 'sales',
        action: 'return',
        entityType: 'sale',
        entityId: saleId,
        details: `Returned ${totalRefund} on ${sale.invoice_no}`,
        ip: req.ip,
      });

      return totalRefund;
    });

    res.json({ ok: true, refundTotal });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Return failed.' });
  }
});

salesAndPurchasesRouter.post('/sales/:id/cancel', requireAuth, requirePermission('sales', 'delete'), (req: AuthenticatedRequest, res) => {
  const saleId = Number(req.params.id);
  try {
    withTransaction(() => {
      const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId) as
        | { id: number; invoice_no: string; customer_id: number; location_id: number; status: string; due_amount: number }
        | undefined;
      if (!sale) throw new Error('Sale not found.');
      if (sale.status === 'cancelled') throw new Error('Sale is already cancelled.');

      const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(saleId) as Array<{
        product_id: number;
        variation_id: number | null;
        quantity: number;
        returned_qty: number;
      }>;
      for (const si of items) {
        const restoreQty = si.quantity - si.returned_qty;
        if (restoreQty <= 0) continue;
        db.prepare(`UPDATE products SET current_stock = current_stock + ?, updated_at = datetime('now') WHERE id = ?`).run(
          restoreQty,
          si.product_id,
        );
        db.prepare(
          `INSERT INTO location_stocks (location_id, product_id, quantity) VALUES (?, ?, ?)
           ON CONFLICT(location_id, product_id) DO UPDATE SET quantity = quantity + ?`,
        ).run(sale.location_id, si.product_id, restoreQty, restoreQty);
        if (si.variation_id) {
          db.prepare('UPDATE product_variations SET stock = stock + ? WHERE id = ?').run(restoreQty, si.variation_id);
        }
        const pRow = db.prepare('SELECT current_stock FROM products WHERE id = ?').get(si.product_id) as { current_stock: number };
        db.prepare(
          `INSERT INTO stock_transactions (product_id, variation_id, location_id, tx_type, quantity_change, balance_after, reference_type, reference_id, reference_no, notes, created_by)
           VALUES (?, ?, ?, 'SALE_RETURN', ?, ?, 'sale_cancel', ?, ?, 'Sale cancelled', ?)`,
        ).run(si.product_id, si.variation_id, sale.location_id, restoreQty, pRow.current_stock, saleId, sale.invoice_no, req.user!.id);
      }

      if (sale.due_amount > 0) {
        db.prepare('UPDATE customers SET current_due = ROUND(MAX(0, current_due - ?), 2) WHERE id = ?').run(sale.due_amount, sale.customer_id);
      }
      db.prepare(`UPDATE sales SET status = 'cancelled', due_amount = 0, payment_status = 'refunded' WHERE id = ?`).run(saleId);
      writeAuditLog({
        userId: req.user?.id,
        username: req.user?.username,
        module: 'sales',
        action: 'cancel',
        entityType: 'sale',
        entityId: saleId,
        details: `Cancelled invoice ${sale.invoice_no}`,
        ip: req.ip,
      });
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Cancellation failed.' });
  }
});

// Purchases
salesAndPurchasesRouter.get('/purchases', requireAuth, requirePermission('purchases', 'view'), (_req, res) => {
  const purchases = db
    .prepare(
      `SELECT p.*, s.name as supplier_name, s.supplier_code, u.full_name as user_name, l.name as location_name
       FROM purchases p
       JOIN suppliers s ON s.id = p.supplier_id
       JOIN users u ON u.id = p.user_id
       JOIN locations l ON l.id = p.location_id
       ORDER BY p.id DESC`,
    )
    .all();
  res.json({ purchases });
});

salesAndPurchasesRouter.get('/purchases/:id', requireAuth, requirePermission('purchases', 'view'), (req, res) => {
  const id = Number(req.params.id);
  const purchase = db
    .prepare(
      `SELECT p.*, s.name as supplier_name, s.phone as supplier_phone, s.address as supplier_address, u.full_name as user_name, l.name as location_name
       FROM purchases p
       JOIN suppliers s ON s.id = p.supplier_id
       JOIN users u ON u.id = p.user_id
       JOIN locations l ON l.id = p.location_id
       WHERE p.id = ?`,
    )
    .get(id);
  if (!purchase) {
    res.status(404).json({ error: 'Purchase not found.' });
    return;
  }
  const items = db
    .prepare(
      `SELECT pi.*, pr.product_code, pr.barcode
       FROM purchase_items pi JOIN products pr ON pr.id = pi.product_id
       WHERE pi.purchase_id = ?`,
    )
    .all(id);
  const payments = db.prepare('SELECT * FROM payments WHERE purchase_id = ?').all(id);
  res.json({ purchase, items, payments });
});

salesAndPurchasesRouter.post('/purchases', requireAuth, requirePermission('purchases', 'add'), (req: AuthenticatedRequest, res) => {
  const { supplierId, locationId, items, discountAmount, paidAmount, paymentMethod, purchaseDate, notes } = req.body ?? {};
  if (!supplierId || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Supplier and at least one purchase item are required.' });
    return;
  }

  try {
    const result = withTransaction(() => {
      const sup = db.prepare('SELECT id, name FROM suppliers WHERE id = ?').get(Number(supplierId)) as
        | { id: number; name: string }
        | undefined;
      if (!sup) throw new Error('Supplier not found.');

      const locId = Number(locationId || 1);
      const pDate = String(purchaseDate || new Date().toISOString().slice(0, 10));
      let subtotal = 0;

      const resolved: Array<{ productId: number; variationId: number | null; productName: string; quantity: number; unitCost: number; totalCost: number }> = [];
      for (const raw of items as Array<Record<string, unknown>>) {
        const pid = Number(raw.productId);
        const qty = Number(raw.quantity);
        const cost = Math.max(0, Number(raw.unitCost));
        if (!pid || qty <= 0) throw new Error('Invalid purchase item quantity.');
        const prod = db.prepare('SELECT id, name FROM products WHERE id = ?').get(pid) as { id: number; name: string } | undefined;
        if (!prod) throw new Error(`Product #${pid} not found.`);
        const totalCost = roundMoney(qty * cost);
        subtotal = roundMoney(subtotal + totalCost);
        resolved.push({
          productId: pid,
          variationId: raw.variationId ? Number(raw.variationId) : null,
          productName: prod.name,
          quantity: qty,
          unitCost: cost,
          totalCost,
        });
      }

      const disc = Math.min(subtotal, Math.max(0, roundMoney(Number(discountAmount || 0))));
      const grandTotal = roundMoney(subtotal - disc);
      const paid = Math.min(grandTotal, Math.max(0, roundMoney(Number(paidAmount || 0))));
      const due = roundMoney(grandTotal - paid);
      const payStatus = due === 0 ? 'paid' : paid > 0 ? 'partial' : 'due';

      const invNo = `PUR-${pDate.replace(/-/g, '')}-${Math.floor(100 + Math.random() * 899)}`;
      const pRes = db
        .prepare(
          `INSERT INTO purchases (invoice_no, supplier_id, user_id, location_id, purchase_date, subtotal, discount_amount, grand_total, paid_amount, due_amount, payment_status, status, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?)`,
        )
        .run(invNo, sup.id, req.user!.id, locId, pDate, subtotal, disc, grandTotal, paid, due, payStatus, String(notes ?? '').trim());
      const purchaseId = Number(pRes.lastInsertRowid);

      const insItem = db.prepare(
        'INSERT INTO purchase_items (purchase_id, product_id, variation_id, product_name, quantity, unit_cost, total_cost) VALUES (?, ?, ?, ?, ?, ?, ?)',
      );
      for (const item of resolved) {
        insItem.run(purchaseId, item.productId, item.variationId, item.productName, item.quantity, item.unitCost, item.totalCost);
        db.prepare(
          `UPDATE products SET current_stock = current_stock + ?, purchase_price = ?, updated_at = datetime('now') WHERE id = ?`,
        ).run(item.quantity, item.unitCost, item.productId);
        db.prepare(
          `INSERT INTO location_stocks (location_id, product_id, quantity) VALUES (?, ?, ?)
           ON CONFLICT(location_id, product_id) DO UPDATE SET quantity = quantity + ?`,
        ).run(locId, item.productId, item.quantity, item.quantity);

        if (item.variationId) {
          db.prepare('UPDATE product_variations SET stock = stock + ?, purchase_price = ? WHERE id = ?').run(
            item.quantity,
            item.unitCost,
            item.variationId,
          );
        }

        const pRow = db.prepare('SELECT current_stock FROM products WHERE id = ?').get(item.productId) as { current_stock: number };
        db.prepare(
          `INSERT INTO stock_transactions (product_id, variation_id, location_id, tx_type, quantity_change, balance_after, reference_type, reference_id, reference_no, notes, created_by)
           VALUES (?, ?, ?, 'PURCHASE_IN', ?, ?, 'purchase', ?, ?, 'Confirmed supplier purchase', ?)`,
        ).run(item.productId, item.variationId, locId, item.quantity, pRow.current_stock, purchaseId, invNo, req.user!.id);
      }

      if (paid > 0) {
        const payRef = `PAY-${Date.now().toString().slice(-7)}`;
        db.prepare(
          `INSERT INTO payments (payment_ref, direction, party_type, party_id, purchase_id, method, amount, reference_no, payment_date, notes, created_by)
           VALUES (?, 'out', 'supplier', ?, ?, ?, ?, ?, ?, 'Purchase payment', ?)`,
        ).run(payRef, sup.id, purchaseId, String(paymentMethod || 'Bank Transfer'), paid, invNo, pDate, req.user!.id);

        db.prepare(
          `INSERT INTO transactions (tx_ref, tx_type, category, amount, payment_method, reference_no, party_name, status, description, tx_date, created_by)
           VALUES (?, 'PAYMENT_SENT', 'Supplier Purchase', ?, ?, ?, ?, 'completed', ?, ?, ?)`,
        ).run(`TX-${Date.now().toString().slice(-7)}`, paid, String(paymentMethod || 'Bank Transfer'), invNo, sup.name, `Purchase ${invNo}`, pDate, req.user!.id);
      }

      if (due > 0) {
        db.prepare('UPDATE suppliers SET current_due = ROUND(current_due + ?, 2) WHERE id = ?').run(due, sup.id);
      }

      writeAuditLog({
        userId: req.user?.id,
        username: req.user?.username,
        module: 'purchases',
        action: 'create',
        entityType: 'purchase',
        entityId: purchaseId,
        details: `Confirmed purchase ${invNo} total ${grandTotal}`,
        ip: req.ip,
      });

      return { purchaseId, invoiceNo: invNo };
    });

    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Purchase failed.' });
  }
});

salesAndPurchasesRouter.post('/purchases/:id/return', requireAuth, requirePermission('purchases', 'edit'), (req: AuthenticatedRequest, res) => {
  const purchaseId = Number(req.params.id);
  const { items, notes } = req.body ?? {};
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Select items to return to supplier.' });
    return;
  }

  try {
    withTransaction(() => {
      const pur = db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId) as
        | { id: number; invoice_no: string; supplier_id: number; location_id: number; due_amount: number }
        | undefined;
      if (!pur) throw new Error('Purchase not found.');

      let returnTotal = 0;
      for (const r of items as Array<{ purchaseItemId: number; returnQty: number }>) {
        const pi = db.prepare('SELECT * FROM purchase_items WHERE id = ? AND purchase_id = ?').get(Number(r.purchaseItemId), purchaseId) as
          | { id: number; product_id: number; variation_id: number | null; quantity: number; returned_qty: number; unit_cost: number }
          | undefined;
        if (!pi) throw new Error('Purchase item not found.');
        const qty = Number(r.returnQty);
        if (qty <= 0 || qty > pi.quantity - pi.returned_qty) throw new Error('Invalid return quantity.');

        const prod = db.prepare('SELECT current_stock FROM products WHERE id = ?').get(pi.product_id) as { current_stock: number };
        if (prod.current_stock < qty) throw new Error('Insufficient stock on hand to return to supplier.');

        returnTotal = roundMoney(returnTotal + qty * pi.unit_cost);
        db.prepare('UPDATE purchase_items SET returned_qty = returned_qty + ? WHERE id = ?').run(qty, pi.id);
        db.prepare(`UPDATE products SET current_stock = current_stock - ?, updated_at = datetime('now') WHERE id = ?`).run(
          qty,
          pi.product_id,
        );
        db.prepare(
          `UPDATE location_stocks SET quantity = MAX(0, quantity - ?) WHERE location_id = ? AND product_id = ?`,
        ).run(qty, pur.location_id, pi.product_id);

        const nextProd = db.prepare('SELECT current_stock FROM products WHERE id = ?').get(pi.product_id) as { current_stock: number };
        db.prepare(
          `INSERT INTO stock_transactions (product_id, variation_id, location_id, tx_type, quantity_change, balance_after, reference_type, reference_id, reference_no, notes, created_by)
           VALUES (?, ?, ?, 'PURCHASE_RETURN', ?, ?, 'purchase_return', ?, ?, ?, ?)`,
        ).run(pi.product_id, pi.variation_id, pur.location_id, -qty, nextProd.current_stock, purchaseId, pur.invoice_no, String(notes ?? 'Purchase return'), req.user!.id);
      }

      const dueOffset = Math.min(pur.due_amount, returnTotal);
      if (dueOffset > 0) {
        db.prepare('UPDATE suppliers SET current_due = ROUND(MAX(0, current_due - ?), 2) WHERE id = ?').run(dueOffset, pur.supplier_id);
      }
      const rem = db.prepare('SELECT COUNT(*) as c FROM purchase_items WHERE purchase_id = ? AND quantity > returned_qty').get(purchaseId) as { c: number };
      db.prepare('UPDATE purchases SET status = ?, due_amount = ROUND(MAX(0, due_amount - ?), 2) WHERE id = ?').run(
        rem.c === 0 ? 'returned' : 'partial_return',
        dueOffset,
        purchaseId,
      );
      writeAuditLog({
        userId: req.user?.id,
        username: req.user?.username,
        module: 'purchases',
        action: 'return',
        entityType: 'purchase',
        entityId: purchaseId,
        details: `Returned ${returnTotal} on ${pur.invoice_no}`,
        ip: req.ip,
      });
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Purchase return failed.' });
  }
});
