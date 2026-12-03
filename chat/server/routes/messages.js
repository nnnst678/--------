import { noContent, ok } from '../http/router.js';
import { parseId, requireObject } from '../lib/validate.js';

export function registerMessageRoutes(router, { chat }) {
  router.add('PATCH', '/api/messages/:id', 'user', (ctx) =>
    ok(chat.editMessage(ctx.user, parseId(ctx.params.id), requireObject(ctx.body).body)),
  );
  router.add('DELETE', '/api/messages/:id', 'user', (ctx) => {
    chat.deleteMessage(ctx.user, parseId(ctx.params.id));
    return noContent();
  });
}
