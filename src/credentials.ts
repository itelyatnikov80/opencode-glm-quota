/**
 * The API keys of the Z.ai and Zhipu providers, wherever OpenCode keeps them.
 *
 * Every distinct key is listed once, in this order:
 *   1. OpenCode v2 credential store (SQLite `opencode.db`, read-only through
 *      the `bun:sqlite` module of OpenCode's runtime, or the `sqlite3` CLI
 *      elsewhere). The key OpenCode is using now comes first.
 *   2. OpenCode v1 `auth.json`.
 *   3. Environment variables (development and tests).
 */
import { execFile } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { PLATFORM_BY_PROVIDER } from './api.js'
import type { Platform } from './api.js'
import { isRecord } from './values.js'

export interface Credentials {
  token: string
  platform: Platform
  source: 'opencode.db' | 'auth.json' | 'environment'
  /** Name of the key in the report: the label stored in OpenCode, else its provider id or variable */
  label: string
  /** Whether OpenCode is using the key now; only the v2 store tracks it */
  active?: boolean
}

type CredentialRow = Record<string, unknown>
type Sqlite = Pick<typeof import('bun:sqlite'), 'Database'>

const loadBunSqlite = (): Promise<Sqlite> => import('bun:sqlite')

/** The OpenCode data directory: `$XDG_DATA_HOME`, else `~/.local/share`. */
const dataDir = (): string => process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share')

/**
 * Where OpenCode v1 keeps auth.json: the XDG path, and on Windows the legacy
 * `%LOCALAPPDATA%` copy after it, so a stale copy can never shadow the current one.
 */
export function authJsonPaths(): string[] {
  const xdg = path.join(dataDir(), 'opencode', 'auth.json')
  if (process.platform !== 'win32') return [xdg]
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
  return [xdg, path.join(localAppData, 'opencode', 'auth.json')]
}

function parseJson(text: unknown): unknown {
  if (typeof text !== 'string') return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** The key of a stored entry: the entry itself when it is a string, else its first key-like field. */
function keyOf(entry: unknown): string | undefined {
  if (typeof entry === 'string') return entry || undefined
  if (!isRecord(entry)) return undefined
  for (const field of ['apiKey', 'api_key', 'token', 'key', 'accessToken', 'auth_token']) {
    const value = entry[field]
    if (typeof value === 'string' && value) return value
  }
  return undefined
}

/**
 * Runs a read-only query on a SQLite database.
 *
 * Inside OpenCode (a Bun runtime) the query goes through `bun:sqlite`, so no
 * `sqlite3` CLI has to be installed. Everywhere else, or when that fails, the
 * CLI answers.
 * @param load - Loads `bun:sqlite`; injectable for tests
 * @returns The rows, or [] when neither way can read the database
 */
export async function queryCredentialRows(dbPath: string, sql: string, load: () => Promise<Sqlite> = loadBunSqlite): Promise<CredentialRow[]> {
  try {
    const { Database } = await load()
    const db = new Database(dbPath, { readonly: true })
    try {
      return db.query(sql).all().filter(isRecord)
    } finally {
      db.close()
    }
  } catch {
    return new Promise((resolve) => {
      execFile('sqlite3', ['-readonly', '-json', dbPath, sql], { timeout: 5000 }, (error, stdout) => {
        const rows: unknown = error ? undefined : parseJson(stdout)
        resolve(Array.isArray(rows) ? rows.filter(isRecord) : [])
      })
    })
  }
}

/** Every Z.ai and Zhipu key of the OpenCode v2 credential store, the key in use first. */
async function readStore(): Promise<Credentials[]> {
  const dbPath = path.join(dataDir(), 'opencode', 'opencode.db')
  if (!fs.existsSync(dbPath)) return []

  const ids = Object.keys(PLATFORM_BY_PROVIDER)
    .map((id) => `'${id}'`)
    .join(', ')
  const rows = await queryCredentialRows(
    dbPath,
    `SELECT integration_id, label, value, active FROM credential WHERE integration_id IN (${ids}) ORDER BY active DESC, time_updated DESC`
  )

  const credentials: Credentials[] = []
  for (const row of rows) {
    const platform = PLATFORM_BY_PROVIDER[String(row.integration_id)]
    const token = keyOf(parseJson(row.value))
    if (!platform || !token) continue
    credentials.push({
      token,
      platform,
      source: 'opencode.db',
      label: String(row.label || row.integration_id),
      active: row.active === 1 || row.active === true
    })
  }
  return credentials
}

function readAuthJson(): Credentials[] {
  const credentials: Credentials[] = []
  for (const file of authJsonPaths()) {
    const auth: unknown = fs.existsSync(file) ? parseJson(fs.readFileSync(file, 'utf-8')) : undefined
    if (!isRecord(auth)) continue
    for (const [provider, platform] of Object.entries(PLATFORM_BY_PROVIDER)) {
      const token = keyOf(auth[provider])
      if (token) credentials.push({ token, platform, source: 'auth.json', label: provider })
    }
  }
  return credentials
}

const KEY_VARIABLES: [name: string, platform: Platform][] = [
  ['ZAI_API_KEY', 'ZAI'],
  ['ZHIPU_API_KEY', 'ZHIPU'],
  ['ZHIPUAI_API_KEY', 'ZHIPU']
]

function readEnvironment(): Credentials[] {
  const credentials: Credentials[] = []
  for (const [name, platform] of KEY_VARIABLES) {
    const token = process.env[name]
    if (token) credentials.push({ token, platform, source: 'environment', label: `env:${name}` })
  }
  return credentials
}

/** Every distinct stored key; the first one is the key OpenCode is using. */
export async function listCredentials(): Promise<Credentials[]> {
  const candidates = [...(await readStore()), ...readAuthJson(), ...readEnvironment()]
  const seen = new Set<string>()
  return candidates.filter((credential) => {
    if (seen.has(credential.token)) return false
    seen.add(credential.token)
    return true
  })
}
