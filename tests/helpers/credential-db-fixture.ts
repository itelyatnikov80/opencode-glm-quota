import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'

/** True when the `sqlite3` CLI the plugin probes the v2 store with is available. */
export const hasSqlite3 = (() => {
  try {
    execFileSync('sqlite3', ['-version'])
    return true
  } catch {
    return false
  }
})()

export type CredentialRow = {
  integrationId: string
  label: string
  /** Raw `value` column content (the plugin stores JSON like {"type":"key","key":"…"}). */
  value: string
  active: boolean
  timeUpdated: number
}

/** `value` column content for an API key entry. */
export function keyValue(key: string): string {
  return JSON.stringify({ type: 'key', key })
}

function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

/** Create `<XDG_DATA_HOME>/opencode/opencode.db` with the columns the plugin's probe reads. */
export function seedCredentialDb(rows: CredentialRow[]): void {
  const dir = path.join(process.env.XDG_DATA_HOME as string, 'opencode')
  fs.mkdirSync(dir, { recursive: true })
  const dbPath = path.join(dir, 'opencode.db')
  execFileSync('sqlite3', [dbPath, 'CREATE TABLE credential (integration_id TEXT, label TEXT, value TEXT, active INTEGER, time_updated INTEGER)'])
  for (const row of rows) {
    execFileSync('sqlite3', [
      dbPath,
      `INSERT INTO credential VALUES (${sqlString(row.integrationId)}, ${sqlString(row.label)}, ${sqlString(row.value)}, ${row.active ? 1 : 0}, ${row.timeUpdated})`
    ])
  }
}
