import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import type { QueryResult, QueryResultRow } from 'pg';
import { buildApp } from '../src/app.js';
import type { AppConfig } from '../src/config.js';
import { runMigrations } from '../src/db/migrate.js';
import type { DbClient } from '../src/db/pool.js';

export async function createTestContext() {
  const pg = new PGlite();
  const db: DbClient = {
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[]
    ): Promise<QueryResult<T>> {
      const res = await pg.query<T>(text, params);
      return {
        rows: res.rows,
        rowCount: res.affectedRows ?? res.rows.length,
        command: '',
        oid: 0,
        fields: [],
      };
    },
    async close() {
      await pg.close();
    },
  };

  const applied = await runMigrations(db);
  const avatarDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mokh-avatars-'));

  const config: AppConfig = {
    port: 0,
    host: '127.0.0.1',
    databaseUrl: 'pglite://memory',
    jwtAccessSecret: 'test-access-secret-1234567890-abcdef',
    jwtRefreshSecret: 'test-refresh-secret-1234567890-abcdef',
    accessTokenTtlSeconds: 900,
    refreshTokenTtlDays: 30,
    corsOrigin: '*',
    avatarStorageDir: avatarDir,
    publicApiBaseUrl: 'http://localhost:4000',
  };

  const app = await buildApp(db, config);

  return {
    app,
    db,
    config,
    appliedMigrations: applied,
    async cleanup() {
      await app.close();
      await db.close();
      await fs.rm(avatarDir, { recursive: true, force: true });
    },
  };
}

/** Minimal valid 32x32 PNG binary with IHDR chunk for avatar upload tests. */
export function makeValidPngBuffer(width = 32, height = 32): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrLen = Buffer.alloc(4);
  ihdrLen.writeUInt32BE(13, 0);
  const ihdrType = Buffer.from('IHDR', 'ascii');
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 6; // RGBA
  const ihdrCrc = Buffer.alloc(4);
  const iend = Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
  return Buffer.concat([sig, ihdrLen, ihdrType, ihdrData, ihdrCrc, iend]);
}
