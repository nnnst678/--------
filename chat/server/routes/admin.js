import { ok } from '../http/router.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { parseId, parseSearch, requireObject } from '../lib/validate.js';
import { paginate, pageResult } from './helpers.js';

export function registerAdminRoutes(router, { repos, hub, bus }) {
  router.add('GET', '/api/admin/users', 'admin', (ctx) => {
    const p = paginate(ctx.query, { maxLimit: 100, defLimit: 20 });
    return ok(pageResult(repos.users.list({ search: parseSearch(ctx.query.q), ...p }), p));
  });

  router.add('PATCH', '/api/admin/users/:id', 'admin', (ctx) => {
    const id = parseId(ctx.params.id);
    const body = requireObject(ctx.body);
    if (!repos.users.findById(id)) throw notFound('Пользователь не найден');
    if (id === ctx.user.id) throw forbidden('Нельзя изменять собственную учётную запись');
    if (body.role === undefined && body.isBanned === undefined) throw badRequest('Передайте role и/или isBanned');
    let user;
    if (body.role !== undefined) {
      if (!['user', 'admin'].includes(body.role)) throw badRequest('role: user или admin', { field: 'role' });
      user = repos.users.setRole(id, body.role);
    }
    if (body.isBanned !== undefined) {
      if (typeof body.isBanned !== 'boolean') throw badRequest('isBanned: true или false', { field: 'isBanned' });
      user = repos.users.setBanned(id, body.isBanned);
      if (body.isBanned) bus.emit('user:banned', { id });
    }
    return ok(user);
  });

  router.add('GET', '/api/admin/stats', 'admin', () =>
    ok({
      users: repos.users.count(),
      rooms: repos.rooms.count(),
      messages: repos.messages.count(),
      online: hub.onlineUsers().length,
    }),
  );
}
