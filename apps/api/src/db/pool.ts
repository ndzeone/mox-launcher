import { Pool, type QueryResult, type QueryResultRow } from 'pg';

export interface DbClient {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[]
  ): Promise<QueryResult<T>>;
  close(): Promise<void>;
}

export function createPgClient(databaseUrl: string): DbClient {
  const pool = new Pool({ connectionString: databaseUrl });
  return {
    query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[]
    ) {
      return pool.query<T>(text, params);
    },
    async close() {
      await pool.end();
    },
  };
}
