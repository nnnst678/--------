import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../../server/lib/password.js';
import { signJwt, verifyJwt } from '../../server/lib/jwt.js';
import { createLimiter } from '../../server/lib/rateLimit.js';

test('пароль: хеш не содержит пароль, соль уникальна, проверка работает', async () => {
  const a = await hashPassword('Secret123');
  const b = await hashPassword('Secret123');
  assert.match(a, /^scrypt\$/);
  assert.ok(!a.includes('Secret123'));
  assert.notEqual(a, b, 'одинаковые пароли дают разные хеши (разная соль)');
  assert.equal(await verifyPassword('Secret123', a), true);
  assert.equal(await verifyPassword('secret123', a), false);
  assert.equal(await verifyPassword('x', 'garbage'), false);
});

test('JWT: корректный токен проверяется', () => {
  const t = signJwt({ sub: 7 }, 's3cret', 60);
  assert.equal(verifyJwt(t, 's3cret').sub, 7);
});

test('JWT: подделка подписи, чужой секрет, истёкший срок и alg=none отклоняются', () => {
  const t = signJwt({ sub: 7 }, 's3cret', 60);
  assert.equal(verifyJwt(t, 'other'), null);
  const [h, p, s] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ sub: 1, exp: 9999999999 })).toString('base64url');
  assert.equal(verifyJwt(`${h}.${forged}.${s}`, 's3cret'), null);
  assert.equal(verifyJwt(signJwt({ sub: 7 }, 's3cret', 60, Date.now() - 120_000), 's3cret'), null);
  const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  assert.equal(verifyJwt(`${none}.${p}.`, 's3cret'), null);
  assert.equal(verifyJwt('abc', 's3cret'), null);
  assert.equal(verifyJwt(undefined, 's3cret'), null);
});

test('ограничитель частоты: блокирует после лимита и сбрасывается по окну', () => {
  let now = 0;
  const l = createLimiter({ windowMs: 1000, max: 2 }, () => now);
  assert.ok(l.take('k')); assert.ok(l.take('k'));
  assert.equal(l.take('k'), false);
  assert.ok(l.take('other'), 'другой ключ не затронут');
  now = 1001;
  assert.ok(l.take('k'), 'окно истекло');
});
