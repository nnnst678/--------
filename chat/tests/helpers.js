import net from 'node:net';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';

const BIG = { windowMs: 60_000, max: 100_000 };

export async function startTestApp(overrides = {}) {
  const config = loadConfig({
    dbPath: ':memory:',
    logRequests: false,
    limits: { login: BIG, register: BIG, message: BIG, ws: BIG },
    ...overrides,
  });
  const app = createApp(config);
  const { port } = await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${port}`;

  async function call(method, path, { body, token, headers = {}, raw } = {}) {
    const h = { ...headers };
    if (body !== undefined && !raw) h['Content-Type'] = 'application/json';
    if (token) h.Authorization = `Bearer ${token}`;
    const res = await fetch(base + path, { method, headers: h, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {   }
    return { status: res.status, body: json, text, headers: res.headers };
  }

  let n = 0;
  async function signup(name, role = 'user') {
    const username = name ?? `user${++n}`;
    const r = await call('POST', '/api/auth/register', { body: { username, password: 'Passw0rd123' } });
    if (r.status !== 201) throw new Error(`signup failed: ${r.status} ${r.text}`);
    if (role === 'admin') app.db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(r.body.user.id);
    return { token: r.body.token, user: { ...r.body.user, role } };
  }

  return { app, base, port, call, signup, close: () => app.close() };
}

export function wsConnect(port, { origin } = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, origin ? { headers: { Origin: origin } } : undefined);
  const queue = [];
  let pending = [];
  const opened = new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  const closed = new Promise((resolve) => { ws.onclose = (e) => resolve({ code: e.code, reason: e.reason }); });
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    const i = pending.findIndex((p) => p.match(msg));
    if (i >= 0) {
      const [p] = pending.splice(i, 1);
      clearTimeout(p.timer);
      p.resolve(msg);
    } else queue.push(msg);
  };
  const toFn = (m) => (typeof m === 'string' ? (x) => x.type === m : m);
  return {
    ws, opened, closed,
    send: (obj) => ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj)),
    next(match, ms = 2000) {
      const f = toFn(match);
      const i = queue.findIndex(f);
      if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
      return new Promise((resolve, reject) => {
        const p = { match: f, resolve };
        p.timer = setTimeout(() => { pending = pending.filter((x) => x !== p); reject(new Error(`Таймаут ожидания события ${String(match)}`)); }, ms);
        pending.push(p);
      });
    },

    async expectNone(match, ms = 250) {
      const f = toFn(match);
      await new Promise((r) => setTimeout(r, ms));
      return !queue.some(f);
    },
    async auth(token) {
      await opened;
      this.send({ type: 'auth', token });
      return this.next('ready');
    },
    close: () => ws.close(),
  };
}

export function rawWs(port) {
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1', () => {
      socket.write(
        'GET /ws HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
          'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n',
      );
    });
    let buf = Buffer.alloc(0);
    let handshake = false;
    const frames = [];
    socket.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (!handshake) {
        const i = buf.indexOf('\r\n\r\n');
        if (i < 0) return;
        handshake = true;
        const head = buf.subarray(0, i).toString();
        buf = buf.subarray(i + 4);
        resolve(api(head));
      }
      while (buf.length >= 2) {
        let len = buf[1] & 0x7f; let off = 2;
        if (len === 126) { len = buf.readUInt16BE(2); off = 4; }
        if (buf.length < off + len) break;
        frames.push({ opcode: buf[0] & 0x0f, payload: buf.subarray(off, off + len) });
        buf = buf.subarray(off + len);
      }
    });
    const closed = new Promise((r) => socket.on('close', r));
    function frame(opcode, payload, masked = true) {
      const len = payload.length;
      const head = len < 126 ? Buffer.from([0x80 | opcode, (masked ? 0x80 : 0) | len]) : Buffer.from([0x80 | opcode, (masked ? 0x80 : 0) | 126, len >> 8, len & 255]);
      if (!masked) return Buffer.concat([head, payload]);
      const mask = Buffer.from([1, 2, 3, 4]);
      return Buffer.concat([head, mask, Buffer.from(payload.map((b, i) => b ^ mask[i & 3]))]);
    }
    const api = (head) => ({
      head, socket, closed,
      frames,
      sendFrame: (opcode, payload = Buffer.alloc(0), masked = true) => socket.write(frame(opcode, Buffer.from(payload), masked)),
      async closeCode() {
        await Promise.race([closed, new Promise((r) => setTimeout(r, 1500))]);
        const f = frames.find((x) => x.opcode === 0x8);
        return f && f.payload.length >= 2 ? f.payload.readUInt16BE(0) : null;
      },
    });
  });
}
