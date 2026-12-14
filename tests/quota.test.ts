import { describe, it } from 'node:test'
import * as assert from 'node:assert'
import type { Credentials } from '../src/credentials.js'
import { UsageError } from '../src/errors.js'
import { failureOf, queryAllKeys, readQuota, reportPeriod, usedShare } from '../src/quota.js'
import { stubFetch } from './helpers/fetch-stub.js'

const NOW = new Date(2025, 0, 24, 14, 30)
const MINUTE = 60 * 1000
const RESET_5H = NOW.getTime() + 3 * 60 * MINUTE + 42 * MINUTE
const RESET_WEEKLY = NOW.getTime() + 4 * 24 * 60 * MINUTE + 12 * 60 * MINUTE

type Answer = { status?: number; body: unknown }

/** Same envelope as live responses: { code, msg, data, success }. */
function envelope(data: unknown): Answer {
  return { status: 200, body: { code: 200, msg: 'Operation successful', data, success: true } }
}

// The current credits-based plan (mirrors a live `max` response): no TOKENS_LIMIT, no monthly MCP pool.
const CREDIT_QUOTA = envelope({
  level: 'max',
  limits: [
    { type: 'CREDIT_LIMIT', unit: 3, number: 5, usage: 28000, currentValue: 7507, remaining: 20492, percentage: 26, nextResetTime: RESET_5H },
    { type: 'CREDIT_LIMIT', unit: 6, number: 1, usage: 140000, currentValue: 53432, remaining: 86567, percentage: 38, nextResetTime: RESET_WEEKLY }
  ]
})

// A legacy token-based plan with the monthly MCP pool. The API's integer `percentage` is rounded down:
// 4,050,000 / 10,000,000 is 40.5%, the response says 40.
const TOKEN_QUOTA = envelope({
  level: 'pro',
  limits: [
    { type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 40, usage: 10000000, currentValue: 4050000, remaining: 5950000, nextResetTime: RESET_5H },
    { type: 'TOKENS_LIMIT', unit: 6, number: 1, percentage: 52, usage: 100000, currentValue: 52000, nextResetTime: RESET_WEEKLY },
    {
      type: 'TIME_LIMIT',
      unit: 5,
      number: 1,
      percentage: 12,
      usage: 1000,
      currentValue: 123,
      usageDetails: [
        { modelCode: 'search-prime', usage: 100 },
        { modelCode: 'web-reader', usage: 20 },
        { modelCode: 'zread', usage: 3 }
      ]
    }
  ]
})

const models = (tokens: number, calls: number): Answer => envelope({ totalUsage: { totalModelCallCount: calls, totalTokensUsage: tokens } })
const NO_TOOLS = envelope({ totalUsage: { totalNetworkSearchCount: 0, totalWebReadMcpCount: 0, totalZreadMcpCount: 0 } })

const key = (token: string, platform: 'ZAI' | 'ZHIPU' = 'ZAI'): Credentials => ({ token, platform, source: 'environment', label: token })

/** Answers the three endpoints of one key with the given quota and model usage. */
function usageSet(quota: Answer, model: Answer): (path: string) => Answer {
  return (path) => (path.endsWith('/quota/limit') ? quota : path.endsWith('/model-usage') ? model : NO_TOOLS)
}

describe('reportPeriod', () => {
  it('is the 24 hours that end with the current hour, as the usage endpoints take them', () => {
    assert.deepStrictEqual(reportPeriod(new Date(2026, 0, 18, 14, 30)), {
      start: '2026-01-17 14:00:00',
      end: '2026-01-18 14:59:59',
      query: 'startTime=2026-01-17%2014%3A00%3A00&endTime=2026-01-18%2014%3A59%3A59'
    })
  })

  it('crosses the end of a month and of a year', () => {
    const period = reportPeriod(new Date(2026, 0, 1, 0, 5))
    assert.strictEqual(period.start, '2025-12-31 00:00:00')
    assert.strictEqual(period.end, '2026-01-01 00:59:59')
  })
})

describe('usedShare', () => {
  const window = (fields: object) => ({ name: '5h', unit: 'credits', percentage: 26, ...fields })

  it('is computed from the absolute amounts, not from the rounded integer of the API', () => {
    assert.strictEqual(usedShare(window({ used: 7507, allowance: 28000 })), (7507 / 28000) * 100)
  })

  it('falls back to the integer of the API when an amount is missing', () => {
    assert.strictEqual(usedShare(window({ used: 7507 })), 26)
    assert.strictEqual(usedShare(window({ allowance: 0, used: 3 })), 26)
  })
})

describe('readQuota', () => {
  it('asks for the quota of one key alone: one request, and nothing else', async () => {
    const fetch = stubFetch((path) => usageSet(CREDIT_QUOTA, models(1, 1))(path))

    const quota = await readQuota(key('token-a'))

    assert.deepStrictEqual(JSON.parse(JSON.stringify(quota)), {
      level: 'max',
      windows: [
        { name: '5h', unit: 'credits', used: 7507, allowance: 28000, percentage: 26, resetsAt: RESET_5H },
        { name: 'Weekly', unit: 'credits', used: 53432, allowance: 140000, percentage: 38, resetsAt: RESET_WEEKLY }
      ]
    })
    assert.deepStrictEqual(fetch.requests.map((request) => request.url), ['https://api.z.ai/api/monitor/usage/quota/limit'])
    assert.strictEqual(fetch.requests[0].authorization, 'token-a')
    fetch.restore()
  })

  it('goes to the host of the platform of the key', async () => {
    const fetch = stubFetch((path) => usageSet(CREDIT_QUOTA, models(1, 1))(path))

    await readQuota(key('token-c', 'ZHIPU'))

    assert.deepStrictEqual(fetch.requests.map((request) => request.url), ['https://open.bigmodel.cn/api/monitor/usage/quota/limit'])
    fetch.restore()
  })

  it('keeps a rejection as the failure the meter shows, not as empty windows', async () => {
    const fetch = stubFetch(() => ({ status: 401, body: 'Unauthorized' }))

    const failure = failureOf(await readQuota(key('token-a')))

    assert.ok(failure instanceof UsageError)
    assert.strictEqual(failure.title, 'Authentication Failed')
    fetch.restore()
  })
})

describe('queryAllKeys', () => {
  it('parses the three answers of a credits-based key into one snapshot', async () => {
    const fetch = stubFetch((path) => usageSet(CREDIT_QUOTA, models(236871375, 523))(path))

    const [usage] = await queryAllKeys([key('token-a')], NOW)

    assert.deepStrictEqual(usage.credentials, key('token-a'))
    assert.deepStrictEqual(usage.period, ['2025-01-23 14:00:00', '2025-01-24 14:59:59'])
    assert.deepStrictEqual(JSON.parse(JSON.stringify(usage.quota)), {
      level: 'max',
      windows: [
        { name: '5h', unit: 'credits', used: 7507, allowance: 28000, percentage: 26, resetsAt: RESET_5H },
        { name: 'Weekly', unit: 'credits', used: 53432, allowance: 140000, percentage: 38, resetsAt: RESET_WEEKLY }
      ]
    })
    assert.deepStrictEqual(JSON.parse(JSON.stringify(usage.models)), { tokens: 236871375, calls: 523, tokensFromModels: false, models: [] })
    assert.deepStrictEqual(JSON.parse(JSON.stringify(usage.tools)), {
      tools: [
        { name: 'Network Searches', count: 0 },
        { name: 'Web Reads', count: 0 },
        { name: 'ZRead Calls', count: 0 }
      ]
    })
    fetch.restore()
  })

  it('parses a legacy token plan, its monthly MCP pool and the per-model usage', async () => {
    const model = envelope({
      totalUsage: {
        totalModelCallCount: 1234,
        totalTokensUsage: 12500000,
        modelSummaryList: [{ modelName: 'GLM-5.3-Flash', totalTokens: 2500000, sortOrder: 2 }, { modelName: 'GLM-5.4', totalTokens: 10000000, sortOrder: 1 }]
      }
    })
    const fetch = stubFetch((path) => usageSet(TOKEN_QUOTA, model)(path))

    const [usage] = await queryAllKeys([key('token-a')], NOW)

    assert.deepStrictEqual(JSON.parse(JSON.stringify(usage.quota)), {
      level: 'pro',
      windows: [
        { name: '5h', unit: 'tokens', used: 4050000, allowance: 10000000, percentage: 40, resetsAt: RESET_5H },
        { name: 'Weekly', unit: 'tokens', used: 52000, allowance: 100000, percentage: 52, resetsAt: RESET_WEEKLY },
        {
          name: 'MCP (1 Month)',
          unit: 'calls',
          used: 123,
          allowance: 1000,
          percentage: 12,
          tools: [
            { tool: 'Network Searches', usage: 100 },
            { tool: 'Web Reads', usage: 20 },
            { tool: 'ZRead Calls', usage: 3 }
          ]
        }
      ]
    })
    assert.deepStrictEqual(JSON.parse(JSON.stringify(usage.models)), {
      tokens: 12500000,
      calls: 1234,
      tokensFromModels: false,
      models: [
        { name: 'GLM-5.3-Flash', tokens: 2500000 },
        { name: 'GLM-5.4', tokens: 10000000 }
      ]
    })
    fetch.restore()
  })

  it('adds up the per-model tokens when the API total reads zero', async () => {
    const model = envelope({
      totalUsage: { totalModelCallCount: 12, totalTokensUsage: 0, modelSummaryList: [{ modelName: 'a', totalTokens: 300 }, { modelName: 'b', totalTokens: 200 }] }
    })
    const fetch = stubFetch((path) => usageSet(TOKEN_QUOTA, model)(path))

    const [usage] = await queryAllKeys([key('token-a')], NOW)
    assert.deepStrictEqual(JSON.parse(JSON.stringify(usage.models)), { tokens: 500, calls: 12, tokensFromModels: true, models: [{ name: 'a', tokens: 300 }, { name: 'b', tokens: 200 }] })
    fetch.restore()
  })

  it('queries every key at the same time, on the host of its own platform, and keeps their order', async () => {
    const events: string[] = []
    const fetch = stubFetch(async (path, token) => {
      events.push(`start:${token}`)
      // The first key is slow: the second one must not wait for it.
      await new Promise((resolve) => setTimeout(resolve, token === 'token-a' ? 40 : 1))
      events.push(`end:${token}`)
      return usageSet(CREDIT_QUOTA, models(1, 1))(path)
    })

    const usages = await queryAllKeys([key('token-a'), key('token-c', 'ZHIPU')], NOW)

    assert.deepStrictEqual(usages.map((usage) => usage.credentials.token), ['token-a', 'token-c'])
    assert.ok(events.indexOf('start:token-c') < events.indexOf('end:token-a'), `Keys were queried one after the other: ${events.join(' ')}`)
    assert.deepStrictEqual(
      [...new Set(fetch.requests.map((request) => request.url.split('?')[0]))].sort(),
      [
        'https://api.z.ai/api/monitor/usage/model-usage',
        'https://api.z.ai/api/monitor/usage/quota/limit',
        'https://api.z.ai/api/monitor/usage/tool-usage',
        'https://open.bigmodel.cn/api/monitor/usage/model-usage',
        'https://open.bigmodel.cn/api/monitor/usage/quota/limit',
        'https://open.bigmodel.cn/api/monitor/usage/tool-usage'
      ]
    )
    // The usage endpoints need the period; the quota endpoint has no parameters.
    assert.ok(fetch.requests.filter((request) => request.url.includes('startTime=')).every((request) => !request.url.includes('quota/limit')))
    fetch.restore()
  })

  it('keeps a failing endpoint apart from the data of the other two', async () => {
    const fetch = stubFetch((path) => (path.endsWith('/model-usage') ? { status: 503, body: 'Service Unavailable' } : usageSet(TOKEN_QUOTA, models(1, 1))(path)))

    const [usage] = await queryAllKeys([key('token-a')], NOW)

    const failure = failureOf(usage.models)
    assert.ok(failure instanceof UsageError)
    assert.strictEqual(failure.title, 'Server Error')
    assert.strictEqual(failureOf(usage.quota), undefined, 'The quota of the key is intact')
    assert.strictEqual(failureOf(usage.tools), undefined)
    assert.strictEqual(failureOf('anything that is not an error'), undefined)
    fetch.restore()
  })

  it('reports a key the API rejects at every endpoint', async () => {
    const fetch = stubFetch(() => ({ status: 401, body: 'Unauthorized' }))

    const [usage] = await queryAllKeys([key('token-a')], NOW)

    assert.strictEqual(failureOf(usage.quota)?.title, 'Authentication Failed')
    assert.strictEqual(failureOf(usage.models)?.title, 'Authentication Failed')
    assert.strictEqual(failureOf(usage.tools)?.title, 'Authentication Failed')
    fetch.restore()
  })
})
