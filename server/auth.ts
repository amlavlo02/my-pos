import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.SESSION_SECRET?.trim() || EPHEMERAL_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export interface SessionPayload {
  userId: number;
  username: string;
  fullName: string;
  roleId: number;
  roleName: string;
  exp: number;
}

export function signToken(payload: Omit<SessionPayload, 'exp'>): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + 1000 * 60 * 60 * 24, // 24 hours
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.userId || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthenticatedUser {
  id: number;
  username: string;
  email: string;
  fullName: string;
  roleId: number;
  roleName: string;
  permissions: string[];
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export function getUserWithPermissions(userId: number): AuthenticatedUser | null {
  const user = db
    .prepare(
      `SELECT u.id, u.username, u.email, u.full_name, u.role_id, u.status, r.name as role_name
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.id = ?`,
    )
    .get(userId) as
    | {
        id: number;
        username: string;
        email: string;
        full_name: string;
        role_id: number;
        status: string;
        role_name: string;
      }
    | undefined;

  if (!user || user.status !== 'active') return null;

  const permRows = db
    .prepare(
      `SELECT p.module, p.action
       FROM role_permissions rp
       JOIN permissions p ON p.id = rp.permission_id
       WHERE rp.role_id = ?`,
    )
    .all(user.role_id) as Array<{ module: string; action: string }>;

  return {
    id: user.id,
    username: user.username,
    email: user.email,
    fullName: user.full_name,
    roleId: user.role_id,
    roleName: user.role_name,
    permissions: permRows.map((r) => `${r.module}:${r.action}`),
  };
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session token.' });
    return;
  }
  const user = getUserWithPermissions(payload.userId);
  if (!user) {
    res.status(401).json({ error: 'User account is inactive or no longer exists.' });
    return;
  }
  req.user = user;
  next();
}

export function requirePermission(module: string, action: string) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (user.roleName === 'Super Admin') {
      next();
      return;
    }
    if (!user.permissions.includes(`${module}:${action}`)) {
      res.status(403).json({
        error: `Access denied: missing ${module}:${action} permission for role ${user.roleName}.`,
      });
      return;
    }
    next();
  };
}

export function writeAuditLog(params: {
  userId?: number | null;
  username?: string;
  module: string;
  action: string;
  entityType?: string;
  entityId?: string | number;
  details?: string;
  ip?: string;
}): void {
  db.prepare(
    `INSERT INTO audit_logs (user_id, username, module, action, entity_type, entity_id, details, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    params.userId ?? null,
    params.username ?? 'system',
    params.module,
    params.action,
    params.entityType ?? '',
    String(params.entityId ?? ''),
    params.details ?? '',
    params.ip ?? '',
  );
}
