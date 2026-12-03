import { created, noContent, ok } from '../http/router.js';
import { parseId, parseIntInRange, parseSearch, requireObject } from '../lib/validate.js';
import { paginate, pageResult } from './helpers.js';

export function registerRoomRoutes(router, { chat, repos }) {
  router.add('GET', '/api/rooms', 'optional', (ctx) => {
    const p = paginate(ctx.query);
    return ok(pageResult(repos.rooms.list({ search: parseSearch(ctx.query.q), ...p }), p));
  });

  router.add('POST', '/api/rooms', 'user', (ctx) => created(chat.createRoom(ctx.user, requireObject(ctx.body))));

  router.add('GET', '/api/rooms/:id', 'optional', (ctx) => ok(chat.getRoom(parseId(ctx.params.id))));

  router.add('PATCH', '/api/rooms/:id', 'user', (ctx) =>
    ok(chat.updateRoom(ctx.user, parseId(ctx.params.id), requireObject(ctx.body))),
  );

  router.add('DELETE', '/api/rooms/:id', 'user', (ctx) => {
    chat.deleteRoom(ctx.user, parseId(ctx.params.id));
    return noContent();
  });

  router.add('GET', '/api/rooms/:id/messages', 'optional', (ctx) => {
    const roomId = parseId(ctx.params.id);
    chat.getRoom(roomId);
    const before = ctx.query.before === undefined ? undefined : parseId(ctx.query.before, 'before');
    const limit = parseIntInRange(ctx.query.limit, { min: 1, max: 100, def: 50, field: 'limit' });
    return ok(repos.messages.history({ roomId, before, limit, search: parseSearch(ctx.query.q) }));
  });

  router.add('POST', '/api/rooms/:id/messages', 'user', (ctx) =>
    created(chat.postMessage(ctx.user, parseId(ctx.params.id), requireObject(ctx.body).body)),
  );
}
