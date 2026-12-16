/** Применить миграции базы данных: npm run db:migrate */
import '../env';
import { loadConfig } from '../config';
import { migrate } from '../db/migrate';
import { createPool } from '../db/pool';

const config = loadConfig();
if (!config.databaseUrl) {
  console.error('Укажите DATABASE_URL в .env (см. .env.example)');
  process.exit(1);
}
const db = createPool(config.databaseUrl, 1);
try {
  const applied = await migrate(db, config.paths.migrations, console.log);
  console.log(applied.length ? `Готово: применено ${applied.length}` : 'База уже в актуальном состоянии');
} finally {
  await db.end();
}
