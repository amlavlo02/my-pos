import { Router } from 'express';
import { db, withTransaction } from '../db.ts';
import { type AuthenticatedRequest, requireAuth, requirePermission, writeAuditLog } from '../auth.ts';

export const catalogAndInventoryRouter = Router();

// Locations
catalogAndInventoryRouter.get('/locations', requireAuth, (_req, res) => {
  const locations = db.prepare('SELECT * FROM locations ORDER BY id ASC').all();
  res.json({ locations });
});

// Categories & Subcategories
catalogAndInventoryRouter.get('/categories', requireAuth, (_req, res) => {
  const categories = db
    .prepare(
      `SELECT c.*,
        (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) as product_count,
        (SELECT COALESCE(SUM(si.total_price), 0) FROM sale_items si JOIN products p ON p.id = si.product_id JOIN sales s ON s.id = si.sale_id WHERE p.category_id = c.id AND s.status != 'cancelled') as total_sales_amount
       FROM categories c
       ORDER BY c.id DESC`,
    )
    .all();
  const subcategories = db.prepare('SELECT * FROM subcategories ORDER BY name ASC').all();
  res.json({ categories, subcategories });
});

catalogAndInventoryRouter.post('/categories', requireAuth, requirePermission('categories', 'add'), (req: AuthenticatedRequest, res) => {
  const { name, nameBn, description, imageUrl, status, subcategoryName } = req.body ?? {};
  if (!name || !String(name).trim()) {
    res.status(400).json({ error: 'Category name is required.' });
    return;
  }
  try {
    const id = withTransaction(() => {
      const resCat = db
        .prepare('INSERT INTO categories (name, name_bn, description, image_url, status) VALUES (?, ?, ?, ?, ?)')
        .run(
          String(name).trim(),
          String(nameBn ?? '').trim(),
          String(description ?? '').trim(),
          String(imageUrl ?? '').trim(),
          status === 'inactive' ? 'inactive' : 'active',
        );
      const cid = Number(resCat.lastInsertRowid);
      if (subcategoryName && String(subcategoryName).trim()) {
        db.prepare('INSERT OR IGNORE INTO subcategories (category_id, name, status) VALUES (?, ?, ?)').run(
          cid,
          String(subcategoryName).trim(),
          'active',
        );
      }
      writeAuditLog({
        userId: req.user?.id,
        username: req.user?.username,
        module: 'categories',
        action: 'create',
        entityType: 'category',
        entityId: cid,
        details: `Created category ${name}`,
        ip: req.ip,
      });
      return cid;
    });
    res.status(201).json({ id });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create category.' });
  }
});

catalogAndInventoryRouter.put('/categories/:id', requireAuth, requirePermission('categories', 'edit'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const { name, nameBn, description, imageUrl, status, subcategoryName } = req.body ?? {};
  const existing = db.prepare('SELECT id FROM categories WHERE id = ?').get(id);
  if (!existing) {
    res.status(404).json({ error: 'Category not found.' });
    return;
  }
  try {
    withTransaction(() => {
      db.prepare(
        `UPDATE categories SET
          name = COALESCE(?, name),
          name_bn = COALESCE(?, name_bn),
          description = COALESCE(?, description),
          image_url = COALESCE(?, image_url),
          status = COALESCE(?, status)
         WHERE id = ?`,
      ).run(
        name ? String(name).trim() : null,
        nameBn !== undefined ? String(nameBn).trim() : null,
        description !== undefined ? String(description).trim() : null,
        imageUrl !== undefined ? String(imageUrl).trim() : null,
        status === 'inactive' || status === 'active' ? status : null,
        id,
      );
      if (subcategoryName && String(subcategoryName).trim()) {
        db.prepare('INSERT OR IGNORE INTO subcategories (category_id, name, status) VALUES (?, ?, ?)').run(
          id,
          String(subcategoryName).trim(),
          'active',
        );
      }
      writeAuditLog({
        userId: req.user?.id,
        username: req.user?.username,
        module: 'categories',
        action: 'update',
        entityType: 'category',
        entityId: id,
        details: `Updated category #${id}`,
        ip: req.ip,
      });
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update category.' });
  }
});

catalogAndInventoryRouter.delete('/categories/:id', requireAuth, requirePermission('categories', 'delete'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const linked = db.prepare('SELECT COUNT(*) as c FROM products WHERE category_id = ?').get(id) as { c: number };
  if (linked.c > 0) {
    res.status(400).json({ error: `Cannot delete category with ${linked.c} linked product(s). Set status inactive instead.` });
    return;
  }
  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  writeAuditLog({
    userId: req.user?.id,
    username: req.user?.username,
    module: 'categories',
    action: 'delete',
    entityType: 'category',
    entityId: id,
    ip: req.ip,
  });
  res.json({ ok: true });
});

// Dynamic Units
catalogAndInventoryRouter.get('/units', requireAuth, (_req, res) => {
  const units = db.prepare('SELECT * FROM units ORDER BY id ASC').all();
  res.json({ units });
});

catalogAndInventoryRouter.post('/units', requireAuth, requirePermission('units', 'add'), (req: AuthenticatedRequest, res) => {
  const { name, shortName, baseUnit, multiplier, status } = req.body ?? {};
  if (!name || !shortName) {
    res.status(400).json({ error: 'Unit name and short name are required.' });
    return;
  }
  try {
    const resUnit = db
      .prepare('INSERT INTO units (name, short_name, base_unit, multiplier, status) VALUES (?, ?, ?, ?, ?)')
      .run(
        String(name).trim(),
        String(shortName).trim(),
        String(baseUnit ?? name).trim(),
        Number(multiplier || 1),
        status === 'inactive' ? 'inactive' : 'active',
      );
    writeAuditLog({
      userId: req.user?.id,
      username: req.user?.username,
      module: 'units',
      action: 'create',
      entityType: 'unit',
      entityId: Number(resUnit.lastInsertRowid),
      details: `Created unit ${name}`,
      ip: req.ip,
    });
    res.status(201).json({ id: Number(resUnit.lastInsertRowid) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create unit.' });
  }
});

catalogAndInventoryRouter.put('/units/:id', requireAuth, requirePermission('units', 'edit'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const { name, shortName, baseUnit, multiplier, status } = req.body ?? {};
  const existing = db.prepare('SELECT id FROM units WHERE id = ?').get(id);
  if (!existing) {
    res.status(404).json({ error: 'Unit not found.' });
    return;
  }
  db.prepare(
    `UPDATE units SET
      name = COALESCE(?, name),
      short_name = COALESCE(?, short_name),
      base_unit = COALESCE(?, base_unit),
      multiplier = COALESCE(?, multiplier),
      status = COALESCE(?, status)
     WHERE id = ?`,
  ).run(
    name ? String(name).trim() : null,
    shortName ? String(shortName).trim() : null,
    baseUnit !== undefined ? String(baseUnit).trim() : null,
    multiplier !== undefined ? Number(multiplier) : null,
    status === 'active' || status === 'inactive' ? status : null,
    id,
  );
  writeAuditLog({
    userId: req.user?.id,
    username: req.user?.username,
    module: 'units',
    action: 'update',
    entityType: 'unit',
    entityId: id,
    ip: req.ip,
  });
  res.json({ ok: true });
});

// Products & Variations
catalogAndInventoryRouter.get('/products', requireAuth, (_req, res) => {
  const products = db
    .prepare(
      `SELECT p.*, c.name as category_name, sc.name as subcategory_name, u.name as unit_name, u.short_name as unit_short
       FROM products p
       JOIN categories c ON c.id = p.category_id
       LEFT JOIN subcategories sc ON sc.id = p.subcategory_id
       JOIN units u ON u.id = p.unit_id
       ORDER BY p.id DESC`,
    )
    .all();

  const variations = db.prepare('SELECT * FROM product_variations ORDER BY id ASC').all() as Array<{
    id: number;
    product_id: number;
  }>;
  const varByProd: Record<number, unknown[]> = {};
  for (const v of variations) {
    if (!varByProd[v.product_id]) varByProd[v.product_id] = [];
    varByProd[v.product_id].push(v);
  }

  const locStocks = db
    .prepare(
      `SELECT ls.product_id, ls.location_id, ls.quantity, l.name as location_name, l.code as location_code
       FROM location_stocks ls
       JOIN locations l ON l.id = ls.location_id`,
    )
    .all() as Array<{ product_id: number; location_id: number; quantity: number; location_name: string; location_code: string }>;
  const locByProd: Record<number, unknown[]> = {};
  for (const ls of locStocks) {
    if (!locByProd[ls.product_id]) locByProd[ls.product_id] = [];
    locByProd[ls.product_id].push(ls);
  }

  const enriched = (products as Array<{ id: number }>).map((p) => ({
    ...p,
    variations: varByProd[p.id] || [],
    locationStocks: locByProd[p.id] || [],
  }));
  res.json({ products: enriched });
});

catalogAndInventoryRouter.post('/products', requireAuth, requirePermission('products', 'add'), (req: AuthenticatedRequest, res) => {
  const {
    productCode,
    barcode,
    name,
    nameBn,
    categoryId,
    subcategoryId,
    unitId,
    purchasePrice,
    sellingPrice,
    minStock,
    currentStock,
    imageUrl,
    description,
    status,
    variations,
  } = req.body ?? {};

  if (!name || !categoryId || !unitId) {
    res.status(400).json({ error: 'Product name, category, and unit are required.' });
    return;
  }

  const pCode = (productCode && String(productCode).trim()) || `PRD-${Date.now().toString().slice(-6)}`;
  const bCode = (barcode && String(barcode).trim()) || `89411${Date.now().toString().slice(-8)}`;
  const hasVar = Array.isArray(variations) && variations.length > 0 ? 1 : 0;
  const initStock = Math.max(0, Number(currentStock || 0));

  try {
    const newId = withTransaction(() => {
      const resProd = db
        .prepare(
          `INSERT INTO products (
            product_code, barcode, name, name_bn, category_id, subcategory_id, unit_id,
            purchase_price, selling_price, min_stock, current_stock, has_variations, image_url, description, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          pCode,
          bCode,
          String(name).trim(),
          String(nameBn ?? '').trim(),
          Number(categoryId),
          subcategoryId ? Number(subcategoryId) : null,
          Number(unitId),
          Math.max(0, Number(purchasePrice || 0)),
          Math.max(0, Number(sellingPrice || 0)),
          Math.max(0, Number(minStock ?? 5)),
          initStock,
          hasVar,
          String(imageUrl ?? '').trim(),
          String(description ?? '').trim(),
          status === 'inactive' ? 'inactive' : 'active',
        );
      const pid = Number(resProd.lastInsertRowid);

      // Initialize location stocks
      const locations = db.prepare('SELECT id FROM locations').all() as Array<{ id: number }>;
      const insLoc = db.prepare('INSERT INTO location_stocks (location_id, product_id, quantity) VALUES (?, ?, ?)');
      for (const loc of locations) {
        insLoc.run(loc.id, pid, loc.id === 1 ? initStock : 0);
      }

      if (initStock > 0) {
        db.prepare(
          `INSERT INTO stock_transactions (product_id, location_id, tx_type, quantity_change, balance_after, reference_type, reference_id, reference_no, notes, created_by)
           VALUES (?, 1, 'STOCK_IN', ?, ?, 'product_init', ?, ?, 'Opening product stock', ?)`,
        ).run(pid, initStock, initStock, pid, pCode, req.user!.id);
      }

      if (hasVar && Array.isArray(variations)) {
        const insVar = db.prepare(
          `INSERT INTO product_variations (product_id, variation_type, variation_value, barcode, purchase_price, selling_price, stock, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`,
        );
        variations.forEach((v: Record<string, unknown>, idx: number) => {
          if (!v.variationValue) return;
          insVar.run(
            pid,
            String(v.variationType || 'Variant').trim(),
            String(v.variationValue).trim(),
            String(v.barcode || `${bCode}-${idx + 1}`).trim(),
            Math.max(0, Number(v.purchasePrice ?? purchasePrice ?? 0)),
            Math.max(0, Number(v.sellingPrice ?? sellingPrice ?? 0)),
            Math.max(0, Number(v.stock ?? 0)),
          );
        });
      }

      writeAuditLog({
        userId: req.user?.id,
        username: req.user?.username,
        module: 'products',
        action: 'create',
        entityType: 'product',
        entityId: pid,
        details: `Created product ${name} (${pCode})`,
        ip: req.ip,
      });
      return pid;
    });

    res.status(201).json({ id: newId });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create product.' });
  }
});

catalogAndInventoryRouter.put('/products/:id', requireAuth, requirePermission('products', 'edit'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }

  const {
    productCode,
    barcode,
    name,
    nameBn,
    categoryId,
    subcategoryId,
    unitId,
    purchasePrice,
    sellingPrice,
    minStock,
    imageUrl,
    description,
    status,
    variations,
  } = req.body ?? {};

  try {
    withTransaction(() => {
      db.prepare(
        `UPDATE products SET
          product_code = COALESCE(?, product_code),
          barcode = COALESCE(?, barcode),
          name = COALESCE(?, name),
          name_bn = COALESCE(?, name_bn),
          category_id = COALESCE(?, category_id),
          subcategory_id = ?,
          unit_id = COALESCE(?, unit_id),
          purchase_price = COALESCE(?, purchase_price),
          selling_price = COALESCE(?, selling_price),
          min_stock = COALESCE(?, min_stock),
          image_url = COALESCE(?, image_url),
          description = COALESCE(?, description),
          status = COALESCE(?, status),
          has_variations = ?,
          updated_at = datetime('now')
         WHERE id = ?`,
      ).run(
        productCode ? String(productCode).trim() : null,
        barcode ? String(barcode).trim() : null,
        name ? String(name).trim() : null,
        nameBn !== undefined ? String(nameBn).trim() : null,
        categoryId ? Number(categoryId) : null,
        subcategoryId ? Number(subcategoryId) : null,
        unitId ? Number(unitId) : null,
        purchasePrice !== undefined ? Math.max(0, Number(purchasePrice)) : null,
        sellingPrice !== undefined ? Math.max(0, Number(sellingPrice)) : null,
        minStock !== undefined ? Math.max(0, Number(minStock)) : null,
        imageUrl !== undefined ? String(imageUrl).trim() : null,
        description !== undefined ? String(description).trim() : null,
        status === 'active' || status === 'inactive' ? status : null,
        Array.isArray(variations) && variations.length > 0 ? 1 : Number(existing.has_variations || 0),
        id,
      );

      if (Array.isArray(variations)) {
        const upVar = db.prepare(
          `INSERT INTO product_variations (id, product_id, variation_type, variation_value, barcode, purchase_price, selling_price, stock, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')
           ON CONFLICT(id) DO UPDATE SET
             variation_type = excluded.variation_type,
             variation_value = excluded.variation_value,
             barcode = excluded.barcode,
             purchase_price = excluded.purchase_price,
             selling_price = excluded.selling_price,
             stock = excluded.stock`,
        );
        const insNewVar = db.prepare(
          `INSERT INTO product_variations (product_id, variation_type, variation_value, barcode, purchase_price, selling_price, stock, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`,
        );
        for (const v of variations as Array<Record<string, unknown>>) {
          if (!v.variationValue) continue;
          if (v.id) {
            upVar.run(
              Number(v.id),
              id,
              String(v.variationType || 'Variant').trim(),
              String(v.variationValue).trim(),
              String(v.barcode || `${existing.barcode}-${v.id}`).trim(),
              Math.max(0, Number(v.purchasePrice ?? 0)),
              Math.max(0, Number(v.sellingPrice ?? 0)),
              Math.max(0, Number(v.stock ?? 0)),
            );
          } else {
            insNewVar.run(
              id,
              String(v.variationType || 'Variant').trim(),
              String(v.variationValue).trim(),
              String(v.barcode || `${existing.barcode}-${Date.now().toString().slice(-4)}`).trim(),
              Math.max(0, Number(v.purchasePrice ?? 0)),
              Math.max(0, Number(v.sellingPrice ?? 0)),
              Math.max(0, Number(v.stock ?? 0)),
            );
          }
        }
      }

      writeAuditLog({
        userId: req.user?.id,
        username: req.user?.username,
        module: 'products',
        action: 'update',
        entityType: 'product',
        entityId: id,
        details: `Updated product #${id}`,
        ip: req.ip,
      });
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update product.' });
  }
});

catalogAndInventoryRouter.post('/products/bulk-update', requireAuth, requirePermission('products', 'edit'), (req: AuthenticatedRequest, res) => {
  const { productIds, status, priceAdjustmentPercent } = req.body ?? {};
  if (!Array.isArray(productIds) || productIds.length === 0) {
    res.status(400).json({ error: 'Select at least one product for bulk update.' });
    return;
  }
  withTransaction(() => {
    for (const rawId of productIds) {
      const pid = Number(rawId);
      if (status === 'active' || status === 'inactive') {
        db.prepare(`UPDATE products SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(status, pid);
      }
      if (typeof priceAdjustmentPercent === 'number' && priceAdjustmentPercent !== 0) {
        const factor = 1 + priceAdjustmentPercent / 100;
        db.prepare(`UPDATE products SET selling_price = ROUND(MAX(0, selling_price * ?), 2), updated_at = datetime('now') WHERE id = ?`).run(
          factor,
          pid,
        );
      }
    }
    writeAuditLog({
      userId: req.user?.id,
      username: req.user?.username,
      module: 'products',
      action: 'bulk_update',
      entityType: 'product',
      entityId: productIds.join(','),
      details: `Bulk updated ${productIds.length} products`,
      ip: req.ip,
    });
  });
  res.json({ ok: true });
});

catalogAndInventoryRouter.delete('/products/:id', requireAuth, requirePermission('products', 'delete'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const usedInSales = db.prepare('SELECT COUNT(*) as c FROM sale_items WHERE product_id = ?').get(id) as { c: number };
  if (usedInSales.c > 0) {
    db.prepare(`UPDATE products SET status = 'inactive', updated_at = datetime('now') WHERE id = ?`).run(id);
    writeAuditLog({
      userId: req.user?.id,
      username: req.user?.username,
      module: 'products',
      action: 'deactivate',
      entityType: 'product',
      entityId: id,
      details: 'Deactivated product with existing sales history',
      ip: req.ip,
    });
    res.json({ ok: true, deactivated: true });
    return;
  }
  db.prepare('DELETE FROM products WHERE id = ?').run(id);
  writeAuditLog({
    userId: req.user?.id,
    username: req.user?.username,
    module: 'products',
    action: 'delete',
    entityType: 'product',
    entityId: id,
    ip: req.ip,
  });
  res.json({ ok: true });
});

// Inventory Operations & Ledger
catalogAndInventoryRouter.get('/inventory/ledger', requireAuth, requirePermission('inventory', 'view'), (req, res) => {
  const productId = req.query.productId ? Number(req.query.productId) : null;
  const rows = productId
    ? db
        .prepare(
          `SELECT st.*, p.name as product_name, p.product_code, l.name as location_name, u.username
           FROM stock_transactions st
           JOIN products p ON p.id = st.product_id
           LEFT JOIN locations l ON l.id = st.location_id
           LEFT JOIN users u ON u.id = st.created_by
           WHERE st.product_id = ?
           ORDER BY st.id DESC LIMIT 300`,
        )
        .all(productId)
    : db
        .prepare(
          `SELECT st.*, p.name as product_name, p.product_code, l.name as location_name, u.username
           FROM stock_transactions st
           JOIN products p ON p.id = st.product_id
           LEFT JOIN locations l ON l.id = st.location_id
           LEFT JOIN users u ON u.id = st.created_by
           ORDER BY st.id DESC LIMIT 300`,
        )
        .all();

  const valuation = db
    .prepare(
      `SELECT
        COALESCE(SUM(current_stock), 0) as total_units,
        COALESCE(SUM(current_stock * purchase_price), 0) as total_cost_value,
        COALESCE(SUM(current_stock * selling_price), 0) as total_retail_value
       FROM products WHERE status = 'active'`,
    )
    .get();

  res.json({ ledger: rows, valuation });
});

catalogAndInventoryRouter.post('/inventory/adjust', requireAuth, requirePermission('inventory', 'edit'), (req: AuthenticatedRequest, res) => {
  const { productId, variationId, locationId, txType, quantity, notes } = req.body ?? {};
  const pid = Number(productId);
  const locId = Number(locationId || 1);
  const qty = Number(quantity);

  if (!pid || !['STOCK_IN', 'STOCK_OUT', 'ADJUSTMENT'].includes(txType) || Number.isNaN(qty) || qty === 0) {
    res.status(400).json({ error: 'Valid product, operation type (STOCK_IN, STOCK_OUT, ADJUSTMENT), and non-zero quantity required.' });
    return;
  }

  try {
    const newStock = withTransaction(() => {
      const prod = db.prepare('SELECT id, name, current_stock FROM products WHERE id = ?').get(pid) as
        | { id: number; name: string; current_stock: number }
        | undefined;
      if (!prod) throw new Error('Product not found.');

      let delta = qty;
      if (txType === 'STOCK_OUT') {
        delta = -Math.abs(qty);
      } else if (txType === 'STOCK_IN') {
        delta = Math.abs(qty);
      }

      const nextBalance = prod.current_stock + delta;
      if (nextBalance < 0) {
        throw new Error(`Stock cannot go negative for ${prod.name}. Current stock: ${prod.current_stock}.`);
      }

      db.prepare(`UPDATE products SET current_stock = ?, updated_at = datetime('now') WHERE id = ?`).run(nextBalance, pid);
      db.prepare(
        `INSERT INTO location_stocks (location_id, product_id, quantity) VALUES (?, ?, MAX(0, ?))
         ON CONFLICT(location_id, product_id) DO UPDATE SET quantity = MAX(0, quantity + ?)`,
      ).run(locId, pid, delta, delta);

      if (variationId) {
        db.prepare('UPDATE product_variations SET stock = MAX(0, stock + ?) WHERE id = ? AND product_id = ?').run(
          delta,
          Number(variationId),
          pid,
        );
      }

      const refNo = `ADJ-${Date.now().toString().slice(-6)}`;
      db.prepare(
        `INSERT INTO stock_transactions (product_id, variation_id, location_id, tx_type, quantity_change, balance_after, reference_type, reference_id, reference_no, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, 'manual_adjustment', ?, ?, ?, ?)`,
      ).run(pid, variationId ? Number(variationId) : null, locId, txType, delta, nextBalance, pid, refNo, String(notes ?? '').trim(), req.user!.id);

      writeAuditLog({
        userId: req.user?.id,
        username: req.user?.username,
        module: 'inventory',
        action: txType.toLowerCase(),
        entityType: 'product',
        entityId: pid,
        details: `${txType} ${delta} units on ${prod.name} (balance: ${nextBalance})`,
        ip: req.ip,
      });

      return nextBalance;
    });

    res.json({ ok: true, balanceAfter: newStock });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Stock adjustment failed.' });
  }
});

// Stock Transfers (TO-TI & Standard)
catalogAndInventoryRouter.get('/stock-transfers', requireAuth, requirePermission('stock_transfers', 'view'), (_req, res) => {
  const transfers = db
    .prepare(
      `SELECT st.*, p.name as product_name, p.product_code,
        lf.name as from_location_name, lt.name as to_location_name,
        ur.username as requested_by_name, ua.username as approved_by_name, urec.username as received_by_name
       FROM stock_transfers st
       JOIN products p ON p.id = st.product_id
       JOIN locations lf ON lf.id = st.from_location_id
       JOIN locations lt ON lt.id = st.to_location_id
       JOIN users ur ON ur.id = st.requested_by
       LEFT JOIN users ua ON ua.id = st.approved_by
       LEFT JOIN users urec ON urec.id = st.received_by
       ORDER BY st.id DESC`,
    )
    .all();
  res.json({ transfers });
});

catalogAndInventoryRouter.post('/stock-transfers', requireAuth, requirePermission('stock_transfers', 'add'), (req: AuthenticatedRequest, res) => {
  const { fromLocationId, toLocationId, productId, variationId, quantity, transferDate, transferRef, workflowType, notes } = req.body ?? {};
  const fromId = Number(fromLocationId);
  const toId = Number(toLocationId);
  const pid = Number(productId);
  const qty = Number(quantity);

  if (!fromId || !toId || fromId === toId || !pid || qty <= 0) {
    res.status(400).json({ error: 'Valid distinct source/destination locations, product, and positive quantity are required.' });
    return;
  }

  const ref = (transferRef && String(transferRef).trim()) || `TRF-${Date.now().toString().slice(-8)}`;
  const wf = workflowType === 'STANDARD' ? 'STANDARD' : 'TO-TI';

  try {
    const id = withTransaction(() => {
      const dup = db.prepare('SELECT id FROM stock_transfers WHERE transfer_ref = ?').get(ref);
      if (dup) throw new Error(`Duplicate transfer reference ${ref} is not allowed.`);

      const srcStock = db
        .prepare('SELECT quantity FROM location_stocks WHERE location_id = ? AND product_id = ?')
        .get(fromId, pid) as { quantity: number } | undefined;
      const available = srcStock ? srcStock.quantity : 0;
      if (available < qty) {
        throw new Error(`Insufficient stock at source location: available ${available}, requested ${qty}.`);
      }

      const result = db
        .prepare(
          `INSERT INTO stock_transfers (transfer_ref, from_location_id, to_location_id, product_id, variation_id, quantity, transfer_date, workflow_type, status, notes, requested_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'TO_REQUESTED', ?, ?)`,
        )
        .run(
          ref,
          fromId,
          toId,
          pid,
          variationId ? Number(variationId) : null,
          qty,
          String(transferDate || new Date().toISOString().slice(0, 10)),
          wf,
          String(notes ?? '').trim(),
          req.user!.id,
        );

      writeAuditLog({
        userId: req.user?.id,
        username: req.user?.username,
        module: 'stock_transfers',
        action: 'create',
        entityType: 'stock_transfer',
        entityId: Number(result.lastInsertRowid),
        details: `Created transfer ${ref} (${qty} units)`,
        ip: req.ip,
      });

      return Number(result.lastInsertRowid);
    });
    res.status(201).json({ id, transferRef: ref });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create stock transfer.' });
  }
});

catalogAndInventoryRouter.post('/stock-transfers/:id/transition', requireAuth, requirePermission('stock_transfers', 'approve'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const { nextStatus } = req.body ?? {};
  const allowed: Record<string, string[]> = {
    TO_REQUESTED: ['TO_APPROVED', 'CANCELLED'],
    TO_APPROVED: ['TI_IN_TRANSIT', 'CANCELLED'],
    TI_IN_TRANSIT: ['TI_RECEIVED', 'CANCELLED'],
    TI_RECEIVED: [],
    CANCELLED: [],
  };

  try {
    withTransaction(() => {
      const trf = db.prepare('SELECT * FROM stock_transfers WHERE id = ?').get(id) as
        | {
            id: number;
            transfer_ref: string;
            from_location_id: number;
            to_location_id: number;
            product_id: number;
            quantity: number;
            status: string;
          }
        | undefined;
      if (!trf) throw new Error('Transfer record not found.');
      if (!allowed[trf.status]?.includes(nextStatus)) {
        throw new Error(`Invalid transition from ${trf.status} to ${nextStatus}.`);
      }

      if (nextStatus === 'TO_APPROVED') {
        db.prepare(`UPDATE stock_transfers SET status = 'TO_APPROVED', approved_by = ?, updated_at = datetime('now') WHERE id = ?`).run(
          req.user!.id,
          id,
        );
      } else if (nextStatus === 'TI_IN_TRANSIT') {
        const src = db
          .prepare('SELECT quantity FROM location_stocks WHERE location_id = ? AND product_id = ?')
          .get(trf.from_location_id, trf.product_id) as { quantity: number } | undefined;
        const srcQty = src ? src.quantity : 0;
        if (srcQty < trf.quantity) {
          throw new Error(`Insufficient source stock to dispatch transfer (${srcQty} available).`);
        }
        db.prepare('UPDATE location_stocks SET quantity = quantity - ? WHERE location_id = ? AND product_id = ?').run(
          trf.quantity,
          trf.from_location_id,
          trf.product_id,
        );
        db.prepare(
          `INSERT INTO stock_transactions (product_id, location_id, tx_type, quantity_change, balance_after, reference_type, reference_id, reference_no, notes, created_by)
           VALUES (?, ?, 'TRANSFER_OUT', ?, ?, 'stock_transfer', ?, ?, 'TO-TI dispatched from source', ?)`,
        ).run(trf.product_id, trf.from_location_id, -trf.quantity, srcQty - trf.quantity, trf.id, trf.transfer_ref, req.user!.id);

        db.prepare(`UPDATE stock_transfers SET status = 'TI_IN_TRANSIT', updated_at = datetime('now') WHERE id = ?`).run(id);
      } else if (nextStatus === 'TI_RECEIVED') {
        const dst = db
          .prepare('SELECT quantity FROM location_stocks WHERE location_id = ? AND product_id = ?')
          .get(trf.to_location_id, trf.product_id) as { quantity: number } | undefined;
        const dstQty = dst ? dst.quantity : 0;
        db.prepare(
          `INSERT INTO location_stocks (location_id, product_id, quantity) VALUES (?, ?, ?)
           ON CONFLICT(location_id, product_id) DO UPDATE SET quantity = quantity + ?`,
        ).run(trf.to_location_id, trf.product_id, trf.quantity, trf.quantity);

        db.prepare(
          `INSERT INTO stock_transactions (product_id, location_id, tx_type, quantity_change, balance_after, reference_type, reference_id, reference_no, notes, created_by)
           VALUES (?, ?, 'TRANSFER_IN', ?, ?, 'stock_transfer', ?, ?, 'TO-TI received at destination', ?)`,
        ).run(trf.product_id, trf.to_location_id, trf.quantity, dstQty + trf.quantity, trf.id, trf.transfer_ref, req.user!.id);

        // If destination is Main Showroom (id=1), sync products.current_stock to Main Showroom or sum of active locations
        const totalRow = db
          .prepare('SELECT quantity FROM location_stocks WHERE location_id = 1 AND product_id = ?')
          .get(trf.product_id) as { quantity: number } | undefined;
        if (totalRow) {
          db.prepare(`UPDATE products SET current_stock = ?, updated_at = datetime('now') WHERE id = ?`).run(
            totalRow.quantity,
            trf.product_id,
          );
        }

        db.prepare(`UPDATE stock_transfers SET status = 'TI_RECEIVED', received_by = ?, updated_at = datetime('now') WHERE id = ?`).run(
          req.user!.id,
          id,
        );
      } else if (nextStatus === 'CANCELLED') {
        if (trf.status === 'TI_IN_TRANSIT') {
          db.prepare('UPDATE location_stocks SET quantity = quantity + ? WHERE location_id = ? AND product_id = ?').run(
            trf.quantity,
            trf.from_location_id,
            trf.product_id,
          );
        }
        db.prepare(`UPDATE stock_transfers SET status = 'CANCELLED', updated_at = datetime('now') WHERE id = ?`).run(id);
      }

      writeAuditLog({
        userId: req.user?.id,
        username: req.user?.username,
        module: 'stock_transfers',
        action: nextStatus.toLowerCase(),
        entityType: 'stock_transfer',
        entityId: id,
        details: `Transfer ${trf.transfer_ref} moved to ${nextStatus}`,
        ip: req.ip,
      });
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Transfer update failed.' });
  }
});
