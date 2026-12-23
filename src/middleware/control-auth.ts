import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';

const SESSION_SECRET =
  process.env.CONTROL_SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const attemptBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkControlRateLimit(req: Request): { allowed: boolean; retryAfterSec?: number } {
  const ip =
    (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
    req.socket.remoteAddress ||
    'unknown';
  const now = Date.now();
  const entry = attemptBuckets.get(ip);
  if (!entry || now > entry.resetAt) {
    attemptBuckets.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return { allowed: true };
  }
  entry.count += 1;
  if (entry.count > 12) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true };
}

export function hashPasswordScrypt(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPasswordScrypt(password: string, salt: string, storedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(storedHash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function timingSafeStringMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function issueAdminSessionToken(username: string): string {
  const exp = Date.now() + 4 * 60 * 60 * 1000; // 4 hours
  const payload = Buffer.from(
    JSON.stringify({ role: 'owner', username, exp }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyAdminSessionToken(token: string): { username: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  if (!timingSafeStringMatch(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (parsed.role !== 'owner' || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return { username: String(parsed.username || '') };
  } catch {
    return null;
  }
}

export interface AdminRequest extends Request {
  adminOwner?: { username: string };
}

export function requireAdminAuth(req: AdminRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Owner authentication required.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const verified = verifyAdminSessionToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Invalid or expired owner session.' });
    return;
  }
  req.adminOwner = verified;
  next();
}
