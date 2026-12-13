import { EventEmitter } from 'node:events'
import type { RequestOptions } from 'node:https'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { afterEach, beforeEach, describe, it } from 'node:test'
import * as assert from 'node:assert'
import { executeGlmQuota } from '../../src/index.js'
import { isolateCredentialStore, restoreCredentialStore } from '../helpers/credential-env.js'
import { useFakeAuthHome, writeAuthJson } from '../helpers/auth-json-fixture.js'
import type { FakeAuthHome } from '../helpers/auth-json-fixture.js'
import { hasSqlite3, keyValue, seedCredentialDb } from '../helpers/credential-db-fixture.js'

const require = createRequire(import.meta.url)
const https = require('node:https') as typeof import('node:https')

const ENV_KEYS = ['ZAI_API_KEY', 'ZHIPU_API_KEY', 'ZHIPUAI_API_KEY'] as const
const FIXED_NOW = 1737763200000
const RESET_5H = FIXED_NOW + 3 * 60 * 60 * 1000 + 42 * 60 * 1000
const RESET_WEEKLY = FIXED_NOW + 4 * 24 * 60 * 60 * 1000 + 12 * 60 * 60 * 1000

type MockResponse = { statusCode: number; body: unknown }

/** Answers a request given its path and the key it was sent with. */
type Responder = (path: string, token: string) => MockResponse

type MockRequest = EventEmitter & {
  destroy: () => void
  end: () => void
  setTimeout: (_timeout: number) => MockRequest
}

function createMockRequest(responder: Responder) {
  return (
    options: RequestOptions,
    callback: (response: EventEmitter & { statusCode?: number }) => void
  ): MockRequest => {
    const request = new EventEmitter() as MockRequest
    const token = String((options.headers as Record<string, string> | undefined)?.Authorization ?? '')
    const mockResponse = responder(options.path ?? '', token)

    request.destroy = () => {}
    request.setTimeout = () => request
    request.end = () => {
      queueMicrotask(() => {
        const response = new EventEmitter() as EventEmitter & { statusCode?: number }
        response.statusCode = mockResponse.statusCode
        callback(response)

        queueMicrotask(() => {
          response.emit('data', JSON.stringify(mockResponse.body))
          response.emit('end')
        })
      })
    }

    return request
  }
}

/**
 * Like createMockRequest, but the answers for `slowToken` arrive late, and every
 * request start and end is recorded, so a test can tell parallel keys from
 * keys queried one after the other.
 */
function createDelayedMockRequest(responder: Responder, events: string[], slowToken: string): typeof https.request {
  return ((
    options: RequestOptions,
    callback: (response: EventEmitter & { statusCode?: number }) => void
  ): MockRequest => {
    const request = new EventEmitter() as MockRequest
    const token = String((options.headers as Record<string, string> | undefined)?.Authorization ?? '')
    const mockResponse = responder(options.path ?? '', token)
    events.push(`start:${token}`)

    request.destroy = () => {}
    request.setTimeout = () => request
    request.end = () => {
      setTimeout(() => {
        const response = new EventEmitter() as EventEmitter & { statusCode?: number }
        response.statusCode = mockResponse.statusCode
        callback(response)
        response.emit('data', JSON.stringify(mockResponse.body))
        response.emit('end')
        events.push(`end:${token}`)
      }, token === slowToken ? 20 : 1)
    }

    return request
  }) as typeof https.request
}

/** Same envelope as live responses: { code, msg, data, success }. */
function envelope(data: unknown): MockResponse {
  return { statusCode: 200, body: { code: 200, msg: 'Operation successful', data, success: true } }
}

// A legacy token-based plan. The API's integer `percentage` is floored:
// 4,050,000 / 10,000,000 is 40.5%, the response says 40.
const TOKEN_PLAN_QUOTA = envelope({
  level: 'pro',
  limits: [
    {
      type: 'TOKENS_LIMIT',
      unit: 3,
      number: 5,
      percentage: 40,
      usage: 10000000,
      currentValue: 4050000,
      remaining: 5950000,
      nextResetTime: RESET_5H
    },
    {
      type: 'TOKENS_LIMIT',
      unit: 6,
      number: 1,
      percentage: 52,
      usage: 100000,
      currentValue: 52000,
      nextResetTime: RESET_WEEKLY
    },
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

// The current credits-based plan (mirrors a live `max` response): no TOKENS_LIMIT,
// no monthly MCP allowance, and 24h token usage far larger than the credit allowance.
const CREDIT_PLAN_QUOTA = envelope({
  level: 'max',
  limits: [
    {
      type: 'CREDIT_LIMIT',
      unit: 3,
      number: 5,
      usage: 28000,
      currentValue: 7507,
      remaining: 20492,
      percentage: 26,
      nextResetTime: RESET_5H
    },
    {
      type: 'CREDIT_LIMIT',
      unit: 6,
      number: 1,
      usage: 140000,
      currentValue: 53432,
      remaining: 86567,
      percentage: 38,
      nextResetTime: RESET_WEEKLY
    }
  ]
})

function modelUsage(totalTokensUsage: number, totalModelCallCount: number): MockResponse {
  return envelope({ totalUsage: { totalModelCallCount, totalTokensUsage } })
}

const TOOL_USAGE = envelope({
  totalUsage: { totalNetworkSearchCount: 0, totalWebReadMcpCount: 0, totalZreadMcpCount: 0 }
})
const UNAUTHORIZED: MockResponse = { statusCode: 401, body: { error: 'Unauthorized' } }

/** Answers the three endpoints for one key with the given quota and model usage. */
function usageSet(quota: MockResponse, model: MockResponse): (path: string) => MockResponse {
  return (path) => {
    if (path.includes('/quota/limit')) return quota
    if (path.includes('/model-usage')) return model
    return TOOL_USAGE
  }
}

function responderFor(perKey: Record<string, (path: string) => MockResponse>): Responder {
  return (path, token) => perKey[token]?.(path) ?? { statusCode: 404, body: { error: 'no stub for this key' } }
}

function count(text: string, needle: string): number {
  return text.split(needle).length - 1
}

describe('Usage report: plan-agnostic rendering and per-key summary', () => {
  let fakeHome: FakeAuthHome
  const originalNow = Date.now
  const originalRequest = https.request
  const savedEnv = new Map<string, string | undefined>()

  beforeEach(() => {
    Date.now = () => FIXED_NOW
    isolateCredentialStore()
    fakeHome = useFakeAuthHome()
    for (const name of ENV_KEYS) {
      savedEnv.set(name, process.env[name])
      delete process.env[name]
    }
  })

  afterEach(() => {
    Date.now = originalNow
    https.request = originalRequest
    syncBuiltinESMExports()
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

  function stubRequests(responder: Responder): void {
    https.request = createMockRequest(responder) as typeof https.request
    syncBuiltinESMExports()
  }

  it('renders a credits-based plan without assuming a token plan', async () => {
    process.env.ZAI_API_KEY = 'token-a'
    stubRequests(responderFor({ 'token-a': usageSet(CREDIT_PLAN_QUOTA, modelUsage(236871375, 523)) }))

    const result = await executeGlmQuota()

    assert.ok(result.includes('### 📊 Z.ai GLM Coding Plan — Max'))
    // Exact share from the absolute amounts, not the API's floored integer
    assert.ok(result.includes('| ⏱️ 5h Window | 7,507 / 28,000 (26.8%) | `███░░░░░░░░░` | 3h 42m ('))
    assert.ok(result.includes('| 📅 Weekly Window | 53,432 / 140,000 (38.2%) |'))
    assert.ok(result.includes('| 💰 **Used (5h)** | **7,507 / 28,000** |'))
    assert.ok(result.includes('| 🔢 Total Tokens (24h) | 236,871,375 |'))
    assert.ok(result.includes('| 📞 Total Calls (24h) | 523 |'))
    // The plan has no monthly MCP allowance, so no such table is invented
    assert.ok(!result.includes('MCP Tool Breakdown'))
    assert.ok(!result.includes('No MCP data available'))
    assert.ok(!result.includes('Token Used'))
    assert.ok(!result.includes('of 5h limit'))
  })

  it('keeps the report unchanged for a single key: no per-key summary', async () => {
    process.env.ZAI_API_KEY = 'token-a'
    stubRequests(responderFor({ 'token-a': usageSet(TOKEN_PLAN_QUOTA, modelUsage(12500000, 1234)) }))

    const result = await executeGlmQuota()

    assert.ok(!result.includes('Usage by API Key'))
    assert.ok(count(result, '##### 🪙 Quota Limits') === 1)
    assert.ok(result.includes('##### 🔧 MCP Tool Breakdown'))
  })

  it('adds a per-key summary with one column per window the API reports', async () => {
    writeAuthJson(fakeHome.home, { 'zai-coding-plan': 'token-a', zai: 'token-b' })
    stubRequests(
      responderFor({
        // Two keys on different plans: token-based with a monthly MCP pool, credits-based without it
        'token-a': usageSet(TOKEN_PLAN_QUOTA, modelUsage(12500000, 1234)),
        'token-b': usageSet(CREDIT_PLAN_QUOTA, modelUsage(236871375, 523))
      })
    )

    const result = await executeGlmQuota()

    assert.ok(result.includes('##### 🔑 Usage by API Key (2 keys)'))
    assert.ok(
      result.includes('| Key | Status | Plan | 5h | Weekly | MCP (1 Month) | Tokens (24h) | Calls (24h) |'),
      `Unexpected summary header:\n${result}`
    )
    assert.ok(result.includes('| zai-coding-plan | active | Pro | 40.5% | 52.0% | 12.3% | 12,500,000 | 1,234 |'))
    assert.ok(result.includes('| zai | active | Max | 26.8% | 38.2% | — | 236,871,375 | 523 |'))
    // The summary comes first, then the full report of the key OpenCode is using
    assert.ok(result.indexOf('Usage by API Key') < result.indexOf('##### 🪙 Quota Limits'))
    assert.ok(count(result, '##### 🪙 Quota Limits') === 1)
    // Keys identify the rows; the secrets themselves never reach the report
    assert.ok(!result.includes('token-a'))
    assert.ok(!result.includes('token-b'))
  })

  it('queries every stored key concurrently, so the report waits for the slowest key only', async () => {
    writeAuthJson(fakeHome.home, { 'zai-coding-plan': 'token-a', zai: 'token-b' })
    const events: string[] = []
    https.request = createDelayedMockRequest(
      responderFor({
        'token-a': usageSet(TOKEN_PLAN_QUOTA, modelUsage(12500000, 1234)),
        'token-b': usageSet(CREDIT_PLAN_QUOTA, modelUsage(236871375, 523))
      }),
      events,
      'token-a'
    )
    syncBuiltinESMExports()

    const result = await executeGlmQuota()

    assert.ok(result.includes('##### 🔑 Usage by API Key (2 keys)'))
    // The second key must not wait for every answer of the first one.
    assert.ok(
      events.indexOf('start:token-b') < events.indexOf('end:token-a'),
      `Keys were queried one after the other: ${events.join(' ')}`
    )
    // The rows keep the credential order whatever the answers' order was.
    assert.ok(result.indexOf('| zai-coding-plan |') < result.indexOf('| zai |'))
  })

  it('adds up the per-model tokens when the API total reads zero', async () => {
    process.env.ZAI_API_KEY = 'token-a'
    stubRequests(
      responderFor({
        'token-a': usageSet(TOKEN_PLAN_QUOTA, envelope({
          totalUsage: {
            totalModelCallCount: 12,
            totalTokensUsage: 0,
            modelSummaryList: [
              { modelName: 'GLM-5.4', totalTokens: 300 },
              { modelName: 'GLM-5.3-Flash', totalTokens: 200 }
            ]
          }
        }))
      })
    )

    const result = await executeGlmQuota()

    assert.ok(result.includes('| 🔢 Total Tokens (24h) | 500 (sum over models) |'), `Unexpected total: ${result}`)
    assert.ok(result.includes('| 📞 Total Calls (24h) | 12 |'), 'The calls total is reported as it is')
  })

  it('takes the API total as it is when it is not zero', async () => {
    process.env.ZAI_API_KEY = 'token-a'
    stubRequests(
      responderFor({
        'token-a': usageSet(TOKEN_PLAN_QUOTA, modelUsage(12500000, 1234))
      })
    )

    const result = await executeGlmQuota()

    assert.ok(result.includes('| 🔢 Total Tokens (24h) | 12,500,000 |'))
    assert.ok(!result.includes('sum over models'))
  })

  it('gives a window type it does not know its own summary column instead of dropping it', async () => {
    const futureQuota = envelope({
      level: 'pro',
      limits: [
        ...((CREDIT_PLAN_QUOTA.body as { data: { limits: unknown[] } }).data.limits),
        // A limit type from a future plan: unknown, so passed through and still shown
        { type: 'TOOL_LIMIT', unit: 2, number: 30, percentage: 7, usage: 500, currentValue: 35 }
      ]
    })
    writeAuthJson(fakeHome.home, { 'zai-coding-plan': 'token-a', zai: 'token-b' })
    stubRequests(
      responderFor({
        'token-a': usageSet(TOKEN_PLAN_QUOTA, modelUsage(12500000, 1234)),
        'token-b': usageSet(futureQuota, modelUsage(236871375, 523))
      })
    )

    const result = await executeGlmQuota()

    assert.ok(
      result.includes('| Key | Status | Plan | 5h | Weekly | MCP (1 Month) | usage(unit=2, number=30) | Tokens (24h) | Calls (24h) |'),
      `Unexpected summary header:\n${result}`
    )
    assert.ok(result.includes('| zai | active | Pro | 26.8% | 38.2% | — | 7.0% | 236,871,375 | 523 |'))
    assert.ok(result.includes('| zai-coding-plan | active | Pro | 40.5% | 52.0% | 12.3% | — | 12,500,000 | 1,234 |'))
  })

  it('allKeys renders a full report for every key instead of only the current one', async () => {
    writeAuthJson(fakeHome.home, { 'zai-coding-plan': 'token-a', zai: 'token-b' })
    stubRequests(
      responderFor({
        'token-a': usageSet(TOKEN_PLAN_QUOTA, modelUsage(12500000, 1234)),
        'token-b': usageSet(CREDIT_PLAN_QUOTA, modelUsage(236871375, 523))
      })
    )

    const result = await executeGlmQuota({ allKeys: true })

    assert.ok(count(result, '##### 🪙 Quota Limits') === 2)
    const firstReport = result.indexOf('##### 🪙 Quota Limits')
    const secondKey = result.indexOf('#### 🔑 zai (active, auth.json)')
    const secondReport = result.lastIndexOf('##### 🪙 Quota Limits')
    assert.ok(secondKey > firstReport, 'The second key heading follows the first key report')
    assert.ok(secondKey < secondReport, 'The second key report follows its heading')
  })

  it('reports a key the API rejects in its own row without hiding the other keys', async () => {
    writeAuthJson(fakeHome.home, { 'zai-coding-plan': 'token-a', zai: 'token-b' })
    const rejected = (): MockResponse => UNAUTHORIZED
    stubRequests(
      responderFor({
        'token-a': usageSet(TOKEN_PLAN_QUOTA, modelUsage(12500000, 1234)),
        'token-b': rejected
      })
    )

    const summary = await executeGlmQuota()

    assert.ok(summary.includes('| zai-coding-plan | active | Pro | 40.5% | 52.0% | 12.3% | 12,500,000 | 1,234 |'))
    assert.ok(summary.includes('| zai | active | ⚠️ Authentication Failed | — | — | — | — | — |'))
    assert.ok(summary.includes('##### 🪙 Quota Limits'), 'The working key still gets its report')

    const detailed = await executeGlmQuota({ allKeys: true })
    assert.ok(detailed.includes('#### 🔑 zai (active, auth.json)\n\n### ⚠️ Authentication Failed'))
    assert.ok(!detailed.includes('No quota data available'))
  })

  it('reports a key the API rejects with a 200 envelope in its own row', async () => {
    // Live answer for an invalid key: HTTP 200, the envelope says success=false.
    const rejectedKey = (): MockResponse => ({ statusCode: 200, body: { code: 1000, msg: '身份验证失败。', success: false } })
    writeAuthJson(fakeHome.home, { 'zai-coding-plan': 'token-a', zai: 'token-b' })
    stubRequests(
      responderFor({
        'token-a': usageSet(TOKEN_PLAN_QUOTA, modelUsage(12500000, 1234)),
        'token-b': rejectedKey
      })
    )

    const summary = await executeGlmQuota()

    assert.ok(summary.includes('| zai | active | ⚠️ API Returned Error | — | — | — | — | — |'))
    assert.ok(summary.includes('| zai-coding-plan | active | Pro | 40.5% | 52.0% | 12.3% | 12,500,000 | 1,234 |'))

    const detailed = await executeGlmQuota({ allKeys: true })
    assert.ok(detailed.includes('#### 🔑 zai (active, auth.json)\n\n### ⚠️ API Returned Error'))
    assert.ok(detailed.includes('- **Code**: 1000'))
    assert.ok(!detailed.includes('No quota data available'))
  })

  it('shows the API error instead of empty tables when every endpoint fails for the only key', async () => {
    process.env.ZAI_API_KEY = 'token-a'
    stubRequests(responderFor({ 'token-a': () => UNAUTHORIZED }))

    const result = await executeGlmQuota()

    assert.ok(result.includes('- **Key**: env:ZAI_API_KEY (environment)'))
    assert.ok(result.includes('### ⚠️ Authentication Failed'))
    assert.ok(!result.includes('No quota data available'))
  })

  describe('with keys in the OpenCode v2 credential store', { skip: !hasSqlite3 }, () => {
    it('shows the stored active flag as the key status', async () => {
      seedCredentialDb([
        { integrationId: 'zai-coding-plan', label: 'Plan A', value: keyValue('token-a'), active: true, timeUpdated: 100 },
        { integrationId: 'zai-coding-plan', label: 'Plan B', value: keyValue('token-b'), active: false, timeUpdated: 200 }
      ])
      stubRequests(
        responderFor({
          'token-a': usageSet(TOKEN_PLAN_QUOTA, modelUsage(12500000, 1234)),
          'token-b': usageSet(CREDIT_PLAN_QUOTA, modelUsage(236871375, 523))
        })
      )

      const result = await executeGlmQuota()

      assert.ok(result.includes('| Plan A | active | Pro | 40.5% | 52.0% | 12.3% | 12,500,000 | 1,234 |'))
      assert.ok(result.includes('| Plan B | inactive | Max | 26.8% | 38.2% | — | 236,871,375 | 523 |'))
      // The active key keeps its full report even though the other one was updated later
      assert.ok(result.includes('- **Key**: Plan A (opencode.db)'))
    })

    it('numbers keys that share a label so the rows stay distinguishable', async () => {
      seedCredentialDb([
        { integrationId: 'zai-coding-plan', label: 'Plan', value: keyValue('token-a'), active: true, timeUpdated: 100 },
        { integrationId: 'zai-coding-plan', label: 'Plan', value: keyValue('token-b'), active: false, timeUpdated: 200 }
      ])
      stubRequests(
        responderFor({
          'token-a': usageSet(TOKEN_PLAN_QUOTA, modelUsage(12500000, 1234)),
          'token-b': usageSet(CREDIT_PLAN_QUOTA, modelUsage(236871375, 523))
        })
      )

      const result = await executeGlmQuota()

      assert.ok(result.includes('| Plan | active | Pro |'))
      assert.ok(result.includes('| Plan (2) | inactive | Max |'))
    })
  })
})
