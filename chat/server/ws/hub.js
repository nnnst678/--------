import { createHash } from 'node:crypto';
import { createLimiter } from '../lib/rateLimit.js';
import { WsConnection } from './connection.js';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const AUTH_TIMEOUT_MS = 5000;
const PING_INTERVAL_MS = 30_000;

export function createHub({ config, authService, chat, repos, bus }) {
  const clients = new Set();
  const wsLimiter = createLimiter(config.limits.ws ?? { windowMs: 10_000, max: 60 });
  let timer = null;

  const send = (conn, event) => conn.send(JSON.stringify(event));
  const authed = () => [...clients].filter((c) => c.user);

  const onlineUsers = () => {
    const map = new Map();
    for (const c of authed()) map.set(c.user.id, { id: c.user.id, username: c.user.username });
    return [...map.values()].sort((a, b) => a.username.localeCompare(b.username));
  };

  const broadcast = (event, filter = () => true) => {
    const data = JSON.stringify(event);
    for (const c of authed()) if (filter(c)) c.send(data);
  };
  const broadcastToRoom = (roomId, event) => broadcast(event, (c) => c.roomId === roomId);
  const broadcastPresence = () => broadcast({ type: 'presence', online: onlineUsers() });

  const listeners = {
    'message:new': (message) => broadcastToRoom(message.roomId, { type: 'message:new', message }),
    'message:updated': (message) => broadcastToRoom(message.roomId, { type: 'message:updated', message }),
    'message:deleted': ({ roomId, id }) => broadcastToRoom(roomId, { type: 'message:deleted', roomId, id }),
    'room:created': (room) => broadcast({ type: 'room:created', room }),
    'room:updated': (room) => broadcast({ type: 'room:updated', room }),
    'room:deleted': ({ roomId }) => {
      broadcast({ type: 'room:deleted', roomId });
      for (const c of clients) if (c.roomId === roomId) c.roomId = null;
    },
    'user:banned': ({ id }) => {
      for (const c of [...clients]) if (c.user?.id === id) c.close(4003, 'banned');
    },
  };
  for (const [name, fn] of Object.entries(listeners)) bus.on(name, fn);

  function handle(conn, raw) {
    if (!wsLimiter.take(conn.id)) return conn.close(1008, 'rate limit');
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return send(conn, { type: 'error', code: 'BAD_JSON', message: 'Некорректный JSON' });
    }
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
      return send(conn, { type: 'error', code: 'BAD_MESSAGE', message: 'Неизвестный формат сообщения' });
    }

    if (msg.type === 'auth') {
      if (conn.user) return undefined;
      const user = authService.authenticate(msg.token);
      if (!user) return conn.close(4001, 'unauthorized');
      clearTimeout(conn.authTimer);
      conn.user = user;
      send(conn, { type: 'ready', user, online: onlineUsers() });
      return broadcastPresence();
    }
    if (!conn.user) return conn.close(4001, 'unauthorized');

    const fresh = repos.users.findById(conn.user.id);
    if (!fresh || fresh.isBanned) return conn.close(4003, 'banned');
    conn.user = fresh;

    try {
      switch (msg.type) {
        case 'join': {
          const room = chat.getRoom(Number(msg.roomId));
          conn.roomId = room.id;
          return send(conn, { type: 'joined', roomId: room.id });
        }
        case 'message':
          return void chat.postMessage(conn.user, Number(msg.roomId), msg.body);
        case 'typing':
          return broadcast(
            { type: 'typing', roomId: Number(msg.roomId), user: { id: conn.user.id, username: conn.user.username } },
            (c) => c !== conn && c.roomId === Number(msg.roomId),
          );
        default:
          return send(conn, { type: 'error', code: 'UNKNOWN_TYPE', message: `Неизвестный тип: ${msg.type}` });
      }
    } catch (err) {
      if (err.status) return send(conn, { type: 'error', code: err.code, message: err.message });
      throw err;
    }
  }

  function originAllowed(req) {
    const origin = req.headers.origin;
    if (!origin) return true;
    try {
      return new URL(origin).host === req.headers.host || config.allowedOrigins.includes(origin);
    } catch {
      return false;
    }
  }

  function reject(socket, status, text) {
    socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.destroy();
  }

  function onUpgrade(req, socket) {
    socket.on('error', () => {});
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname !== '/ws') return reject(socket, 404, 'Not Found');
    const key = req.headers['sec-websocket-key'];
    if (req.method !== 'GET' || String(req.headers.upgrade).toLowerCase() !== 'websocket' || !key || !/^[A-Za-z0-9+/]{22}==$/.test(key)) {
      return reject(socket, 400, 'Bad Request');
    }
    if (req.headers['sec-websocket-version'] !== '13') return reject(socket, 426, 'Upgrade Required');
    if (!originAllowed(req)) return reject(socket, 403, 'Forbidden');

    const accept = createHash('sha1').update(key + GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );

    const conn = new WsConnection(socket, { maxPayload: config.maxWsPayload });
    conn.id = `ws-${Math.random().toString(36).slice(2)}`;
    conn.user = null;
    conn.roomId = null;
    clients.add(conn);

    conn.authTimer = setTimeout(() => !conn.user && conn.close(4001, 'auth timeout'), AUTH_TIMEOUT_MS);
    conn.authTimer.unref();

    conn.on('message', (raw) => {
      try {
        handle(conn, raw);
      } catch (err) {
        console.error('[ws] ошибка обработчика:', err);
        send(conn, { type: 'error', code: 'INTERNAL', message: 'Внутренняя ошибка сервера' });
      }
    });
    conn.on('close', () => {
      clearTimeout(conn.authTimer);
      const wasAuthed = Boolean(conn.user);
      clients.delete(conn);
      if (wasAuthed) broadcastPresence();
    });
    return undefined;
  }

  timer = setInterval(() => {
    for (const c of clients) {
      if (!c.isAlive) c.terminate();
      else c.ping();
    }
  }, PING_INTERVAL_MS);
  timer.unref();

  return {
    attach: (server) => server.on('upgrade', onUpgrade),
    onlineUsers,
    close() {
      clearInterval(timer);
      for (const [name, fn] of Object.entries(listeners)) bus.off(name, fn);
      for (const c of [...clients]) c.close(1001, 'server shutdown');
    },
  };
}
