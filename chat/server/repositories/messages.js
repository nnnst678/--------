import { likePattern } from './users.js';

const SELECT = `
  SELECT m.*, u.username FROM messages m JOIN users u ON u.id = m.user_id`;

const toDto = (r) =>
  r && {
    id: r.id,
    roomId: r.room_id,
    userId: r.user_id,
    username: r.username,
    body: r.body,
    createdAt: r.created_at,
    editedAt: r.edited_at ?? null,
  };

export function createMessagesRepo(db) {
  const q = {
    insert: db.prepare('INSERT INTO messages (room_id, user_id, body) VALUES (?, ?, ?)'),
    byId: db.prepare(`${SELECT} WHERE m.id = ?`),
    update: db.prepare("UPDATE messages SET body = ?, edited_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?"),
    remove: db.prepare('DELETE FROM messages WHERE id = ?'),
    page: db.prepare(
      `${SELECT} WHERE m.room_id = ? AND m.id < ? AND ulower(m.body) LIKE ulower(?) ESCAPE '\\' ORDER BY m.id DESC LIMIT ?`,
    ),
    count: db.prepare('SELECT COUNT(*) AS n FROM messages'),
  };

  return {
    create: ({ roomId, userId, body }) => toDto(q.byId.get(q.insert.run(roomId, userId, body).lastInsertRowid)),
    findById: (id) => toDto(q.byId.get(id)),
    update(id, body) {
      q.update.run(body, id);
      return toDto(q.byId.get(id));
    },
    remove: (id) => q.remove.run(id).changes > 0,

    history({ roomId, before = Number.MAX_SAFE_INTEGER, limit, search = '' }) {
      const rows = q.page.all(roomId, before, likePattern(search), limit + 1).map(toDto);
      const hasMore = rows.length > limit;
      const items = rows.slice(0, limit).reverse();
      return { items, hasMore, nextBefore: hasMore ? items[0].id : null };
    },
    count: () => q.count.get().n,
  };
}
