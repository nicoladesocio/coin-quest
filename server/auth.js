import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { db } from './db.js';

const scrypt = promisify(scryptCallback);
const SESSION_COOKIE = 'cq_session';
const SESSION_DURATION = 1000 * 60 * 60 * 24 * 30;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export async function verifyPassword(password, encoded) {
  const [algorithm, salt, expected] = encoded.split('$');
  if (algorithm !== 'scrypt' || !salt || !expected) return false;
  const hash = await scrypt(password, Buffer.from(salt, 'base64url'), 64);
  const expectedHash = Buffer.from(expected, 'base64url');
  return expectedHash.length === hash.length && timingSafeEqual(hash, expectedHash);
}

export function createSession(res, userId) {
  const token = randomBytes(32).toString('hex');
  const expiresAt = Date.now() + SESSION_DURATION;
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expiresAt);
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_DURATION / 1000}`);
}

export function getSessionUser(req) {
  const cookies = req.headers.cookie?.split(';') || [];
  const session = cookies.map((cookie) => cookie.trim().split('=')).find(([key]) => key === SESSION_COOKIE);
  if (!session?.[1]) return null;
  const row = db.prepare(`
    SELECT u.* FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > ?
  `).get(session[1], Date.now());
  return row || null;
}

export function destroySession(req, res) {
  const cookies = req.headers.cookie?.split(';') || [];
  const session = cookies.map((cookie) => cookie.trim().split('=')).find(([key]) => key === SESSION_COOKIE);
  if (session?.[1]) db.prepare('DELETE FROM sessions WHERE token = ?').run(session[1]);
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
}
