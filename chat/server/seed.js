import { openDb, transaction } from './db.js';
import { migrate } from './migrate.js';
import { loadConfig } from './config.js';
import { hashPassword } from './lib/password.js';
import { createUsersRepo } from './repositories/users.js';
import { createRoomsRepo } from './repositories/rooms.js';
import { createMessagesRepo } from './repositories/messages.js';

export async function seed(db) {
  const users = createUsersRepo(db);
  const rooms = createRoomsRepo(db);
  const messages = createMessagesRepo(db);
  if (users.count() > 0) return false;

  const accounts = [
    { username: 'admin', password: 'Admin12345', role: 'admin' },
    { username: 'alice', password: 'Alice12345', role: 'user' },
    { username: 'bob', password: 'Bob123456', role: 'user' },
  ];
  const hashes = await Promise.all(accounts.map((a) => hashPassword(a.password)));

  transaction(db, () => {
    const [admin, alice, bob] = accounts.map((a, i) =>
      users.create({ username: a.username, passwordHash: hashes[i], role: a.role }),
    );
    const general = rooms.create({ name: 'Общий', description: 'Общение на любые темы', ownerId: admin.id });
    const study = rooms.create({ name: 'Учёба', description: 'Вопросы по занятиям и курсовым', ownerId: alice.id });
    rooms.create({ name: 'Флуд', description: 'Мемы, музыка и всё остальное', ownerId: bob.id });
    const lines = [
      [general, admin, 'Добро пожаловать в чат! Правила: будьте вежливы.'],
      [general, alice, 'Привет всем! 👋'],
      [general, bob, 'Привет, Алиса! Как дела с курсовой?'],
      [general, alice, 'Почти готово, осталось тестирование.'],
      [study, alice, 'Кто уже сдал курсовую? Какой срок?'],
      [study, bob, 'Срок — 4 декабря, не забудьте приложить отчёт.'],
    ];
    for (const [room, user, body] of lines) messages.create({ roomId: room.id, userId: user.id, body });
  });
  return true;
}

if (process.argv[1] === new URL(import.meta.url).pathname || process.argv[1]?.endsWith('seed.js')) {
  const config = loadConfig();
  const db = openDb(config.dbPath);
  migrate(db, config.migrationsDir);
  console.log((await seed(db)) ? 'Тестовые данные добавлены (admin / Admin12345, alice / Alice12345, bob / Bob123456)' : 'В базе уже есть пользователи — seed пропущен');
  db.close();
}
