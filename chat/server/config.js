import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_SECRET = 'dev-secret-do-not-use-in-production';

const bool = (v, d = false) => (v === undefined ? d : ['1', 'true', 'yes'].includes(String(v).toLowerCase()));

export function loadConfig(overrides = {}, env = process.env) {
  const config = {
    root: ROOT,
    clientDir: path.join(ROOT, 'client'),
    migrationsDir: path.join(ROOT, 'migrations'),
    env: env.NODE_ENV ?? 'development',
    port: Number(env.PORT ?? 3000),
    host: env.HOST ?? '0.0.0.0',
    dbPath: env.DB_PATH ?? path.join(ROOT, 'data', 'chat.db'),
    jwtSecret: env.JWT_SECRET ?? DEFAULT_SECRET,
    jwtTtlSeconds: Number(env.JWT_TTL_SECONDS ?? 12 * 60 * 60),
    trustProxy: bool(env.TRUST_PROXY),
    hsts: bool(env.HSTS),
    allowedOrigins: (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    maxBodyBytes: 16 * 1024,
    maxWsPayload: 16 * 1024,
    logRequests: bool(env.LOG_REQUESTS, true),

    limits: {
      login: { windowMs: 15 * 60 * 1000, max: 10 },
      register: { windowMs: 60 * 60 * 1000, max: 20 },
      message: { windowMs: 10 * 1000, max: 10 },
    },
    ...overrides,
  };

  if (config.env === 'production' && (config.jwtSecret === DEFAULT_SECRET || config.jwtSecret.length < 32)) {
    throw new Error('В production необходимо задать JWT_SECRET длиной не менее 32 символов');
  }
  return config;
}
