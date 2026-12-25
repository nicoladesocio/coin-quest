import scryptJs from 'scrypt-js';
import { get, run } from './db.js';

const { scrypt } = scryptJs;

const SESSION_COOKIE = 'cq_session';
const SESSION_DURATION = 1000 * 60 * 60 * 24 * 30;
const encoder = new TextEncoder();

function randomBytes(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

function toBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function toHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function equalBytes(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scrypt(encoder.encode(password), salt, 16384, 8, 1, 64);
  return `scrypt$${toBase64Url(salt)}$${toBase64Url(hash)}`;
}

export async function verifyPassword(password, encoded) {
  try {
    const [algorithm, salt, expected] = encoded.split('$');
    if (algorithm !== 'scrypt' || !salt || !expected) return false;
    const hash = await scrypt(encoder.encode(password), fromBase64Url(salt), 16384, 8, 1, 64);
    return equalBytes(hash, fromBase64Url(expected));
  } catch {
    return false;
  }
}

function sessionToken(request) {
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === SESSION_COOKIE) return part.slice(separator + 1).trim();
  }
  return null;
}

function cookie(value, request, maxAge) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${value}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export async function createSession(env, userId, request) {
  const token = toHex(randomBytes(32));
  const expiresAt = Date.now() + SESSION_DURATION;
  await run(env, 'INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)', [token, userId, expiresAt]);
  return cookie(token, request, SESSION_DURATION / 1000);
}

export async function getSessionUser(env, request) {
  const token = sessionToken(request);
  if (!token) return null;
  return await get(env, `
    SELECT u.* FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > ?
  `, [token, Date.now()]);
}

export async function destroySession(env, request) {
  const token = sessionToken(request);
  if (token) await run(env, 'DELETE FROM sessions WHERE token = ?', [token]);
  return cookie('', request, 0);
}
