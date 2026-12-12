import { db, withTransaction } from './db.ts';
import { hashPassword } from './auth.ts';

const MODULES = [
  'dashboard',
  'pos',
  'sales',
  'products',
  'categories',
  'units',
  'inventory',
  'purchases',
  'suppliers',
  'customers',
  'stock_transfers',
  'transactions',
  'expenses',
  'damages',
  'staff',
  'attendance',
  'payments',
  'sms',
  'rewards',
  'reports',
  'users',
  'settings',
  'backup',
] as const;

const ACTIONS = ['view', 'add', 'edit', 'delete', 'approve', 'print', 'export', 'configure'] as const;

const ROLES: Array<{ name: string; description: string }> = [
  { name: 'Super Admin', description: 'Complete unrestricted system control across all modules and security settings.' },
  { name: 'Admin', description: 'Full business administration, approvals, and user setup.' },
  { name: 'Manager', description: 'Store operations, approvals, inventory, purchases, sales, and reports.' },
  { name: 'Cashier', description: 'POS billing, sales returns, customer quick registration, and cash collection.' },
  { name: 'Inventory Manager', description: 'Products, categories, units, stock adjustments, transfers, and damages.' },
  { name: 'Accountant', description: 'Transactions, expenses, payments, due collection, and financial reports.' },
  { name: 'Staff', description: 'Basic product catalog lookup and personal attendance tracking.' },
];

export function seedDatabase(): void {
  const existingRoles = db.prepare('SELECT COUNT(*) as c FROM roles').get() as { c: number };
  if (existingRoles.c > 0) {
    return;
  }

  withTransaction(() => {
    // 1. Roles
    const insertRole = db.prepare('INSERT INTO roles (name, description, is_system) VALUES (?, ?, 1)');
    const roleIdByName: Record<string, number> = {};
    for (const r of ROLES) {
      const res = insertRole.run(r.name, r.description);
      roleIdByName[r.name] = Number(res.lastInsertRowid);
    }

    // 2. Permissions
    const insertPerm = db.prepare('INSERT INTO permissions (module, action) VALUES (?, ?)');
    const permIdByKey: Record<string, number> = {};
    for (const mod of MODULES) {
      for (const act of ACTIONS) {
        const res = insertPerm.run(mod, act);
        permIdByKey[`${mod}:${act}`] = Number(res.lastInsertRowid);
      }
    }

    // 3. Role-Permission Mapping
    const insertRP = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)');
    const grant = (roleName: string, mod: string, acts: readonly string[]) => {
      const rid = roleIdByName[roleName];
      for (const act of acts) {
        const pid = permIdByKey[`${mod}:${act}`];
        if (rid && pid) insertRP.run(rid, pid);
      }
    };

    for (const mod of MODULES) {
      grant('Super Admin', mod, ACTIONS);
      grant('Admin', mod, ACTIONS);
    }
    for (const mod of MODULES) {
      if (mod !== 'users' && mod !== 'backup') {
        grant('Manager', mod, ['view', 'add', 'edit', 'approve', 'print', 'export']);
      }
    }
    grant('Cashier', 'dashboard', ['view']);
    grant('Cashier', 'pos', ['view', 'add', 'print']);
    grant('Cashier', 'sales', ['view', 'add', 'print']);
    grant('Cashier', 'products', ['view']);
    grant('Cashier', 'categories', ['view']);
    grant('Cashier', 'customers', ['view', 'add', 'edit']);
    grant('Cashier', 'payments', ['view', 'add', 'print']);
    grant('Cashier', 'rewards', ['view', 'add']);

    for (const mod of ['dashboard', 'products', 'categories', 'units', 'inventory', 'purchases', 'suppliers', 'stock_transfers', 'damages', 'reports']) {
      grant('Inventory Manager', mod, ['view', 'add', 'edit', 'approve', 'print', 'export']);
    }

    for (const mod of ['dashboard', 'sales', 'purchases', 'suppliers', 'customers', 'transactions', 'expenses', 'payments', 'reports']) {
      grant('Accountant', mod, ['view', 'add', 'edit', 'approve', 'print', 'export']);
    }

    grant('Staff', 'dashboard', ['view']);
    grant('Staff', 'products', ['view']);
    grant('Staff', 'attendance', ['view', 'add']);

    // 4. Placeholder Super Admin awaiting first-run claim (password_hash = '')
    db.prepare(
      `INSERT INTO users (username, email, full_name, password_hash, role_id, status)
       VALUES (?, ?, ?, '', ?, 'active')`,
    ).run('superadmin', 'lavloam02@gmail.com', 'System Super Admin', roleIdByName['Super Admin']);

    // Additional operational staff accounts (activated with standard initial password hashes? No: create inactive or require admin to set passwords; Wait: to allow testing role-based accounts if desired, let's seed Cashier & Manager accounts with claimed status only after setup, or seed them with user-manageable status)
    // We keep only the unclaimed superadmin initially so first-run setup is genuinely secure, and Super Admin can add/edit users in User Management!

    // 5. Locations
    const insertLoc = db.prepare(
      'INSERT INTO locations (name, code, type, address, phone, status) VALUES (?, ?, ?, ?, ?, ?)',
    );
    insertLoc.run('Main Showroom (Gulshan)', 'LOC-GUL', 'showroom', 'Plot 42, Gulshan Ave, Dhaka 1212', '+8801711000101', 'active');
    insertLoc.run('Central Depot (Tejgaon)', 'LOC-TEJ', 'depot', '108 Tejgaon Industrial Area, Dhaka 1208', '+8801711000102', 'active');
    insertLoc.run('Retail Branch (Uttara)', 'LOC-UTT', 'branch', 'Sector 7, Sonargaon Janapath, Uttara, Dhaka', '+8801711000103', 'active');
    insertLoc.run('Chattogram Distribution Hub', 'LOC-CTG', 'warehouse', 'Agrabad Commercial Area, Chattogram', '+8801811000104', 'active');

    // 6. Categories & Subcategories
    const insertCat = db.prepare(
      'INSERT INTO categories (name, name_bn, description, image_url, status) VALUES (?, ?, ?, ?, ?)',
    );
    const catBeverage = Number(insertCat.run('Beverages & Juices', 'পানীয় ও জুস', 'Fruit juices, bottled water, and soft drinks', '/src/assets/images/pos_beverage_juice_1797062098881.jpg', 'active').lastInsertRowid);
    const catSnacks = Number(insertCat.run('Biscuits & Snacks', 'বিস্কুট ও স্ন্যাকস', 'Bakery biscuits, crackers, and savory snacks', '/src/assets/images/pos_snack_biscuit_1797062099560.jpg', 'active').lastInsertRowid);
    const catDairy = Number(insertCat.run('Dairy & Chilled', 'দুগ্ধজাত পণ্য', 'UHT milk, flavored milk, yogurt, and butter', '/src/assets/images/pos_dairy_milk_1797062098918.jpg', 'active').lastInsertRowid);
    const catSpices = Number(insertCat.run('Spices & Condiments', 'মসলা ও মশলাদার', 'Ground spices, turmeric, chili, and culinary blends', '/src/assets/images/pos_spice_masala_1797062100357.jpg', 'active').lastInsertRowid);
    const catGrocery = Number(insertCat.run('Cooking Oil & Staples', 'ভোজ্য তেল ও নিত্যপণ্য', 'Soybean oil, rice, flour, and pantry essentials', '/src/assets/images/pos_cooking_oil_1797062100277.jpg', 'active').lastInsertRowid);
    const catNoodles = Number(insertCat.run('Instant Noodles & Pasta', 'নুডুলস ও পাস্তা', 'Family noodle packs and ready-to-cook meals', '/src/assets/images/pos_noodles_pack_1797062100974.jpg', 'active').lastInsertRowid);

    const insertSub = db.prepare('INSERT INTO subcategories (category_id, name, status) VALUES (?, ?, ?)');
    const subFruitJuice = Number(insertSub.run(catBeverage, 'Fruit Drinks', 'active').lastInsertRowid);
    const subButterBiscuit = Number(insertSub.run(catSnacks, 'Butter & Cream Biscuits', 'active').lastInsertRowid);
    const subUhtMilk = Number(insertSub.run(catDairy, 'UHT Milk', 'active').lastInsertRowid);
    const subPowderSpice = Number(insertSub.run(catSpices, 'Powder Spices', 'active').lastInsertRowid);
    const subEdibleOil = Number(insertSub.run(catGrocery, 'Soybean Oil', 'active').lastInsertRowid);
    const subFamilyNoodle = Number(insertSub.run(catNoodles, 'Family Packs', 'active').lastInsertRowid);

    // 7. Dynamic Units
    const insertUnit = db.prepare('INSERT INTO units (name, short_name, base_unit, multiplier, status) VALUES (?, ?, ?, ?, ?)');
    const uPiece = Number(insertUnit.run('Piece', 'Pcs', 'Piece', 1, 'active').lastInsertRowid);
    const uPacket = Number(insertUnit.run('Packet', 'Pkt', 'Piece', 1, 'active').lastInsertRowid);
    const uBox = Number(insertUnit.run('Box', 'Box', 'Piece', 12, 'active').lastInsertRowid);
    insertUnit.run('Kg', 'Kg', 'Gram', 1000, 'active');
    insertUnit.run('Gram', 'g', 'Gram', 1, 'active');
    const uLitre = Number(insertUnit.run('Litre', 'L', 'Millilitre', 1000, 'active').lastInsertRowid);
    const uBottle = Number(insertUnit.run('Bottle', 'Btl', 'Bottle', 1, 'active').lastInsertRowid);
    insertUnit.run('Dozen', 'Doz', 'Piece', 12, 'active');
    insertUnit.run('Carton', 'Ctn', 'Piece', 24, 'active');

    // 8. Products & Variations
    const insertProd = db.prepare(
      `INSERT INTO products (
        product_code, barcode, name, name_bn, category_id, subcategory_id, unit_id,
        purchase_price, selling_price, min_stock, current_stock, has_variations, image_url, description, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
    );

    const p1 = Number(insertProd.run('PRD-1001', '8941100100011', 'Fresh Mango Juice 1L', 'তাজা আমের জুস ১ লিটার', catBeverage, subFruitJuice, uLitre, 110, 145, 15, 64, 1, '/src/assets/images/pos_beverage_juice_1797062098881.jpg', '100% pure mango juice tetra pack & bottle').lastInsertRowid);
    const p2 = Number(insertProd.run('PRD-1002', '8941100100028', 'Golden Butter Biscuits 250g', 'গোল্ডেন বাটার বিস্কুট ২৫০ গ্রাম', catSnacks, subButterBiscuit, uBox, 65, 90, 20, 48, 1, '/src/assets/images/pos_snack_biscuit_1797062099560.jpg', 'Rich crispy butter biscuit retail box').lastInsertRowid);
    const p3 = Number(insertProd.run('PRD-1003', '8941100100035', 'Fresh Harvest UHT Milk 1L', 'ফ্রেশ হারভেস্ট ইউএইচটি দুধ ১ লিটার', catDairy, subUhtMilk, uLitre, 78, 98, 20, 82, 0, '/src/assets/images/pos_dairy_milk_1797062098918.jpg', 'Full cream UHT dairy milk carton').lastInsertRowid);
    const p4 = Number(insertProd.run('PRD-1004', '8941100100042', 'Organic Turmeric Powder 250g', 'খাঁটি হলুদ গুঁড়া ২৫০ গ্রাম', catSpices, subPowderSpice, uPacket, 95, 130, 12, 36, 1, '/src/assets/images/pos_spice_masala_1797062100357.jpg', 'Aromatic sealed turmeric pouch and jar').lastInsertRowid);
    const p5 = Number(insertProd.run('PRD-1005', '8941100100059', 'Golden Harvest Soybean Oil 2L', 'সয়াবিন তেল ২ লিটার', catGrocery, subEdibleOil, uBottle, 310, 355, 10, 28, 1, '/src/assets/images/pos_cooking_oil_1797062100277.jpg', 'Fortified pure soybean cooking oil').lastInsertRowid);
    const p6 = Number(insertProd.run('PRD-1006', '8941100100066', 'Ramen Family Bundle 10-Pack', 'ফ্যামিলি নুডুলস ১০ প্যাক', catNoodles, subFamilyNoodle, uPacket, 155, 200, 15, 42, 0, '/src/assets/images/pos_noodles_pack_1797062100974.jpg', 'Classic chicken flavor 10x85g family bundle').lastInsertRowid);
    const p7 = Number(insertProd.run('PRD-1007', '8941100100073', 'Sparkling Mineral Water 500ml', 'মিনারেল ওয়াটার ৫০০ মিলি', catBeverage, subFruitJuice, uBottle, 12, 20, 30, 8, 0, '', 'Chilled bottled drinking water (low stock demo)').lastInsertRowid);
    const p8 = Number(insertProd.run('PRD-1008', '8941100100080', 'Roasted Chili Masala 200g', 'মরিচ গুঁড়া ২০০ গ্রাম', catSpices, subPowderSpice, uPacket, 85, 115, 10, 0, 0, '', 'Hot ground red chili powder (out of stock demo)').lastInsertRowid);

    const insertVar = db.prepare(
      `INSERT INTO product_variations (product_id, variation_type, variation_value, barcode, purchase_price, selling_price, stock, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`,
    );
    insertVar.run(p1, 'Packaging', '1L Tetra Pack', '8941100100011-A', 110, 145, 40);
    insertVar.run(p1, 'Packaging', '500ml Glass Bottle', '8941100100011-B', 62, 85, 24);
    insertVar.run(p2, 'Weight', '250g Box', '8941100100028-A', 65, 90, 30);
    insertVar.run(p2, 'Weight', '500g Gift Tin', '8941100100028-B', 135, 185, 18);
    insertVar.run(p4, 'Packaging', '250g Zip Pouch', '8941100100042-A', 95, 130, 22);
    insertVar.run(p4, 'Packaging', '120g Glass Jar', '8941100100042-B', 75, 105, 14);
    insertVar.run(p5, 'Size', '2 Litre Bottle', '8941100100059-A', 310, 355, 20);
    insertVar.run(p5, 'Size', '5 Litre Jar', '8941100100059-B', 760, 860, 8);

    // Location stock seed
    const insertLocStock = db.prepare('INSERT INTO location_stocks (location_id, product_id, quantity) VALUES (?, ?, ?)');
    const stockSeeds = [
      [p1, 64, 140], [p2, 48, 120], [p3, 82, 200], [p4, 36, 90],
      [p5, 28, 75], [p6, 42, 110], [p7, 8, 80], [p8, 0, 45],
    ];
    for (const [pid, mainQty, depotQty] of stockSeeds) {
      insertLocStock.run(1, pid, mainQty);
      insertLocStock.run(2, pid, depotQty);
      insertLocStock.run(3, pid, Math.floor(mainQty / 2));
      insertLocStock.run(4, pid, Math.floor(depotQty / 2));
    }

    // 9. Customers (Walk-in + Retail + Wholesale)
    const insertCust = db.prepare(
      `INSERT INTO customers (customer_code, name, phone, email, address, customer_type, opening_balance, current_due, credit_limit, reward_points, is_walk_in)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const cWalkIn = Number(insertCust.run('CUS-0000', 'Walk-in Customer', '', '', 'Counter Cash Customer', 'walk-in', 0, 0, 0, 0, 1).lastInsertRowid);
    const c1 = Number(insertCust.run('CUS-1001', 'Tariqul Islam', '+8801712345601', 'tariqul@example.com', 'Banani Road 11, Dhaka', 'vip', 0, 450, 25000, 185, 0).lastInsertRowid);
    const c2 = Number(insertCust.run('CUS-1002', 'Nusrat Jahan Store', '+8801812345602', 'nusrat.mart@example.com', 'Mirpur 10, Dhaka', 'wholesale', 0, 1200, 100000, 420, 0).lastInsertRowid);
    const c3 = Number(insertCust.run('CUS-1003', 'Mahmudul Hasan', '+8801912345603', 'mahmud@example.com', 'Dhanmondi 27, Dhaka', 'retail', 0, 0, 10000, 65, 0).lastInsertRowid);

    // 10. Suppliers
    const insertSup = db.prepare(
      `INSERT INTO suppliers (supplier_code, name, contact_person, phone, email, address, opening_balance, current_due)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const sup1 = Number(insertSup.run('SUP-2001', 'PRAN Agro Distribution Ltd.', 'Kamrul Ahsan', '+8801711223344', 'supply@pranagro-dist.example.com', 'Badda Link Road, Dhaka', 0, 4500).lastInsertRowid);
    const sup2 = Number(insertSup.run('SUP-2002', 'Bangla Dairy & Foods Corp.', 'Farhana Akter', '+8801811223355', 'orders@bangladairy.example.com', 'Gazipur Industrial Belt', 0, 0).lastInsertRowid);
    const sup3 = Number(insertSup.run('SUP-2003', 'Meghna Edible Oils & Staples', 'Rafiqul Islam', '+8801911223366', 'sales@meghnaoils.example.com', 'Narayanganj Port Terminal', 0, 2800).lastInsertRowid);

    // 11. Payment Methods
    const insertPM = db.prepare('INSERT INTO payment_methods (name, type, account_label, is_active) VALUES (?, ?, ?, 1)');
    insertPM.run('Cash', 'cash', 'Main Cash Drawer');
    insertPM.run('Card (POS Terminal)', 'card', 'VISA / Mastercard / Nexus');
    insertPM.run('bKash', 'mfs', 'Merchant 01711-000101');
    insertPM.run('Nagad', 'mfs', 'Merchant 01811-000101');
    insertPM.run('Bank Transfer', 'bank', 'City Bank Corporate A/C');

    // 12. Employees & Attendance
    const insertEmp = db.prepare(
      `INSERT INTO employees (emp_code, name, phone, email, address, designation, joining_date, salary, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
    );
    const e1 = Number(insertEmp.run('EMP-001', 'Ariful Islam', '+8801710112233', 'ariful@alphapos.local', 'Mohakhali, Dhaka', 'Branch Manager', '2024-03-01', 42000).lastInsertRowid);
    const e2 = Number(insertEmp.run('EMP-002', 'Sadia Afrin', '+8801810112244', 'sadia@alphapos.local', 'Mirpur 2, Dhaka', 'Senior Cashier', '2024-07-15', 24000).lastInsertRowid);
    const e3 = Number(insertEmp.run('EMP-003', 'Rakibul Hossain', '+8801910112255', 'rakib@alphapos.local', 'Tejgaon, Dhaka', 'Inventory Supervisor', '2025-01-10', 28000).lastInsertRowid);

    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const twoDaysAgo = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);

    const insertAtt = db.prepare(
      'INSERT INTO attendance (employee_id, attendance_date, check_in, check_out, status, notes) VALUES (?, ?, ?, ?, ?, ?)',
    );
    insertAtt.run(e1, today, '09:02', '', 'present', 'Morning opening shift');
    insertAtt.run(e2, today, '09:18', '', 'late', 'Traffic delay on Rokeya Sarani');
    insertAtt.run(e3, today, '08:55', '', 'present', 'Depot receiving audit');
    insertAtt.run(e1, yesterday, '08:58', '18:10', 'present', '');
    insertAtt.run(e2, yesterday, '09:00', '18:05', 'present', '');

    // 13. Seed historical Purchases, Sales, Payments, Transactions, Expenses, Transfers & Damages
    const insertPurchase = db.prepare(
      `INSERT INTO purchases (invoice_no, supplier_id, user_id, location_id, purchase_date, subtotal, discount_amount, grand_total, paid_amount, due_amount, payment_status, status, notes)
       VALUES (?, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?)`,
    );
    const pur1 = Number(insertPurchase.run('PUR-20261209-001', sup1, twoDaysAgo, 18500, 500, 18000, 13500, 4500, 'partial', 'Beverages & snacks replenishment').lastInsertRowid);
    const pur2 = Number(insertPurchase.run('PUR-20261210-002', sup3, yesterday, 14800, 0, 14800, 12000, 2800, 'partial', 'Edible oil restock').lastInsertRowid);

    const insertPurItem = db.prepare(
      'INSERT INTO purchase_items (purchase_id, product_id, product_name, quantity, unit_cost, total_cost) VALUES (?, ?, ?, ?, ?, ?)',
    );
    insertPurItem.run(pur1, p1, 'Fresh Mango Juice 1L', 80, 110, 8800);
    insertPurItem.run(pur1, p2, 'Golden Butter Biscuits 250g', 100, 65, 6500);
    insertPurItem.run(pur1, p4, 'Organic Turmeric Powder 250g', 34, 95, 3230);
    insertPurItem.run(pur2, p5, 'Golden Harvest Soybean Oil 2L', 40, 310, 12400);
    insertPurItem.run(pur2, p3, 'Fresh Harvest UHT Milk 1L', 30, 78, 2340);

    const insertSale = db.prepare(
      `INSERT INTO sales (invoice_no, customer_id, cashier_id, location_id, sale_date, subtotal, discount_amount, discount_type, tax_rate, tax_amount, grand_total, paid_amount, due_amount, change_amount, payment_status, status, points_earned, points_redeemed, notes)
       VALUES (?, ?, 1, 1, ?, ?, ?, 'fixed', 5, ?, ?, ?, ?, 0, ?, 'completed', ?, 0, ?)`,
    );
    const s1 = Number(insertSale.run('INV-20261209-0001', c1, twoDaysAgo, 1850, 50, 90, 1890, 1440, 450, 'partial', 18, 'VIP regular grocery').lastInsertRowid);
    const s2 = Number(insertSale.run('INV-20261210-0002', c2, yesterday, 4200, 200, 200, 4200, 3000, 1200, 'partial', 42, 'Wholesale carton order').lastInsertRowid);
    const s3 = Number(insertSale.run('INV-20261211-0003', cWalkIn, today, 880, 0, 44, 924, 924, 0, 'paid', 0, 'Morning counter sale').lastInsertRowid);
    const s4 = Number(insertSale.run('INV-20261211-0004', c3, today, 1410, 60, 67.5, 1417.5, 1417.5, 0, 'paid', 14, 'bKash checkout').lastInsertRowid);

    const insertSaleItem = db.prepare(
      'INSERT INTO sale_items (sale_id, product_id, product_name, quantity, unit_price, cost_price, line_discount, total_price) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
    );
    insertSaleItem.run(s1, p1, 'Fresh Mango Juice 1L', 6, 145, 110, 870);
    insertSaleItem.run(s1, p3, 'Fresh Harvest UHT Milk 1L', 10, 98, 78, 980);
    insertSaleItem.run(s2, p5, 'Golden Harvest Soybean Oil 2L', 8, 355, 310, 2840);
    insertSaleItem.run(s2, p6, 'Ramen Family Bundle 10-Pack', 6, 200, 155, 1200);
    insertSaleItem.run(s2, p7, 'Sparkling Mineral Water 500ml', 8, 20, 12, 160);
    insertSaleItem.run(s3, p2, 'Golden Butter Biscuits 250g', 4, 90, 65, 360);
    insertSaleItem.run(s3, p4, 'Organic Turmeric Powder 250g', 4, 130, 95, 520);
    insertSaleItem.run(s4, p1, 'Fresh Mango Juice 1L', 4, 145, 110, 580);
    insertSaleItem.run(s4, p5, 'Golden Harvest Soybean Oil 2L', 2, 355, 310, 710);
    insertSaleItem.run(s4, p7, 'Sparkling Mineral Water 500ml', 6, 20, 12, 120);

    // Payments
    const insertPayment = db.prepare(
      `INSERT INTO payments (payment_ref, direction, party_type, party_id, sale_id, purchase_id, method, amount, reference_no, payment_date, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    );
    insertPayment.run('PAY-1001', 'in', 'customer', c1, s1, null, 'Cash', 1440, '', twoDaysAgo, 'Partial sale receipt');
    insertPayment.run('PAY-1002', 'in', 'customer', c2, s2, null, 'Bank Transfer', 3000, 'CB-88219', yesterday, 'Wholesale bank deposit');
    insertPayment.run('PAY-1003', 'in', 'customer', cWalkIn, s3, null, 'Cash', 924, '', today, 'Counter cash');
    insertPayment.run('PAY-1004', 'in', 'customer', c3, s4, null, 'bKash', 1417.5, 'BK-99412A', today, 'MFS merchant payment');
    insertPayment.run('PAY-1005', 'out', 'supplier', sup1, null, pur1, 'Bank Transfer', 13500, 'CB-77101', twoDaysAgo, 'Supplier payment');

    // Transactions including DO-DI & TO-TI
    const insertTx = db.prepare(
      `INSERT INTO transactions (tx_ref, tx_type, workflow_code, category, amount, payment_method, reference_no, party_name, location_from_id, location_to_id, status, description, tx_date, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    );
    insertTx.run('TX-1001', 'PAYMENT_RECEIVED', '', 'Sales Receipt', 1417.5, 'bKash', 'INV-20261211-0004', 'Mahmudul Hasan', 1, null, 'completed', 'POS Checkout payment', today);
    insertTx.run('TX-1002', 'DEPOSIT', '', 'Bank Deposit', 5000, 'Bank Transfer', 'DEP-442', 'City Bank Corporate', 1, null, 'completed', 'Daily drawer cash deposit', yesterday);
    insertTx.run('TX-1003', 'DO_DI', 'DI_RECEIVED', 'Delivery Order / Invoice', 12400, 'Bank Transfer', 'DO-2026-081', 'Central Depot -> Main Showroom', 2, 1, 'DI_RECEIVED', 'DO-DI dispatch fulfilled and received at Main Showroom', yesterday);
    insertTx.run('TX-1004', 'TO_TI', 'TI_IN_TRANSIT', 'Transfer Order / Invoice', 4350, 'Internal Transfer', 'TO-2026-019', 'Main Showroom -> Retail Branch Uttara', 1, 3, 'TI_IN_TRANSIT', 'TO-TI inter-branch stock replenishment in transit', today);

    // Stock Transfers
    db.prepare(
      `INSERT INTO stock_transfers (transfer_ref, from_location_id, to_location_id, product_id, quantity, transfer_date, workflow_type, status, notes, requested_by, approved_by)
       VALUES (?, 1, 3, ?, 12, ?, 'TO-TI', 'TI_IN_TRANSIT', 'Uttara branch weekend beverage demand', 1, 1)`,
    ).run('TRF-20261211-01', p1, today);

    // Stock Transactions
    const insertStockTx = db.prepare(
      `INSERT INTO stock_transactions (product_id, location_id, tx_type, quantity_change, balance_after, reference_type, reference_id, reference_no, notes, created_by)
       VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, 1)`,
    );
    insertStockTx.run(p1, 'PURCHASE_IN', 80, 74, 'purchase', pur1, 'PUR-20261209-001', 'Supplier delivery received');
    insertStockTx.run(p1, 'SALE_OUT', -6, 68, 'sale', s1, 'INV-20261209-0001', 'POS invoice');
    insertStockTx.run(p1, 'SALE_OUT', -4, 64, 'sale', s4, 'INV-20261211-0004', 'POS invoice');

    // Expenses
    const insertExp = db.prepare(
      'INSERT INTO expenses (expense_ref, category, amount, expense_date, payment_method, description, created_by) VALUES (?, ?, ?, ?, ?, ?, 1)',
    );
    insertExp.run('EXP-1001', 'Utilities & Electricity', 2450, yesterday, 'Bank Transfer', 'Showroom chiller & AC power bill');
    insertExp.run('EXP-1002', 'Packaging & Supplies', 650, today, 'Cash', 'Thermal receipt rolls & carry bags');

    // Damages
    db.prepare(
      `INSERT INTO damages (damage_ref, product_id, location_id, quantity, damage_amount, reason, damage_date, staff_id, status, approved_by, created_by)
       VALUES ('DMG-1001', ?, 1, 2, 220, 'Carton crushed during unloading', ?, ?, 'approved', 1, 1)`,
    ).run(p1, yesterday, e3);

    // Reward Points Ledger
    const insertRewardLog = db.prepare(
      'INSERT INTO reward_points (customer_id, sale_id, tx_type, points, balance_after, description) VALUES (?, ?, ?, ?, ?, ?)',
    );
    insertRewardLog.run(c1, s1, 'earn', 18, 185, 'Points earned on INV-20261209-0001');
    insertRewardLog.run(c2, s2, 'earn', 42, 420, 'Points earned on INV-20261210-0002');
    insertRewardLog.run(c3, s4, 'earn', 14, 65, 'Points earned on INV-20261211-0004');

    // Settings
    const insertSet = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
    const defaultSettings: Array<[string, string]> = [
      ['business_name', 'Alpha Retail & Distribution'],
      ['business_tagline', 'Showroom & Distribution POS'],
      ['business_logo', ''],
      ['business_address', 'Plot 42, Gulshan Avenue, Dhaka 1212, Bangladesh'],
      ['business_phone', '+880 1711-000101'],
      ['business_email', 'operations@alpharetail.local'],
      ['invoice_footer', 'Thank you for shopping with Alpha Retail. Goods sold are returnable within 7 days with original invoice.'],
      ['currency_code', 'BDT'],
      ['currency_symbol', '৳'],
      ['date_format', 'DD/MM/YYYY'],
      ['default_tax_rate', '5'],
      ['language', 'en'],
      ['reward_earn_amount', '100'],
      ['reward_earn_points', '1'],
      ['reward_redeem_value', '1'],
      ['sms_gateway_url', ''],
      ['sms_api_key', ''],
      ['sms_sender_id', 'ALPHAPOS'],
      ['sms_provider_name', 'Unconfigured'],
    ];
    for (const [k, v] of defaultSettings) {
      insertSet.run(k, v);
    }

    // Initial Audit Log
    db.prepare(
      `INSERT INTO audit_logs (user_id, username, module, action, entity_type, entity_id, details)
       VALUES (1, 'system', 'system', 'seed', 'database', 'init', 'Initial relational database schema and catalog seeded')`,
    ).run();
  });
}

// Re-export hashPassword in case seed needs helper
export { hashPassword };
