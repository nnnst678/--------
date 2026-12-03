import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, wsConnect, rawWs } from '../helpers.js';

let t;
before(async () => { t = await startTestApp(); });
after(async () => { await t.close(); });

const setup = async () => {
  const [a, b] = [await t.signup(), await t.signup()];
  const room = (await t.call('POST', '/api/rooms', { token: a.token, body: { name: `ws-${Math.random().toString(36).slice(2, 8)}` } })).body;
  const ca = wsConnect(t.port); const cb = wsConnect(t.port);
  await ca.auth(a.token); await cb.auth(b.token);
  return { a, b, room, ca, cb };
};

test('рукопожатие и аутентификация: ready + presence', async () => {
  const { a, ca, cb, b } = await setup();
  const presence = await ca.next((m) => m.type === 'presence' && m.online.length >= 2);
  assert.ok(presence.online.some((u) => u.id === b.user.id));
  assert.ok(presence.online.some((u) => u.id === a.user.id));
  ca.close(); cb.close();
});

test('сообщение доставляется всем в комнате, но не в другие комнаты', async () => {
  const { a, ca, cb, room, b } = await setup();
  const other = (await t.call('POST', '/api/rooms', { token: a.token, body: { name: `other-${Date.now()}` } })).body;
  ca.send({ type: 'join', roomId: room.id }); cb.send({ type: 'join', roomId: room.id });
  await ca.next('joined'); await cb.next('joined');
  const cc = wsConnect(t.port); const c = await t.signup(); await cc.auth(c.token);
  cc.send({ type: 'join', roomId: other.id }); await cc.next('joined');

  ca.send({ type: 'message', roomId: room.id, body: 'Привет, мир!' });
  const got = await cb.next('message:new');
  assert.equal(got.message.body, 'Привет, мир!');
  assert.equal(got.message.username, a.user.username);
  await ca.next('message:new');
  assert.equal(await cc.expectNone('message:new'), true, 'другая комната не получает');
  const hist = await t.call('GET', `/api/rooms/${room.id}/messages`);
  assert.equal(hist.body.items.at(-1).body, 'Привет, мир!', 'сообщение сохранено в БД');
  void b; ca.close(); cb.close(); cc.close();
});

test('правка и удаление через REST рассылаются по WebSocket', async () => {
  const { a, ca, cb, room } = await setup();
  ca.send({ type: 'join', roomId: room.id }); cb.send({ type: 'join', roomId: room.id });
  await ca.next('joined'); await cb.next('joined');
  const m = (await t.call('POST', `/api/rooms/${room.id}/messages`, { token: a.token, body: { body: 'v1' } })).body;
  await cb.next('message:new');
  await t.call('PATCH', `/api/messages/${m.id}`, { token: a.token, body: { body: 'v2' } });
  assert.equal((await cb.next('message:updated')).message.body, 'v2');
  await t.call('DELETE', `/api/messages/${m.id}`, { token: a.token });
  assert.equal((await cb.next('message:deleted')).id, m.id);
  ca.close(); cb.close();
});

test('индикатор «печатает» получают остальные участники комнаты', async () => {
  const { a, ca, cb, room } = await setup();
  ca.send({ type: 'join', roomId: room.id }); cb.send({ type: 'join', roomId: room.id });
  await ca.next('joined'); await cb.next('joined');
  ca.send({ type: 'typing', roomId: room.id });
  assert.equal((await cb.next('typing')).user.id, a.user.id);
  assert.equal(await ca.expectNone('typing'), true, 'автору не отправляется');
  ca.close(); cb.close();
});

test('удаление комнаты рассылает room:deleted', async () => {
  const { a, ca, cb, room } = await setup();
  await t.call('DELETE', `/api/rooms/${room.id}`, { token: a.token });
  assert.equal((await cb.next('room:deleted')).roomId, room.id);
  ca.close(); cb.close();
});

test('ошибки протокола не рвут соединение: некорректный JSON, неизвестный тип, нет комнаты, пустое сообщение', async () => {
  const { ca, room } = await setup();
  ca.send('{не json'); assert.equal((await ca.next('error')).code, 'BAD_JSON');
  ca.send({ type: 'zzz' }); assert.equal((await ca.next('error')).code, 'UNKNOWN_TYPE');
  ca.send({ type: 'join', roomId: 999999 }); assert.equal((await ca.next('error')).code, 'NOT_FOUND');
  ca.send({ type: 'join', roomId: room.id }); await ca.next('joined');
  ca.send({ type: 'message', roomId: room.id, body: '   ' }); assert.equal((await ca.next('error')).code, 'VALIDATION_ERROR');
  ca.send({ type: 'message', roomId: room.id, body: 'ещё жив' });
  assert.equal((await ca.next('message:new')).message.body, 'ещё жив');
  ca.close();
});

test('без аутентификации соединение закрывается (4001)', async () => {
  const bad = wsConnect(t.port); await bad.opened;
  bad.send({ type: 'auth', token: 'не-токен' });
  assert.equal((await bad.closed).code, 4001);
  const silent = wsConnect(t.port); await silent.opened;
  silent.send({ type: 'message', roomId: 1, body: 'без auth' });
  assert.equal((await silent.closed).code, 4001);
});

test('блокировка администратором разрывает соединение (4003)', async () => {
  const admin = await t.signup(undefined, 'admin');
  const victim = await t.signup();
  const cv = wsConnect(t.port); await cv.auth(victim.token);
  await t.call('PATCH', `/api/admin/users/${victim.user.id}`, { token: admin.token, body: { isBanned: true } });
  assert.equal((await cv.closed).code, 4003);
});

test('защита рукопожатия: чужой Origin, неверный путь', async () => {
  const evil = wsConnect(t.port, { origin: 'http://evil.example' });
  await assert.rejects(evil.opened);
  const same = wsConnect(t.port, { origin: `http://127.0.0.1:${t.port}` });
  await same.opened; same.close();
  const wrong = new WebSocket(`ws://127.0.0.1:${t.port}/other`);
  await assert.rejects(new Promise((res, rej) => { wrong.onopen = res; wrong.onerror = rej; }));
});

test('некорректные кадры: бинарный (1003), без маски (1002), слишком большой (1009), ping→pong', async () => {
  let c = await rawWs(t.port);
  assert.match(c.head, /101 Switching Protocols/);
  assert.match(c.head, /Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK\+xOo=/, 'эталонное значение из RFC 6455');
  c.sendFrame(0x2, Buffer.from([1, 2, 3]));
  assert.equal(await c.closeCode(), 1003);
  c = await rawWs(t.port); c.sendFrame(0x1, Buffer.from('hi'), false);
  assert.equal(await c.closeCode(), 1002);
  c = await rawWs(t.port); c.sendFrame(0x1, Buffer.alloc(20_000, 97));
  assert.equal(await c.closeCode(), 1009);
  c = await rawWs(t.port); c.sendFrame(0x9, Buffer.from('p'));
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(c.frames.some((f) => f.opcode === 0xa && f.payload.toString() === 'p'));
  c.socket.destroy();
});

test('ограничение частоты WebSocket-сообщений (1008)', async () => {
  const rl = await startTestApp({ limits: { login: { windowMs: 1000, max: 100 }, register: { windowMs: 1000, max: 100 }, message: { windowMs: 1000, max: 100 }, ws: { windowMs: 10_000, max: 5 } } });
  try {
    const u = await rl.signup(); const c = wsConnect(rl.port); await c.auth(u.token);
    for (let i = 0; i < 10; i++) c.send({ type: 'typing', roomId: 1 });
    assert.equal((await c.closed).code, 1008);
  } finally { await rl.close(); }
});
