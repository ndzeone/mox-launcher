import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config.js';
import { createPgClient, type DbClient } from './pool.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function runMigrations(db: DbClient): Promise<string[]> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const migrationsDir = path.join(__dirname, 'migrations');
  const entries = (await fs.readdir(migrationsDir))
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const existingRes = await db.query<{ version: string }>(
    'SELECT version FROM schema_migrations'
  );
  const applied = new Set(existingRes.rows.map((r) => r.version));
  const newlyApplied: string[] = [];

  for (const file of entries) {
    if (applied.has(file)) continue;
    const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
    // Execute statements cleanly (compatible with both pg and pglite)
    const statements = sql
      .split(/;\s*(?:\r?\n|$)/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && !s.startsWith('--'));
    for (const stmt of statements) {
      await db.query(stmt);
    }
    await db.query(
      'INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING',
      [file]
    );
    newlyApplied.push(file);
  }

  return newlyApplied;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config = loadConfig();
  const db = createPgClient(config.databaseUrl);
  runMigrations(db)
    .then((applied) => {
      console.log(
        applied.length
          ? `Applied migrations: ${applied.join(', ')}`
          : 'Database schema is up to date.'
      );
      return db.close();
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
