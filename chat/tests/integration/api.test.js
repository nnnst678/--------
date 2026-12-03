import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from '../helpers.js';

let t;
before(async () => { t = await startTestApp(); });
after(async () => { await t.close(); });

test('здоровье сервиса и заголовки безопасности', async () => {
  const r = await t.call('GET', '/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'ok');
  const page = await t.call('GET', '/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
});

test('регистрация: успех, дубликат (без учёта регистра), валидация', async () => {
  const ok = await t.call('POST', '/api/auth/register', { body: { username: 'Reg_User', password: 'Passw0rd123' } });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.user.role, 'user');
  assert.ok(ok.body.token);
  assert.equal(ok.body.user.passwordHash, undefined, 'хеш пароля не отдаётся');
  assert.ok(!ok.text.includes('scrypt'));
  const dup = await t.call('POST', '/api/auth/register', { body: { username: 'reg_user', password: 'Passw0rd123' } });
  assert.equal(dup.status, 409);
  for (const body of [{ username: 'a', password: 'Passw0rd123' }, { username: 'validname', password: 'short' }, {}, { username: 5, password: 6 }]) {
    const r = await t.call('POST', '/api/auth/register', { body });
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.body.error.code, 'VALIDATION_ERROR');
  }
});

test('вход: успех, неверный пароль, неизвестный пользователь — одинаковое сообщение', async () => {
  await t.signup('login_user');
  const ok = await t.call('POST', '/api/auth/login', { body: { username: 'LOGIN_USER', password: 'Passw0rd123' } });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.user.lastLoginAt, 'last_login_at обновлён');
  const wrong = await t.call('POST', '/api/auth/login', { body: { username: 'login_user', password: 'Wrong12345' } });
  const none = await t.call('POST', '/api/auth/login', { body: { username: 'ghost_user', password: 'Wrong12345' } });
  assert.equal(wrong.status, 401);
  assert.equal(none.status, 401);
  assert.equal(wrong.body.error.message, none.body.error.message, 'нет утечки о существовании логина');
});

test('защищённые маршруты: токен обязателен и проверяется', async () => {
  assert.equal((await t.call('GET', '/api/auth/me')).status, 401);
  assert.equal((await t.call('GET', '/api/auth/me', { token: 'garbage' })).status, 401);
  assert.equal((await t.call('GET', '/api/auth/me', { headers: { Authorization: 'Basic abc' } })).status, 401);
  const u = await t.signup();
  const me = await t.call('GET', '/api/auth/me', { token: u.token });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.username, u.user.username);
  assert.equal((await t.call('POST', '/api/rooms', { body: { name: 'noauth' } })).status, 401);
});

test('смена пароля', async () => {
  const u = await t.signup();
  const bad = await t.call('POST', '/api/auth/password', { token: u.token, body: { oldPassword: 'nope', newPassword: 'NewPassw0rd1' } });
  assert.equal(bad.status, 401);
  const weak = await t.call('POST', '/api/auth/password', { token: u.token, body: { oldPassword: 'Passw0rd123', newPassword: 'weak' } });
  assert.equal(weak.status, 400);
  const ok = await t.call('POST', '/api/auth/password', { token: u.token, body: { oldPassword: 'Passw0rd123', newPassword: 'NewPassw0rd1' } });
  assert.equal(ok.status, 204);
  assert.equal((await t.call('POST', '/api/auth/login', { body: { username: u.user.username, password: 'NewPassw0rd1' } })).status, 200);
  assert.equal((await t.call('POST', '/api/auth/login', { body: { username: u.user.username, password: 'Passw0rd123' } })).status, 401);
});

test('CRUD комнат + права владельца/админа/гостя', async () => {
  const owner = await t.signup();
  const other = await t.signup();
  const admin = await t.signup(undefined, 'admin');

  const c = await t.call('POST', '/api/rooms', { token: owner.token, body: { name: '  Python   club ', description: 'про питон' } });
  assert.equal(c.status, 201);
  assert.equal(c.body.name, 'Python club');
  assert.equal(c.body.ownerId, owner.user.id);
  const id = c.body.id;

  assert.equal((await t.call('POST', '/api/rooms', { token: other.token, body: { name: 'python CLUB' } })).status, 409, 'название уникально без учёта регистра');
  assert.equal((await t.call('GET', `/api/rooms/${id}`)).status, 200, 'гость читает');
  assert.equal((await t.call('GET', '/api/rooms/999999')).status, 404);
  assert.equal((await t.call('GET', '/api/rooms/abc')).status, 400);

  assert.equal((await t.call('PATCH', `/api/rooms/${id}`, { token: other.token, body: { name: 'hack' } })).status, 403);
  assert.equal((await t.call('PATCH', `/api/rooms/${id}`, { token: owner.token, body: {} })).status, 400);
  const upd = await t.call('PATCH', `/api/rooms/${id}`, { token: owner.token, body: { description: 'новое описание' } });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.name, 'Python club', 'неуказанные поля сохраняются');
  assert.equal(upd.body.description, 'новое описание');
  assert.equal((await t.call('PATCH', `/api/rooms/${id}`, { token: admin.token, body: { name: 'Moderated' } })).status, 200, 'админ может');

  assert.equal((await t.call('DELETE', `/api/rooms/${id}`, { token: other.token })).status, 403);
  assert.equal((await t.call('DELETE', `/api/rooms/${id}`, { token: owner.token })).status, 204);
  assert.equal((await t.call('GET', `/api/rooms/${id}`)).status, 404);
});

test('список комнат: поиск без учёта регистра (в т.ч. кириллица), пагинация, спецсимволы LIKE', async () => {
  const u = await t.signup();
  for (const name of ['Кошки', 'Собаки', 'КОТЫ и коты', '100%_room']) {
    assert.equal((await t.call('POST', '/api/rooms', { token: u.token, body: { name } })).status, 201);
  }
  const q = await t.call('GET', `/api/rooms?q=${encodeURIComponent('кот')}`);
  assert.equal(q.status, 200);
  assert.equal(q.body.total, 1);
  assert.equal(q.body.items[0].name, 'КОТЫ и коты');
  const pct = await t.call('GET', `/api/rooms?q=${encodeURIComponent('%')}`);
  assert.equal(pct.body.total, 1, '% трактуется как обычный символ');
  const page = await t.call('GET', '/api/rooms?limit=2&page=2');
  assert.equal(page.body.items.length, 2);
  assert.ok(page.body.pages >= 2);
  assert.equal((await t.call('GET', '/api/rooms?limit=1000')).status, 400);
  assert.equal((await t.call('GET', '/api/rooms?page=0')).status, 400);
});

test('сообщения: создание, история с курсором, поиск, редактирование, удаление', async () => {
  const a = await t.signup();
  const b = await t.signup();
  const admin = await t.signup(undefined, 'admin');
  const room = (await t.call('POST', '/api/rooms', { token: a.token, body: { name: 'msg-room' } })).body;
  const post = (token, body) => t.call('POST', `/api/rooms/${room.id}/messages`, { token, body: { body } });

  assert.equal((await post(undefined, 'guest')).status, 401, 'гость не пишет');
  assert.equal((await post(a.token, '   ')).status, 400);
  assert.equal((await post(a.token, 'x'.repeat(2001))).status, 400);
  const ids = [];
  for (let i = 1; i <= 7; i++) ids.push((await post(i % 2 ? a.token : b.token, `Сообщение номер ${i}`)).body.id);

  const p1 = await t.call('GET', `/api/rooms/${room.id}/messages?limit=3`);
  assert.deepEqual(p1.body.items.map((m) => m.body), ['Сообщение номер 5', 'Сообщение номер 6', 'Сообщение номер 7'], 'хронологический порядок');
  assert.equal(p1.body.hasMore, true);
  const p2 = await t.call('GET', `/api/rooms/${room.id}/messages?limit=3&before=${p1.body.nextBefore}`);
  assert.deepEqual(p2.body.items.map((m) => m.body), ['Сообщение номер 2', 'Сообщение номер 3', 'Сообщение номер 4']);
  const p3 = await t.call('GET', `/api/rooms/${room.id}/messages?limit=3&before=${p2.body.nextBefore}`);
  assert.equal(p3.body.items.length, 1);
  assert.equal(p3.body.hasMore, false);

  const found = await t.call('GET', `/api/rooms/${room.id}/messages?q=${encodeURIComponent('НОМЕР 3')}`);
  assert.equal(found.body.items.length, 1);

  const target = ids[0];
  assert.equal((await t.call('PATCH', `/api/messages/${target}`, { token: b.token, body: { body: 'чужое' } })).status, 403);
  assert.equal((await t.call('PATCH', `/api/messages/${target}`, { token: admin.token, body: { body: 'админ' } })).status, 403, 'админ удаляет, но не редактирует чужое');
  const ed = await t.call('PATCH', `/api/messages/${target}`, { token: a.token, body: { body: 'исправлено' } });
  assert.equal(ed.status, 200);
  assert.ok(ed.body.editedAt);

  assert.equal((await t.call('DELETE', `/api/messages/${target}`, { token: b.token })).status, 403);
  assert.equal((await t.call('DELETE', `/api/messages/${ids[1]}`, { token: admin.token })).status, 204, 'админ модерирует');
  assert.equal((await t.call('DELETE', `/api/messages/${target}`, { token: a.token })).status, 204);
  assert.equal((await t.call('DELETE', `/api/messages/${target}`, { token: a.token })).status, 404);

  await t.call('DELETE', `/api/rooms/${room.id}`, { token: a.token });
  assert.equal(t.app.db.prepare('SELECT COUNT(*) n FROM messages WHERE room_id = ?').get(room.id).n, 0);
});

test('админ-панель: доступ, список, роли, блокировка', async () => {
  const user = await t.signup();
  const admin = await t.signup(undefined, 'admin');
  assert.equal((await t.call('GET', '/api/admin/users')).status, 401);
  assert.equal((await t.call('GET', '/api/admin/users', { token: user.token })).status, 403);
  const list = await t.call('GET', '/api/admin/users?limit=2&page=1', { token: admin.token });
  assert.equal(list.status, 200);
  assert.equal(list.body.items.length, 2);
  assert.ok(list.body.total >= 2);
  const stats = await t.call('GET', '/api/admin/stats', { token: admin.token });
  assert.ok(stats.body.users >= 2 && 'online' in stats.body);

  assert.equal((await t.call('PATCH', `/api/admin/users/${admin.user.id}`, { token: admin.token, body: { isBanned: true } })).status, 403, 'нельзя блокировать себя');
  assert.equal((await t.call('PATCH', `/api/admin/users/${user.user.id}`, { token: admin.token, body: { role: 'root' } })).status, 400);
  assert.equal((await t.call('PATCH', `/api/admin/users/${user.user.id}`, { token: admin.token, body: {} })).status, 400);
  assert.equal((await t.call('PATCH', '/api/admin/users/999999', { token: admin.token, body: { role: 'user' } })).status, 404);

  const promoted = await t.call('PATCH', `/api/admin/users/${user.user.id}`, { token: admin.token, body: { role: 'admin' } });
  assert.equal(promoted.body.role, 'admin');
  assert.equal((await t.call('GET', '/api/admin/stats', { token: user.token })).status, 200, 'роль берётся из БД, токен не нужно перевыпускать');
  await t.call('PATCH', `/api/admin/users/${user.user.id}`, { token: admin.token, body: { role: 'user' } });

  const banned = await t.call('PATCH', `/api/admin/users/${user.user.id}`, { token: admin.token, body: { isBanned: true } });
  assert.equal(banned.body.isBanned, true);
  assert.equal((await t.call('GET', '/api/auth/me', { token: user.token })).status, 401, 'токен заблокированного перестаёт работать');
  const login = await t.call('POST', '/api/auth/login', { body: { username: user.user.username, password: 'Passw0rd123' } });
  assert.equal(login.status, 403);
  await t.call('PATCH', `/api/admin/users/${user.user.id}`, { token: admin.token, body: { isBanned: false } });
  assert.equal((await t.call('POST', '/api/auth/login', { body: { username: user.user.username, password: 'Passw0rd123' } })).status, 200);
});

test('безопасность: SQL-инъекции и XSS воспринимаются как обычные данные', async () => {
  const u = await t.signup();
  const evil = "'; DROP TABLE users; --";
  const room = (await t.call('POST', '/api/rooms', { token: u.token, body: { name: 'sqli-room' } })).body;
  const m = await t.call('POST', `/api/rooms/${room.id}/messages`, { token: u.token, body: { body: `${evil} <img src=x onerror=alert(1)>` } });
  assert.equal(m.status, 201);
  assert.equal(m.body.body, `${evil} <img src=x onerror=alert(1)>`, 'сохраняется как текст; экранирование выполняет клиент (textContent)');
  assert.equal(t.app.db.prepare('SELECT COUNT(*) n FROM users').get().n > 0, true, 'таблица users цела');
  const s = await t.call('GET', `/api/rooms?q=${encodeURIComponent(evil)}`);
  assert.equal(s.status, 200);
  const login = await t.call('POST', '/api/auth/login', { body: { username: "' OR '1'='1", password: "' OR '1'='1" } });
  assert.equal(login.status, 401);
  const sqliName = await t.call('POST', '/api/auth/register', { body: { username: "x' OR 1=1 --", password: 'Passw0rd123' } });
  assert.equal(sqliName.status, 400);
});

test('транспорт: Content-Type, размер, JSON, методы, маршруты, статика', async () => {
  const u = await t.signup();
  assert.equal((await t.call('POST', '/api/rooms', { token: u.token, raw: 'name=x', headers: { 'Content-Type': 'text/plain' } })).status, 415);
  assert.equal((await t.call('POST', '/api/rooms', { token: u.token, raw: '{bad json', headers: { 'Content-Type': 'application/json' } })).status, 400);
  assert.equal((await t.call('POST', '/api/rooms', { token: u.token, raw: '[1,2]', headers: { 'Content-Type': 'application/json' } })).status, 400);
  const big = await t.call('POST', '/api/rooms', { token: u.token, raw: JSON.stringify({ name: 'x'.repeat(40_000) }), headers: { 'Content-Type': 'application/json' } });
  assert.equal(big.status, 413);
  assert.equal((await t.call('PUT', '/api/rooms')).status, 405);
  assert.equal((await t.call('GET', '/api/unknown')).status, 404);
  assert.equal((await t.call('GET', '/css/style.css')).status, 200);
  assert.equal((await t.call('GET', '/nope.html')).status, 404);
  for (const p of ['/..%2f..%2fpackage.json', '/%2e%2e/package.json', '/..%5c..%5cpackage.json', '/%00']) {
    const r = await t.call('GET', p);
    assert.ok([400, 403, 404].includes(r.status), `${p} -> ${r.status}`);
    assert.ok(!r.text.includes('online-chat'), 'содержимое вне каталога клиента недоступно');
  }
});

test('ограничение частоты входа (brute-force)', async () => {
  const rl = await startTestApp({ limits: { login: { windowMs: 60_000, max: 3 }, register: { windowMs: 60_000, max: 2 }, message: { windowMs: 60_000, max: 2 }, ws: { windowMs: 1000, max: 100 } } });
  try {
    await rl.signup('victim');
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push((await rl.call('POST', '/api/auth/login', { body: { username: 'victim', password: 'Wrong12345' } })).status);
    assert.deepEqual(codes, [401, 401, 401, 429, 429]);
    const r = await rl.call('POST', '/api/auth/register', { body: { username: 'second1', password: 'Passw0rd123' } });
    assert.equal(r.status, 201);
    assert.equal((await rl.call('POST', '/api/auth/register', { body: { username: 'third01', password: 'Passw0rd123' } })).status, 429);
    const room = (await rl.call('POST', '/api/rooms', { token: r.body.token, body: { name: 'flood' } })).body;
    const send = () => rl.call('POST', `/api/rooms/${room.id}/messages`, { token: r.body.token, body: { body: 'spam' } });
    assert.deepEqual([(await send()).status, (await send()).status, (await send()).status], [201, 201, 429]);
  } finally { await rl.close(); }
});
