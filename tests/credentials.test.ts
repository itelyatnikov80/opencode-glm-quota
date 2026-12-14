import { afterEach, beforeEach, describe, it } from 'node:test'
import * as assert from 'node:assert'
import * as path from 'node:path'
import { authJsonPaths, listCredentials, queryCredentialRows } from '../src/credentials.js'
import { fakeData, fakeHome, hasSqlite3, keyValue, onPlatform, seedCredentialDb, useIsolatedStores, writeAuthJson } from './helpers/stores.js'

describe('listCredentials', () => {
  let restore: () => void

  beforeEach(() => {
    restore = useIsolatedStores()
  })
  afterEach(() => restore())

  it('returns an empty list when no store has a key', async () => {
    assert.deepStrictEqual(await listCredentials(), [])
  })

  it('lists every provider entry from auth.json', async () => {
    writeAuthJson({
      'zai-coding-plan': { type: 'key', key: 'key-a' },
      zai: 'key-b',
      zhipu: { key: 'key-c' }
    })

    assert.deepStrictEqual(await listCredentials(), [
      { token: 'key-a', platform: 'ZAI', source: 'auth.json', label: 'zai-coding-plan' },
      { token: 'key-b', platform: 'ZAI', source: 'auth.json', label: 'zai' },
      { token: 'key-c', platform: 'ZHIPU', source: 'auth.json', label: 'zhipu' }
    ])
  })

  it('reads auth.json from ~/.local/share when XDG_DATA_HOME is not set', async () => {
    delete process.env.XDG_DATA_HOME
    writeAuthJson({ zai: 'key-b' })

    assert.deepStrictEqual(await listCredentials(), [{ token: 'key-b', platform: 'ZAI', source: 'auth.json', label: 'zai' }])
  })

  it('lists environment keys and a key stored twice only once', async () => {
    writeAuthJson({ 'zai-coding-plan': 'key-a' })
    process.env.ZAI_API_KEY = 'key-a'
    process.env.ZHIPUAI_API_KEY = 'key-c'

    assert.deepStrictEqual(await listCredentials(), [
      { token: 'key-a', platform: 'ZAI', source: 'auth.json', label: 'zai-coding-plan' },
      { token: 'key-c', platform: 'ZHIPU', source: 'environment', label: 'env:ZHIPUAI_API_KEY' }
    ])
  })

  describe('with an OpenCode v2 credential store', { skip: !hasSqlite3 }, () => {
    it('lists every stored key, active first, with its active flag', async () => {
      // The inactive row was updated later: the order must still be active first.
      seedCredentialDb([
        { integrationId: 'zai-coding-plan', label: 'Plan B', value: keyValue('key-b'), active: false, timeUpdated: 200 },
        { integrationId: 'zai-coding-plan', label: 'Plan A', value: keyValue('key-a'), active: true, timeUpdated: 100 }
      ])

      assert.deepStrictEqual(await listCredentials(), [
        { token: 'key-a', platform: 'ZAI', source: 'opencode.db', label: 'Plan A', active: true },
        { token: 'key-b', platform: 'ZAI', source: 'opencode.db', label: 'Plan B', active: false }
      ])
    })

    it('skips rows with a malformed or unusable value', async () => {
      seedCredentialDb([
        { integrationId: 'zai-coding-plan', label: 'Not JSON', value: 'not-json', active: true, timeUpdated: 300 },
        { integrationId: 'zai-coding-plan', label: 'No key field', value: JSON.stringify({ type: 'oauth' }), active: true, timeUpdated: 200 },
        { integrationId: 'zai-coding-plan', label: '', value: keyValue('key-a'), active: false, timeUpdated: 100 }
      ])

      // A row without a label is identified by its provider id.
      assert.deepStrictEqual(await listCredentials(), [
        { token: 'key-a', platform: 'ZAI', source: 'opencode.db', label: 'zai-coding-plan', active: false }
      ])
    })

    it('reads the store ahead of auth.json and the environment', async () => {
      seedCredentialDb([{ integrationId: 'zai-coding-plan', label: 'Plan A', value: keyValue('key-a'), active: true, timeUpdated: 100 }])
      writeAuthJson({ 'zai-coding-plan': 'key-b' })
      process.env.ZAI_API_KEY = 'key-c'

      assert.deepStrictEqual(
        (await listCredentials()).map((credential) => [credential.token, credential.source]),
        [['key-a', 'opencode.db'], ['key-b', 'auth.json'], ['key-c', 'environment']]
      )
    })
  })
})

describe('authJsonPaths', () => {
  const localAppData = process.env.LOCALAPPDATA

  afterEach(() => {
    if (localAppData === undefined) delete process.env.LOCALAPPDATA
    else process.env.LOCALAPPDATA = localAppData
  })

  it('is the XDG path alone outside Windows', () => {
    delete process.env.LOCALAPPDATA
    onPlatform('linux', () => assert.deepStrictEqual(authJsonPaths(), [path.join(fakeHome(), '.local', 'share', 'opencode', 'auth.json')]))
    onPlatform('darwin', () => assert.strictEqual(authJsonPaths().length, 1))
  })

  // Regression of upstream issues #39 and #41: the XDG path is where OpenCode keeps auth.json on
  // every platform, so a stale legacy copy must not shadow it.
  it('puts the XDG path before the legacy LOCALAPPDATA copy on Windows', () => {
    onPlatform('win32', () => {
      process.env.LOCALAPPDATA = 'C:\\users\\me\\AppData\\Local'
      assert.deepStrictEqual(authJsonPaths(), [
        path.join(fakeHome(), '.local', 'share', 'opencode', 'auth.json'),
        path.join('C:\\users\\me\\AppData\\Local', 'opencode', 'auth.json')
      ])

      delete process.env.LOCALAPPDATA
      assert.strictEqual(authJsonPaths()[1], path.join(fakeHome(), 'AppData', 'Local', 'opencode', 'auth.json'))
    })
  })
})

describe('queryCredentialRows', () => {
  const sql = 'SELECT integration_id, label, value, active FROM credential'
  const log: string[] = []

  /** A stand-in for `bun:sqlite` that records how the reader uses it. */
  function fakeSqlite(rows: unknown[], failQuery = false): { Database: new (path: string, options: { readonly?: boolean }) => unknown } {
    class Database {
      constructor(path: string, options: { readonly?: boolean }) {
        log.push(`open ${path} readonly=${options.readonly}`)
      }
      query(statement: string) {
        log.push(`query ${statement}`)
        if (failQuery) throw new Error('database is locked')
        return { all: () => rows, get: () => rows[0] ?? null }
      }
      close() {
        log.push('close')
      }
    }
    return { Database }
  }

  const unavailable = async (): Promise<never> => {
    throw new Error("Unknown builtin module 'bun:sqlite'") // what Node answers
  }

  beforeEach(() => {
    log.length = 0
  })

  it('reads the rows through bun:sqlite when it is available', async () => {
    const rows = [{ integration_id: 'zai-coding-plan', label: 'Plan A', value: keyValue('key-a'), active: 1 }]
    const result = await queryCredentialRows('/no/such/file.db', sql, async () => fakeSqlite(rows))

    assert.deepStrictEqual(result, rows)
    assert.deepStrictEqual(log, ['open /no/such/file.db readonly=true', `query ${sql}`, 'close'])
  })

  it('closes the database when the query throws', async () => {
    const result = await queryCredentialRows('/no/such/file.db', sql, async () => fakeSqlite([], true))

    assert.deepStrictEqual(result, [], 'Nothing came back: the file does not exist for the CLI fallback either')
    assert.strictEqual(log.at(-1), 'close')
  })

  it('drops anything that is not an object row', async () => {
    const result = await queryCredentialRows('/db', sql, async () => fakeSqlite([{ a: 1 }, null, 'x', undefined]))

    assert.deepStrictEqual(result, [{ a: 1 }])
  })

  describe('when bun:sqlite is not available (Node.js)', { skip: !hasSqlite3 }, () => {
    let restore: () => void

    beforeEach(() => {
      restore = useIsolatedStores()
    })
    afterEach(() => restore())

    it('falls back to the sqlite3 CLI', async () => {
      seedCredentialDb([{ integrationId: 'zai-coding-plan', label: 'Plan A', value: keyValue('key-a'), active: true, timeUpdated: 100 }])

      const result = await queryCredentialRows(path.join(fakeData(), 'opencode', 'opencode.db'), sql, unavailable)
      assert.strictEqual(result.length, 1)
      assert.strictEqual(result[0].label, 'Plan A')
    })

    it('answers nothing when neither way can read the store', async () => {
      assert.deepStrictEqual(await queryCredentialRows('/no/such/file.db', sql, unavailable), [])
    })
  })
})
