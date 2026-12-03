import { ok } from '../http/router.js';

export function registerSystemRoutes(router, { hub }) {
  router.add('GET', '/api/health', 'optional', () => ok({ status: 'ok', uptime: Math.round(process.uptime()) }));
  router.add('GET', '/api/online', 'user', () => ok({ online: hub.onlineUsers() }));
}
