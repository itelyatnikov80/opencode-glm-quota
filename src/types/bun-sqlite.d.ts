/**
 * Minimal declaration of the built-in `bun:sqlite` module: only what the
 * credential reader uses. The module exists inside OpenCode's Bun runtime;
 * under Node.js the import fails and the reader falls back to the sqlite3 CLI.
 */
declare module 'bun:sqlite' {
  export class Database {
    constructor(path: string, options?: { readonly?: boolean; create?: boolean; readwrite?: boolean });
    query<Row = Record<string, unknown>>(sql: string): {
      all(...params: unknown[]): Row[];
      get(...params: unknown[]): Row | null;
    };
    close(): void;
  }
  export class SQLiteError extends Error {}
}
