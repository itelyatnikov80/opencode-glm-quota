/**
 * Credential discovery module
 * Finds the Z.ai / Zhipu API keys for the GLM Coding Plan.
 *
 * Priority order (first match wins):
 *   1. OpenCode v2 credential store (SQLite `opencode.db`, read-only through
 *      the `bun:sqlite` module of OpenCode's runtime, or the `sqlite3` CLI
 *      elsewhere — no native dependencies).
 *   2. OpenCode v1 `auth.json` (XDG path; legacy LOCALAPPDATA on Windows).
 *   3. Environment variables (development/testing).
 *
 * listCredentials() returns every distinct stored key in that order;
 * getCredentials() returns the first one — the key OpenCode is using now.
 */

import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Platform } from '../api/platforms.js';
import { detectPlatform } from '../api/platforms.js';
import { getAuthFilePathCandidates } from './auth-path.js';

/** Provider ids accepted as ZAI/ZHIPU credential owners. */
export const CANDIDATE_PROVIDER_IDS = [
  'zai-coding-plan',
  'zai',
  'z-ai',
  'z.ai',
  'zhipu',
  'zhipuai'
] as const;

/** Resolved credentials plus where they came from (shown in report header). */
export interface Credentials {
  token: string;
  platform: Platform;
  source: 'opencode.db' | 'auth.json' | 'environment';
  label: string;
  /** Only the OpenCode v2 store tracks this; absent means "not tracked". */
  active?: boolean;
}

/** Timeout for the sqlite3 CLI probe. */
const SQLITE_TIMEOUT_MS = 5000;

/**
 * Extract API key from an auth entry (string or object).
 * @param entry - Auth entry value
 * @returns API key or null
 */
export function extractKeyFromEntry(entry: unknown): string | null {
  if (typeof entry === 'string') return entry;
  if (typeof entry === 'object' && entry !== null) {
    const obj = entry as Record<string, unknown>;
    for (const keyName of ['apiKey', 'api_key', 'token', 'key', 'accessToken', 'auth_token']) {
      if (typeof obj[keyName] === 'string') return obj[keyName] as string;
    }
  }
  return null;
}

interface CredentialRow {
  integration_id?: unknown;
  label?: unknown;
  value?: unknown;
  active?: unknown;
}

/**
 * Resolve the OpenCode v2 data directory (XDG-compatible).
 */
function opencodeDataDir(): string {
  return process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
}

/** The part of a `bun:sqlite` database handle the reader uses. */
export interface BunSqliteDatabase {
  query(sql: string): { all(...params: unknown[]): unknown[] };
  close(): void;
}

/** The part of the `bun:sqlite` module the reader uses. */
export interface BunSqliteModule {
  Database: new (path: string, options: { readonly: boolean }) => BunSqliteDatabase;
}

/** Loads `bun:sqlite`; rejects where the module does not exist (Node.js). */
export type BunSqliteLoader = () => Promise<BunSqliteModule>;

const loadBunSqlite: BunSqliteLoader = async () => import('bun:sqlite');

function objectRows(rows: unknown): CredentialRow[] {
  return Array.isArray(rows)
    ? rows.filter((row): row is CredentialRow => typeof row === 'object' && row !== null)
    : [];
}

/**
 * Run a read-only query with the `bun:sqlite` module of OpenCode's runtime.
 * No process is started and no `sqlite3` CLI is needed.
 * @returns The rows, or null when the module is unavailable or the query fails
 */
async function querySqliteJsonWithBun(
  dbPath: string,
  sql: string,
  load: BunSqliteLoader
): Promise<CredentialRow[] | null> {
  let db: BunSqliteDatabase | undefined;
  try {
    const mod = await load();
    db = new mod.Database(dbPath, { readonly: true });
    return objectRows(db.query(sql).all());
  } catch {
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      // Already closed by the failed query
    }
  }
}

/**
 * Run a read-only query against a SQLite database via the sqlite3 CLI and
 * parse its `-json` output. Resolves [] on any failure (CLI missing, db
 * locked/missing, invalid JSON). No native dependencies required.
 */
function querySqliteJsonWithCli(dbPath: string, sql: string): Promise<CredentialRow[]> {
  return new Promise((resolve) => {
    try {
      execFile(
        'sqlite3',
        ['-readonly', '-json', dbPath, sql],
        { timeout: SQLITE_TIMEOUT_MS },
        (error: Error | null, stdout: string) => {
          if (error || !stdout) {
            resolve([]);
            return;
          }
          try {
            const parsed = JSON.parse(stdout) as unknown;
            resolve(Array.isArray(parsed) ? (parsed as CredentialRow[]) : []);
          } catch {
            resolve([]);
          }
        }
      );
    } catch {
      resolve([]);
    }
  });
}

/**
 * Run a read-only query against the OpenCode v2 credential store.
 *
 * Inside OpenCode (a Bun runtime) the query goes through `bun:sqlite`, so no
 * `sqlite3` CLI has to be installed. Everywhere else, or when that fails, the
 * `sqlite3` CLI answers. Both read the database in read-only mode.
 * @param dbPath - Path of the SQLite database
 * @param sql - The SELECT to run
 * @param load - Loads `bun:sqlite`; injectable for tests
 * @returns The rows, or [] when neither way works
 */
export async function queryCredentialRows(
  dbPath: string,
  sql: string,
  load: BunSqliteLoader = loadBunSqlite
): Promise<CredentialRow[]> {
  return (await querySqliteJsonWithBun(dbPath, sql, load)) ?? querySqliteJsonWithCli(dbPath, sql);
}

/**
 * Build credentials for a provider id, or null when the provider is not ours.
 */
function toCredential(
  providerId: string,
  token: string,
  source: Credentials['source'],
  label: string,
  active?: boolean
): Credentials | null {
  const platform = detectPlatform(providerId);
  if (!platform) {
    return null;
  }
  // Do not add an `active` key when it is unknown: it would print as "undefined".
  return active === undefined
    ? { token, platform, source, label }
    : { token, platform, source, label, active };
}

/**
 * Read every key from the OpenCode v2 credential store (SQLite).
 *
 * OpenCode v2 replaced auth.json with `<data>/opencode/opencode.db`; keys
 * live in the `credential` table where `value` is JSON (for example
 * {"type":"key","key":"…"}) and `integration_id` is the provider id.
 * Rows are ordered active-first, then most recently updated, so the current
 * key comes first and stale or inactive copies follow it.
 * @returns All stored credentials, may be empty (sqlite3 or db unavailable)
 */
export async function listCredentialsFromOpenCodeDb(): Promise<Credentials[]> {
  const dbPath = path.join(opencodeDataDir(), 'opencode', 'opencode.db');
  if (!fs.existsSync(dbPath)) {
    return [];
  }

  const idList = CANDIDATE_PROVIDER_IDS.map((id) => `'${id.replace(/'/g, "''")}'`).join(',');
  const sql = `SELECT integration_id, label, value, active FROM credential WHERE integration_id IN (${idList}) ORDER BY active DESC, time_updated DESC`;
  const rows = await queryCredentialRows(dbPath, sql);

  const credentials: Credentials[] = [];
  for (const row of rows) {
    try {
      if (typeof row.value !== 'string') continue;
      const token = extractKeyFromEntry(JSON.parse(row.value));
      const providerId = typeof row.integration_id === 'string' ? row.integration_id : '';
      if (!token) continue;
      const label = typeof row.label === 'string' && row.label ? row.label : providerId;
      const credential = toCredential(providerId, token, 'opencode.db', label, row.active === 1 || row.active === true);
      if (credential) {
        credentials.push(credential);
      }
    } catch {
      // Skip malformed rows and keep probing
    }
  }
  return credentials;
}

/**
 * Read the current credentials from the OpenCode v2 credential store (SQLite).
 * @returns The first stored credentials or null if not found / sqlite3 or db unavailable
 */
export async function getCredentialsFromOpenCodeDb(): Promise<Credentials | null> {
  return (await listCredentialsFromOpenCodeDb())[0] ?? null;
}

/**
 * Read every key from the OpenCode v1 auth.json.
 * Probes EVERY candidate path so a stale or partial file at one location
 * does not mask valid credentials at another.
 * @returns All stored credentials, may be empty
 */
export function listCredentialsFromAuthJson(): Credentials[] {
  const credentials: Credentials[] = [];
  for (const authPath of getAuthFilePathCandidates()) {
    if (!fs.existsSync(authPath)) continue;
    try {
      const content = fs.readFileSync(authPath, 'utf-8');
      const authData = JSON.parse(content) as Record<string, unknown>;

      for (const providerId of CANDIDATE_PROVIDER_IDS) {
        const entry = authData[providerId];
        const token = entry ? extractKeyFromEntry(entry) : null;
        const credential = token ? toCredential(providerId, token, 'auth.json', providerId) : null;
        if (credential) {
          credentials.push(credential);
        }
      }
    } catch {
      // Silent fail, try next candidate / fallback method
    }
  }
  return credentials;
}

/**
 * Read the current credentials from the OpenCode v1 auth.json.
 * @returns The first stored credentials or null if not found
 */
export function getCredentialsFromAuthJson(): Credentials | null {
  return listCredentialsFromAuthJson()[0] ?? null;
}

/**
 * Read every key from environment variables (development/testing).
 * @returns All credentials found in the environment, may be empty
 */
export function listCredentialsFromEnv(): Credentials[] {
  const credentials: Credentials[] = [];
  const zai = process.env.ZAI_API_KEY;
  if (zai) {
    credentials.push({ token: zai, platform: 'ZAI', source: 'environment', label: 'env:ZAI_API_KEY' });
  }
  const zhipu = process.env.ZHIPU_API_KEY || process.env.ZHIPUAI_API_KEY;
  if (zhipu) {
    credentials.push({ token: zhipu, platform: 'ZHIPU', source: 'environment', label: 'env:ZHIPU_API_KEY' });
  }
  return credentials;
}

/**
 * Read the current credentials from environment variables (development/testing).
 * @returns The first credentials found in the environment or null
 */
export function getCredentialsFromEnv(): Credentials | null {
  return listCredentialsFromEnv()[0] ?? null;
}

/**
 * List every distinct stored key: opencode.db → auth.json → environment.
 * A key stored in several places is listed once, from the first source.
 * @returns Distinct credentials, may be empty
 */
export async function listCredentials(): Promise<Credentials[]> {
  const seen = new Set<string>();
  const candidates = [
    ...(await listCredentialsFromOpenCodeDb()),
    ...listCredentialsFromAuthJson(),
    ...listCredentialsFromEnv()
  ];
  return candidates.filter((credential) => {
    if (seen.has(credential.token)) {
      return false;
    }
    seen.add(credential.token);
    return true;
  });
}

/**
 * Get the current credentials: first of opencode.db → auth.json → environment.
 * @returns Credentials or null if not found anywhere
 */
export async function getCredentials(): Promise<Credentials | null> {
  return (await listCredentials())[0] ?? null;
}
