import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, getState, inTransaction, publicUser } from './db.js';
import { createSession, destroySession, getSessionUser, hashPassword, verifyPassword } from './auth.js';

const port = Number(process.env.PORT || 5173);
const rootDirectory = path.dirname(fileURLToPath(import.meta.url));
const distDirectory = path.resolve(rootDirectory, '../dist');
const publicDirectory = path.resolve(rootDirectory, '../public');
const themes = ['metal-slug', 'puzzle-bobble', 'tetris', 'space-invaders', 'pac-man'];
const coinValue = 10;
const maxBatchCoins = 100;
const eventClients = new Set();

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1000000) reject(new ApiError(413, 'Richiesta troppo grande'));
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new ApiError(400, 'JSON non valido'));
      }
    });
    req.on('error', reject);
  });
}

function requireUser(req, res) {
  const user = getSessionUser(req);
  if (!user) {
    sendJson(res, 401, { error: 'Accedi per continuare' });
    return null;
  }
  return user;
}

function broadcast() {
  for (const client of eventClients) client.write('data: {"type":"update"}\n\n');
}

function makeRoomCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
  } while (db.prepare('SELECT id FROM rooms WHERE code = ?').get(code));
  return code;
}

function roomIdFrom(pathname, action) {
  const match = pathname.match(new RegExp(`^/api/rooms/(\\d+)/${action}$`));
  return match ? Number(match[1]) : null;
}

function readCoinCount(body) {
  const count = body.count === undefined ? 1 : body.count;
  if (!Number.isInteger(count) || count < 1 || count > maxBatchCoins) {
    throw new ApiError(400, 'Numero di Catelli Coin non valido');
  }
  return count;
}

function membership(roomId, userId) {
  return db.prepare('SELECT * FROM room_members WHERE room_id = ? AND user_id = ?').get(roomId, userId);
}

function ensureBank(roomId) {
  db.prepare('INSERT OR IGNORE INTO bank_accounts (room_id, balance) VALUES (?, 0)').run(roomId);
}

function publicFeatureRequest(row) {
  return { id: row.id, name: row.name, request: row.request, createdAt: row.created_at };
}

async function handleApi(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'GET' && pathname === '/api/feature-requests') {
    const requests = db.prepare('SELECT * FROM feature_requests ORDER BY id DESC LIMIT 100').all().map(publicFeatureRequest);
    return sendJson(res, 200, { requests });
  }

  if (req.method === 'POST' && pathname === '/api/feature-requests') {
    const body = await readBody(req);
    const name = String(body.name || '').trim();
    const request = String(body.request || '').trim();
    if (!name || name.length > 80) throw new ApiError(400, 'Nome: 1-80 caratteri');
    if (!request || request.length > 1000) throw new ApiError(400, 'Richiesta: 1-1000 caratteri');
    const result = db.prepare('INSERT INTO feature_requests (name, request, created_at) VALUES (?, ?, ?)')
      .run(name, request, new Date().toISOString());
    const row = db.prepare('SELECT * FROM feature_requests WHERE id = ?').get(Number(result.lastInsertRowid));
    return sendJson(res, 201, { request: publicFeatureRequest(row) });
  }

  if (req.method === 'POST' && pathname === '/api/auth/register') {
    const body = await readBody(req);
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    if (!/^[\p{L}\p{N}_ -]{3,24}$/u.test(username)) {
      throw new ApiError(400, 'Username: 3-24 caratteri, solo lettere, numeri, spazi, _ o -');
    }
    if (password.length < 6 || password.length > 128) {
      throw new ApiError(400, 'Password: minimo 6 caratteri');
    }
    if (db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username)) {
      throw new ApiError(409, 'Questo username è già in uso');
    }
    const passwordHash = await hashPassword(password);
    const theme = themes[randomInt(themes.length)];
    const result = inTransaction(() => db.prepare(
      'INSERT INTO users (username, password_hash, theme, created_at) VALUES (?, ?, ?, ?)',
    ).run(username, passwordHash, theme, new Date().toISOString()));
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(result.lastInsertRowid));
    createSession(res, user.id);
    return sendJson(res, 201, { user: publicUser(user), state: getState(user.id) });
  }

  if (req.method === 'POST' && pathname === '/api/auth/login') {
    const body = await readBody(req);
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    const user = db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(username);
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      throw new ApiError(401, 'Username o password non corretti');
    }
    createSession(res, user.id);
    return sendJson(res, 200, { user: publicUser(user), state: getState(user.id) });
  }

  if (req.method === 'POST' && pathname === '/api/auth/logout') {
    destroySession(req, res);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'GET' && pathname === '/api/me') {
    const user = getSessionUser(req);
    if (!user) throw new ApiError(401, 'Sessione scaduta');
    return sendJson(res, 200, { user: publicUser(user) });
  }

  if (req.method === 'GET' && pathname === '/api/state') {
    const user = requireUser(req, res);
    if (!user) return;
    return sendJson(res, 200, { state: getState(user.id) });
  }

  if (req.method === 'GET' && pathname === '/api/events') {
    const user = requireUser(req, res);
    if (!user) return;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write('retry: 3000\n\n');
    eventClients.add(res);
    const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 20000);
    heartbeat.unref();
    req.on('close', () => {
      clearInterval(heartbeat);
      eventClients.delete(res);
    });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/rooms') {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const name = String(body.name || '').trim();
    if (name.length < 2 || name.length > 40) throw new ApiError(400, 'Nome stanza: 2-40 caratteri');
    const room = inTransaction(() => {
      const result = db.prepare('INSERT INTO rooms (name, code, owner_id, created_at) VALUES (?, ?, ?, ?)')
        .run(name, makeRoomCode(), user.id, new Date().toISOString());
      const roomId = Number(result.lastInsertRowid);
      db.prepare('INSERT INTO room_members (room_id, user_id, balance) VALUES (?, ?, 0)').run(roomId, user.id);
      db.prepare('INSERT INTO bank_accounts (room_id, balance) VALUES (?, 0)').run(roomId);
      return roomId;
    });
    broadcast();
    return sendJson(res, 201, { state: getState(user.id), roomId: room });
  }

  if (req.method === 'POST' && pathname === '/api/rooms/join') {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const code = String(body.code || '').trim().toUpperCase();
    const room = db.prepare('SELECT * FROM rooms WHERE code = ?').get(code);
    if (!room) throw new ApiError(404, 'Nessuna stanza con questo codice');
    inTransaction(() => {
      db.prepare('INSERT OR IGNORE INTO room_members (room_id, user_id, balance) VALUES (?, ?, 0)').run(room.id, user.id);
    });
    broadcast();
    return sendJson(res, 200, { state: getState(user.id), roomId: room.id });
  }

  const joinRoomId = roomIdFrom(pathname, 'join');
  if (req.method === 'POST' && joinRoomId) {
    const user = requireUser(req, res);
    if (!user) return;
    const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(joinRoomId);
    if (!room) throw new ApiError(404, 'Stanza non trovata');
    inTransaction(() => {
      db.prepare('INSERT OR IGNORE INTO room_members (room_id, user_id, balance) VALUES (?, ?, 0)').run(room.id, user.id);
    });
    broadcast();
    return sendJson(res, 200, { state: getState(user.id), roomId: room.id });
  }

  const coinRoomId = roomIdFrom(pathname, 'coins');
  if (req.method === 'POST' && coinRoomId) {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const count = readCoinCount(body);
    const amount = coinValue * count;
    if (!membership(coinRoomId, user.id)) throw new ApiError(403, 'Devi prima unirti a questa stanza');
    inTransaction(() => {
      db.prepare('UPDATE room_members SET balance = balance + ? WHERE room_id = ? AND user_id = ?')
        .run(amount, coinRoomId, user.id);
      const insert = db.prepare('INSERT INTO transactions (room_id, sender_id, receiver_id, amount, kind, created_at) VALUES (?, ?, NULL, ?, ?, ?)');
      const createdAt = new Date().toISOString();
      for (let index = 0; index < count; index += 1) {
        insert.run(coinRoomId, user.id, coinValue, 'coin', createdAt);
      }
    });
    broadcast();
    return sendJson(res, 200, { state: getState(user.id) });
  }

  const payRoomId = roomIdFrom(pathname, 'pay');
  if (req.method === 'POST' && payRoomId) {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const receiverId = Number(body.receiverId);
    const count = readCoinCount(body);
    const amount = coinValue * count;
    if (!Number.isInteger(receiverId) || receiverId === user.id) {
      throw new ApiError(400, 'Seleziona un altro giocatore');
    }
    inTransaction(() => {
      const sender = membership(payRoomId, user.id);
      const receiver = membership(payRoomId, receiverId);
      if (!sender) throw new ApiError(403, 'Devi prima unirti a questa stanza');
      if (!receiver) throw new ApiError(400, 'Il destinatario non è in questa stanza');
      const debit = db.prepare(`
        UPDATE room_members SET balance = balance - ?
        WHERE room_id = ? AND user_id = ? AND balance >= ?
      `).run(amount, payRoomId, user.id, amount);
      if (debit.changes !== 1) throw new ApiError(400, 'Saldo insufficiente: aggiungi prima un Catelli Coin');
      db.prepare('UPDATE room_members SET balance = balance + ? WHERE room_id = ? AND user_id = ?')
        .run(amount, payRoomId, receiverId);
      const insert = db.prepare('INSERT INTO transactions (room_id, sender_id, receiver_id, amount, kind, created_at) VALUES (?, ?, ?, ?, ?, ?)');
      const createdAt = new Date().toISOString();
      for (let index = 0; index < count; index += 1) {
        insert.run(payRoomId, user.id, receiverId, coinValue, 'transfer', createdAt);
      }
    });
    broadcast();
    return sendJson(res, 200, { state: getState(user.id) });
  }

  const bankDepositRoomId = roomIdFrom(pathname, 'bank/deposit');
  if (req.method === 'POST' && bankDepositRoomId) {
    const user = requireUser(req, res);
    if (!user) return;
    inTransaction(() => {
      if (!membership(bankDepositRoomId, user.id)) throw new ApiError(403, 'Devi prima unirti a questa stanza');
      ensureBank(bankDepositRoomId);
      const debit = db.prepare(`
        UPDATE room_members SET balance = balance - ?
        WHERE room_id = ? AND user_id = ? AND balance >= ?
      `).run(coinValue, bankDepositRoomId, user.id, coinValue);
      if (debit.changes !== 1) throw new ApiError(400, 'Saldo insufficiente per versare al banco');
      db.prepare('UPDATE bank_accounts SET balance = balance + ? WHERE room_id = ?').run(coinValue, bankDepositRoomId);
      db.prepare('INSERT INTO transactions (room_id, sender_id, receiver_id, amount, kind, created_at) VALUES (?, ?, NULL, ?, ?, ?)')
        .run(bankDepositRoomId, user.id, coinValue, 'bank_deposit', new Date().toISOString());
    });
    broadcast();
    return sendJson(res, 200, { state: getState(user.id) });
  }

  const bankWithdrawalRoomId = roomIdFrom(pathname, 'bank/withdraw');
  if (req.method === 'POST' && bankWithdrawalRoomId) {
    const user = requireUser(req, res);
    if (!user) return;
    inTransaction(() => {
      if (!membership(bankWithdrawalRoomId, user.id)) throw new ApiError(403, 'Devi prima unirti a questa stanza');
      ensureBank(bankWithdrawalRoomId);
      const withdrawal = db.prepare(`
        UPDATE bank_accounts SET balance = balance - ?
        WHERE room_id = ? AND balance >= ?
      `).run(coinValue, bankWithdrawalRoomId, coinValue);
      if (withdrawal.changes !== 1) throw new ApiError(400, 'Saldo del banco insufficiente');
      db.prepare('UPDATE room_members SET balance = balance + ? WHERE room_id = ? AND user_id = ?')
        .run(coinValue, bankWithdrawalRoomId, user.id);
      db.prepare('INSERT INTO transactions (room_id, sender_id, receiver_id, amount, kind, created_at) VALUES (?, NULL, ?, ?, ?, ?)')
        .run(bankWithdrawalRoomId, user.id, coinValue, 'bank_withdrawal', new Date().toISOString());
    });
    broadcast();
    return sendJson(res, 200, { state: getState(user.id) });
  }

  const equalizeRoomId = roomIdFrom(pathname, 'equalize');
  if (req.method === 'POST' && equalizeRoomId) {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const otherUserId = Number(body.receiverId);
    if (!Number.isInteger(otherUserId) || otherUserId === user.id) {
      throw new ApiError(400, 'Seleziona un altro giocatore');
    }
    inTransaction(() => {
      if (!membership(equalizeRoomId, user.id)) throw new ApiError(403, 'Devi prima unirti a questa stanza');
      if (!membership(equalizeRoomId, otherUserId)) throw new ApiError(400, 'Il player non è in questa stanza');
      const entries = db.prepare(`
        SELECT kind, sender_id, receiver_id, amount
        FROM transactions
        WHERE room_id = ? AND kind IN ('transfer', 'settlement')
          AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))
      `).all(equalizeRoomId, user.id, otherUserId, otherUserId, user.id);
      let regularForward = 0;
      let regularBackward = 0;
      let settlementForward = 0;
      let settlementBackward = 0;
      for (const entry of entries) {
        const forward = entry.sender_id === user.id && entry.receiver_id === otherUserId;
        if (entry.kind === 'transfer') {
          if (forward) regularForward += entry.amount;
          else regularBackward += entry.amount;
        } else if (forward) settlementForward += entry.amount;
        else settlementBackward += entry.amount;
      }
      const debt = regularForward - regularBackward - settlementForward + settlementBackward;
      if (debt === 0) throw new ApiError(400, 'Nessun debito da equalizzare tra questi player');
      const payerId = debt > 0 ? user.id : otherUserId;
      const payeeId = debt > 0 ? otherUserId : user.id;
      const amount = Math.abs(debt);
      if (payerId !== user.id) throw new ApiError(403, 'Solo il player debitore può equalizzare il debito');
      db.prepare('INSERT INTO transactions (room_id, sender_id, receiver_id, amount, kind, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(equalizeRoomId, user.id, payeeId, amount, 'settlement', new Date().toISOString());
    });
    broadcast();
    return sendJson(res, 200, { state: getState(user.id) });
  }

  throw new ApiError(404, 'Endpoint non trovato');
}

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
};

async function servePublic(res, pathname) {
  const relative = pathname.replace(/^\//, '');
  const filePath = path.resolve(publicDirectory, relative);
  if (!filePath.startsWith(`${publicDirectory}${path.sep}`)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  try {
    const content = await readFile(filePath);
    const headers = { 'Content-Type': contentTypes[path.extname(filePath)] || 'application/octet-stream' };
    if (pathname === '/sw.js') headers['Service-Worker-Allowed'] = '/';
    res.writeHead(200, headers);
    return res.end(content);
  } catch {
    res.writeHead(404);
    return res.end('Not found');
  }
}

async function serveStatic(req, res, pathname) {
  const base = '/__preview/5173/';
  let relative = pathname.startsWith(base) ? pathname.slice(base.length) : pathname.replace(/^\//, '');
  if (!relative || relative === 'index.html') relative = 'index.html';
  let filePath = path.resolve(distDirectory, relative);
  if (!filePath.startsWith(`${distDirectory}${path.sep}`)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  try {
    const content = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': contentTypes[path.extname(filePath)] || 'application/octet-stream' });
    return res.end(content);
  } catch {
    if (path.extname(relative)) {
      res.writeHead(404);
      return res.end('Not found');
    }
    filePath = path.join(distDirectory, 'index.html');
    const content = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': contentTypes['.html'] });
    return res.end(content);
  }
}

let vite;
if (process.env.NODE_ENV !== 'production') {
  const { createServer: createViteServer } = await import('vite');
  vite = await createViteServer({
    server: { middlewareMode: true, hmr: false },
    appType: 'spa',
  });
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    const apiMatch = url.pathname.match(/^(?:\/__preview\/\d+)?(\/api\/.*)$/);
    if (apiMatch) return await handleApi(req, res, apiMatch[1]);
    if (url.pathname === '/sw.js' || url.pathname === '/manifest.webmanifest' || url.pathname.startsWith('/icons/')) {
      return await servePublic(res, url.pathname);
    }
    if (vite) return vite.middlewares(req, res);
    return await serveStatic(req, res, url.pathname);
  } catch (error) {
    if (res.headersSent) return res.end();
    const status = error instanceof ApiError ? error.status : 500;
    if (status === 500) console.error(error);
    return sendJson(res, status, { error: error instanceof ApiError ? error.message : 'Errore del server' });
  }
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Catelli Day ready on port ${port}`);
});
