export async function all(env, sql, params = []) {
  const result = await env.DB.prepare(sql).bind(...params).all();
  return result.results || [];
}

export async function get(env, sql, params = []) {
  return await env.DB.prepare(sql).bind(...params).first();
}

export async function run(env, sql, params = []) {
  return await env.DB.prepare(sql).bind(...params).run();
}

export function statement(env, sql, params = []) {
  return env.DB.prepare(sql).bind(...params);
}

export async function batch(env, statements) {
  return await env.DB.batch(statements);
}

export function changes(result) {
  return Number(result?.meta?.changes || 0);
}

export function lastRowId(result) {
  return Number(result?.meta?.last_row_id || 0);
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

export async function getState(env, userId) {
  const user = await get(env, 'SELECT * FROM users WHERE id = ?', [userId]);
  if (!user) return null;

  const roomRows = await all(env, `
    SELECT r.*,
      (SELECT COUNT(*) FROM room_members WHERE room_id = r.id) AS member_count,
      EXISTS(SELECT 1 FROM room_members WHERE room_id = r.id AND user_id = ?) AS is_member,
      (SELECT balance FROM room_members WHERE room_id = r.id AND user_id = ?) AS my_balance,
      COALESCE((SELECT balance FROM bank_accounts ba WHERE ba.room_id = r.id), 0) AS bank_balance
    FROM rooms r
    ORDER BY r.created_at DESC, r.id DESC
  `, [userId, userId]);
  const rooms = roomRows.map((room) => ({
    id: room.id,
    name: room.name,
    code: room.code,
    ownerId: room.owner_id,
    createdAt: room.created_at,
    memberCount: Number(room.member_count || 0),
    isMember: Boolean(room.is_member),
    myBalance: room.my_balance ?? 0,
    bankBalance: room.bank_balance ?? 0,
  }));

  const membershipRows = await all(env, `
    SELECT r.id AS room_id, r.name, r.code, r.owner_id, r.created_at,
      COALESCE((SELECT balance FROM bank_accounts ba WHERE ba.room_id = r.id), 0) AS bank_balance
    FROM room_members rm
    JOIN rooms r ON r.id = rm.room_id
    WHERE rm.user_id = ?
    ORDER BY r.created_at DESC, r.id DESC
  `, [userId]);
  const memberships = [];
  for (const room of membershipRows) {
    const players = (await all(env, `
      SELECT u.id, u.username, u.theme, rm.balance,
        COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.room_id = rm.room_id AND t.kind = 'coin' AND t.sender_id = u.id), 0) AS collected,
        COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.room_id = rm.room_id AND t.kind = 'transfer' AND t.sender_id = u.id), 0) AS sent,
        COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.room_id = rm.room_id AND t.kind = 'transfer' AND t.receiver_id = u.id), 0) AS received
      FROM room_members rm
      JOIN users u ON u.id = rm.user_id
      WHERE rm.room_id = ?
      ORDER BY rm.balance DESC, u.username COLLATE NOCASE
    `, [room.room_id])).map((player) => ({
      id: player.id,
      username: player.username,
      theme: player.theme,
      balance: player.balance,
      collected: player.collected,
      sent: player.sent,
      received: player.received,
      net: player.received - player.sent,
    }));
    const activityRows = await all(env, `
      SELECT t.id, t.kind, t.amount, t.created_at, t.sender_id, t.receiver_id,
        sender.username AS sender_name, receiver.username AS receiver_name
      FROM transactions t
      LEFT JOIN users sender ON sender.id = t.sender_id
      LEFT JOIN users receiver ON receiver.id = t.receiver_id
      WHERE t.room_id = ?
      ORDER BY t.id ASC
    `, [room.room_id]);
    const activity = aggregateActivity(activityRows);
    const ledger = (await all(env, `
      SELECT t.kind, t.sender_id, t.receiver_id,
        sender.username AS sender_name, receiver.username AS receiver_name,
        SUM(t.amount) AS amount, COUNT(*) AS count
      FROM transactions t
      LEFT JOIN users sender ON sender.id = t.sender_id
      LEFT JOIN users receiver ON receiver.id = t.receiver_id
      WHERE t.room_id = ? AND t.kind IN ('transfer', 'settlement')
      GROUP BY t.kind, t.sender_id, t.receiver_id, sender.username, receiver.username
      ORDER BY t.sender_id, t.receiver_id, t.kind
    `, [room.room_id])).map((item) => ({
      kind: item.kind,
      senderId: item.sender_id,
      receiverId: item.receiver_id,
      senderName: item.sender_name,
      receiverName: item.receiver_name,
      amount: item.amount,
      count: item.count,
    }));
    memberships.push({
      room: {
        id: room.room_id,
        name: room.name,
        code: room.code,
        ownerId: room.owner_id,
        createdAt: room.created_at,
        bankBalance: room.bank_balance ?? 0,
      },
      players,
      activity,
      ledger,
    });
  }

  const userRows = await all(env, `
    SELECT u.id, u.username, u.theme,
      COALESCE((SELECT SUM(rm.balance) FROM room_members rm WHERE rm.user_id = u.id), 0) AS balance,
      COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.sender_id = u.id AND t.kind = 'coin'), 0) AS collected,
      COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.sender_id = u.id AND t.kind = 'transfer'), 0) AS sent,
      COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.receiver_id = u.id AND t.kind = 'transfer'), 0) AS received
    FROM users u
    ORDER BY u.username COLLATE NOCASE
  `);
  const users = userRows.map((player) => ({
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
