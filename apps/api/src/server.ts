import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { runMigrations } from './db/migrate.js';
import { createPgClient } from './db/pool.js';

async function main() {
  const config = loadConfig();
  const db = createPgClient(config.databaseUrl);

  await runMigrations(db);
  const app = await buildApp(db, config);

  const shutdown = async () => {
    await app.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: config.port, host: config.host });
}

main().catch((err) => {
  console.error('Failed to start NDZE ID API:', err);
  process.exit(1);
});
