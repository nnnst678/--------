import { conflict, isUniqueViolation } from '../lib/errors.js';
import { likePattern } from './users.js';

const SELECT = `
  SELECT r.*, u.username AS owner_name,
         (SELECT COUNT(*) FROM messages m WHERE m.room_id = r.id) AS message_count
  FROM rooms r JOIN users u ON u.id = r.owner_id`;

const toDto = (r) =>
  r && {
    id: r.id,
    name: r.name,
    description: r.description,
    ownerId: r.owner_id,
    ownerName: r.owner_name,
    messageCount: r.message_count,
    createdAt: r.created_at,
  };

export function createRoomsRepo(db) {
  const q = {
    insert: db.prepare('INSERT INTO rooms (name, description, owner_id) VALUES (?, ?, ?)'),
    byId: db.prepare(`${SELECT} WHERE r.id = ?`),
    update: db.prepare('UPDATE rooms SET name = ?, description = ? WHERE id = ?'),
    remove: db.prepare('DELETE FROM rooms WHERE id = ?'),
    list: db.prepare(`${SELECT} WHERE ulower(r.name) LIKE ulower(?) ESCAPE '\\' ORDER BY r.name COLLATE NOCASE LIMIT ? OFFSET ?`),
    listCount: db.prepare(`SELECT COUNT(*) AS n FROM rooms WHERE ulower(name) LIKE ulower(?) ESCAPE '\\'`),
    count: db.prepare('SELECT COUNT(*) AS n FROM rooms'),
  };

  const wrap = (fn) => {
    try {
      return fn();
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Комната с таким названием уже существует');
      throw err;
    }
  };

  return {
    create: ({ name, description, ownerId }) =>
      wrap(() => toDto(q.byId.get(q.insert.run(name, description, ownerId).lastInsertRowid))),
    findById: (id) => toDto(q.byId.get(id)),
    update: (id, { name, description }) =>
      wrap(() => {
        q.update.run(name, description, id);
        return toDto(q.byId.get(id));
      }),
    remove: (id) => q.remove.run(id).changes > 0,
    list({ search = '', limit, offset }) {
      const p = likePattern(search);
      return { items: q.list.all(p, limit, offset).map(toDto), total: q.listCount.get(p).n };
    },
    count: () => q.count.get().n,
  };
}
