import { forbidden, tooMany, unauthorized, badRequest } from '../lib/errors.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { signJwt, verifyJwt } from '../lib/jwt.js';
import { validatePassword, validateUsername } from '../lib/validate.js';

export function createAuthService({ repos, config, limiters }) {
  let dummyHash;

  const getDummy = async () => (dummyHash ??= await hashPassword('dummy-password-1'));

  const issue = (user) => ({
    token: signJwt({ sub: user.id }, config.jwtSecret, config.jwtTtlSeconds),
    user,
  });

  return {
    async register({ username, password }, ip) {
      if (!limiters.register.take(ip)) throw tooMany();
      validateUsername(username);
      validatePassword(password);
      const user = repos.users.create({ username, passwordHash: await hashPassword(password) });
      return issue(user);
    },

    async login({ username, password }, ip) {
      if (typeof username !== 'string' || typeof password !== 'string') {
        throw badRequest('Укажите имя пользователя и пароль');
      }
      const key = `${ip}|${username.toLowerCase()}`;
      if (!limiters.login.take(key)) throw tooMany('Слишком много попыток входа, попробуйте через 15 минут');
      const row = repos.users.findAuthByUsername(username);
      const ok = await verifyPassword(password, row?.password_hash ?? (await getDummy()));
      if (!row || !ok) throw unauthorized('Неверное имя пользователя или пароль');
      if (row.is_banned) throw forbidden('Учётная запись заблокирована');
      limiters.login.reset(key);
      repos.users.touchLogin(row.id);
      return issue(repos.users.findById(row.id));
    },

    async changePassword(user, { oldPassword, newPassword }) {
      validatePassword(newPassword);
      const row = repos.users.findAuthById(user.id);
      if (typeof oldPassword !== 'string' || !(await verifyPassword(oldPassword, row.password_hash))) {
        throw unauthorized('Текущий пароль указан неверно');
      }
      repos.users.setPassword(user.id, await hashPassword(newPassword));
    },

    authenticate(token) {
      const payload = verifyJwt(token, config.jwtSecret);
      if (!payload) return null;
      const user = repos.users.findById(payload.sub);
      return user && !user.isBanned ? user : null;
    },
  };
}
