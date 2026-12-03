import test from 'node:test';
import assert from 'node:assert/strict';
import * as v from '../../server/lib/validate.js';

const bad = (fn) => assert.throws(fn, (e) => e.status === 400 && e.code === 'VALIDATION_ERROR');

test('имя пользователя', () => {
  assert.equal(v.validateUsername('alice_01'), 'alice_01');
  assert.equal(v.validateUsername('Иван.П'), 'Иван.П');
  for (const x of ['ab', 'a'.repeat(25), 'bad name', '<script>', "o'brien", 123, null, undefined]) bad(() => v.validateUsername(x));
});

test('пароль: длина, буква и цифра', () => {
  assert.equal(v.validatePassword('Passw0rd1'), 'Passw0rd1');
  for (const x of ['short1', 'onlyletters', '12345678', 'a1'.repeat(37), 42, undefined]) bad(() => v.validatePassword(x));
});

test('комната и сообщение: обрезка пробелов и границы длины', () => {
  assert.equal(v.validateRoomName('  Мой   чат '), 'Мой чат');
  bad(() => v.validateRoomName('x'));
  bad(() => v.validateRoomName('x'.repeat(41)));
  assert.equal(v.validateMessageBody('  привет \r\n мир '), 'привет \n мир');
  bad(() => v.validateMessageBody('   '));
  bad(() => v.validateMessageBody('x'.repeat(2001)));
  bad(() => v.validateMessageBody({ a: 1 }));
  bad(() => v.validateDescription('x'.repeat(201)));
});

test('числовые параметры', () => {
  assert.equal(v.parseId('42'), 42);
  for (const x of ['0', '-1', '1.5', 'abc', '1e3x', '']) bad(() => v.parseId(x));
  assert.equal(v.parseIntInRange(undefined, { min: 1, max: 5, def: 3, field: 'l' }), 3);
  bad(() => v.parseIntInRange('6', { min: 1, max: 5, def: 3, field: 'l' }));
  bad(() => v.requireObject([]));
  bad(() => v.requireObject(null));
});
