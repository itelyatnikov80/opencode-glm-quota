import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import * as os from 'node:os'
import * as path from 'node:path'

const require = createRequire(import.meta.url)
const osModule = require('node:os') as typeof import('node:os')

/** True when the `sqlite3` CLI, the fallback reader of the v2 store, is available. */
export const hasSqlite3 = (() => {
  try {
    execFileSync('sqlite3', ['-version'])
    return true
  } catch {
    return false
  }
})()

const KEY_VARIABLES = ['ZAI_API_KEY', 'ZHIPU_API_KEY', 'ZHIPUAI_API_KEY'] as const

/**
 * Points the plugin at fresh temporary stores: `XDG_DATA_HOME` (the OpenCode
 * v2 database and the v1 auth.json live below it), the home directory and an
 * environment without key variables. A test never reads the developer's keys.
 * @returns Restores everything and removes the temporary directories
 */
export function useIsolatedStores(): () => void {
  const data = mkdtempSync(path.join(os.tmpdir(), 'glm-quota-data-'))
  const home = mkdtempSync(path.join(os.tmpdir(), 'glm-quota-home-'))
  const saved = { data: process.env.XDG_DATA_HOME, home: osModule.homedir, keys: new Map<string, string | undefined>() }
  process.env.XDG_DATA_HOME = data
  osModule.homedir = () => home
  syncBuiltinESMExports()
  for (const name of KEY_VARIABLES) {
    saved.keys.set(name, process.env[name])
    delete process.env[name]
  }
  return () => {
    process.env.XDG_DATA_HOME = saved.data
    if (saved.data === undefined) delete process.env.XDG_DATA_HOME
    for (const [name, value] of saved.keys) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
    osModule.homedir = saved.home
    syncBuiltinESMExports()
    rmSync(data, { recursive: true, force: true })
    rmSync(home, { recursive: true, force: true })
  }
}

/** The isolated home directory of the running test. */
export const fakeHome = (): string => os.homedir()

/** The isolated data directory of the running test. */
export const fakeData = (): string => process.env.XDG_DATA_HOME as string

/**
 * Writes an OpenCode v1 auth.json (provider id -> key entry) where OpenCode
 * keeps it: `$XDG_DATA_HOME/opencode/auth.json`, else `~/.local/share/opencode/auth.json`.
 * @param entries - What auth.json will hold
 */
export function writeAuthJson(entries: Record<string, unknown>): void {
  const dir = path.join(process.env.XDG_DATA_HOME || path.join(fakeHome(), '.local', 'share'), 'opencode')
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'auth.json'), JSON.stringify(entries))
}

export type CredentialRow = {
  integrationId: string
  label: string
  /** Raw `value` column content (the plugin stores JSON like {"type":"key","key":"…"}). */
  value: string
  active: boolean
  timeUpdated: number
}

/** `value` column content for an API key entry. */
export const keyValue = (key: string): string => JSON.stringify({ type: 'key', key })

/**
 * Creates `<XDG_DATA_HOME>/opencode/opencode.db` with the columns the plugin reads.
 * @param rows - Rows of the `credential` table
 */
export function seedCredentialDb(rows: CredentialRow[]): void {
  const dir = path.join(fakeData(), 'opencode')
  mkdirSync(dir, { recursive: true })
  const db = path.join(dir, 'opencode.db')
  const sqlString = (value: string) => `'${value.replace(/'/g, "''")}'`
  execFileSync('sqlite3', [db, 'CREATE TABLE credential (integration_id TEXT, label TEXT, value TEXT, active INTEGER, time_updated INTEGER)'])
  for (const row of rows) {
    execFileSync('sqlite3', [
      db,
      `INSERT INTO credential VALUES (${sqlString(row.integrationId)}, ${sqlString(row.label)}, ${sqlString(row.value)}, ${row.active ? 1 : 0}, ${row.timeUpdated})`
    ])
  }
}

/**
 * Runs `run` as if the operating system were `platform` (auth.json has a
 * second, legacy location on Windows).
 */
export function onPlatform<T>(platform: NodeJS.Platform, run: () => T): T {
  const descriptor = Object.getOwnPropertyDescriptor(process, 'platform') as PropertyDescriptor
  Object.defineProperty(process, 'platform', { ...descriptor, value: platform })
  try {
    return run()
  } finally {
    Object.defineProperty(process, 'platform', descriptor)
  }
}
