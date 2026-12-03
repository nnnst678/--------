

import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { seed } from '../server/seed.js';

const BIG = { windowMs: 60_000, max: 1e9 };
const app = createApp(loadConfig({ dbPath: ':memory:', logRequests: false, limits: { login: BIG, register: BIG, message: BIG, ws: BIG } }));
await seed(app.db);
const { port } = await app.listen(0, '127.0.0.1');
const base = `http://127.0.0.1:${port}`;

const j = async (method, path, body, token) => {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  await res.arrayBuffer();
  return res.status;
};
const { token } = await (await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'alice', password: 'Alice12345' }) })).json();

const ins = app.db.prepare('INSERT INTO messages (room_id, user_id, body) VALUES (1, 2, ?)');
app.db.exec('BEGIN');
for (let i = 0; i < 5000; i++) ins.run(`Тестовое сообщение номер ${i} для замера производительности`);
app.db.exec('COMMIT');

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
async function measure(name, n, concurrency, fn) {
  for (let i = 0; i < 20; i++) await fn();
  const times = [];
  let next = 0;
  const t0 = performance.now();
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < n) {
      next += 1;
      const s = performance.now();
      await fn();
      times.push(performance.now() - s);
    }
  }));
  const total = (performance.now() - t0) / 1000;
  times.sort((a, b) => a - b);
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  return { name, n, concurrency, avg, p50: pct(times, 50), p95: pct(times, 95), p99: pct(times, 99), rps: n / total };
}

const rows = [];
rows.push(await measure('GET /api/health', 1000, 10, () => j('GET', '/api/health')));
rows.push(await measure('GET /api/rooms', 1000, 10, () => j('GET', '/api/rooms?limit=20')));
rows.push(await measure('GET /api/rooms/1/messages (50 из 5000)', 1000, 10, () => j('GET', '/api/rooms/1/messages?limit=50')));
rows.push(await measure('GET /api/rooms/1/messages?q= (поиск)', 300, 5, () => j('GET', `/api/rooms/1/messages?q=${encodeURIComponent('номер 4999')}`)));
rows.push(await measure('POST /api/rooms/1/messages', 1000, 10, () => j('POST', '/api/rooms/1/messages', { body: 'bench' }, token)));
rows.push(await measure('POST /api/auth/login (scrypt)', 100, 4, () => j('POST', '/api/auth/login', { username: 'bob', password: 'Bob123456' })));

const open = (tok) => new Promise((resolve) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const waiters = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiters.splice(0).forEach((w) => w(m)); };
  ws.onopen = () => { ws.send(JSON.stringify({ type: 'auth', token: tok })); ws.send(JSON.stringify({ type: 'join', roomId: 2 })); };
  const wait = (type) => new Promise((r) => { const h = (m) => (m.type === type ? r(m) : waiters.push(h)); waiters.push(h); });
  wait('joined').then(() => resolve({ ws, wait }));
});
const bobToken = (await (await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'bob', password: 'Bob123456' }) })).json()).token;
const A = await open(token);
const B = await open(bobToken);
const wsTimes = [];
for (let i = 0; i < 300; i++) {
  const got = B.wait('message:new');
  const s = performance.now();
  A.ws.send(JSON.stringify({ type: 'message', roomId: 2, body: `ping ${i}` }));
  await got;
  wsTimes.push(performance.now() - s);
}
wsTimes.sort((a, b) => a - b);
rows.push({ name: 'WebSocket: доставка сообщения (A→B)', n: wsTimes.length, concurrency: 1, avg: wsTimes.reduce((a, b) => a + b, 0) / wsTimes.length, p50: pct(wsTimes, 50), p95: pct(wsTimes, 95), p99: pct(wsTimes, 99), rps: 0 });

const f = (x) => x.toFixed(2).padStart(8);
console.log(`Node ${process.version}, ${process.platform}`);
console.log('Сценарий'.padEnd(46), 'N'.padStart(5), 'avg,мс'.padStart(8), 'p50'.padStart(8), 'p95'.padStart(8), 'p99'.padStart(8), 'req/s'.padStart(8));
for (const r of rows) console.log(r.name.padEnd(46), String(r.n).padStart(5), f(r.avg), f(r.p50), f(r.p95), f(r.p99), r.rps ? r.rps.toFixed(0).padStart(8) : '       —');
A.ws.close(); B.ws.close();
await app.close();
