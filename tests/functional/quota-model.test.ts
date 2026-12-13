import { describe, it } from 'node:test'
import * as assert from 'node:assert'
import {
  findLimit,
  getCurrentWindowLimit,
  getLimits,
  getWindowName,
  isTotalFailure,
  processQuotaLimit,
  readModelUsageTotals
} from '../../src/quota.js'
import type { KeyUsage } from '../../src/quota.js'
import { formatReport } from '../../src/report.js'

/** A quota response as a credits-based plan answers it (no monthly MCP pool). */
const CREDITS_RESPONSE = {
  level: 'max',
  limits: [
    { type: 'CREDIT_LIMIT', unit: 3, number: 5, usage: 28000, currentValue: 7507, percentage: 26, nextResetTime: 1797174955151 },
    { type: 'CREDIT_LIMIT', unit: 6, number: 1, usage: 140000, currentValue: 53432, percentage: 38 }
  ]
}

describe('quota model', () => {
  it('keeps every limit and names the windows by their length', () => {
    const limits = getLimits({ quotaData: processQuotaLimit(CREDITS_RESPONSE) })

    assert.deepStrictEqual(limits.map(getWindowName), ['5h', 'Weekly'])
    assert.deepStrictEqual(limits.map((limit) => limit.total), [28000, 140000])
    assert.strictEqual(limits[0].currentValue, 7507)
    assert.strictEqual(limits[0].rawType, 'CREDIT_LIMIT')
  })

  it('finds a window by name and the short window of the plan', () => {
    const usage = { quotaData: processQuotaLimit(CREDITS_RESPONSE) }

    assert.strictEqual(findLimit(usage, 'Weekly')?.percentage, 38)
    assert.strictEqual(findLimit(usage, 'MCP (1 Month)'), undefined)
    assert.strictEqual(getCurrentWindowLimit(usage)?.total, 28000)
    assert.strictEqual(getCurrentWindowLimit({ quotaData: null }), undefined)
  })

  it('recognizes a key for which every endpoint failed', () => {
    const usage: KeyUsage = {
      credentials: { token: 'k', platform: 'ZAI', source: 'environment', label: 'k' },
      startTime: '',
      endTime: '',
      quotaData: null,
      modelData: null,
      toolData: null,
      error: '### ⚠️ API Returned Error'
    }

    assert.strictEqual(isTotalFailure(usage), true)
    assert.strictEqual(isTotalFailure({ ...usage, error: null }), false)
    assert.strictEqual(isTotalFailure({ ...usage, modelData: {} }), false)
  })
})

describe('readModelUsageTotals', () => {
  const withTotals = (totalUsage: Record<string, unknown>) => ({ totalUsage })

  it('takes the API totals when the token total is not zero', () => {
    assert.deepStrictEqual(readModelUsageTotals(withTotals({ totalTokensUsage: 12500000, totalModelCallCount: 1234 })), {
      tokens: 12500000,
      calls: 1234,
      tokensFromModels: false
    })
  })

  it('adds up the per-model tokens when the API total reads zero', () => {
    const totals = readModelUsageTotals(
      withTotals({
        totalTokensUsage: 0,
        totalModelCallCount: 12,
        modelSummaryList: [{ modelName: 'a', totalTokens: 300 }, { modelName: 'b', totalTokens: 200 }]
      })
    )

    assert.deepStrictEqual(totals, { tokens: 500, calls: 12, tokensFromModels: true })
  })

  it('leaves a zero total alone when the models carry nothing', () => {
    assert.deepStrictEqual(readModelUsageTotals(withTotals({ totalTokensUsage: 0, modelSummaryList: [] })), {
      tokens: 0,
      calls: null,
      tokensFromModels: false
    })
    assert.deepStrictEqual(readModelUsageTotals(withTotals({ totalTokensUsage: 0, modelSummaryList: [{ totalTokens: 0 }] })), {
      tokens: 0,
      calls: null,
      tokensFromModels: false
    })
  })

  it('reports no totals without a response', () => {
    assert.deepStrictEqual(readModelUsageTotals(null), { tokens: null, calls: null, tokensFromModels: false })
  })
})

describe('formatReport', () => {
  it('gives an empty string without keys', () => {
    assert.strictEqual(formatReport([], false, false), '')
  })
})
