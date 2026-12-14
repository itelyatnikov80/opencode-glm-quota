import { afterEach, beforeEach, describe, it } from 'node:test'
import * as assert from 'node:assert'
import type { Credentials } from '../src/credentials.js'
import { NO_CREDENTIALS, UsageError } from '../src/errors.js'
import { footerMeter, markdownReport, textReport } from '../src/report.js'
import type { KeyUsage, ModelUsage, QuotaData, QuotaWindow, ToolUsage } from '../src/quota.js'

// A local Saturday afternoon, so that the reset clocks do not depend on the time zone of the machine.
const NOW = new Date(2025, 0, 24, 14, 30)
const MINUTE = 60 * 1000
const RESET_5H = NOW.getTime() + 3 * 60 * MINUTE + 42 * MINUTE
const RESET_WEEKLY = NOW.getTime() + 4 * 24 * 60 * MINUTE + 12 * 60 * MINUTE
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** `18:12`: the local clock time of a reset. */
const clock = (time: number): string => {
  const date = new Date(time)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}
/** `Wed 02:30`: the weekday of a reset that is a day or more away. */
const day = (time: number): string => `${DAYS[new Date(time).getDay()]} ${clock(time)}`

const credentials = (label: string, extra: Partial<Credentials> = {}): Credentials => ({
  token: `secret-${label}`,
  platform: 'ZAI',
  source: 'opencode.db',
  label,
  ...extra
})

const window = (fields: Partial<QuotaWindow> = {}): QuotaWindow => ({ name: '5h', unit: 'credits', percentage: 26, ...fields })

/** The current credits-based plan: two windows, no monthly MCP pool. */
const CREDIT: QuotaData = {
  level: 'max',
  windows: [
    window({ used: 7507, allowance: 28000, resetsAt: RESET_5H }),
    window({ name: 'Weekly', used: 53432, allowance: 140000, percentage: 38, resetsAt: RESET_WEEKLY })
  ]
}

/** A legacy token plan with its monthly MCP pool. */
const TOKEN: QuotaData = {
  level: 'pro',
  windows: [
    window({ unit: 'tokens', used: 4050000, allowance: 10000000, percentage: 40, resetsAt: RESET_5H }),
    window({ name: 'Weekly', unit: 'tokens', used: 52000, allowance: 100000, percentage: 52, resetsAt: RESET_WEEKLY }),
    window({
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
    })
  ]
}

const MODELS: ModelUsage = {
  tokens: 12500000,
  calls: 1234,
  tokensFromModels: false,
  models: [
    { name: 'GLM-5.4', tokens: 10000000 },
    { name: 'GLM-5.3-Flash', tokens: 2500000 }
  ]
}
const TOOLS: ToolUsage = { tools: [{ name: 'Network Searches', count: 5678 }, { name: 'Web Reads', count: 2345 }, { name: 'ZRead Calls', count: 890 }] }

const usage = (label: string, parts: Partial<KeyUsage> = {}): KeyUsage => ({
  credentials: credentials(label),
  period: ['2025-01-23 14:00:00', '2025-01-24 14:59:59'],
  quota: TOKEN,
  models: MODELS,
  tools: TOOLS,
  ...parts
})

const count = (text: string, needle: string): number => text.split(needle).length - 1

describe('markdownReport', () => {
  const realNow = Date.now
  beforeEach(() => {
    Date.now = () => NOW.getTime()
  })
  afterEach(() => {
    Date.now = realNow
  })

  it('gives an empty string without keys', () => {
    assert.strictEqual(markdownReport([]), '')
  })

  it('renders the report of one key', () => {
    assert.strictEqual(
      markdownReport([usage('Work key')]),
      [
        '### 📊 Z.ai GLM Coding Plan — Pro',
        '',
        '- **Platform**: Z.AI',
        '- **Period**: 2025-01-23 14:00:00 → 2025-01-24 14:59:59',
        '- **Key**: Work key (opencode.db)',
        '',
        '##### 🪙 Quota Limits',
        '',
        '| Window | Used | Resets In |',
        '|---|---|---|',
        `| ⏱️ 5h | 4,050,000 / 10,000,000 tokens (40.5%) | 3h 42m (${clock(RESET_5H)}) |`,
        `| 📅 Weekly | 52,000 / 100,000 tokens (52.0%) | 4d 12h (${day(RESET_WEEKLY)}) |`,
        '| 🔌 MCP (1 Month) | 123 / 1,000 calls (12.3%) | — |',
        '',
        '##### 🔧 MCP Tool Breakdown',
        '',
        '| Tool | Calls |',
        '|---|---|',
        '| Network Searches | 100 |',
        '| Web Reads | 20 |',
        '| ZRead Calls | 3 |',
        '',
        '##### 🤖 Model Usage (24h)',
        '',
        '| Model | Tokens | Calls |',
        '|---|---|---|',
        '| Total | 12,500,000 | 1,234 |',
        '| GLM-5.4 | 10,000,000 | — |',
        '| GLM-5.3-Flash | 2,500,000 | — |',
        '',
        '##### 🛠️ Tool Usage (24h)',
        '',
        '| Tool | Count |',
        '|---|---|',
        '| Network Searches | 5,678 |',
        '| Web Reads | 2,345 |',
        '| ZRead Calls | 890 |'
      ].join('\n')
    )
  })

  it('names the unit of each window after the limit type the API sent', () => {
    const report = markdownReport([usage('Work key', { quota: CREDIT, models: { tokens: 236871375, calls: 523, tokensFromModels: false, models: [] } })])

    assert.ok(report.includes('| ⏱️ 5h | 7,507 / 28,000 credits (26.8%) |'))
    assert.ok(report.includes('| 📅 Weekly | 53,432 / 140,000 credits (38.2%) |'))
    assert.ok(report.includes('| Total | 236,871,375 | 523 |'))
    // The plan has no monthly MCP allowance, so no such table is invented.
    assert.ok(!report.includes('MCP Tool Breakdown'))
    // Token totals are never divided by a credit allowance.
    assert.ok(!report.includes('% of'))
  })

  it('keeps a window type it does not know, with its raw codes', () => {
    const quota: QuotaData = {
      windows: [...CREDIT.windows, window({ name: 'usage(unit=2, number=30)', unit: 'TOOL_LIMIT', used: 35, allowance: 500, percentage: 7 })]
    }
    const report = markdownReport([usage('Work key', { quota })])

    assert.ok(report.includes('| usage(unit=2, number=30) | 35 / 500 TOOL_LIMIT (7.0%) | — |'))
  })

  it('marks a token total that was added up from the models', () => {
    const report = markdownReport([usage('Work key', { models: { tokens: 500, calls: 12, tokensFromModels: true, models: [{ name: 'a', tokens: 300 }, { name: 'b', tokens: 200 }] } })])

    assert.ok(report.includes('| Total | 500 (sum over models) | 12 |'))
  })

  it('says so where the API gave nothing', () => {
    const report = markdownReport([usage('Work key', { quota: { windows: [] }, models: { tokens: null, calls: null, tokensFromModels: false, models: [] }, tools: { tools: [] } })])

    assert.ok(report.includes('| No quota windows reported | — | — |'))
    assert.ok(report.includes('| No model usage data available | — | — |'))
    assert.ok(report.includes('| No tool usage data available | — |'))
  })

  it('starts with a summary when several keys are stored, one row and one column per window', () => {
    const rejectedKey = new UsageError('API Returned Error', 'The Z.ai monitoring API rejected the request.', { Code: '1000' })
    const rejected = usage('Old key', { quota: rejectedKey, models: rejectedKey, tools: rejectedKey })
    const report = markdownReport([usage('Work key'), usage('Spare key', { quota: CREDIT }), rejected])

    assert.ok(report.includes('##### 🔑 Usage by API Key (3 keys)'))
    assert.ok(report.includes('| Key | Status | Plan | 5h | Weekly | MCP (1 Month) | Tokens (24h) | Calls (24h) |'))
    assert.ok(report.includes('| Work key | active | Pro | 40.5% | 52.0% | 12.3% | 12,500,000 | 1,234 |'))
    assert.ok(report.includes('| Spare key | active | Max | 26.8% | 38.2% | — | 12,500,000 | 1,234 |'))
    assert.ok(report.includes('| Old key | active | ⚠️ API Returned Error | — | — | — | — | — |'))
    // The summary comes first, then the key OpenCode is using, then the other keys.
    assert.ok(report.indexOf('Usage by API Key') < report.indexOf('##### 🪙 Quota Limits'))
    assert.ok(report.includes('#### 🔑 Spare key (active, opencode.db)\n\n##### 🪙 Quota Limits'))
    assert.ok(report.includes('#### 🔑 Old key (active, opencode.db)\n\n### ⚠️ API Returned Error'))
    // The secrets themselves never reach the report.
    assert.ok(!report.includes('secret-'))
  })

  it('shows a key status and numbers keys that share a label', () => {
    const report = markdownReport([
      usage('Plan', { credentials: credentials('Plan', { active: true }) }),
      usage('Plan', { credentials: credentials('Plan', { active: false, source: 'auth.json' }), quota: CREDIT })
    ])

    assert.ok(report.includes('| Plan | active | Pro | 40.5% | 52.0% | 12.3% |'))
    assert.ok(report.includes('| Plan (2) | inactive | Max | 26.8% | 38.2% | — |'))
    assert.ok(report.includes('#### 🔑 Plan (2) (inactive, auth.json)'))
  })

  it('reports a failed endpoint in the cells it belongs to and once in the key part', () => {
    const failure = new UsageError('Server Error', 'Server error. Please try again later.', { Status: '503' }, ['Try again later.'])
    const report = markdownReport([usage('Work key'), usage('Spare key', { models: failure })])

    assert.ok(report.includes('| Spare key | active | Pro | 40.5% | 52.0% | 12.3% | ⚠️ Server Error | — |'), report)
    assert.strictEqual(count(report, '### ⚠️ Server Error'), 1)
    // The healthy key keeps its model table.
    assert.strictEqual(count(report, '##### 🤖 Model Usage (24h)'), 1)
  })

  it('shows the error of a rejected key instead of empty tables', () => {
    const failure = new UsageError('Authentication Failed', 'Authentication failed. Please check your credentials.', { Status: '401' })
    const report = markdownReport([usage('Work key', { quota: failure, models: failure, tools: failure })])

    assert.ok(report.includes('### ⚠️ Authentication Failed'))
    assert.ok(!report.includes('No quota windows reported'))
    assert.ok(!report.includes('Tool Usage'))
  })
})

describe('textReport', () => {
  const realNow = Date.now
  beforeEach(() => {
    Date.now = () => NOW.getTime()
  })
  afterEach(() => {
    Date.now = realNow
  })

  it('gives no lines without keys', () => {
    assert.deepStrictEqual(textReport([]), [])
  })

  it('holds the same content as the Markdown report, as aligned plain text', () => {
    const lines = textReport([usage('Work key'), usage('Spare key', { quota: CREDIT })])

    assert.deepStrictEqual(lines.slice(0, 6), [
      'Z.ai GLM Coding Plan — Pro',
      '',
      'Platform  Z.AI',
      'Period    2025-01-23 14:00:00 -> 2025-01-24 14:59:59',
      'Key       Work key (opencode.db)',
      ''
    ])
    // The table that follows a heading: every row as wide as the header, and
    // every cell where the header of its column starts.
    const tableAfter = (heading: string): string[] => {
      const start = lines.indexOf(heading) + 2
      return lines.slice(start, lines.indexOf('', start))
    }
    const firstCells = (table: string[]): string[] => table.map((line) => line.trim().split(/\s{2,}/)[0].replace(/─+/, '─'))
    const quota = tableAfter('Quota Limits')
    assert.deepStrictEqual(firstCells(quota), ['Window', '─', '5h', 'Weekly', 'MCP (1 Month)'])
    assert.ok(quota[2].includes('4,050,000 / 10,000,000 tokens (40.5%)'))
    assert.ok(quota[2].includes(`3h 42m (${clock(RESET_5H)})`))
    assert.ok(quota[3].includes('52,000 / 100,000 tokens (52.0%)'))

    const models = tableAfter('Model Usage (24h)')
    assert.deepStrictEqual(firstCells(models), ['Model', '─', 'Total', 'GLM-5.4', 'GLM-5.3-Flash'])

    // Cells are separated by two spaces and no cell holds two spaces in a row,
    // so equal widths and equal cell counts mean that the columns line up.
    for (const table of [quota, models, tableAfter('Tool Usage (24h)'), tableAfter('Usage by API Key (2 keys)')]) {
      assert.strictEqual(new Set(table.map((line) => line.length)).size, 1, table.join('\n'))
      const cells = table[0].trim().split(/\s{2,}/).length
      for (const line of table) assert.strictEqual(line.trim().split(/\s{2,}/).length, cells, line)
    }

    assert.ok(lines.includes('Spare key (active, opencode.db)'))
    assert.ok(lines.some((line) => /Network Searches\s{2,}100/.test(line)))
    assert.ok(lines.some((line) => /ZRead Calls\s{2,}890/.test(line)))
    assert.ok(!lines.join('\n').includes('secret-'), 'The keys themselves never reach the report')
  })

  it('shows errors as text blocks', () => {
    const failure = new UsageError('API Returned Error', 'The Z.ai monitoring API rejected the request.', { Code: '1000' })
    const lines = textReport([usage('Old key', { quota: failure, models: failure, tools: failure })])

    assert.deepStrictEqual(lines.slice(-5), [
      'Key       Old key (opencode.db)',
      '',
      '⚠️ API Returned Error',
      '  Code: 1000',
      '  The Z.ai monitoring API rejected the request.'
    ])
  })
})

describe('footerMeter', () => {
  const realNow = Date.now
  beforeEach(() => {
    Date.now = () => NOW.getTime()
  })
  afterEach(() => {
    Date.now = realNow
  })

  it('is nothing while there is no key to show', () => {
    assert.strictEqual(footerMeter(undefined), null)
  })

  it('reads full when nothing is used in any window', () => {
    const unused: QuotaData = {
      windows: [
        window({ used: 0, allowance: 28000, resetsAt: RESET_5H }),
        window({ name: 'Weekly', used: 0, allowance: 140000, percentage: 0, resetsAt: RESET_WEEKLY })
      ]
    }
    assert.deepStrictEqual(footerMeter(usage('Work key', { quota: unused })), { text: 'Z.ai full', tone: 'ok' })
  })

  it('shows the share used in the short and in the weekly window, each with its reset countdown', () => {
    assert.deepStrictEqual(footerMeter(usage('Work key', { quota: CREDIT })), {
      text: 'Z.ai 5h 26.8% (3h 42m) | Weekly 38.2% (4d 12h)',
      tone: 'ok'
    })
  })

  it('turns yellow and red as the short window runs out', () => {
    const withUsed = (used: number) => usage('Work key', { quota: { windows: [window({ used, allowance: 1000 })] } })
    assert.strictEqual(footerMeter(withUsed(699)).tone, 'ok')
    assert.strictEqual(footerMeter(withUsed(700)).tone, 'warn')
    assert.strictEqual(footerMeter(withUsed(900)).tone, 'critical')
    // Without amounts the share of the API decides.
    assert.strictEqual(footerMeter(usage('Work key', { quota: { windows: [window({ percentage: 95 })] } })).tone, 'critical')
  })

  it('shows the share of the API and no countdown when the response has neither amounts nor reset time', () => {
    assert.deepStrictEqual(footerMeter(usage('Work key', { quota: { windows: [window({ percentage: 8 })] } })), { text: 'Z.ai 5h 8.0%', tone: 'ok' })
  })

  it('skips the monthly MCP pool and says so when there is no window at all', () => {
    const mcpOnly = { windows: [TOKEN.windows[2]] }
    assert.deepStrictEqual(footerMeter(usage('Work key', { quota: mcpOnly })), { text: 'Z.ai MCP (1 Month) 12.3%', tone: 'ok' })
    assert.deepStrictEqual(footerMeter(usage('Work key', { quota: { windows: [] } })), { text: 'Z.ai: no quota windows reported', tone: 'ok' })
  })

  it('shows the failure of the key in red', () => {
    assert.deepStrictEqual(footerMeter(usage('Work key', { quota: NO_CREDENTIALS })), { text: 'Z.ai ⚠️ Credentials Not Found', tone: 'critical' })
  })
})

describe('NO_CREDENTIALS', () => {
  it('tells how to store a key', () => {
    const markdown = NO_CREDENTIALS.toMarkdown()
    assert.ok(markdown.startsWith('### ⚠️ Credentials Not Found'))
    assert.ok(markdown.includes('Please authenticate first'))
    assert.ok(markdown.includes('Run `/connect` command in OpenCode TUI'))
  })
})
