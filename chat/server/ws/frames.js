

export class WsError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export const OP = { CONT: 0x0, TEXT: 0x1, BINARY: 0x2, CLOSE: 0x8, PING: 0x9, PONG: 0xa };

export function encodeFrame(opcode, payload = Buffer.alloc(0)) {
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  header[0] = 0x80 | opcode;
  return Buffer.concat([header, payload]);
}

export class FrameParser {
  constructor({ maxPayload = 16 * 1024 } = {}) {
    this.buffer = Buffer.alloc(0);
    this.maxPayload = maxPayload;
  }

  push(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const frames = [];
    for (;;) {
      const buf = this.buffer;
      if (buf.length < 2) break;
      const fin = Boolean(buf[0] & 0x80);
      if (buf[0] & 0x70) throw new WsError(1002, 'RSV bits are not supported');
      const opcode = buf[0] & 0x0f;
      if (![0x0, 0x1, 0x2, 0x8, 0x9, 0xa].includes(opcode)) throw new WsError(1002, 'Unknown opcode');
      if (!(buf[1] & 0x80)) throw new WsError(1002, 'Client frames must be masked');
      let len = buf[1] & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buf.length < 4) break;
        len = buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buf.length < 10) break;
        const big = buf.readBigUInt64BE(2);
        if (big > BigInt(this.maxPayload)) throw new WsError(1009, 'Message too big');
        len = Number(big);
        offset = 10;
      }
      if (len > this.maxPayload) throw new WsError(1009, 'Message too big');
      if (opcode >= 0x8 && (!fin || len > 125)) throw new WsError(1002, 'Invalid control frame');
      if (buf.length < offset + 4 + len) break;
      const mask = buf.subarray(offset, offset + 4);
      const payload = Buffer.from(buf.subarray(offset + 4, offset + 4 + len));
      for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i & 3];
      frames.push({ fin, opcode, payload });
      this.buffer = buf.subarray(offset + 4 + len);
    }
    return frames;
  }
}
