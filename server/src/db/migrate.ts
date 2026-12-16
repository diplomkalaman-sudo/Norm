/**
 * Простой раннер миграций: применяет по порядку файлы migrations/NNN_*.sql,
 * которых ещё нет в таблице schema_migrations. Каждый файл — в своей транзакции.
 * Advisory lock не даёт двум экземплярам сервера мигрировать одновременно.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Db } from './pool';

const LOCK_ID = 7_030_008; // произвольная константа для pg_advisory_lock

export async function migrate(db: Db, dir: string, log: (message: string) => void = () => undefined): Promise<string[]> {
  const client = await db.connect();
  const applied: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`);
    const done = new Set((await client.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((row) => row.name));
    const files = (await readdir(dir)).filter((file) => /^\d+_.+\.sql$/.test(file)).sort();
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = await readFile(path.join(dir, file), 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Миграция ${file} не применилась: ${(error as Error).message}`);
      }
      applied.push(file);
      log(`Применена миграция ${file}`);
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => undefined);
    client.release();
  }
  return applied;
}
