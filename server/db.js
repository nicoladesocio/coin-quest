import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const dataDirectory = process.env.DATA_DIR || path.resolve('data');
mkdirSync(dataDirectory, { recursive: true });

export const db = new DatabaseSync(path.join(dataDirectory, 'coin-quest.sqlite'));

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    theme TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS rooms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE,
    owner_id INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS bank_accounts (
    room_id INTEGER PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE,
    balance INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS room_members (
    room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    balance INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (room_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    sender_id INTEGER REFERENCES users(id),
    receiver_id INTEGER REFERENCES users(id),
    amount INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('coin', 'transfer', 'bank_deposit', 'bank_withdrawal', 'settlement')),
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS feature_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    request TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS transactions_room_idx ON transactions(room_id, id DESC);
  CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS feature_requests_created_idx ON feature_requests(id DESC);
`);

const transactionTable = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'transactions'").get();
if (transactionTable && !transactionTable.sql.includes("'bank_deposit'")) {
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    db.exec('BEGIN');
    db.exec(`
      ALTER TABLE transactions RENAME TO transactions_legacy;
      CREATE TABLE transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        sender_id INTEGER REFERENCES users(id),
        receiver_id INTEGER REFERENCES users(id),
        amount INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('coin', 'transfer', 'bank_deposit', 'bank_withdrawal', 'settlement')),
        created_at TEXT NOT NULL
      );
      INSERT INTO transactions (id, room_id, sender_id, receiver_id, amount, kind, created_at)
        SELECT id, room_id, sender_id, receiver_id, amount, kind, created_at FROM transactions_legacy;
      DROP TABLE transactions_legacy;
    `);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
  db.exec('CREATE INDEX IF NOT EXISTS transactions_room_idx ON transactions(room_id, id DESC)');
}

export function inTransaction(callback) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = callback();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function publicUser(row) {
  return {
    id: row.id,
    username: row.username,
    theme: row.theme,
    createdAt: row.created_at,
  };
}

function aggregateActivity(rows) {
  const groups = [];
  for (const row of rows) {
    const previous = groups[groups.length - 1];
    const consecutive = previous
      && previous.kind === row.kind
      && previous.senderId === row.sender_id
      && previous.receiverId === row.receiver_id;
    if (consecutive) {
      previous.id = row.id;
      previous.amount += row.amount;
      previous.count += 1;
      previous.createdAt = row.created_at;
    } else {
      groups.push({
        id: row.id,
        kind: row.kind,
        amount: row.amount,
        count: 1,
        createdAt: row.created_at,
        senderId: row.sender_id,
        receiverId: row.receiver_id,
        senderName: row.sender_name,
        receiverName: row.receiver_name,
      });
    }
  }
  return groups.reverse().slice(0, 12);
}

export function getState(userId) {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!user) return null;

  const rooms = db.prepare(`
    SELECT r.*,
      (SELECT COUNT(*) FROM room_members WHERE room_id = r.id) AS member_count,
      EXISTS(SELECT 1 FROM room_members WHERE room_id = r.id AND user_id = ?) AS is_member,
      (SELECT balance FROM room_members WHERE room_id = r.id AND user_id = ?) AS my_balance,
      COALESCE((SELECT balance FROM bank_accounts ba WHERE ba.room_id = r.id), 0) AS bank_balance
    FROM rooms r
    ORDER BY r.created_at DESC, r.id DESC
  `).all(userId, userId).map((room) => ({
    id: room.id,
    name: room.name,
    code: room.code,
    ownerId: room.owner_id,
    createdAt: room.created_at,
    memberCount: room.member_count,
    isMember: Boolean(room.is_member),
    myBalance: room.my_balance ?? 0,
    bankBalance: room.bank_balance,
  }));

  const memberships = db.prepare(`
    SELECT r.id AS room_id, r.name, r.code, r.owner_id, r.created_at,
      COALESCE((SELECT balance FROM bank_accounts ba WHERE ba.room_id = r.id), 0) AS bank_balance
    FROM room_members rm
    JOIN rooms r ON r.id = rm.room_id
    WHERE rm.user_id = ?
    ORDER BY r.created_at DESC, r.id DESC
  `).all(userId).map((room) => {
    const players = db.prepare(`
      SELECT u.id, u.username, u.theme, rm.balance,
        COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.room_id = rm.room_id AND t.kind = 'coin' AND t.sender_id = u.id), 0) AS collected,
        COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.room_id = rm.room_id AND t.kind = 'transfer' AND t.sender_id = u.id), 0) AS sent,
        COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.room_id = rm.room_id AND t.kind = 'transfer' AND t.receiver_id = u.id), 0) AS received
      FROM room_members rm
      JOIN users u ON u.id = rm.user_id
      WHERE rm.room_id = ?
      ORDER BY rm.balance DESC, u.username COLLATE NOCASE
    `).all(room.room_id).map((player) => ({
      id: player.id,
      username: player.username,
      theme: player.theme,
      balance: player.balance,
      collected: player.collected,
      sent: player.sent,
      received: player.received,
      net: player.received - player.sent,
    }));
    const activityRows = db.prepare(`
      SELECT t.id, t.kind, t.amount, t.created_at, t.sender_id, t.receiver_id,
        sender.username AS sender_name, receiver.username AS receiver_name
      FROM transactions t
      LEFT JOIN users sender ON sender.id = t.sender_id
      LEFT JOIN users receiver ON receiver.id = t.receiver_id
      WHERE t.room_id = ?
      ORDER BY t.id ASC
    `).all(room.room_id);
    const activity = aggregateActivity(activityRows);
    const ledger = db.prepare(`
      SELECT t.kind, t.sender_id, t.receiver_id,
        sender.username AS sender_name, receiver.username AS receiver_name,
        SUM(t.amount) AS amount, COUNT(*) AS count
      FROM transactions t
      LEFT JOIN users sender ON sender.id = t.sender_id
      LEFT JOIN users receiver ON receiver.id = t.receiver_id
      WHERE t.room_id = ? AND t.kind IN ('transfer', 'settlement')
      GROUP BY t.kind, t.sender_id, t.receiver_id, sender.username, receiver.username
      ORDER BY t.sender_id, t.receiver_id, t.kind
    `).all(room.room_id).map((item) => ({
      kind: item.kind,
      senderId: item.sender_id,
      receiverId: item.receiver_id,
      senderName: item.sender_name,
      receiverName: item.receiver_name,
      amount: item.amount,
      count: item.count,
    }));
    return {
      room: {
        id: room.room_id,
        name: room.name,
        code: room.code,
        ownerId: room.owner_id,
        createdAt: room.created_at,
        bankBalance: room.bank_balance,
      },
      players,
      activity,
      ledger,
    };
  });

  const users = db.prepare(`
    SELECT u.id, u.username, u.theme,
      COALESCE((SELECT SUM(rm.balance) FROM room_members rm WHERE rm.user_id = u.id), 0) AS balance,
      COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.sender_id = u.id AND t.kind = 'coin'), 0) AS collected,
      COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.sender_id = u.id AND t.kind = 'transfer'), 0) AS sent,
      COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.receiver_id = u.id AND t.kind = 'transfer'), 0) AS received
    FROM users u
    ORDER BY u.username COLLATE NOCASE
  `).all().map((player) => ({
    id: player.id,
    username: player.username,
    theme: player.theme,
    balance: player.balance,
    collected: player.collected,
    sent: player.sent,
    received: player.received,
    net: player.received - player.sent,
  }));

  return {
    user: publicUser(user),
    rooms,
    memberships,
    users,
    summary: {
      players: users.length,
      rooms: rooms.length,
      coins: users.reduce((total, player) => total + player.collected, 0),
      transfers: users.reduce((total, player) => total + player.sent, 0),
    },
  };
}
