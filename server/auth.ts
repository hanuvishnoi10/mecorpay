import type { NextFunction, Request, Response } from 'express';
import { execute, nowIso, queryOne } from './db.js';
import { env } from './env.js';
import { generateToken, getClientIp, sha256Hex } from './security.js';

export const USER_COOKIE = 'mecorpay_session';
export const ADMIN_COOKIE = 'mecorpay_admin_session';

const USER_SESSION_DAYS = 7;
const ADMIN_SESSION_HOURS = 12;

export interface AuthUser {
  id: number;
  public_id: string;
  email: string;
  full_name: string;
  phone: string;
  invite_code: string;
  email_verified: number;
  status: 'active' | 'suspended';
  created_at: string;
}

export interface AuthAdmin {
  id: number;
  email: string;
  full_name: string;
  role: 'super_admin' | 'admin';
  status: 'active' | 'suspended';
  created_at: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      admin?: AuthAdmin;
      sessionTokenHash?: string;
    }
  }
}

function cookieOptions(maxAgeMs: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: env.isProd,
    path: '/',
    maxAge: maxAgeMs,
  };
}

export async function createSession(
  res: Response,
  req: Request,
  actorType: 'user' | 'admin',
  actorId: number,
): Promise<void> {
  const rawToken = generateToken(32);
  const tokenHash = sha256Hex(rawToken);
  const maxAgeMs =
    actorType === 'admin'
      ? ADMIN_SESSION_HOURS * 60 * 60 * 1000
      : USER_SESSION_DAYS * 24 * 60 * 60 * 1000;
  const expiresAt = new Date(Date.now() + maxAgeMs).toISOString();

  await execute(
    `INSERT INTO sessions (token_hash, actor_type, actor_id, ip_address, user_agent, expires_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      tokenHash,
      actorType,
      actorId,
      getClientIp(req),
      (req.headers['user-agent'] || '').slice(0, 255),
      expiresAt,
      nowIso(),
    ],
  );

  res.cookie(actorType === 'admin' ? ADMIN_COOKIE : USER_COOKIE, rawToken, cookieOptions(maxAgeMs));
}

export async function clearSession(res: Response, req: Request, actorType: 'user' | 'admin'): Promise<void> {
  const cookieName = actorType === 'admin' ? ADMIN_COOKIE : USER_COOKIE;
  const rawToken = req.cookies?.[cookieName];
  if (typeof rawToken === 'string' && rawToken.length > 0) {
    await execute('DELETE FROM sessions WHERE token_hash = $1 AND actor_type = $2', [sha256Hex(rawToken), actorType]);
  }
  res.clearCookie(cookieName, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProd,
    path: '/',
  });
}

export async function revokeAllUserSessions(userId: number): Promise<void> {
  await execute("DELETE FROM sessions WHERE actor_type = 'user' AND actor_id = $1", [userId]);
}

export async function purgeExpiredSessions(): Promise<void> {
  await execute('DELETE FROM sessions WHERE expires_at < $1', [nowIso()]);
}

export async function requireUser(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const rawToken = req.cookies?.[USER_COOKIE];
    if (typeof rawToken !== 'string' || rawToken.length < 20) {
      res.status(401).json({ error: 'Authentication required. Please log in.' });
      return;
    }

    const tokenHash = sha256Hex(rawToken);
    const row = await queryOne<AuthUser & { expires_at: string }>(
      `SELECT u.id, u.public_id, u.email, u.full_name, u.phone, u.invite_code, u.email_verified, u.status, u.created_at, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.actor_id
       WHERE s.token_hash = $1 AND s.actor_type = 'user'`,
      [tokenHash],
    );

    if (!row || new Date(row.expires_at).getTime() <= Date.now()) {
      res.clearCookie(USER_COOKIE, { path: '/' });
      res.status(401).json({ error: 'Session expired. Please log in again.' });
      return;
    }

    if (row.status !== 'active') {
      await execute('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
      res.clearCookie(USER_COOKIE, { path: '/' });
      res.status(403).json({ error: 'Your account has been suspended. Please contact support.' });
      return;
    }

    req.user = {
      id: row.id,
      public_id: row.public_id,
      email: row.email,
      full_name: row.full_name,
      phone: row.phone,
      invite_code: row.invite_code,
      email_verified: row.email_verified,
      status: row.status,
      created_at: row.created_at,
    };
    req.sessionTokenHash = tokenHash;
    next();
  } catch (err) {
    next(err);
  }
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const rawToken = req.cookies?.[ADMIN_COOKIE];
    if (typeof rawToken !== 'string' || rawToken.length < 20) {
      res.status(401).json({ error: 'Admin authentication required.' });
      return;
    }

    const tokenHash = sha256Hex(rawToken);
    const row = await queryOne<AuthAdmin & { expires_at: string }>(
      `SELECT a.id, a.email, a.full_name, a.role, a.status, a.created_at, s.expires_at
       FROM sessions s
       JOIN admin_users a ON a.id = s.actor_id
       WHERE s.token_hash = $1 AND s.actor_type = 'admin'`,
      [tokenHash],
    );

    if (!row || new Date(row.expires_at).getTime() <= Date.now()) {
      res.clearCookie(ADMIN_COOKIE, { path: '/' });
      res.status(401).json({ error: 'Admin session expired. Please sign in again.' });
      return;
    }

    if (row.status !== 'active') {
      await execute('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
      res.clearCookie(ADMIN_COOKIE, { path: '/' });
      res.status(403).json({ error: 'Admin account is suspended.' });
      return;
    }

    req.admin = {
      id: row.id,
      email: row.email,
      full_name: row.full_name,
      role: row.role,
      status: row.status,
      created_at: row.created_at,
    };
    req.sessionTokenHash = tokenHash;
    next();
  } catch (err) {
    next(err);
  }
}

export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
  if (safeMethods.includes(req.method)) {
    next();
    return;
  }

  const origin = req.headers.origin;
  if (origin) {
    const allowed = new Set([
      env.appOrigin,
      env.publicAppUrl,
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      `http://localhost:${env.port}`,
      `http://127.0.0.1:${env.port}`,
    ]);
    if (!allowed.has(origin.replace(/\/+$/, ''))) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
  }

  const requestedWith = req.headers['x-requested-with'];
  if (requestedWith !== 'MecorPay') {
    res.status(403).json({ error: 'Missing CSRF protection header.' });
    return;
  }

  next();
}
