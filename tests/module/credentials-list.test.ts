import { afterEach, beforeEach, describe, it } from 'node:test'
import * as assert from 'node:assert'
import { getCredentials, listCredentials } from '../../src/utils/credentials.js'
import { isolateCredentialStore, restoreCredentialStore } from '../helpers/credential-env.js'
import { useFakeAuthHome, writeAuthJson } from '../helpers/auth-json-fixture.js'
import type { FakeAuthHome } from '../helpers/auth-json-fixture.js'
import { hasSqlite3, keyValue, seedCredentialDb } from '../helpers/credential-db-fixture.js'

const ENV_KEYS = ['ZAI_API_KEY', 'ZHIPU_API_KEY', 'ZHIPUAI_API_KEY'] as const

describe('listCredentials', () => {
  let fakeHome: FakeAuthHome
  const savedEnv = new Map<string, string | undefined>()

  beforeEach(() => {
    isolateCredentialStore()
    fakeHome = useFakeAuthHome()
    for (const name of ENV_KEYS) {
      savedEnv.set(name, process.env[name])
      delete process.env[name]
    }
  })

  afterEach(() => {
    fakeHome.restore()
    for (const name of ENV_KEYS) {
      if (savedEnv.get(name) === undefined) {
        delete process.env[name]
      } else {
        process.env[name] = savedEnv.get(name)
      }
    }
    restoreCredentialStore()
  })

  it('returns an empty list when no credential source has a key', async () => {
    assert.deepStrictEqual(await listCredentials(), [])
  })

  it('lists every provider entry from auth.json', async () => {
    writeAuthJson(fakeHome.home, {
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

  it('lists environment keys and lists a key stored twice only once', async () => {
    writeAuthJson(fakeHome.home, { 'zai-coding-plan': 'key-a' })
    process.env.ZAI_API_KEY = 'key-a'
    process.env.ZHIPU_API_KEY = 'key-c'

    assert.deepStrictEqual(await listCredentials(), [
      { token: 'key-a', platform: 'ZAI', source: 'auth.json', label: 'zai-coding-plan' },
      { token: 'key-c', platform: 'ZHIPU', source: 'environment', label: 'env:ZHIPU_API_KEY' }
    ])
  })

  it('getCredentials returns the first listed key', async () => {
    writeAuthJson(fakeHome.home, { 'zai-coding-plan': 'key-a', zai: 'key-b' })

    const credentials = await listCredentials()

    assert.strictEqual(credentials.length, 2)
    assert.deepStrictEqual(await getCredentials(), credentials[0])
  })

  describe('with an OpenCode v2 credential store', { skip: !hasSqlite3 }, () => {
    it('lists every stored key, active first, with its active flag', async () => {
      // The inactive row was updated later: ordering must still be active-first.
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
        { integrationId: 'zai-coding-plan', label: 'Plan A', value: keyValue('key-a'), active: false, timeUpdated: 100 }
      ])

      assert.deepStrictEqual(await listCredentials(), [
        { token: 'key-a', platform: 'ZAI', source: 'opencode.db', label: 'Plan A', active: false }
      ])
    })

    it('reads keys ahead of auth.json and the environment', async () => {
      seedCredentialDb([
        { integrationId: 'zai-coding-plan', label: 'Plan A', value: keyValue('key-a'), active: true, timeUpdated: 100 }
      ])
      writeAuthJson(fakeHome.home, { 'zai-coding-plan': 'key-b' })
      process.env.ZAI_API_KEY = 'key-c'

      assert.deepStrictEqual(
        (await listCredentials()).map((credential) => [credential.token, credential.source]),
        [['key-a', 'opencode.db'], ['key-b', 'auth.json'], ['key-c', 'environment']]
      )
    })
  })
})
