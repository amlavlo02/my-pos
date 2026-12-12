import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { db, withTransaction } from '../db.ts';
import {
  type AuthenticatedRequest,
  getUserWithPermissions,
  hashPassword,
  requireAuth,
  requirePermission,
  signToken,
  verifyPassword,
  writeAuditLog,
} from '../auth.ts';

export const authAndUsersRouter = Router();

const UPLOADS_DIR = path.resolve(process.cwd(), 'public', 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function getSettingValue(key: string, fallback = ''): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

function needsFirstRunSetup(): boolean {
  if (process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0) {
    return false;
  }
  const claimed = db
    .prepare(
      `SELECT COUNT(*) as c FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE r.name = 'Super Admin' AND u.password_hash != ''`,
    )
    .get() as { c: number };
  return claimed.c === 0;
}

authAndUsersRouter.get('/auth/status', (_req, res) => {
  const needsSetup = needsFirstRunSetup();
  res.json({
    needsSetup,
    businessName: getSettingValue('business_name', 'Alpha Retail & Distribution'),
    currencySymbol: getSettingValue('currency_symbol', '৳'),
    dateFormat: getSettingValue('date_format', 'DD/MM/YYYY'),
    language: getSettingValue('language', 'en'),
  });
});

authAndUsersRouter.post('/auth/setup', (req, res) => {
  if (!needsFirstRunSetup()) {
    res.status(403).json({ error: 'Initial Super Admin account has already been configured.' });
    return;
  }
  const { username, email, fullName, password } = req.body ?? {};
  const cleanUser = typeof username === 'string' ? username.trim() : '';
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const cleanName = typeof fullName === 'string' ? fullName.trim() : 'System Super Admin';
  const cleanPass = typeof password === 'string' ? password : '';

  if (cleanUser.length < 3 || cleanPass.length < 6 || !cleanEmail.includes('@')) {
    res.status(400).json({ error: 'Provide a valid username (min 3 chars), email, and password (min 6 chars).' });
    return;
  }

  const hash = hashPassword(cleanPass);
  const superAdmin = db
    .prepare(
      `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'Super Admin' ORDER BY u.id ASC LIMIT 1`,
    )
    .get() as { id: number } | undefined;

  let userId: number;
  if (superAdmin) {
    db.prepare(
      `UPDATE users SET username = ?, email = ?, full_name = ?, password_hash = ?, status = 'active', last_login = datetime('now') WHERE id = ?`,
    ).run(cleanUser, cleanEmail, cleanName, hash, superAdmin.id);
    userId = superAdmin.id;
  } else {
    const roleRow = db.prepare(`SELECT id FROM roles WHERE name = 'Super Admin'`).get() as { id: number };
    const result = db
      .prepare(
        `INSERT INTO users (username, email, full_name, password_hash, role_id, status, last_login)
         VALUES (?, ?, ?, ?, ?, 'active', datetime('now'))`,
      )
      .run(cleanUser, cleanEmail, cleanName, hash, roleRow.id);
    userId = Number(result.lastInsertRowid);
  }

  const user = getUserWithPermissions(userId);
  if (!user) {
    res.status(500).json({ error: 'Failed to initialize Super Admin session.' });
    return;
  }

  writeAuditLog({
    userId: user.id,
    username: user.username,
    module: 'auth',
    action: 'setup_claim',
    entityType: 'user',
    entityId: user.id,
    details: 'Super Admin credentials claimed during first-run setup',
    ip: req.ip,
  });

  const token = signToken({
    userId: user.id,
    username: user.username,
    fullName: user.fullName,
    roleId: user.roleId,
    roleName: user.roleName,
  });

  res.status(201).json({ token, user });
});

authAndUsersRouter.post('/auth/login', (req, res) => {
  if (needsFirstRunSetup()) {
    res.status(403).json({ error: 'Complete initial Super Admin setup first.' });
    return;
  }

  const { identifier, password } = req.body ?? {};
  const idStr = typeof identifier === 'string' ? identifier.trim() : '';
  const passStr = typeof password === 'string' ? password : '';

  if (!idStr || !passStr) {
    res.status(400).json({ error: 'Username/email and password are required.' });
    return;
  }

  const userRow = db
    .prepare(
      `SELECT u.id, u.username, u.email, u.password_hash, u.status, r.name as role_name
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE lower(u.username) = lower(?) OR lower(u.email) = lower(?)`,
    )
    .get(idStr, idStr) as
    | { id: number; username: string; email: string; password_hash: string; status: string; role_name: string }
    | undefined;

  if (!userRow || userRow.status !== 'active') {
    res.status(401).json({ error: 'Invalid credentials or inactive account.' });
    return;
  }

  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  const isEnvAdminMatch =
    Boolean(envPasscode) &&
    userRow.role_name === 'Super Admin' &&
    passStr.length === envPasscode!.length &&
    crypto.timingSafeEqual(Buffer.from(passStr), Buffer.from(envPasscode!));

  const isHashMatch = verifyPassword(passStr, userRow.password_hash);
  if (!isEnvAdminMatch && !isHashMatch) {
    res.status(401).json({ error: 'Invalid username/email or password.' });
    return;
  }

  db.prepare(`UPDATE users SET last_login = datetime('now') WHERE id = ?`).run(userRow.id);
  const user = getUserWithPermissions(userRow.id);
  if (!user) {
    res.status(401).json({ error: 'Account unavailable.' });
    return;
  }

  writeAuditLog({
    userId: user.id,
    username: user.username,
    module: 'auth',
    action: 'login',
    entityType: 'user',
    entityId: user.id,
    details: 'User signed in',
    ip: req.ip,
  });

  const token = signToken({
    userId: user.id,
    username: user.username,
    fullName: user.fullName,
    roleId: user.roleId,
    roleName: user.roleName,
  });

  res.json({ token, user });
});

authAndUsersRouter.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: req.user });
});

// Roles & Permissions
authAndUsersRouter.get('/roles', requireAuth, requirePermission('users', 'view'), (_req, res) => {
  const roles = db.prepare('SELECT id, name, description, is_system FROM roles ORDER BY id ASC').all() as Array<{
    id: number;
    name: string;
    description: string;
    is_system: number;
  }>;
  const permissions = db.prepare('SELECT id, module, action FROM permissions ORDER BY module, id').all() as Array<{
    id: number;
    module: string;
    action: string;
  }>;
  const rpRows = db.prepare('SELECT role_id, permission_id FROM role_permissions').all() as Array<{
    role_id: number;
    permission_id: number;
  }>;

  const mapByRole: Record<number, number[]> = {};
  for (const r of roles) mapByRole[r.id] = [];
  for (const row of rpRows) {
    if (!mapByRole[row.role_id]) mapByRole[row.role_id] = [];
    mapByRole[row.role_id].push(row.permission_id);
  }

  res.json({
    roles: roles.map((r) => ({ ...r, permissionIds: mapByRole[r.id] || [] })),
    permissions,
  });
});

authAndUsersRouter.put('/roles/:id/permissions', requireAuth, requirePermission('users', 'configure'), (req: AuthenticatedRequest, res) => {
  const roleId = Number(req.params.id);
  const { permissionIds } = req.body ?? {};
  if (!Number.isInteger(roleId) || !Array.isArray(permissionIds)) {
    res.status(400).json({ error: 'Valid roleId and permissionIds array required.' });
    return;
  }

  const role = db.prepare('SELECT id, name FROM roles WHERE id = ?').get(roleId) as { id: number; name: string } | undefined;
  if (!role) {
    res.status(404).json({ error: 'Role not found.' });
    return;
  }
  if (role.name === 'Super Admin') {
    res.status(400).json({ error: 'Super Admin retains all permissions permanently.' });
    return;
  }

  withTransaction(() => {
    db.prepare('DELETE FROM role_permissions WHERE role_id = ?').run(roleId);
    const ins = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)');
    for (const pid of permissionIds) {
      if (Number.isInteger(Number(pid))) {
        ins.run(roleId, Number(pid));
      }
    }
    writeAuditLog({
      userId: req.user?.id,
      username: req.user?.username,
      module: 'users',
      action: 'update_permissions',
      entityType: 'role',
      entityId: roleId,
      details: `Updated permissions for role ${role.name}`,
      ip: req.ip,
    });
  });

  res.json({ ok: true });
});

// Users CRUD
authAndUsersRouter.get('/users', requireAuth, requirePermission('users', 'view'), (_req, res) => {
  const users = db
    .prepare(
      `SELECT u.id, u.username, u.email, u.full_name, u.role_id, r.name as role_name, u.status, u.last_login, u.created_at
       FROM users u
       JOIN roles r ON r.id = u.role_id
       ORDER BY u.id ASC`,
    )
    .all();
  res.json({ users });
});

authAndUsersRouter.post('/users', requireAuth, requirePermission('users', 'add'), (req: AuthenticatedRequest, res) => {
  const { username, email, fullName, password, roleId, status } = req.body ?? {};
  if (!username || !email || !fullName || !password || String(password).length < 6 || !roleId) {
    res.status(400).json({ error: 'Username, email, full name, role, and password (min 6 chars) are required.' });
    return;
  }
  const role = db.prepare('SELECT id, name FROM roles WHERE id = ?').get(Number(roleId)) as { id: number; name: string } | undefined;
  if (!role) {
    res.status(400).json({ error: 'Invalid role selected.' });
    return;
  }
  if (role.name === 'Super Admin' && req.user?.roleName !== 'Super Admin') {
    res.status(403).json({ error: 'Only Super Admin can assign the Super Admin role.' });
    return;
  }

  try {
    const hash = hashPassword(String(password));
    const result = db
      .prepare(
        `INSERT INTO users (username, email, full_name, password_hash, role_id, status)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        String(username).trim(),
        String(email).trim().toLowerCase(),
        String(fullName).trim(),
        hash,
        role.id,
        status === 'inactive' ? 'inactive' : 'active',
      );
    writeAuditLog({
      userId: req.user?.id,
      username: req.user?.username,
      module: 'users',
      action: 'create',
      entityType: 'user',
      entityId: Number(result.lastInsertRowid),
      details: `Created user ${username} (${role.name})`,
      ip: req.ip,
    });
    res.status(201).json({ id: Number(result.lastInsertRowid) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create user.' });
  }
});

authAndUsersRouter.put('/users/:id', requireAuth, requirePermission('users', 'edit'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const { fullName, email, roleId, status, password } = req.body ?? {};
  const existing = db.prepare('SELECT id, username, role_id FROM users WHERE id = ?').get(id) as
    | { id: number; username: string; role_id: number }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const targetRole = db.prepare('SELECT id, name FROM roles WHERE id = ?').get(Number(roleId || existing.role_id)) as
    | { id: number; name: string }
    | undefined;
  if (!targetRole) {
    res.status(400).json({ error: 'Invalid role.' });
    return;
  }
  if (targetRole.name === 'Super Admin' && req.user?.roleName !== 'Super Admin') {
    res.status(403).json({ error: 'Only Super Admin can grant Super Admin role.' });
    return;
  }

  db.prepare(
    `UPDATE users SET full_name = COALESCE(?, full_name), email = COALESCE(?, email), role_id = ?, status = COALESCE(?, status) WHERE id = ?`,
  ).run(
    fullName ? String(fullName).trim() : null,
    email ? String(email).trim().toLowerCase() : null,
    targetRole.id,
    status === 'inactive' || status === 'active' ? status : null,
    id,
  );

  if (password && String(password).length >= 6) {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(password)), id);
  }

  writeAuditLog({
    userId: req.user?.id,
    username: req.user?.username,
    module: 'users',
    action: 'update',
    entityType: 'user',
    entityId: id,
    details: `Updated user ${existing.username}`,
    ip: req.ip,
  });

  res.json({ ok: true });
});

authAndUsersRouter.delete('/users/:id', requireAuth, requirePermission('users', 'delete'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (id === req.user?.id) {
    res.status(400).json({ error: 'You cannot delete your own active account.' });
    return;
  }
  const target = db
    .prepare('SELECT u.id, u.username, r.name as role_name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?')
    .get(id) as { id: number; username: string; role_name: string } | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (target.role_name === 'Super Admin') {
    res.status(400).json({ error: 'Primary Super Admin cannot be deleted.' });
    return;
  }
  db.prepare(`UPDATE users SET status = 'inactive' WHERE id = ?`).run(id);
  writeAuditLog({
    userId: req.user?.id,
    username: req.user?.username,
    module: 'users',
    action: 'deactivate',
    entityType: 'user',
    entityId: id,
    details: `Deactivated user ${target.username}`,
    ip: req.ip,
  });
  res.json({ ok: true });
});

// Settings
authAndUsersRouter.get('/settings', requireAuth, (_req, res) => {
  const rows = db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
  const settings: Record<string, string> = {};
  for (const row of rows) {
    if (row.key === 'sms_api_key') {
      settings[row.key] = row.value ? '********' : '';
      settings['sms_api_key_configured'] = row.value ? 'true' : 'false';
    } else {
      settings[row.key] = row.value;
    }
  }
  res.json({ settings });
});

authAndUsersRouter.put('/settings', requireAuth, requirePermission('settings', 'configure'), (req: AuthenticatedRequest, res) => {
  const updates = req.body?.settings;
  if (!updates || typeof updates !== 'object') {
    res.status(400).json({ error: 'Settings payload is required.' });
    return;
  }

  const upsert = db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
  );

  withTransaction(() => {
    for (const [k, v] of Object.entries(updates)) {
      if (k === 'sms_api_key_configured') continue;
      if (k === 'sms_api_key' && (v === '********' || v === undefined)) continue;
      upsert.run(String(k).slice(0, 64), String(v ?? '').slice(0, 1000));
    }
    writeAuditLog({
      userId: req.user?.id,
      username: req.user?.username,
      module: 'settings',
      action: 'update',
      entityType: 'settings',
      entityId: 'global',
      details: `Updated settings keys: ${Object.keys(updates).join(', ')}`,
      ip: req.ip,
    });
  });

  res.json({ ok: true });
});

// Safe Image Upload
authAndUsersRouter.post('/upload-image', requireAuth, (req, res) => {
  const { dataUrl } = req.body ?? {};
  if (typeof dataUrl !== 'string') {
    res.status(400).json({ error: 'Image dataUrl is required.' });
    return;
  }
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) {
    res.status(400).json({ error: 'Only PNG, JPEG, or WEBP base64 images are allowed.' });
    return;
  }
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 1_500_000) {
    res.status(400).json({ error: 'Image exceeds 1.5 MB limit.' });
    return;
  }
  const filename = `img_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${ext}`;
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(400).json({ error: 'Invalid upload path.' });
    return;
  }
  fs.writeFileSync(resolved, buffer);
  res.json({ url: `/uploads/${filename}` });
});

// Backup, Restore, Audit Logs & Error Logs
const BACKUP_TABLES = [
  'categories',
  'subcategories',
  'units',
  'products',
  'product_variations',
  'locations',
  'location_stocks',
  'customers',
  'suppliers',
  'payment_methods',
  'sales',
  'sale_items',
  'purchases',
  'purchase_items',
  'payments',
  'transactions',
  'transaction_items',
  'stock_transactions',
  'stock_transfers',
  'expenses',
  'employees',
  'damages',
  'attendance',
  'reward_points',
  'sms_logs',
  'settings',
] as const;

authAndUsersRouter.get('/backup', requireAuth, requirePermission('backup', 'export'), (req: AuthenticatedRequest, res) => {
  const tables: Record<string, unknown[]> = {};
  for (const tbl of BACKUP_TABLES) {
    tables[tbl] = db.prepare(`SELECT * FROM ${tbl}`).all();
  }
  const payload = {
    app: 'Alpha POS Business Suite',
    version: '1.0',
    exportedAt: new Date().toISOString(),
    exportedBy: req.user?.username,
    tables,
  };
  writeAuditLog({
    userId: req.user?.id,
    username: req.user?.username,
    module: 'backup',
    action: 'export',
    entityType: 'database',
    entityId: 'snapshot',
    details: 'Exported relational database backup',
    ip: req.ip,
  });
  res.json(payload);
});

authAndUsersRouter.post('/restore', requireAuth, requirePermission('backup', 'configure'), (req: AuthenticatedRequest, res) => {
  const tables = req.body?.tables;
  if (!tables || typeof tables !== 'object') {
    res.status(400).json({ error: 'Invalid backup payload: missing tables object.' });
    return;
  }

  try {
    db.exec('PRAGMA foreign_keys = OFF;');
    withTransaction(() => {
      for (const tbl of [...BACKUP_TABLES].reverse()) {
        if (Array.isArray(tables[tbl])) {
          db.prepare(`DELETE FROM ${tbl}`).run();
        }
      }
      for (const tbl of BACKUP_TABLES) {
        const rows = tables[tbl];
        if (!Array.isArray(rows) || rows.length === 0) continue;
        const columns = Object.keys(rows[0] as Record<string, unknown>);
        if (columns.length === 0) continue;
        const safeCols = columns.filter((c) => /^[a-zA-Z0-9_]+$/.test(c));
        const placeholders = safeCols.map(() => '?').join(', ');
        const stmt = db.prepare(`INSERT INTO ${tbl} (${safeCols.join(', ')}) VALUES (${placeholders})`);
        for (const r of rows) {
          const rec = r as Record<string, unknown>;
          stmt.run(...safeCols.map((c) => (rec[c] === undefined ? null : (rec[c] as string | number | null))));
        }
      }
      writeAuditLog({
        userId: req.user?.id,
        username: req.user?.username,
        module: 'backup',
        action: 'restore',
        entityType: 'database',
        entityId: 'snapshot',
        details: 'Restored database from backup snapshot',
        ip: req.ip,
      });
    });
    db.exec('PRAGMA foreign_keys = ON;');
    res.json({ ok: true });
  } catch (err) {
    db.exec('PRAGMA foreign_keys = ON;');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Restore failed.' });
  }
});

authAndUsersRouter.get('/audit-logs', requireAuth, requirePermission('backup', 'view'), (_req, res) => {
  const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 200').all();
  res.json({ logs });
});

authAndUsersRouter.get('/error-logs', requireAuth, requirePermission('backup', 'view'), (_req, res) => {
  const logs = db.prepare('SELECT * FROM error_logs ORDER BY id DESC LIMIT 100').all();
  res.json({ logs });
});
