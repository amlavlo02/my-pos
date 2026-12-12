import net from 'node:net';
import { Router } from 'express';
import { db, withTransaction } from '../db.ts';
import { type AuthenticatedRequest, requireAuth, requirePermission, writeAuditLog } from '../auth.ts';
import { canTransitionDoDi, canTransitionToTi, type DoDiStatus, roundMoney, type ToTiStatus } from '../../src/utils/posCalculations.ts';

export const operationsAndReportsRouter = Router();

function isPrivateOrBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower === '127.0.0.1' || lower === '::1' || lower === '0.0.0.0' || lower.endsWith('.local')) {
    return true;
  }
  if (net.isIPv4(lower)) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
  }
  return false;
}

// Transactions (including DO-DI & TO-TI)
operationsAndReportsRouter.get('/transactions', requireAuth, requirePermission('transactions', 'view'), (_req, res) => {
  const transactions = db
    .prepare(
      `SELECT t.*, lf.name as from_location_name, lt.name as to_location_name, u.username as created_by_name
       FROM transactions t
       LEFT JOIN locations lf ON lf.id = t.location_from_id
       LEFT JOIN locations lt ON lt.id = t.location_to_id
       LEFT JOIN users u ON u.id = t.created_by
       ORDER BY t.id DESC LIMIT 300`,
    )
    .all();
  const txItems = db
    .prepare(
      `SELECT ti.*, p.name as product_name, p.product_code
       FROM transaction_items ti JOIN products p ON p.id = ti.product_id`,
    )
    .all() as Array<{ transaction_id: number }>;
  const itemsMap: Record<number, unknown[]> = {};
  for (const it of txItems) {
    if (!itemsMap[it.transaction_id]) itemsMap[it.transaction_id] = [];
    itemsMap[it.transaction_id].push(it);
  }
  res.json({
    transactions: (transactions as Array<{ id: number }>).map((t) => ({
      ...t,
      items: itemsMap[t.id] || [],
    })),
  });
});

operationsAndReportsRouter.post('/transactions', requireAuth, requirePermission('transactions', 'add'), (req: AuthenticatedRequest, res) => {
  const { txType, category, amount, paymentMethod, referenceNo, partyName, locationFromId, locationToId, description, txDate, items } =
    req.body ?? {};

  const allowedTypes = ['CASH_IN', 'CASH_OUT', 'DEPOSIT', 'WITHDRAWAL', 'PAYMENT_RECEIVED', 'PAYMENT_SENT', 'DO_DI', 'TO_TI'];
  if (!allowedTypes.includes(txType)) {
    res.status(400).json({ error: 'Invalid transaction type.' });
    return;
  }

  const amt = roundMoney(Number(amount || 0));
  if (amt < 0) {
    res.status(400).json({ error: 'Amount cannot be negative.' });
    return;
  }

  const workflowCode = txType === 'DO_DI' ? 'DO_ISSUED' : txType === 'TO_TI' ? 'TO_REQUESTED' : '';
  const status = workflowCode || 'completed';
  const ref = `TX-${Date.now().toString().slice(-7)}`;
  const dateStr = String(txDate || new Date().toISOString().slice(0, 10));

  try {
    const txId = withTransaction(() => {
      let computedAmt = amt;
      const itemList = Array.isArray(items) ? (items as Array<{ productId: number; quantity: number; unitPrice: number }>) : [];
      if ((txType === 'DO_DI' || txType === 'TO_TI') && itemList.length > 0 && amt === 0) {
        computedAmt = roundMoney(itemList.reduce((acc, i) => acc + Number(i.quantity) * Number(i.unitPrice || 0), 0));
      }

      const result = db
        .prepare(
          `INSERT INTO transactions (tx_ref, tx_type, workflow_code, category, amount, payment_method, reference_no, party_name, location_from_id, location_to_id, status, description, tx_date, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          ref,
          txType,
          workflowCode,
          String(category || txType).trim(),
          computedAmt,
          String(paymentMethod || 'Cash').trim(),
          String(referenceNo || ref).trim(),
          String(partyName || '').trim(),
          locationFromId ? Number(locationFromId) : null,
          locationToId ? Number(locationToId) : null,
          status,
          String(description || '').trim(),
          dateStr,
          req.user!.id,
        );
      const id = Number(result.lastInsertRowid);

      const insItem = db.prepare('INSERT INTO transaction_items (transaction_id, product_id, quantity, unit_price) VALUES (?, ?, ?, ?)');
      for (const it of itemList) {
        if (it.productId && Number(it.quantity) > 0) {
          insItem.run(id, Number(it.productId), Number(it.quantity), Number(it.unitPrice || 0));
        }
      }

      writeAuditLog({
        userId: req.user?.id,
        username: req.user?.username,
        module: 'transactions',
        action: 'create',
        entityType: 'transaction',
        entityId: id,
        details: `Created ${txType} transaction ${ref}`,
        ip: req.ip,
      });
      return id;
    });
    res.status(201).json({ id: txId, txRef: ref });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Transaction failed.' });
  }
});

operationsAndReportsRouter.post('/transactions/:id/workflow', requireAuth, requirePermission('transactions', 'approve'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const { nextStage } = req.body ?? {};
  try {
    withTransaction(() => {
      const tx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id) as
        | {
            id: number;
            tx_ref: string;
            tx_type: string;
            workflow_code: string;
            location_from_id: number | null;
            location_to_id: number | null;
          }
        | undefined;
      if (!tx) throw new Error('Transaction not found.');

      if (tx.tx_type === 'DO_DI') {
        if (!canTransitionDoDi(tx.workflow_code as DoDiStatus, nextStage as DoDiStatus)) {
          throw new Error(`Invalid DO-DI transition from ${tx.workflow_code} to ${nextStage}.`);
        }
      } else if (tx.tx_type === 'TO_TI') {
        if (!canTransitionToTi(tx.workflow_code as ToTiStatus, nextStage as ToTiStatus)) {
          throw new Error(`Invalid TO-TI transition from ${tx.workflow_code} to ${nextStage}.`);
        }
      } else {
        throw new Error('Workflow transitions apply only to DO-DI and TO-TI transactions.');
      }

      const items = db.prepare('SELECT * FROM transaction_items WHERE transaction_id = ?').all(id) as Array<{
        product_id: number;
        quantity: number;
      }>;

      if (nextStage === 'DI_DISPATCHED' || nextStage === 'TI_IN_TRANSIT') {
        const fromLoc = tx.location_from_id || 2;
        for (const it of items) {
          const row = db
            .prepare('SELECT quantity FROM location_stocks WHERE location_id = ? AND product_id = ?')
            .get(fromLoc, it.product_id) as { quantity: number } | undefined;
          const avail = row ? row.quantity : 0;
          if (avail < it.quantity) {
            throw new Error(`Insufficient source stock for product #${it.product_id} (${avail} available).`);
          }
          db.prepare('UPDATE location_stocks SET quantity = quantity - ? WHERE location_id = ? AND product_id = ?').run(
            it.quantity,
            fromLoc,
            it.product_id,
          );
          db.prepare(
            `INSERT INTO stock_transactions (product_id, location_id, tx_type, quantity_change, balance_after, reference_type, reference_id, reference_no, notes, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            it.product_id,
            fromLoc,
            tx.tx_type === 'DO_DI' ? 'DO_DISPATCH' : 'TRANSFER_OUT',
            -it.quantity,
            avail - it.quantity,
            tx.tx_type,
            id,
            tx.tx_ref,
            `${tx.tx_type} dispatched (${nextStage})`,
            req.user!.id,
          );
        }
      }

      if (nextStage === 'DI_RECEIVED' || nextStage === 'TI_RECEIVED') {
        const toLoc = tx.location_to_id || 1;
        for (const it of items) {
          const row = db
            .prepare('SELECT quantity FROM location_stocks WHERE location_id = ? AND product_id = ?')
            .get(toLoc, it.product_id) as { quantity: number } | undefined;
          const prev = row ? row.quantity : 0;
          db.prepare(
            `INSERT INTO location_stocks (location_id, product_id, quantity) VALUES (?, ?, ?)
             ON CONFLICT(location_id, product_id) DO UPDATE SET quantity = quantity + ?`,
          ).run(toLoc, it.product_id, it.quantity, it.quantity);

          if (toLoc === 1) {
            db.prepare(`UPDATE products SET current_stock = ?, updated_at = datetime('now') WHERE id = ?`).run(
              prev + it.quantity,
              it.product_id,
            );
          }

          db.prepare(
            `INSERT INTO stock_transactions (product_id, location_id, tx_type, quantity_change, balance_after, reference_type, reference_id, reference_no, notes, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            it.product_id,
            toLoc,
            tx.tx_type === 'DO_DI' ? 'DI_RECEIVE' : 'TRANSFER_IN',
            it.quantity,
            prev + it.quantity,
            tx.tx_type,
            id,
            tx.tx_ref,
            `${tx.tx_type} received (${nextStage})`,
            req.user!.id,
          );
        }
      }

      db.prepare('UPDATE transactions SET workflow_code = ?, status = ? WHERE id = ?').run(nextStage, nextStage, id);
      writeAuditLog({
        userId: req.user?.id,
        username: req.user?.username,
        module: 'transactions',
        action: 'workflow_update',
        entityType: 'transaction',
        entityId: id,
        details: `${tx.tx_ref} transitioned to ${nextStage}`,
        ip: req.ip,
      });
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Workflow transition failed.' });
  }
});

// Payments & Payment Methods
operationsAndReportsRouter.get('/payment-methods', requireAuth, (_req, res) => {
  const methods = db.prepare('SELECT * FROM payment_methods ORDER BY id ASC').all();
  res.json({ methods });
});

operationsAndReportsRouter.post('/payment-methods', requireAuth, requirePermission('payments', 'configure'), (req, res) => {
  const { name, type, accountLabel } = req.body ?? {};
  if (!name || !['cash', 'card', 'bank', 'mfs'].includes(type)) {
    res.status(400).json({ error: 'Valid payment method name and type (cash, card, bank, mfs) required.' });
    return;
  }
  const resPM = db
    .prepare('INSERT INTO payment_methods (name, type, account_label, is_active) VALUES (?, ?, ?, 1)')
    .run(String(name).trim(), type, String(accountLabel ?? '').trim());
  res.status(201).json({ id: Number(resPM.lastInsertRowid) });
});

operationsAndReportsRouter.put('/payment-methods/:id', requireAuth, requirePermission('payments', 'configure'), (req, res) => {
  const id = Number(req.params.id);
  const { name, type, accountLabel, isActive } = req.body ?? {};
  db.prepare(
    `UPDATE payment_methods SET
      name = COALESCE(?, name),
      type = COALESCE(?, type),
      account_label = COALESCE(?, account_label),
      is_active = COALESCE(?, is_active)
     WHERE id = ?`,
  ).run(
    name ? String(name).trim() : null,
    ['cash', 'card', 'bank', 'mfs'].includes(type) ? type : null,
    accountLabel !== undefined ? String(accountLabel).trim() : null,
    isActive !== undefined ? (isActive ? 1 : 0) : null,
    id,
  );
  res.json({ ok: true });
});

operationsAndReportsRouter.get('/payments', requireAuth, requirePermission('payments', 'view'), (_req, res) => {
  const payments = db
    .prepare(
      `SELECT p.*, u.username as created_by_name
       FROM payments p LEFT JOIN users u ON u.id = p.created_by
       ORDER BY p.id DESC LIMIT 300`,
    )
    .all();
  res.json({ payments });
});

// Expenses
operationsAndReportsRouter.get('/expenses', requireAuth, requirePermission('expenses', 'view'), (_req, res) => {
  const expenses = db
    .prepare(
      `SELECT e.*, u.username as created_by_name
       FROM expenses e LEFT JOIN users u ON u.id = e.created_by
       ORDER BY e.expense_date DESC, e.id DESC`,
    )
    .all();
  res.json({ expenses });
});

operationsAndReportsRouter.post('/expenses', requireAuth, requirePermission('expenses', 'add'), (req: AuthenticatedRequest, res) => {
  const { category, amount, expenseDate, paymentMethod, description } = req.body ?? {};
  const amt = roundMoney(Number(amount || 0));
  if (!category || amt <= 0) {
    res.status(400).json({ error: 'Expense category and positive amount are required.' });
    return;
  }
  const ref = `EXP-${Date.now().toString().slice(-7)}`;
  const dateStr = String(expenseDate || new Date().toISOString().slice(0, 10));
  const id = withTransaction(() => {
    const resExp = db
      .prepare(
        `INSERT INTO expenses (expense_ref, category, amount, expense_date, payment_method, description, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(ref, String(category).trim(), amt, dateStr, String(paymentMethod || 'Cash'), String(description ?? '').trim(), req.user!.id);

    db.prepare(
      `INSERT INTO transactions (tx_ref, tx_type, category, amount, payment_method, reference_no, party_name, status, description, tx_date, created_by)
       VALUES (?, 'CASH_OUT', ?, ?, ?, ?, 'Operating Expense', 'completed', ?, ?, ?)`,
    ).run(`TX-${Date.now().toString().slice(-7)}`, amt, String(paymentMethod || 'Cash'), ref, String(category).trim(), String(description ?? ''), dateStr, req.user!.id);

    writeAuditLog({
      userId: req.user?.id,
      username: req.user?.username,
      module: 'expenses',
      action: 'create',
      entityType: 'expense',
      entityId: Number(resExp.lastInsertRowid),
      details: `Added expense ${ref} (${amt})`,
      ip: req.ip,
    });
    return Number(resExp.lastInsertRowid);
  });
  res.status(201).json({ id, expenseRef: ref });
});

operationsAndReportsRouter.put('/expenses/:id', requireAuth, requirePermission('expenses', 'edit'), (req, res) => {
  const id = Number(req.params.id);
  const { category, amount, expenseDate, paymentMethod, description } = req.body ?? {};
  db.prepare(
    `UPDATE expenses SET
      category = COALESCE(?, category),
      amount = COALESCE(?, amount),
      expense_date = COALESCE(?, expense_date),
      payment_method = COALESCE(?, payment_method),
      description = COALESCE(?, description)
     WHERE id = ?`,
  ).run(
    category ? String(category).trim() : null,
    amount !== undefined && Number(amount) > 0 ? roundMoney(Number(amount)) : null,
    expenseDate ? String(expenseDate) : null,
    paymentMethod ? String(paymentMethod) : null,
    description !== undefined ? String(description).trim() : null,
    id,
  );
  res.json({ ok: true });
});

operationsAndReportsRouter.delete('/expenses/:id', requireAuth, requirePermission('expenses', 'delete'), (req, res) => {
  db.prepare('DELETE FROM expenses WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// Damage Management
operationsAndReportsRouter.get('/damages', requireAuth, requirePermission('damages', 'view'), (_req, res) => {
  const damages = db
    .prepare(
      `SELECT d.*, p.name as product_name, p.product_code, l.name as location_name, e.name as staff_name, u.username as approved_by_name
       FROM damages d
       JOIN products p ON p.id = d.product_id
       JOIN locations l ON l.id = d.location_id
       LEFT JOIN employees e ON e.id = d.staff_id
       LEFT JOIN users u ON u.id = d.approved_by
       ORDER BY d.id DESC`,
    )
    .all();
  res.json({ damages });
});

operationsAndReportsRouter.post('/damages', requireAuth, requirePermission('damages', 'add'), (req: AuthenticatedRequest, res) => {
  const { productId, variationId, locationId, quantity, reason, damageDate, staffId } = req.body ?? {};
  const pid = Number(productId);
  const qty = Number(quantity);
  if (!pid || qty <= 0 || !reason) {
    res.status(400).json({ error: 'Product, positive quantity, and reason are required.' });
    return;
  }
  const prod = db.prepare('SELECT id, purchase_price, current_stock FROM products WHERE id = ?').get(pid) as
    | { id: number; purchase_price: number; current_stock: number }
    | undefined;
  if (!prod) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  const dmgAmt = roundMoney(prod.purchase_price * qty);
  const ref = `DMG-${Date.now().toString().slice(-6)}`;
  const resDmg = db
    .prepare(
      `INSERT INTO damages (damage_ref, product_id, variation_id, location_id, quantity, damage_amount, reason, damage_date, staff_id, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    )
    .run(
      ref,
      pid,
      variationId ? Number(variationId) : null,
      Number(locationId || 1),
      qty,
      dmgAmt,
      String(reason).trim(),
      String(damageDate || new Date().toISOString().slice(0, 10)),
      staffId ? Number(staffId) : null,
      req.user!.id,
    );
  res.status(201).json({ id: Number(resDmg.lastInsertRowid), damageRef: ref });
});

operationsAndReportsRouter.post('/damages/:id/approve', requireAuth, requirePermission('damages', 'approve'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  try {
    withTransaction(() => {
      const dmg = db.prepare('SELECT * FROM damages WHERE id = ?').get(id) as
        | { id: number; damage_ref: string; product_id: number; variation_id: number | null; location_id: number; quantity: number; status: string }
        | undefined;
      if (!dmg) throw new Error('Damage entry not found.');
      if (dmg.status !== 'pending') throw new Error(`Damage entry is already ${dmg.status}.`);

      const prod = db.prepare('SELECT name, current_stock FROM products WHERE id = ?').get(dmg.product_id) as {
        name: string;
        current_stock: number;
      };
      if (prod.current_stock < dmg.quantity) {
        throw new Error(`Insufficient stock (${prod.current_stock}) to deduct ${dmg.quantity} damaged units.`);
      }

      const nextStock = prod.current_stock - dmg.quantity;
      db.prepare(`UPDATE products SET current_stock = ?, updated_at = datetime('now') WHERE id = ?`).run(nextStock, dmg.product_id);
      db.prepare('UPDATE location_stocks SET quantity = MAX(0, quantity - ?) WHERE location_id = ? AND product_id = ?').run(
        dmg.quantity,
        dmg.location_id,
        dmg.product_id,
      );
      if (dmg.variation_id) {
        db.prepare('UPDATE product_variations SET stock = MAX(0, stock - ?) WHERE id = ?').run(dmg.quantity, dmg.variation_id);
      }

      db.prepare(
        `INSERT INTO stock_transactions (product_id, variation_id, location_id, tx_type, quantity_change, balance_after, reference_type, reference_id, reference_no, notes, created_by)
         VALUES (?, ?, ?, 'DAMAGE_OUT', ?, ?, 'damage', ?, ?, 'Approved damage deduction', ?)`,
      ).run(dmg.product_id, dmg.variation_id, dmg.location_id, -dmg.quantity, nextStock, dmg.id, dmg.damage_ref, req.user!.id);

      db.prepare(`UPDATE damages SET status = 'approved', approved_by = ? WHERE id = ?`).run(req.user!.id, id);
      writeAuditLog({
        userId: req.user?.id,
        username: req.user?.username,
        module: 'damages',
        action: 'approve',
        entityType: 'damage',
        entityId: id,
        details: `Approved damage ${dmg.damage_ref} (${dmg.quantity} units)`,
        ip: req.ip,
      });
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Approval failed.' });
  }
});

operationsAndReportsRouter.post('/damages/:id/reject', requireAuth, requirePermission('damages', 'approve'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  db.prepare(`UPDATE damages SET status = 'rejected', approved_by = ? WHERE id = ? AND status = 'pending'`).run(req.user!.id, id);
  res.json({ ok: true });
});

// Staff & Attendance
operationsAndReportsRouter.get('/staff', requireAuth, requirePermission('staff', 'view'), (_req, res) => {
  const staff = db.prepare('SELECT * FROM employees ORDER BY id DESC').all();
  res.json({ staff });
});

operationsAndReportsRouter.post('/staff', requireAuth, requirePermission('staff', 'add'), (req: AuthenticatedRequest, res) => {
  const { name, phone, email, address, designation, joiningDate, salary, photoUrl } = req.body ?? {};
  if (!name || !String(name).trim()) {
    res.status(400).json({ error: 'Staff name is required.' });
    return;
  }
  const code = `EMP-${Date.now().toString().slice(-4)}`;
  const resStaff = db
    .prepare(
      `INSERT INTO employees (emp_code, name, phone, email, address, designation, joining_date, salary, photo_url, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
    )
    .run(
      code,
      String(name).trim(),
      String(phone ?? '').trim(),
      String(email ?? '').trim(),
      String(address ?? '').trim(),
      String(designation ?? 'Staff').trim(),
      String(joiningDate || new Date().toISOString().slice(0, 10)),
      Math.max(0, Number(salary || 0)),
      String(photoUrl ?? '').trim(),
    );
  writeAuditLog({
    userId: req.user?.id,
    username: req.user?.username,
    module: 'staff',
    action: 'create',
    entityType: 'employee',
    entityId: Number(resStaff.lastInsertRowid),
    details: `Added staff ${name}`,
    ip: req.ip,
  });
  res.status(201).json({ id: Number(resStaff.lastInsertRowid), empCode: code });
});

operationsAndReportsRouter.put('/staff/:id', requireAuth, requirePermission('staff', 'edit'), (req, res) => {
  const id = Number(req.params.id);
  const { name, phone, email, address, designation, joiningDate, salary, photoUrl, status } = req.body ?? {};
  db.prepare(
    `UPDATE employees SET
      name = COALESCE(?, name),
      phone = COALESCE(?, phone),
      email = COALESCE(?, email),
      address = COALESCE(?, address),
      designation = COALESCE(?, designation),
      joining_date = COALESCE(?, joining_date),
      salary = COALESCE(?, salary),
      photo_url = COALESCE(?, photo_url),
      status = COALESCE(?, status)
     WHERE id = ?`,
  ).run(
    name ? String(name).trim() : null,
    phone !== undefined ? String(phone).trim() : null,
    email !== undefined ? String(email).trim() : null,
    address !== undefined ? String(address).trim() : null,
    designation ? String(designation).trim() : null,
    joiningDate ? String(joiningDate) : null,
    salary !== undefined ? Math.max(0, Number(salary)) : null,
    photoUrl !== undefined ? String(photoUrl).trim() : null,
    status === 'active' || status === 'inactive' ? status : null,
    id,
  );
  res.json({ ok: true });
});

operationsAndReportsRouter.delete('/staff/:id', requireAuth, requirePermission('staff', 'delete'), (req, res) => {
  db.prepare(`UPDATE employees SET status = 'inactive' WHERE id = ?`).run(Number(req.params.id));
  res.json({ ok: true });
});

operationsAndReportsRouter.get('/attendance', requireAuth, requirePermission('attendance', 'view'), (req, res) => {
  const date = req.query.date ? String(req.query.date) : null;
  const rows = date
    ? db
        .prepare(
          `SELECT a.*, e.name as employee_name, e.emp_code, e.designation
           FROM attendance a JOIN employees e ON e.id = a.employee_id
           WHERE a.attendance_date = ? ORDER BY e.name ASC`,
        )
        .all(date)
    : db
        .prepare(
          `SELECT a.*, e.name as employee_name, e.emp_code, e.designation
           FROM attendance a JOIN employees e ON e.id = a.employee_id
           ORDER BY a.attendance_date DESC, e.name ASC LIMIT 300`,
        )
        .all();
  res.json({ attendance: rows });
});

operationsAndReportsRouter.post('/attendance/mark', requireAuth, requirePermission('attendance', 'add'), (req: AuthenticatedRequest, res) => {
  const { employeeId, attendanceDate, checkIn, checkOut, status, notes } = req.body ?? {};
  const empId = Number(employeeId);
  const dateStr = String(attendanceDate || new Date().toISOString().slice(0, 10));
  const st = ['present', 'absent', 'late', 'leave'].includes(status) ? status : 'present';

  if (!empId) {
    res.status(400).json({ error: 'Employee is required.' });
    return;
  }

  const nowTime = new Date().toTimeString().slice(0, 5);
  db.prepare(
    `INSERT INTO attendance (employee_id, attendance_date, check_in, check_out, status, notes)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(employee_id, attendance_date) DO UPDATE SET
       check_in = CASE WHEN excluded.check_in != '' THEN excluded.check_in ELSE attendance.check_in END,
       check_out = CASE WHEN excluded.check_out != '' THEN excluded.check_out ELSE attendance.check_out END,
       status = excluded.status,
       notes = excluded.notes`,
  ).run(
    empId,
    dateStr,
    checkIn ?? (st === 'present' || st === 'late' ? nowTime : ''),
    checkOut ?? '',
    st,
    String(notes ?? '').trim(),
  );

  writeAuditLog({
    userId: req.user?.id,
    username: req.user?.username,
    module: 'attendance',
    action: 'mark',
    entityType: 'employee',
    entityId: empId,
    details: `Marked ${st} on ${dateStr}`,
    ip: req.ip,
  });
  res.json({ ok: true });
});

// Reward Points
operationsAndReportsRouter.get('/rewards', requireAuth, requirePermission('rewards', 'view'), (_req, res) => {
  const ledger = db
    .prepare(
      `SELECT rp.*, c.name as customer_name, c.customer_code, c.phone
       FROM reward_points rp JOIN customers c ON c.id = rp.customer_id
       ORDER BY rp.id DESC LIMIT 200`,
    )
    .all();
  const customers = db
    .prepare('SELECT id, customer_code, name, phone, customer_type, reward_points FROM customers WHERE is_walk_in = 0 ORDER BY reward_points DESC')
    .all();
  res.json({ ledger, customers });
});

operationsAndReportsRouter.post('/rewards/adjust', requireAuth, requirePermission('rewards', 'add'), (req: AuthenticatedRequest, res) => {
  const { customerId, txType, points, description } = req.body ?? {};
  const cid = Number(customerId);
  const pts = Math.floor(Number(points || 0));
  if (!cid || pts === 0 || !['earn', 'redeem', 'adjust'].includes(txType)) {
    res.status(400).json({ error: 'Valid customer, type, and non-zero points required.' });
    return;
  }
  try {
    withTransaction(() => {
      const c = db.prepare('SELECT id, name, reward_points, is_walk_in FROM customers WHERE id = ?').get(cid) as
        | { id: number; name: string; reward_points: number; is_walk_in: number }
        | undefined;
      if (!c || c.is_walk_in) throw new Error('Registered customer required.');
      const delta = txType === 'redeem' ? -Math.abs(pts) : txType === 'earn' ? Math.abs(pts) : pts;
      const next = c.reward_points + delta;
      if (next < 0) throw new Error('Insufficient reward points balance.');
      db.prepare('UPDATE customers SET reward_points = ? WHERE id = ?').run(next, cid);
      db.prepare(
        `INSERT INTO reward_points (customer_id, tx_type, points, balance_after, description)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(cid, txType, delta, next, String(description || 'Manual adjustment').trim());
      writeAuditLog({
        userId: req.user?.id,
        username: req.user?.username,
        module: 'rewards',
        action: txType,
        entityType: 'customer',
        entityId: cid,
        details: `${txType} ${delta} pts for ${c.name}`,
        ip: req.ip,
      });
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Reward adjustment failed.' });
  }
});

// SMS Management (Real Configurable HTTP Gateway — never fakes delivery success!)
operationsAndReportsRouter.get('/sms/logs', requireAuth, requirePermission('sms', 'view'), (_req, res) => {
  const logs = db.prepare('SELECT * FROM sms_logs ORDER BY id DESC LIMIT 200').all();
  res.json({ logs });
});

operationsAndReportsRouter.post('/sms/send', requireAuth, requirePermission('sms', 'add'), async (req: AuthenticatedRequest, res) => {
  const { recipients, smsType, message } = req.body ?? {};
  const list = Array.isArray(recipients) ? (recipients as Array<{ phone: string; name?: string }>) : [];
  if (list.length === 0 || !message || !String(message).trim()) {
    res.status(400).json({ error: 'At least one recipient phone number and message text are required.' });
    return;
  }

  const gatewayUrlRow = db.prepare(`SELECT value FROM settings WHERE key = 'sms_gateway_url'`).get() as { value: string } | undefined;
  const apiKeyRow = db.prepare(`SELECT value FROM settings WHERE key = 'sms_api_key'`).get() as { value: string } | undefined;
  const senderRow = db.prepare(`SELECT value FROM settings WHERE key = 'sms_sender_id'`).get() as { value: string } | undefined;
  const providerRow = db.prepare(`SELECT value FROM settings WHERE key = 'sms_provider_name'`).get() as { value: string } | undefined;

  const gatewayUrl = gatewayUrlRow?.value?.trim() || '';
  const apiKey = apiKeyRow?.value?.trim() || '';
  const senderId = senderRow?.value?.trim() || 'ALPHAPOS';
  const provider = providerRow?.value?.trim() || 'Configured Gateway';
  const validType = ['promotional', 'sales', 'customer_notification', 'payment', 'due_reminder', 'bulk'].includes(smsType)
    ? smsType
    : 'customer_notification';

  if (!gatewayUrl) {
    for (const r of list) {
      db.prepare(
        `INSERT INTO sms_logs (recipient_phone, recipient_name, sms_type, message, gateway_provider, status, provider_response, created_by)
         VALUES (?, ?, ?, ?, 'Unconfigured', 'unconfigured', 'SMS Gateway URL is not configured in Settings / SMS Configuration.', ?)`,
      ).run(String(r.phone).trim(), String(r.name ?? '').trim(), validType, String(message).trim(), req.user!.id);
    }
    res.status(400).json({
      error: 'SMS Gateway URL is not configured. Configure a live HTTP SMS gateway endpoint and API key first. No fake delivery was recorded.',
    });
    return;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(gatewayUrl);
    if (!['https:', 'http:'].includes(parsedUrl.protocol) || isPrivateOrBlockedHost(parsedUrl.hostname)) {
      throw new Error('Gateway URL must be a public http/https endpoint.');
    }
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid SMS gateway URL.' });
    return;
  }

  let sentCount = 0;
  let failedCount = 0;

  for (const r of list) {
    const phone = String(r.phone).trim();
    try {
      const response = await fetch(parsedUrl.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          to: phone,
          senderId,
          message: String(message).trim(),
          type: validType,
        }),
        signal: AbortSignal.timeout(8000),
      });
      const respText = await response.text();
      const status = response.ok ? 'sent' : 'failed';
      if (response.ok) sentCount++;
      else failedCount++;

      db.prepare(
        `INSERT INTO sms_logs (recipient_phone, recipient_name, sms_type, message, gateway_provider, status, provider_response, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(phone, String(r.name ?? '').trim(), validType, String(message).trim(), provider, status, respText.slice(0, 500), req.user!.id);
    } catch (err) {
      failedCount++;
      db.prepare(
        `INSERT INTO sms_logs (recipient_phone, recipient_name, sms_type, message, gateway_provider, status, provider_response, created_by)
         VALUES (?, ?, ?, ?, ?, 'failed', ?, ?)`,
      ).run(
        phone,
        String(r.name ?? '').trim(),
        validType,
        String(message).trim(),
        provider,
        err instanceof Error ? err.message : 'Gateway request failed',
        req.user!.id,
      );
    }
  }

  writeAuditLog({
    userId: req.user?.id,
    username: req.user?.username,
    module: 'sms',
    action: 'send',
    entityType: 'sms_batch',
    entityId: `${sentCount}/${list.length}`,
    details: `Dispatched ${sentCount} sent, ${failedCount} failed via ${provider}`,
    ip: req.ip,
  });

  res.json({ sentCount, failedCount });
});

// Comprehensive Reports
operationsAndReportsRouter.get('/reports', requireAuth, requirePermission('reports', 'view'), (req, res) => {
  const type = String(req.query.type || 'daily_sales');
  const from = String(req.query.from || '2000-01-01');
  const to = String(req.query.to || '2099-12-31');
  const search = String(req.query.search || '').trim().toLowerCase();

  let rows: unknown[] = [];

  switch (type) {
    case 'daily_sales':
      rows = db
        .prepare(
          `SELECT s.sale_date as date, COUNT(*) as invoices, SUM(s.subtotal) as subtotal, SUM(s.discount_amount) as discount,
            SUM(s.tax_amount) as tax, SUM(s.grand_total) as grand_total, SUM(s.paid_amount) as paid, SUM(s.due_amount) as due
           FROM sales s WHERE s.status != 'cancelled' AND s.sale_date BETWEEN ? AND ?
           GROUP BY s.sale_date ORDER BY s.sale_date DESC`,
        )
        .all(from, to);
      break;
    case 'monthly_sales':
      rows = db
        .prepare(
          `SELECT substr(s.sale_date, 1, 7) as month, COUNT(*) as invoices, SUM(s.grand_total) as grand_total,
            SUM(s.paid_amount) as paid, SUM(s.due_amount) as due
           FROM sales s WHERE s.status != 'cancelled' AND s.sale_date BETWEEN ? AND ?
           GROUP BY substr(s.sale_date, 1, 7) ORDER BY month DESC`,
        )
        .all(from, to);
      break;
    case 'product_sales':
    case 'trending_products':
      rows = db
        .prepare(
          `SELECT p.product_code, p.name as product_name, c.name as category_name,
            SUM(si.quantity - si.returned_qty) as qty_sold, SUM(si.total_price) as revenue,
            SUM((si.unit_price - si.cost_price) * (si.quantity - si.returned_qty)) as profit
           FROM sale_items si
           JOIN products p ON p.id = si.product_id
           JOIN categories c ON c.id = p.category_id
           JOIN sales s ON s.id = si.sale_id
           WHERE s.status != 'cancelled' AND s.sale_date BETWEEN ? AND ?
           GROUP BY p.id ORDER BY qty_sold DESC`,
        )
        .all(from, to);
      break;
    case 'category_sales':
      rows = db
        .prepare(
          `SELECT c.name as category_name, COUNT(DISTINCT s.id) as orders,
            SUM(si.quantity - si.returned_qty) as units_sold, SUM(si.total_price) as revenue
           FROM sale_items si
           JOIN products p ON p.id = si.product_id
           JOIN categories c ON c.id = p.category_id
           JOIN sales s ON s.id = si.sale_id
           WHERE s.status != 'cancelled' AND s.sale_date BETWEEN ? AND ?
           GROUP BY c.id ORDER BY revenue DESC`,
        )
        .all(from, to);
      break;
    case 'customer_sales':
      rows = db
        .prepare(
          `SELECT c.customer_code, c.name as customer_name, c.phone, COUNT(s.id) as orders,
            SUM(s.grand_total) as total_purchased, SUM(s.paid_amount) as total_paid, c.current_due
           FROM sales s JOIN customers c ON c.id = s.customer_id
           WHERE s.status != 'cancelled' AND s.sale_date BETWEEN ? AND ?
           GROUP BY c.id ORDER BY total_purchased DESC`,
        )
        .all(from, to);
      break;
    case 'cashier_sales':
      rows = db
        .prepare(
          `SELECT u.username, u.full_name as cashier_name, COUNT(s.id) as invoices,
            SUM(s.grand_total) as total_sales, SUM(s.paid_amount) as collected
           FROM sales s JOIN users u ON u.id = s.cashier_id
           WHERE s.status != 'cancelled' AND s.sale_date BETWEEN ? AND ?
           GROUP BY u.id ORDER BY total_sales DESC`,
        )
        .all(from, to);
      break;
    case 'sales_return':
      rows = db
        .prepare(
          `SELECT s.invoice_no, s.sale_date, c.name as customer_name, si.product_name, si.returned_qty, si.unit_price,
            ROUND(si.returned_qty * si.unit_price, 2) as return_value
           FROM sale_items si
           JOIN sales s ON s.id = si.sale_id
           JOIN customers c ON c.id = s.customer_id
           WHERE si.returned_qty > 0 AND s.sale_date BETWEEN ? AND ?
           ORDER BY s.id DESC`,
        )
        .all(from, to);
      break;
    case 'discount':
      rows = db
        .prepare(
          `SELECT s.invoice_no, s.sale_date, c.name as customer_name, s.subtotal, s.discount_amount, s.grand_total
           FROM sales s JOIN customers c ON c.id = s.customer_id
           WHERE s.discount_amount > 0 AND s.status != 'cancelled' AND s.sale_date BETWEEN ? AND ?
           ORDER BY s.id DESC`,
        )
        .all(from, to);
      break;
    case 'purchase':
      rows = db
        .prepare(
          `SELECT p.invoice_no, p.purchase_date, s.name as supplier_name, p.subtotal, p.discount_amount, p.grand_total, p.paid_amount, p.due_amount, p.status
           FROM purchases p JOIN suppliers s ON s.id = p.supplier_id
           WHERE p.purchase_date BETWEEN ? AND ? ORDER BY p.id DESC`,
        )
        .all(from, to);
      break;
    case 'supplier_purchase':
      rows = db
        .prepare(
          `SELECT s.supplier_code, s.name as supplier_name, COUNT(p.id) as orders,
            COALESCE(SUM(p.grand_total), 0) as total_purchase, COALESCE(SUM(p.paid_amount), 0) as total_paid, s.current_due
           FROM suppliers s LEFT JOIN purchases p ON p.supplier_id = s.id AND p.purchase_date BETWEEN ? AND ?
           GROUP BY s.id ORDER BY total_purchase DESC`,
        )
        .all(from, to);
      break;
    case 'purchase_return':
      rows = db
        .prepare(
          `SELECT p.invoice_no, p.purchase_date, s.name as supplier_name, pi.product_name, pi.returned_qty, pi.unit_cost,
            ROUND(pi.returned_qty * pi.unit_cost, 2) as return_value
           FROM purchase_items pi
           JOIN purchases p ON p.id = pi.purchase_id
           JOIN suppliers s ON s.id = p.supplier_id
           WHERE pi.returned_qty > 0 AND p.purchase_date BETWEEN ? AND ?
           ORDER BY p.id DESC`,
        )
        .all(from, to);
      break;
    case 'purchase_due':
      rows = db
        .prepare(
          `SELECT p.invoice_no, p.purchase_date, s.name as supplier_name, p.grand_total, p.paid_amount, p.due_amount
           FROM purchases p JOIN suppliers s ON s.id = p.supplier_id
           WHERE p.due_amount > 0 AND p.status != 'cancelled' ORDER BY p.due_amount DESC`,
        )
        .all();
      break;
    case 'stock':
      rows = db
        .prepare(
          `SELECT p.product_code, p.barcode, p.name as product_name, c.name as category_name, u.short_name as unit,
            p.current_stock, p.min_stock, p.purchase_price, p.selling_price,
            ROUND(p.current_stock * p.purchase_price, 2) as stock_cost_value
           FROM products p JOIN categories c ON c.id = p.category_id JOIN units u ON u.id = p.unit_id
           ORDER BY p.name ASC`,
        )
        .all();
      break;
    case 'stock_history':
    case 'product_movement':
      rows = db
        .prepare(
          `SELECT st.created_at, p.product_code, p.name as product_name, l.name as location_name, st.tx_type, st.quantity_change, st.balance_after, st.reference_no
           FROM stock_transactions st
           JOIN products p ON p.id = st.product_id
           LEFT JOIN locations l ON l.id = st.location_id
           WHERE date(st.created_at) BETWEEN ? AND ?
           ORDER BY st.id DESC LIMIT 300`,
        )
        .all(from, to);
      break;
    case 'stock_transfer':
      rows = db
        .prepare(
          `SELECT st.transfer_ref, st.transfer_date, p.name as product_name, lf.name as source, lt.name as destination,
            st.quantity, st.workflow_type, st.status
           FROM stock_transfers st
           JOIN products p ON p.id = st.product_id
           JOIN locations lf ON lf.id = st.from_location_id
           JOIN locations lt ON lt.id = st.to_location_id
           WHERE st.transfer_date BETWEEN ? AND ? ORDER BY st.id DESC`,
        )
        .all(from, to);
      break;
    case 'stock_alert':
      rows = db
        .prepare(
          `SELECT p.product_code, p.name as product_name, c.name as category_name, p.current_stock, p.min_stock,
            CASE WHEN p.current_stock <= 0 THEN 'Out of Stock' ELSE 'Low Stock' END as alert_level
           FROM products p JOIN categories c ON c.id = p.category_id
           WHERE p.status = 'active' AND p.current_stock <= p.min_stock ORDER BY p.current_stock ASC`,
        )
        .all();
      break;
    case 'damage':
      rows = db
        .prepare(
          `SELECT d.damage_ref, d.damage_date, p.name as product_name, d.quantity, d.damage_amount, d.reason, d.status
           FROM damages d JOIN products p ON p.id = d.product_id
           WHERE d.damage_date BETWEEN ? AND ? ORDER BY d.id DESC`,
        )
        .all(from, to);
      break;
    case 'profit_loss': {
      const salesSum = db
        .prepare(
          `SELECT COALESCE(SUM(si.total_price), 0) as revenue, COALESCE(SUM(si.cost_price * (si.quantity - si.returned_qty)), 0) as cogs
           FROM sale_items si JOIN sales s ON s.id = si.sale_id
           WHERE s.status != 'cancelled' AND s.sale_date BETWEEN ? AND ?`,
        )
        .get(from, to) as { revenue: number; cogs: number };
      const expSum = (
        db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE expense_date BETWEEN ? AND ?`).get(from, to) as {
          total: number;
        }
      ).total;
      const dmgSum = (
        db.prepare(`SELECT COALESCE(SUM(damage_amount), 0) as total FROM damages WHERE status = 'approved' AND damage_date BETWEEN ? AND ?`).get(
          from,
          to,
        ) as { total: number }
      ).total;
      const grossProfit = roundMoney(salesSum.revenue - salesSum.cogs);
      const netProfit = roundMoney(grossProfit - expSum - dmgSum);
      rows = [
        { item: 'Total Sales Revenue', amount: roundMoney(salesSum.revenue) },
        { item: 'Cost of Goods Sold (COGS)', amount: -roundMoney(salesSum.cogs) },
        { item: 'Gross Profit', amount: grossProfit },
        { item: 'Operating Expenses', amount: -roundMoney(expSum) },
        { item: 'Approved Damages Loss', amount: -roundMoney(dmgSum) },
        { item: 'Net Profit / Loss', amount: netProfit },
      ];
      break;
    }
    case 'expense':
      rows = db
        .prepare(
          `SELECT expense_ref, expense_date, category, payment_method, amount, description
           FROM expenses WHERE expense_date BETWEEN ? AND ? ORDER BY expense_date DESC`,
        )
        .all(from, to);
      break;
    case 'payment':
      rows = db
        .prepare(
          `SELECT payment_ref, payment_date, direction, party_type, method, amount, reference_no, notes
           FROM payments WHERE payment_date BETWEEN ? AND ? ORDER BY id DESC`,
        )
        .all(from, to);
      break;
    case 'customer_due':
      rows = db
        .prepare(
          `SELECT customer_code, name as customer_name, phone, customer_type, credit_limit, current_due
           FROM customers WHERE current_due > 0 ORDER BY current_due DESC`,
        )
        .all();
      break;
    case 'supplier_due':
      rows = db
        .prepare(
          `SELECT supplier_code, name as supplier_name, contact_person, phone, current_due
           FROM suppliers WHERE current_due > 0 ORDER BY current_due DESC`,
        )
        .all();
      break;
    case 'transaction':
      rows = db
        .prepare(
          `SELECT tx_ref, tx_date, tx_type, workflow_code, category, payment_method, amount, party_name, status
           FROM transactions WHERE tx_date BETWEEN ? AND ? ORDER BY id DESC`,
        )
        .all(from, to);
      break;
    case 'staff_attendance':
      rows = db
        .prepare(
          `SELECT a.attendance_date, e.emp_code, e.name as employee_name, e.designation, a.check_in, a.check_out, a.status, a.notes
           FROM attendance a JOIN employees e ON e.id = a.employee_id
           WHERE a.attendance_date BETWEEN ? AND ? ORDER BY a.attendance_date DESC`,
        )
        .all(from, to);
      break;
    case 'staff_activity':
      rows = db
        .prepare(
          `SELECT created_at, username, module, action, entity_type, entity_id, details
           FROM audit_logs WHERE date(created_at) BETWEEN ? AND ? ORDER BY id DESC LIMIT 300`,
        )
        .all(from, to);
      break;
    default:
      rows = [];
  }

  if (search) {
    rows = rows.filter((r) => JSON.stringify(r).toLowerCase().includes(search));
  }

  res.json({ type, rows });
});
