import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../../server/db.js';
import { migrate } from '../../server/migrate.js';
import { loadConfig } from '../../server/config.js';

const config = loadConfig();
const fresh = () => { const db = openDb(':memory:'); migrate(db, config.migrationsDir); return db; };

test('миграции применяются один раз и идемпотентны', () => {
  const db = openDb(':memory:');
  const first = migrate(db, config.migrationsDir);
  assert.equal(first.length, 3);
  assert.deepEqual(migrate(db, config.migrationsDir), []);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM schema_migrations').get().n, 3);
});

test('ограничения БД: UNIQUE без учёта регистра, CHECK, NOT NULL', () => {
  const db = fresh();
  const ins = db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)');
  ins.run('Alice', 'h', 'user');
  assert.throws(() => ins.run('alice', 'h', 'user'), /UNIQUE/);
  assert.throws(() => ins.run('bob', 'h', 'superuser'), /CHECK/);
  assert.throws(() => ins.run('ab', 'h', 'user'), /CHECK/);
  assert.throws(() => ins.run('carol', null, 'user'), /NOT NULL/);
});

test('внешние ключи и каскадное удаление сообщений вместе с комнатой', () => {
  const db = fresh();
  db.prepare("INSERT INTO users (username, password_hash) VALUES ('alice', 'h')").run();
  assert.throws(() => db.prepare("INSERT INTO rooms (name, owner_id) VALUES ('room', 999)").run(), /FOREIGN KEY/);
  db.prepare("INSERT INTO rooms (name, owner_id) VALUES ('room', 1)").run();
  db.prepare("INSERT INTO messages (room_id, user_id, body) VALUES (1, 1, 'hi')").run();
  assert.throws(() => db.prepare('DELETE FROM users WHERE id = 1').run(), /FOREIGN KEY/);
  db.prepare('DELETE FROM rooms WHERE id = 1').run();
  assert.equal(db.prepare('SELECT COUNT(*) n FROM messages').get().n, 0);
  assert.throws(() => db.prepare("INSERT INTO messages (room_id, user_id, body) VALUES (1, 1, '   ')").run(), /FOREIGN KEY|CHECK/);
});

test('индексы созданы', () => {
  const names = fresh().prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all().map((r) => r.name);
  for (const n of ['idx_messages_room_id_id', 'idx_messages_user_id', 'idx_rooms_owner_id', 'idx_users_role']) assert.ok(names.includes(n), n);
});

test('конфигурация: в production запрещён слабый JWT_SECRET', () => {
  assert.throws(() => loadConfig({}, { NODE_ENV: 'production' }), /JWT_SECRET/);
  assert.ok(loadConfig({}, { NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40) }));
});
