import { describe, it } from 'node:test'
import * as assert from 'node:assert'
import { getJson, ORIGINS, PLATFORM_BY_PROVIDER, platformName } from '../src/api.js'
import { UsageError } from '../src/errors.js'
import { stubFetch, stubHangingFetch } from './helpers/fetch-stub.js'

const URL_ = 'https://api.z.ai/api/monitor/usage/quota/limit'

describe('platforms', () => {
  it('maps the provider ids OpenCode stores keys under to their platform', () => {
    assert.deepStrictEqual(PLATFORM_BY_PROVIDER, {
      'zai-coding-plan': 'ZAI',
      zai: 'ZAI',
      'z-ai': 'ZAI',
      'z.ai': 'ZAI',
      zhipu: 'ZHIPU',
      zhipuai: 'ZHIPU'
    })
    assert.deepStrictEqual(ORIGINS, { ZAI: 'https://api.z.ai', ZHIPU: 'https://open.bigmodel.cn' })
    assert.strictEqual(platformName('ZAI'), 'Z.AI')
    assert.strictEqual(platformName('ZHIPU'), 'ZHIPU')
  })
})

describe('getJson', () => {
  it('sends the key as it is, without a Bearer prefix, and returns the data of the envelope', async () => {
    const fetch = stubFetch(() => ({ body: { code: 200, msg: 'Operation successful', data: { level: 'max' }, success: true } }))

    assert.deepStrictEqual(await getJson(URL_, 'test-token'), { level: 'max' })
    assert.strictEqual(fetch.requests.length, 1)
    assert.deepStrictEqual(fetch.requests[0].headers, {
      Authorization: 'test-token',
      'Accept-Language': 'en-US,en',
      'Content-Type': 'application/json'
    })
    fetch.restore()
  })

  it('returns the body itself when it has no data field', async () => {
    const fetch = stubFetch(() => ({ body: { limits: [] } }))
    assert.deepStrictEqual(await getJson(URL_, 'test-token'), { limits: [] })
    fetch.restore()
  })

  it('rejects a 200 response whose envelope reports success: false', async () => {
    const fetch = stubFetch(() => ({ body: { code: 1000, msg: '身份验证失败。', success: false } }))

    await assert.rejects(getJson(URL_, 'test-token'), (error: unknown) => {
      assert.ok(error instanceof UsageError)
      assert.strictEqual(error.title, 'API Returned Error')
      assert.strictEqual(error.message, 'The Z.ai monitoring API rejected the request.')
      assert.deepStrictEqual(error.details, { Code: '1000', Msg: '身份验证失败。' })
      assert.deepStrictEqual(error.steps, ['Run `/connect` to re-authenticate.', 'Check if your subscription has expired.'])
      return true
    })
    fetch.restore()
  })

  it('never lets the key into an error', async () => {
    const token = 'sk-envelope-secret' // gitleaks:allow (dummy value of a sanitization test)
    const fetch = stubFetch(() => ({ body: { code: 403, msg: `Token ${token} is blocked`, success: false } }))

    const error = await getJson(URL_, token).catch((reason: unknown) => reason as UsageError)
    assert.ok(!error.toMarkdown().includes(token))
    assert.ok(error.details.Msg?.includes('***'))
    fetch.restore()
  })

  type Case = { status: number; body: unknown; title: string; message: string; steps: string[]; details: Record<string, string> }

  const cases: Case[] = [
    {
      status: 401,
      body: { error: { code: 'unauthorized', message: 'Authentication failed. Invalid or expired token.' } },
      title: 'Authentication Failed',
      message: 'Authentication failed. Please check your credentials.',
      steps: ['Run `/connect` to re-authenticate.', 'Check if your subscription has expired.'],
      details: { Status: '401', Details: 'Authentication failed. Invalid or expired token.' }
    },
    {
      status: 403,
      body: 'Forbidden',
      title: 'Access Denied',
      message: "Access denied. You don't have permission.",
      steps: ['Check your account permissions.', 'Try again after access is restored.'],
      details: { Status: '403', Details: 'Forbidden' }
    },
    {
      status: 429,
      body: 'Too Many Requests',
      title: 'Rate Limited',
      message: 'Too many requests. Please try again later.',
      steps: ['Wait a moment and retry.'],
      details: { Status: '429', Details: 'Too Many Requests' }
    },
    {
      status: 503,
      body: 'Service Unavailable',
      title: 'Server Error',
      message: 'Server error. Please try again later.',
      steps: ['Try again later.'],
      details: { Status: '503', Details: 'Service Unavailable' }
    },
    {
      status: 404,
      body: { error: 'no stub for this key' },
      title: 'Request Failed',
      message: 'The server answered with HTTP 404.',
      steps: ['Try again.'],
      details: { Status: '404', Details: 'no stub for this key' }
    }
  ]

  for (const { status, body, title, message, steps, details } of cases) {
    it(`reports HTTP ${status} as "${title}"`, async () => {
      const fetch = stubFetch(() => ({ status, body }))
      const error = await getJson(URL_, 'test-token').catch((reason: unknown) => reason as UsageError)

      assert.ok(error instanceof UsageError)
      assert.strictEqual(error.title, title)
      assert.strictEqual(error.message, message)
      assert.deepStrictEqual(error.steps, steps)
      assert.deepStrictEqual(error.details, details)
      fetch.restore()
    })
  }

  it('keeps a long or HTML body short in the details and the key out of it', async () => {
    const token = 'sk-http-secret' // gitleaks:allow (dummy value of a sanitization test)
    const fetch = stubFetch(() => ({ status: 502, body: `<html><body>${'x'.repeat(400)} ${token}</body></html>` }))

    const error = await getJson(URL_, token).catch((reason: unknown) => reason as UsageError)
    assert.ok(error.details.Details.length <= 201)
    assert.ok(!error.details.Details.includes('<'))
    assert.ok(!error.toMarkdown().includes(token))
    fetch.restore()
  })

  it('reports a timeout', async () => {
    const fetch = stubHangingFetch()

    const error = await getJson(URL_, 'test-token', 20).catch((reason: unknown) => reason as UsageError)
    assert.ok(error instanceof UsageError)
    assert.strictEqual(error.title, 'Request Failed')
    assert.strictEqual(error.details.Code, 'ETIMEDOUT')
    assert.deepStrictEqual(error.steps, ['Check your network connection.', 'Try again.'])
    fetch.restore()
  })

  it('reports a connection failure', async () => {
    const fetch = stubFetch(() => {
      throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } })
    })
    const refused = await getJson(URL_, 'test-token').catch((reason: unknown) => reason as UsageError)
    assert.strictEqual(refused.message, 'Unable to connect to server.')
    assert.strictEqual(refused.details.Code, 'ECONNREFUSED')
    fetch.restore()

    const other = stubFetch(() => {
      throw new TypeError('Unable to connect. Is the computer able to access the internet?')
    })
    const unknown = await getJson(URL_, 'test-token').catch((reason: unknown) => reason as UsageError)
    assert.strictEqual(unknown.title, 'Request Failed')
    assert.strictEqual(unknown.message, 'Unable to connect. Is the computer able to access the internet?')
    other.restore()
  })

  it('reports a body that is not JSON', async () => {
    const fetch = stubFetch(() => ({ body: 'This is not JSON' }))
    const error = await getJson(URL_, 'test-token').catch((reason: unknown) => reason as UsageError)
    assert.ok(error instanceof UsageError)
    assert.strictEqual(error.title, 'Unexpected Response')
    assert.strictEqual(error.message, 'Invalid JSON response. The server returned malformed data.')
    assert.strictEqual(error.details.Details, 'This is not JSON')
    fetch.restore()

    const empty = stubFetch(() => ({ body: '' }))
    const silent = await getJson(URL_, 'test-token').catch((reason: unknown) => reason as UsageError)
    assert.deepStrictEqual(silent.details, {})
    empty.restore()
  })
})
