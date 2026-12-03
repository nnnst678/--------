import { created, noContent, ok } from '../http/router.js';
import { requireObject } from '../lib/validate.js';

export function registerAuthRoutes(router, { authService }) {
  router.add('POST', '/api/auth/register', 'optional', async (ctx) =>
    created(await authService.register(requireObject(ctx.body), ctx.ip)),
  );
  router.add('POST', '/api/auth/login', 'optional', async (ctx) =>
    ok(await authService.login(requireObject(ctx.body), ctx.ip)),
  );
  router.add('GET', '/api/auth/me', 'user', (ctx) => ok({ user: ctx.user }));
  router.add('POST', '/api/auth/password', 'user', async (ctx) => {
    await authService.changePassword(ctx.user, requireObject(ctx.body));
    return noContent();
  });
}
