import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db, getSetting, setSetting } from './db.ts';
import type { SessionUser, UserRole } from '../src/types.ts';

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export interface AuthenticatedRequest extends Request {
  user?: SessionUser;
}

export function hashSecret(secret: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(secret, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifySecret(secret: string, expectedHash: string, salt: string): boolean {
  const { hash } = hashSecret(secret, salt);
  const bufA = Buffer.from(hash, 'hex');
  const bufB = Buffer.from(expectedHash, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyTimingSafeString(input: string, expected: string): boolean {
  const a = Buffer.from(input, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function isAdminConfigured(): boolean {
  const envCode = (process.env.ADMIN_ACCESS_CODE || '').trim();
  if (envCode.length > 0) return true;
  const storedHash = getSetting('admin_code_hash');
  return Boolean(storedHash);
}

export function verifyAdminCode(inputCode: string): boolean {
  const envCode = (process.env.ADMIN_ACCESS_CODE || '').trim();
  if (envCode.length > 0) {
    return verifyTimingSafeString(inputCode, envCode);
  }
  const storedHash = getSetting('admin_code_hash');
  const storedSalt = getSetting('admin_code_salt');
  if (!storedHash || !storedSalt) return false;
  return verifySecret(inputCode, storedHash, storedSalt);
}

export function claimInitialAdminCode(code: string): boolean {
  if (isAdminConfigured()) return false;
  const { hash, salt } = hashSecret(code);
  setSetting('admin_code_hash', hash);
  setSetting('admin_code_salt', salt);
  return true;
}

export function createSession(user: SessionUser): string {
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
  db.prepare(`
    INSERT INTO sessions (token, user_key, role, name, player_id, coach_id, nisn, avatar_url, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    token,
    user.userKey,
    user.role,
    user.name,
    user.playerId ?? null,
    user.coachId ?? null,
    user.nisn ?? null,
    user.avatarUrl ?? null,
    expiresAt,
    now.toISOString()
  );
  return token;
}

export function getSessionByToken(token: string): SessionUser | null {
  if (!token || typeof token !== 'string') return null;
  const row = db.prepare('SELECT * FROM sessions WHERE token = ?').get(token) as Record<string, unknown> | undefined;
  if (!row) return null;
  const expiresAt = Date.parse(String(row.expires_at));
  if (Number.isNaN(expiresAt) || expiresAt < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }

  const role = row.role as UserRole;
  const coachId = row.coach_id ? String(row.coach_id) : undefined;
  let coachSpecialty: SessionUser['coachSpecialty'];

  if (role === 'coach' && coachId) {
    const coachRow = db
      .prepare('SELECT specialty, active FROM coaches WHERE id = ?')
      .get(coachId) as { specialty?: string; active?: number } | undefined;
    if (!coachRow || Number(coachRow.active) !== 1) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
      return null;
    }
    coachSpecialty = coachRow.specialty === 'gk' ? 'gk' : 'all';
  }

  return {
    userKey: String(row.user_key),
    role,
    name: String(row.name),
    playerId: row.player_id ? String(row.player_id) : undefined,
    coachId,
    coachSpecialty,
    nisn: row.nisn ? String(row.nisn) : undefined,
    avatarUrl: row.avatar_url ? String(row.avatar_url) : undefined,
  };
}

export function deleteSession(token: string): void {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function requireAuth(roles?: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const user = getSessionByToken(token);
    if (!user) {
      res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir. Silakan masuk kembali.' });
      return;
    }
    if (roles && !roles.includes(user.role)) {
      res.status(403).json({ error: 'Anda tidak memiliki izin untuk mengakses fitur ini.' });
      return;
    }
    req.user = user;
    next();
  };
}
