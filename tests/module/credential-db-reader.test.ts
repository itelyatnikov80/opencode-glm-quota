import { execFileSync } from 'node:child_process'
import { afterEach, beforeEach, describe, it } from 'node:test'
import * as assert from 'node:assert'
import { queryCredentialRows, listCredentialsFromOpenCodeDb } from '../../src/utils/credentials.js'
import type { BunSqliteModule } from '../../src/utils/credentials.js'
import { isolateCredentialStore, restoreCredentialStore } from '../helpers/credential-env.js'
import { hasSqlite3, keyValue, seedCredentialDb } from '../helpers/credential-db-fixture.js'

const hasSqlite3Cli = hasSqlite3

/** A stand-in for `bun:sqlite` that records how the reader uses it. */
function fakeBunSqlite(rows: unknown[], log: string[], failQuery = false): BunSqliteModule {
  class Database {
    constructor(path: string, options: { readonly?: boolean }) {
      log.push(`open ${path} readonly=${options.readonly}`)
    }
    query(sql: string) {
      log.push(`query ${sql}`)
      if (failQuery) throw new Error('database is locked')
      return { all: () => rows, get: () => rows[0] ?? null }
    }
    close() {
      log.push('close')
    }
  }
  return { Database }
}

const unavailable = async (): Promise<BunSqliteModule> => {
  throw new Error("Unknown builtin module 'bun:sqlite'") // what Node answers
}

describe('queryCredentialRows', () => {
  const log: string[] = []
  const sql = 'SELECT integration_id, label, value, active FROM credential'

  beforeEach(() => {
    log.length = 0
  })

  it('reads the rows through bun:sqlite when it is available', async () => {
    const rows = [{ integration_id: 'zai-coding-plan', label: 'Plan A', value: keyValue('key-a'), active: 1 }]
    const bun = fakeBunSqlite(rows, log)

    const result = await queryCredentialRows('/no/such/file.db', sql, async () => bun)

    assert.deepStrictEqual(result, rows)
    assert.deepStrictEqual(log, ['open /no/such/file.db readonly=true', `query ${sql}`, 'close'])
  })

  it('closes the database and reports the failure when the query throws', async () => {
    const bun = fakeBunSqlite([], log, true)

    const result = await queryCredentialRows('/no/such/file.db', sql, async () => bun)

    assert.deepStrictEqual(result, [], 'A failing bun:sqlite query yields no rows')
    assert.strictEqual(log.at(-1), 'close')
  })

  it('drops anything that is not an object row', async () => {
    const bun = fakeBunSqlite([{ a: 1 }, null, 'x', undefined], log)

    assert.deepStrictEqual(await queryCredentialRows('/db', sql, async () => bun), [{ a: 1 }])
  })

  describe('when bun:sqlite is not available (Node.js)', { skip: !hasSqlite3Cli }, () => {
    beforeEach(() => isolateCredentialStore())
    afterEach(() => restoreCredentialStore())

    it('falls back to the sqlite3 CLI', async () => {
      seedCredentialDb([
        { integrationId: 'zai-coding-plan', label: 'Plan A', value: keyValue('key-a'), active: true, timeUpdated: 100 }
      ])
      const dbPath = `${process.env.XDG_DATA_HOME}/opencode/opencode.db`

      const result = await queryCredentialRows(dbPath, sql, unavailable)

      assert.strictEqual(result.length, 1)
      assert.strictEqual(result[0].label, 'Plan A')
    })

    it('lists the stored keys through the CLI fallback', async () => {
      seedCredentialDb([
        { integrationId: 'zai-coding-plan', label: 'Plan A', value: keyValue('key-a'), active: true, timeUpdated: 100 }
      ])

      const credentials = await listCredentialsFromOpenCodeDb()

      assert.deepStrictEqual(credentials, [
        { token: 'key-a', platform: 'ZAI', source: 'opencode.db', label: 'Plan A', active: true }
      ])
    })
  })
})
