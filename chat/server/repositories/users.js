import { conflict, isUniqueViolation } from '../lib/errors.js';

const toPublic = (r) =>
  r && {
    id: r.id,
    username: r.username,
    role: r.role,
    isBanned: Boolean(r.is_banned),
    createdAt: r.created_at,
    lastLoginAt: r.last_login_at ?? null,
  };

export const likePattern = (q) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export function createUsersRepo(db) {
  const q = {
    insert: db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)'),
    byId: db.prepare('SELECT * FROM users WHERE id = ?'),
    byName: db.prepare('SELECT * FROM users WHERE username = ?'),
    setRole: db.prepare('UPDATE users SET role = ? WHERE id = ?'),
    setBanned: db.prepare('UPDATE users SET is_banned = ? WHERE id = ?'),
    setPassword: db.prepare('UPDATE users SET password_hash = ? WHERE id = ?'),
    authById: db.prepare('SELECT * FROM users WHERE id = ?'),
    touch: db.prepare("UPDATE users SET last_login_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?"),
    count: db.prepare('SELECT COUNT(*) AS n FROM users'),
    list: db.prepare(`SELECT * FROM users WHERE ulower(username) LIKE ulower(?) ESCAPE '\\' ORDER BY id LIMIT ? OFFSET ?`),
    listCount: db.prepare(`SELECT COUNT(*) AS n FROM users WHERE ulower(username) LIKE ulower(?) ESCAPE '\\'`),
  };

  return {
    toPublic,
    create({ username, passwordHash, role = 'user' }) {
      try {
        const { lastInsertRowid } = q.insert.run(username, passwordHash, role);
        return toPublic(q.byId.get(lastInsertRowid));
      } catch (err) {
        if (isUniqueViolation(err)) throw conflict('Имя пользователя уже занято');
        throw err;
      }
    },
    findById: (id) => toPublic(q.byId.get(id)),

    findAuthByUsername: (username) => q.byName.get(username),
    setRole: (id, role) => (q.setRole.run(role, id), toPublic(q.byId.get(id))),
    setBanned: (id, banned) => (q.setBanned.run(banned ? 1 : 0, id), toPublic(q.byId.get(id))),
    touchLogin: (id) => q.touch.run(id),
    findAuthById: (id) => q.authById.get(id),
    setPassword: (id, hash) => q.setPassword.run(hash, id),
    count: () => q.count.get().n,
    list({ search = '', limit, offset }) {
      const p = likePattern(search);
      return { items: q.list.all(p, limit, offset).map(toPublic), total: q.listCount.get(p).n };
    },
  };
}
