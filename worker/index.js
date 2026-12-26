import { all, batch, changes, get, getState, lastRowId, publicUser, run, statement } from './db.js';
import { createSession, destroySession, getSessionUser, hashPassword, verifyPassword } from './auth.js';

const themes = ['metal-slug', 'puzzle-bobble', 'tetris', 'space-invaders', 'pac-man'];
const coinValue = 10;
const maxBatchCoins = 100;

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

async function readBody(request) {
  const text = await request.text();
  if (text.length > 1000000) throw new ApiError(413, 'Richiesta troppo grande');
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError(400, 'JSON non valido');
  }
}

async function requireUser(env, request) {
  const user = await getSessionUser(env, request);
  if (!user) throw new ApiError(401, 'Accedi per continuare');
  return user;
}

function randomInt(max) {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return values[0] % max;
}

async function makeRoomCode(env) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
  } while (await get(env, 'SELECT id FROM rooms WHERE code = ?', [code]));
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

async function membership(env, roomId, userId) {
  return await get(env, 'SELECT * FROM room_members WHERE room_id = ? AND user_id = ?', [roomId, userId]);
}

function publicFeatureRequest(row) {
  return { id: row.id, name: row.name, request: row.request, createdAt: row.created_at };
}

async function balanceBatch(env, statements, message) {
  try {
    return await batch(env, statements);
  } catch (error) {
    if (String(error?.message || error).includes('Saldo insufficiente')) throw new ApiError(400, message);
    throw error;
  }
}

async function debtBetween(env, roomId, firstId, secondId) {
  const entries = await all(env, `
    SELECT kind, sender_id, receiver_id, amount
    FROM transactions
    WHERE room_id = ? AND kind IN ('transfer', 'settlement')
      AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))
  `, [roomId, firstId, secondId, secondId, firstId]);
  let regularForward = 0;
  let regularBackward = 0;
  let settlementForward = 0;
  let settlementBackward = 0;
  for (const entry of entries) {
    const forward = entry.sender_id === firstId && entry.receiver_id === secondId;
    if (entry.kind === 'transfer') {
      if (forward) regularForward += entry.amount;
      else regularBackward += entry.amount;
    } else if (forward) settlementForward += entry.amount;
    else settlementBackward += entry.amount;
  }
  return regularForward - regularBackward - settlementForward + settlementBackward;
}

async function insertSettlement(env, roomId, userId, otherUserId, amount, expectedDebt) {
  const result = await run(env, `
    INSERT INTO transactions (room_id, sender_id, receiver_id, amount, kind, created_at)
    SELECT ?, ?, ?, ?, 'settlement', ?
    WHERE (
      COALESCE((SELECT SUM(amount) FROM transactions WHERE room_id = ? AND kind = 'transfer' AND sender_id = ? AND receiver_id = ?), 0)
      - COALESCE((SELECT SUM(amount) FROM transactions WHERE room_id = ? AND kind = 'transfer' AND sender_id = ? AND receiver_id = ?), 0)
      - COALESCE((SELECT SUM(amount) FROM transactions WHERE room_id = ? AND kind = 'settlement' AND sender_id = ? AND receiver_id = ?), 0)
      + COALESCE((SELECT SUM(amount) FROM transactions WHERE room_id = ? AND kind = 'settlement' AND sender_id = ? AND receiver_id = ?), 0)
    ) = ?
  `, [
    roomId, userId, otherUserId, amount, new Date().toISOString(),
    roomId, userId, otherUserId,
    roomId, otherUserId, userId,
    roomId, userId, otherUserId,
    roomId, otherUserId, userId,
    expectedDebt,
  ]);
  if (changes(result) !== 1) throw new ApiError(409, 'Debito già aggiornato');
}

function eventsResponse() {
  const encoder = new TextEncoder();
  let interval;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('retry: 3000\n\n'));
      interval = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': heartbeat\n\n'));
        } catch {
          clearInterval(interval);
        }
      }, 15000);
    },
    cancel() {
      clearInterval(interval);
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
    },
  });
}

async function handleApi(env, request, pathname) {
  const method = request.method;
  if (method === 'GET' && pathname === '/api/health') return json({ ok: true });

  if (method === 'GET' && pathname === '/api/feature-requests') {
    const requests = (await all(env, 'SELECT * FROM feature_requests ORDER BY id DESC LIMIT 100')).map(publicFeatureRequest);
    return json({ requests });
  }

  if (method === 'POST' && pathname === '/api/feature-requests') {
    const body = await readBody(request);
    const name = String(body.name || '').trim();
    const requestText = String(body.request || '').trim();
    if (!name || name.length > 80) throw new ApiError(400, 'Nome: 1-80 caratteri');
    if (!requestText || requestText.length > 1000) throw new ApiError(400, 'Richiesta: 1-1000 caratteri');
    const result = await run(env, 'INSERT INTO feature_requests (name, request, created_at) VALUES (?, ?, ?)', [name, requestText, new Date().toISOString()]);
    const row = await get(env, 'SELECT * FROM feature_requests WHERE id = ?', [lastRowId(result)]);
    return json({ request: publicFeatureRequest(row) }, 201);
  }

  if (method === 'POST' && pathname === '/api/auth/register') {
    const body = await readBody(request);
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    if (!/^[\p{L}\p{N}_ -]{3,24}$/u.test(username)) throw new ApiError(400, 'Username: 3-24 caratteri, solo lettere, numeri, spazi, _ o -');
    if (password.length < 6 || password.length > 128) throw new ApiError(400, 'Password: minimo 6 caratteri');
    if (await get(env, 'SELECT id FROM users WHERE username = ? COLLATE NOCASE', [username])) throw new ApiError(409, 'Questo username è già in uso');
    const passwordHash = await hashPassword(password);
    let result;
    try {
      result = await run(env, 'INSERT INTO users (username, password_hash, theme, created_at) VALUES (?, ?, ?, ?)', [username, passwordHash, themes[randomInt(themes.length)], new Date().toISOString()]);
    } catch (error) {
      if (String(error?.message || error).includes('UNIQUE')) throw new ApiError(409, 'Questo username è già in uso');
      throw error;
    }
    const user = await get(env, 'SELECT * FROM users WHERE id = ?', [lastRowId(result)]);
    const sessionCookie = await createSession(env, user.id, request);
    return json({ user: publicUser(user), state: await getState(env, user.id) }, 201, { 'Set-Cookie': sessionCookie });
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    const body = await readBody(request);
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    const user = await get(env, 'SELECT * FROM users WHERE username = ? COLLATE NOCASE', [username]);
    if (!user || !(await verifyPassword(password, user.password_hash))) throw new ApiError(401, 'Username o password non corretti');
    const sessionCookie = await createSession(env, user.id, request);
    return json({ user: publicUser(user), state: await getState(env, user.id) }, 200, { 'Set-Cookie': sessionCookie });
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    const sessionCookie = await destroySession(env, request);
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie });
  }

  if (method === 'GET' && pathname === '/api/me') {
    const user = await getSessionUser(env, request);
    if (!user) throw new ApiError(401, 'Sessione scaduta');
    return json({ user: publicUser(user) });
  }

  if (method === 'GET' && pathname === '/api/state') {
    const user = await requireUser(env, request);
    return json({ state: await getState(env, user.id) });
  }

  if (method === 'GET' && pathname === '/api/events') {
    await requireUser(env, request);
    return eventsResponse();
  }

  if (method === 'POST' && pathname === '/api/rooms') {
    const user = await requireUser(env, request);
    const body = await readBody(request);
    const name = String(body.name || '').trim();
    if (name.length < 2 || name.length > 40) throw new ApiError(400, 'Nome stanza: 2-40 caratteri');
    const code = await makeRoomCode(env);
    await batch(env, [
      statement(env, 'INSERT INTO rooms (name, code, owner_id, created_at) VALUES (?, ?, ?, ?)', [name, code, user.id, new Date().toISOString()]),
      statement(env, 'INSERT INTO room_members (room_id, user_id, balance) SELECT id, ?, 0 FROM rooms WHERE code = ?', [user.id, code]),
      statement(env, 'INSERT INTO bank_accounts (room_id, balance) SELECT id, 0 FROM rooms WHERE code = ?', [code]),
    ]);
    const room = await get(env, 'SELECT * FROM rooms WHERE code = ?', [code]);
    return json({ state: await getState(env, user.id), roomId: room.id }, 201);
  }

  if (method === 'POST' && pathname === '/api/rooms/join') {
    const user = await requireUser(env, request);
    const body = await readBody(request);
    const code = String(body.code || '').trim().toUpperCase();
    const room = await get(env, 'SELECT * FROM rooms WHERE code = ?', [code]);
    if (!room) throw new ApiError(404, 'Nessuna stanza con questo codice');
    await batch(env, [
      statement(env, 'INSERT OR IGNORE INTO room_members (room_id, user_id, balance) VALUES (?, ?, 0)', [room.id, user.id]),
      statement(env, 'INSERT OR IGNORE INTO bank_accounts (room_id, balance) VALUES (?, 0)', [room.id]),
    ]);
    return json({ state: await getState(env, user.id), roomId: room.id });
  }

  const joinRoomId = roomIdFrom(pathname, 'join');
  if (method === 'POST' && joinRoomId) {
    const user = await requireUser(env, request);
    const room = await get(env, 'SELECT * FROM rooms WHERE id = ?', [joinRoomId]);
    if (!room) throw new ApiError(404, 'Stanza non trovata');
    await batch(env, [
      statement(env, 'INSERT OR IGNORE INTO room_members (room_id, user_id, balance) VALUES (?, ?, 0)', [room.id, user.id]),
      statement(env, 'INSERT OR IGNORE INTO bank_accounts (room_id, balance) VALUES (?, 0)', [room.id]),
    ]);
    return json({ state: await getState(env, user.id), roomId: room.id });
  }

  const coinRoomId = roomIdFrom(pathname, 'coins');
  if (method === 'POST' && coinRoomId) {
    const user = await requireUser(env, request);
    const body = await readBody(request);
    const count = readCoinCount(body);
    const amount = coinValue * count;
    if (!await membership(env, coinRoomId, user.id)) throw new ApiError(403, 'Devi prima unirti a questa stanza');
    const statements = [
      statement(env, 'UPDATE room_members SET balance = balance + ? WHERE room_id = ? AND user_id = ?', [amount, coinRoomId, user.id]),
    ];
    const createdAt = new Date().toISOString();
    for (let index = 0; index < count; index += 1) {
      statements.push(statement(env, 'INSERT INTO transactions (room_id, sender_id, receiver_id, amount, kind, created_at) VALUES (?, ?, NULL, ?, ?, ?)', [coinRoomId, user.id, coinValue, 'coin', createdAt]));
    }
    await batch(env, statements);
    return json({ state: await getState(env, user.id) });
  }

  const payRoomId = roomIdFrom(pathname, 'pay');
  if (method === 'POST' && payRoomId) {
    const user = await requireUser(env, request);
    const body = await readBody(request);
    const receiverId = Number(body.receiverId);
    const count = readCoinCount(body);
    const amount = coinValue * count;
    if (!Number.isInteger(receiverId) || receiverId === user.id) throw new ApiError(400, 'Seleziona un altro giocatore');
    if (!await membership(env, payRoomId, user.id)) throw new ApiError(403, 'Devi prima unirti a questa stanza');
    if (!await membership(env, payRoomId, receiverId)) throw new ApiError(400, 'Il destinatario non è in questa stanza');
    const statements = [
      statement(env, 'UPDATE room_members SET balance = balance - ? WHERE room_id = ? AND user_id = ?', [amount, payRoomId, user.id]),
      statement(env, 'UPDATE room_members SET balance = balance + ? WHERE room_id = ? AND user_id = ?', [amount, payRoomId, receiverId]),
    ];
    const createdAt = new Date().toISOString();
    for (let index = 0; index < count; index += 1) {
      statements.push(statement(env, 'INSERT INTO transactions (room_id, sender_id, receiver_id, amount, kind, created_at) VALUES (?, ?, ?, ?, ?, ?)', [payRoomId, user.id, receiverId, coinValue, 'transfer', createdAt]));
    }
    await balanceBatch(env, statements, 'Saldo insufficiente: aggiungi prima un Catelli Coin');
    return json({ state: await getState(env, user.id) });
  }

  const bankDepositRoomId = roomIdFrom(pathname, 'bank/deposit');
  if (method === 'POST' && bankDepositRoomId) {
    const user = await requireUser(env, request);
    if (!await membership(env, bankDepositRoomId, user.id)) throw new ApiError(403, 'Devi prima unirti a questa stanza');
    await balanceBatch(env, [
      statement(env, 'INSERT OR IGNORE INTO bank_accounts (room_id, balance) VALUES (?, 0)', [bankDepositRoomId]),
      statement(env, 'UPDATE room_members SET balance = balance - ? WHERE room_id = ? AND user_id = ?', [coinValue, bankDepositRoomId, user.id]),
      statement(env, 'UPDATE bank_accounts SET balance = balance + ? WHERE room_id = ?', [coinValue, bankDepositRoomId]),
      statement(env, 'INSERT INTO transactions (room_id, sender_id, receiver_id, amount, kind, created_at) VALUES (?, ?, NULL, ?, ?, ?)', [bankDepositRoomId, user.id, coinValue, 'bank_deposit', new Date().toISOString()]),
    ], 'Saldo insufficiente per versare al banco');
    return json({ state: await getState(env, user.id) });
  }

  const bankWithdrawalRoomId = roomIdFrom(pathname, 'bank/withdraw');
  if (method === 'POST' && bankWithdrawalRoomId) {
    const user = await requireUser(env, request);
    if (!await membership(env, bankWithdrawalRoomId, user.id)) throw new ApiError(403, 'Devi prima unirti a questa stanza');
    await balanceBatch(env, [
      statement(env, 'INSERT OR IGNORE INTO bank_accounts (room_id, balance) VALUES (?, 0)', [bankWithdrawalRoomId]),
      statement(env, 'UPDATE bank_accounts SET balance = balance - ? WHERE room_id = ?', [coinValue, bankWithdrawalRoomId]),
      statement(env, 'UPDATE room_members SET balance = balance + ? WHERE room_id = ? AND user_id = ?', [coinValue, bankWithdrawalRoomId, user.id]),
      statement(env, 'INSERT INTO transactions (room_id, sender_id, receiver_id, amount, kind, created_at) VALUES (?, NULL, ?, ?, ?, ?)', [bankWithdrawalRoomId, user.id, coinValue, 'bank_withdrawal', new Date().toISOString()]),
    ], 'Saldo del banco insufficiente');
    return json({ state: await getState(env, user.id) });
  }

  const equalizeRoomId = roomIdFrom(pathname, 'equalize');
  if (method === 'POST' && equalizeRoomId) {
    const user = await requireUser(env, request);
    const body = await readBody(request);
    const otherUserId = Number(body.receiverId);
    if (!Number.isInteger(otherUserId) || otherUserId === user.id) throw new ApiError(400, 'Seleziona un altro giocatore');
    if (!await membership(env, equalizeRoomId, user.id)) throw new ApiError(403, 'Devi prima unirti a questa stanza');
    if (!await membership(env, equalizeRoomId, otherUserId)) throw new ApiError(400, 'Il player non è in questa stanza');
    const debt = await debtBetween(env, equalizeRoomId, user.id, otherUserId);
    if (debt === 0) throw new ApiError(400, 'Nessun debito da equalizzare tra questi player');
    const payerId = debt > 0 ? user.id : otherUserId;
    const payeeId = debt > 0 ? otherUserId : user.id;
    if (payerId !== user.id) throw new ApiError(403, 'Solo il player debitore può equalizzare il debito');
    await insertSettlement(env, equalizeRoomId, user.id, otherUserId, Math.abs(debt), debt);
    return json({ state: await getState(env, user.id) });
  }

  throw new ApiError(404, 'Endpoint non trovato');
}

async function staticResponse(env, request, url) {
  const normalizedPath = url.pathname.replace(/^\/__preview\/\d+/, '') || '/';
  const normalizedUrl = new URL(normalizedPath, url.origin);
  let response = await env.ASSETS.fetch(new Request(normalizedUrl, request));
  if (normalizedPath === '/sw.js') {
    const headers = new Headers(response.headers);
    headers.set('Service-Worker-Allowed', '/');
    response = new Response(response.body, { status: response.status, headers });
  }
  if (response.status === 404 && request.method === 'GET' && !normalizedPath.includes('.')) {
    response = await env.ASSETS.fetch(new Request(new URL('/index.html', url.origin), request));
  }
  return response;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const apiMatch = url.pathname.match(/^(?:\/__preview\/\d+)?(\/api\/.*)$/);
    try {
      if (apiMatch) return await handleApi(env, request, apiMatch[1]);
      if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'Metodo non consentito' }, 405);
      return await staticResponse(env, request, url);
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 500;
      if (status === 500) console.error(error);
      return json({ error: error instanceof ApiError ? error.message : 'Errore del server' }, status);
    }
  },
};
