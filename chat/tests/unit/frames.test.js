import test from 'node:test';
import assert from 'node:assert/strict';
import { FrameParser, OP, WsError, encodeFrame } from '../../server/ws/frames.js';

const masked = (opcode, text, fin = true) => {
  const payload = Buffer.from(text);
  const mask = Buffer.from([9, 8, 7, 6]);
  const head = Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | payload.length]);
  return Buffer.concat([head, mask, Buffer.from(payload.map((b, i) => b ^ mask[i & 3]))]);
};

test('кодирование: короткий, средний и длинный кадры', () => {
  assert.deepEqual([...encodeFrame(OP.TEXT, Buffer.from('hi'))], [0x81, 2, 104, 105]);
  const mid = encodeFrame(OP.TEXT, Buffer.alloc(300));
  assert.equal(mid[1], 126); assert.equal(mid.readUInt16BE(2), 300);
  const big = encodeFrame(OP.TEXT, Buffer.alloc(70000));
  assert.equal(big[1], 127); assert.equal(Number(big.readBigUInt64BE(2)), 70000);
});

test('разбор: маскированный кадр с кириллицей', () => {
  const p = new FrameParser();
  const [f] = p.push(masked(OP.TEXT, 'привет'.slice(0, 3)));
  assert.equal(f.payload.toString(), 'при');
  assert.equal(f.fin, true);
});

test('разбор: кадр, пришедший по частям, и два кадра в одном чанке', () => {
  const p = new FrameParser();
  const data = masked(OP.TEXT, 'hello');
  assert.deepEqual(p.push(data.subarray(0, 3)), []);
  assert.equal(p.push(data.subarray(3))[0].payload.toString(), 'hello');
  const two = p.push(Buffer.concat([masked(OP.TEXT, 'a'), masked(OP.PING, 'b')]));
  assert.equal(two.length, 2);
});

test('разбор: ошибки протокола', () => {
  assert.throws(() => new FrameParser().push(Buffer.from([0x81, 0x01, 0x41])), (e) => e instanceof WsError && e.code === 1002, 'без маски');
  assert.throws(() => new FrameParser().push(Buffer.from([0xf1, 0x80, 0, 0, 0, 0])), (e) => e.code === 1002, 'RSV');
  assert.throws(() => new FrameParser().push(Buffer.from([0x83, 0x80, 0, 0, 0, 0])), (e) => e.code === 1002, 'неизвестный opcode');
  assert.throws(() => new FrameParser({ maxPayload: 10 }).push(Buffer.from([0x81, 0xfe, 0x01, 0x00])), (e) => e.code === 1009, 'слишком большой');
  assert.throws(() => new FrameParser().push(masked(OP.PING, 'x', false)), (e) => e.code === 1002, 'фрагментированный control');
});
