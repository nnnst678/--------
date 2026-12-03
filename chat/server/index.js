import { createApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = createApp(config);
const addr = await app.listen();
console.log(`Чат запущен: http://localhost:${addr.port}  (режим: ${config.env})`);

const shutdown = async (signal) => {
  console.log(`\n${signal}: завершение работы...`);
  await app.close();
  process.exit(0);
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
