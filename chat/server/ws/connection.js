import { EventEmitter } from 'node:events';
import { FrameParser, OP, WsError, encodeFrame } from './frames.js';

const decoder = new TextDecoder('utf-8', { fatal: true });
const MAX_BUFFERED = 1024 * 1024;

export class WsConnection extends EventEmitter {
  constructor(socket, { maxPayload }) {
    super();
    this.socket = socket;
    this.parser = new FrameParser({ maxPayload });
    this.maxPayload = maxPayload;
    this.fragments = [];
    this.fragSize = 0;
    this.fragOpcode = 0;
    this.closing = false;
    this.finished = false;
    this.isAlive = true;
    socket.setNoDelay(true);
    socket.on('data', (chunk) => this.onData(chunk));
    socket.on('close', () => this.finish());
    socket.on('error', () => this.finish());
  }

  onData(chunk) {
    let frames;
    try {
      frames = this.parser.push(chunk);
    } catch (err) {
      return this.close(err instanceof WsError ? err.code : 1002, err.message);
    }
    for (const frame of frames) {
      this.onFrame(frame);
      if (this.closing) return;
    }
  }

  onFrame({ fin, opcode, payload }) {
    if (opcode === OP.CLOSE) {
      const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1005;
      return this.close(code === 1005 ? 1000 : code);
    }
    if (opcode === OP.PING) return this.write(encodeFrame(OP.PONG, payload));
    if (opcode === OP.PONG) {
      this.isAlive = true;
      return undefined;
    }

    if (opcode === OP.CONT) {
      if (!this.fragOpcode) return this.close(1002, 'Unexpected continuation');
    } else {
      if (this.fragOpcode) return this.close(1002, 'Expected continuation');
      this.fragOpcode = opcode;
    }
    this.fragSize += payload.length;
    if (this.fragSize > this.maxPayload) return this.close(1009, 'Message too big');
    this.fragments.push(payload);
    if (!fin) return undefined;
    const data = Buffer.concat(this.fragments);
    const type = this.fragOpcode;
    this.fragments = [];
    this.fragSize = 0;
    this.fragOpcode = 0;
    if (type === OP.BINARY) return this.close(1003, 'Binary frames are not supported');
    try {
      return this.emit('message', decoder.decode(data));
    } catch (err) {
      if (err instanceof TypeError) return this.close(1007, 'Invalid UTF-8');
      throw err;
    }
  }

  write(buffer) {
    if (this.closing || this.finished) return;
    if (this.socket.writableLength > MAX_BUFFERED) return this.close(1013, 'Slow consumer');
    this.socket.write(buffer);
  }

  send(text) {
    this.write(encodeFrame(OP.TEXT, Buffer.from(text, 'utf8')));
  }

  ping() {
    this.isAlive = false;
    this.write(encodeFrame(OP.PING));
  }

  close(code = 1000, reason = '') {
    if (this.closing || this.finished) return;
    const text = Buffer.from(reason, 'utf8').subarray(0, 120);
    const payload = Buffer.alloc(2 + text.length);
    payload.writeUInt16BE(code, 0);
    text.copy(payload, 2);
    this.socket.write(encodeFrame(OP.CLOSE, payload));
    this.closing = true;
    this.socket.end();
    setTimeout(() => this.socket.destroy(), 1000).unref();
    this.finish();
  }

  terminate() {
    this.socket.destroy();
    this.finish();
  }

  finish() {
    if (this.finished) return;
    this.finished = true;
    this.emit('close');
  }
}
