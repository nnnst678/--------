import http from 'node:http';
import { openDb } from './db.js';
import { migrate } from './migrate.js';
import { HttpError, forbidden, notFound, unauthorized } from './lib/errors.js';
import { createLimiter } from './lib/rateLimit.js';
import { createUsersRepo } from './repositories/users.js';
import { createRoomsRepo } from './repositories/rooms.js';
import { createMessagesRepo } from './repositories/messages.js';
import { createBus } from './services/bus.js';
import { createAuthService } from './services/auth.js';
import { createChatService } from './services/chat.js';
import { createHub } from './ws/hub.js';
import { Router } from './http/router.js';
import { setSecurityHeaders } from './http/security.js';
import { createStatic } from './http/static.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerRoomRoutes } from './routes/rooms.js';
import { registerMessageRoutes } from './routes/messages.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerSystemRoutes } from './routes/system.js';

const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

function sendJson(res, status, data) {
  if (status === 204 || data === undefined) {
    res.writeHead(status);
    return res.end();
  }
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  return res.end(body);
}

async function readJson(req, maxBytes) {
  const type = String(req.headers['content-type'] ?? '');
  if (!type.toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Ожидается Content-Type: application/json');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Тело запроса слишком большое');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Некорректный JSON');
  }
}

const clientIp = (req, config) =>
  (config.trustProxy && String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim()) ||
  req.socket.remoteAddress ||
  'unknown';

export function createApp(config) {
  const db = openDb(config.dbPath);
  migrate(db, config.migrationsDir);

  const repos = { users: createUsersRepo(db), rooms: createRoomsRepo(db), messages: createMessagesRepo(db) };
  const limiters = {
    login: createLimiter(config.limits.login),
    register: createLimiter(config.limits.register),
    message: createLimiter(config.limits.message),
  };
  const bus = createBus();
  const authService = createAuthService({ repos, config, limiters });
  const chat = createChatService({ repos, bus, limiters });
  const hub = createHub({ config, authService, chat, repos, bus });

  const router = new Router();
  const deps = { repos, authService, chat, hub, bus };
  registerSystemRoutes(router, deps);
  registerAuthRoutes(router, deps);
  registerRoomRoutes(router, deps);
  registerMessageRoutes(router, deps);
  registerAdminRoutes(router, deps);

  const serveStatic = createStatic(config.clientDir);

  async function handleApi(req, res, url) {
    const match = router.match(req.method, url.pathname);
    if (!match) throw notFound('Маршрут не найден');
    if (match.methodNotAllowed) throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Метод не поддерживается');
    const { route, params } = match;

    let user = null;
    const header = String(req.headers.authorization ?? '');
    if (header) {
      const m = /^Bearer (.+)$/.exec(header);
      user = m ? authService.authenticate(m[1]) : null;
      if (!user) throw unauthorized('Недействительный или просроченный токен');
    }
    if (route.auth !== 'optional' && !user) throw unauthorized();
    if (route.auth === 'admin' && user.role !== 'admin') throw forbidden('Требуются права администратора');

    const ctx = {
      req,
      params,
      user,
      ip: clientIp(req, config),
      query: Object.fromEntries(url.searchParams),
      body: undefined,
    };
    if (BODY_METHODS.has(req.method)) ctx.body = await readJson(req, config.maxBodyBytes);
    const result = (await route.handler(ctx)) ?? { status: 204 };
    return sendJson(res, result.status, result.body);
  }

  const server = http.createServer(async (req, res) => {
    const started = process.hrtime.bigint();
    if (config.logRequests) {
      res.on('finish', () => {
        const ms = Number(process.hrtime.bigint() - started) / 1e6;
        console.log(`${req.method} ${req.url.split('?')[0]} ${res.statusCode} ${ms.toFixed(1)}ms`);
      });
    }
    try {
      setSecurityHeaders(req, res, config);
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
      else await serveStatic(req, res, url.pathname);
    } catch (err) {
      if (err instanceof HttpError) {
        if (err.status === 413) res.setHeader('Connection', 'close');
        sendJson(res, err.status, { error: { code: err.code, message: err.message, details: err.details } });
      } else if (err instanceof TypeError && String(err.code) === 'ERR_INVALID_URL') {
        sendJson(res, 400, { error: { code: 'BAD_REQUEST', message: 'Некорректный URL' } });
      } else {
        console.error('[http] необработанная ошибка:', err);
        if (!res.headersSent) sendJson(res, 500, { error: { code: 'INTERNAL', message: 'Внутренняя ошибка сервера' } });
      }
    }
  });
  hub.attach(server);

  return {
    server,
    db,
    repos,
    hub,
    bus,
    authService,
    listen: (port = config.port, host = config.host) =>
      new Promise((resolve) => server.listen(port, host, () => resolve(server.address()))),
    close: () =>
      new Promise((resolve) => {
        hub.close();
        server.closeAllConnections?.();
        server.close(() => {
          db.close();
          resolve();
        });
      }),
  };
}
