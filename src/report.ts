/**
 * The reports.
 *
 * Pure functions of the quota snapshot (`KeyUsage[]` from quota.ts); the only
 * outside input is the current time, for the reset countdowns. Every key's
 * part is built once as blocks (a table or a failure) and then printed as
 * Markdown for the `glm_quota` tool or as plain text for the terminal dialog.
 * `footerMeter` is the one line the terminal footers show.
 */
import { platformName } from './api.js'
import type { Credentials } from './credentials.js'
import { UsageError } from './errors.js'
import { dataOf, failureOf, isMcpWindow, MCP_WINDOW, usedShare, WEEKLY_WINDOW } from './quota.js'
import type { KeyUsage, QuotaData, QuotaWindow } from './quota.js'

type Tone = 'ok' | 'warn' | 'critical'
type Table = { heading: string; columns: string[]; rows: string[][] }
type Block = Table | UsageError

const DAY_IN_MINUTES = 24 * 60
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// ============================================================================
// SMALL PIECES
// ============================================================================

const formatNumber = (value: number): string => value.toLocaleString('en-US')
const formatShare = (share: number): string => `${share.toFixed(1)}%`
const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase()
const keyStatus = (credentials: Credentials): string => (credentials.active === false ? 'inactive' : 'active')

/** Whole minutes until a reset time, or null when it is missing or has passed. */
function minutesUntil(resetTime: number | undefined, now: number): number | null {
  return typeof resetTime === 'number' && resetTime > now ? Math.floor((resetTime - now) / 60_000) : null
}

/** `3h 42m` below a day, `4d 12h` from a day on. */
function formatCountdown(totalMinutes: number): string {
  return totalMinutes >= DAY_IN_MINUTES
    ? `${Math.floor(totalMinutes / DAY_IN_MINUTES)}d ${Math.floor((totalMinutes % DAY_IN_MINUTES) / 60)}h`
    : `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`
}

/** The local clock time of a reset, with the weekday from a day on: `Sat 15:10`. */
function formatClock(resetTime: number, minutes: number): string {
  const date = new Date(resetTime)
  const clock = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  return minutes >= DAY_IN_MINUTES ? `${DAY_NAMES[date.getDay()]} ${clock}` : clock
}

/** `7,507 / 28,000 credits (26.8%)`, or the share alone when the response has no amounts. */
function formatUsed(window: QuotaWindow): string {
  const share = formatShare(usedShare(window))
  return window.used !== undefined && window.allowance !== undefined
    ? `${formatNumber(window.used)} / ${formatNumber(window.allowance)} ${window.unit} (${share})`
    : share
}

/** `3h 42m (18:15)`, `4d 12h (Sat 15:10)`, or `—` without a reset time. */
function formatReset(window: QuotaWindow): string {
  const minutes = minutesUntil(window.resetsAt, Date.now())
  return minutes === null ? '—' : `${formatCountdown(minutes)} (${formatClock(window.resetsAt as number, minutes)})`
}

/** Keep rows distinguishable when several keys carry the same label. */
function uniqueLabels(labels: string[]): string[] {
  const seen = new Map<string, number>()
  return labels.map((label) => {
    const count = (seen.get(label) ?? 0) + 1
    seen.set(label, count)
    return count === 1 ? label : `${label} (${count})`
  })
}

// ============================================================================
// BLOCKS OF A KEY
// ============================================================================

/** One row per key and one column per window any of them reports. */
function summaryTable(usages: KeyUsage[], labels: string[]): Table {
  const names = [...new Set(usages.flatMap((usage) => dataOf(usage.quota)?.windows.map((window) => window.name) ?? []))]
  return {
    heading: `Usage by API Key (${usages.length} keys)`,
    columns: ['Key', 'Status', 'Plan', ...names, 'Tokens (24h)', 'Calls (24h)'],
    rows: usages.map((usage, index) => {
      const quota = dataOf(usage.quota)
      const quotaFailure = failureOf(usage.quota)
      const modelFailure = failureOf(usage.models)
      // The same failure at every endpoint is named once, in the plan column.
      const modelsFailed = modelFailure !== undefined && modelFailure.title !== quotaFailure?.title
      const share = (name: string): string => {
        const window = quota?.windows.find((candidate) => candidate.name === name)
        return window ? formatShare(usedShare(window)) : '—'
      }
      return [
        labels[index],
        keyStatus(usage.credentials),
        quotaFailure ? `⚠️ ${quotaFailure.title}` : quota?.level ? capitalize(quota.level) : '—',
        ...names.map(quotaFailure ? (): string => '—' : share),
        modelFailure ? (modelsFailed ? `⚠️ ${modelFailure.title}` : '—') : formatCount(usage.models),
        modelFailure || dataOf(usage.models)?.calls === null ? '—' : formatCount(usage.models, 'calls')
      ]
    })
  }
}

function formatCount(result: KeyUsage['models'], field: 'tokens' | 'calls' = 'tokens'): string {
  const value = dataOf(result)?.[field]
  if (value === undefined || value === null) return '—'
  return formatNumber(value) + (field === 'tokens' && dataOf(result)?.tokensFromModels ? ' (sum over models)' : '')
}

/** The part of one key: each failure once, then a table for every endpoint that delivered data. */
function keyBlocks(usage: KeyUsage): Block[] {
  const failures = [usage.quota, usage.models, usage.tools]
    .map(failureOf)
    .filter(
      (failure, index, all): failure is UsageError =>
        failure !== undefined && all.findIndex((other) => other?.title === failure.title && other.message === failure.message) === index
    )
  const quota = dataOf(usage.quota)
  const models = dataOf(usage.models)
  const tools = dataOf(usage.tools)
  const blocks: Block[] = [...failures]

  if (quota) {
    blocks.push({
      heading: 'Quota Limits',
      columns: ['Window', 'Used', 'Resets In'],
      rows: quota.windows.length
        ? quota.windows.map((window) => [window.name, formatUsed(window), isMcpWindow(window) ? '—' : formatReset(window)])
        : [['No quota windows reported', '—', '—']]
    })
    // The monthly MCP pool is a separate limit that not every plan has.
    const mcpTools = quota.windows.find(isMcpWindow)?.tools
    if (mcpTools?.length) {
      blocks.push({ heading: 'MCP Tool Breakdown', columns: ['Tool', 'Calls'], rows: mcpTools.map(({ tool, usage: used }) => [tool, formatNumber(used)]) })
    }
  }
  if (models) {
    // Token totals stand on their own: the window allowance may be in credits, so a token count is never a share of it.
    blocks.push({
      heading: 'Model Usage (24h)',
      columns: ['Model', 'Tokens', 'Calls'],
      rows:
        models.tokens === null && models.calls === null && models.models.length === 0
          ? [['No model usage data available', '—', '—']]
          : [
              ['Total', formatCount(usage.models), formatCount(usage.models, 'calls')],
              ...models.models.map((model) => [model.name, model.tokens === null ? '—' : formatNumber(model.tokens), '—'])
            ]
    })
  }
  if (tools) {
    blocks.push({
      heading: 'Tool Usage (24h)',
      columns: ['Tool', 'Count'],
      rows: tools.tools.some((tool) => tool.count !== null)
        ? tools.tools.map((tool) => [tool.name, tool.count === null ? '—' : formatNumber(tool.count)])
        : [['No tool usage data available', '—']]
    })
  }
  return blocks
}

// ============================================================================
// MARKDOWN (the glm_quota tool)
// ============================================================================

const SECTION_EMOJI: Record<string, string> = {
  'Usage by API Key': '🔑',
  'Quota Limits': '🪙',
  'MCP Tool Breakdown': '🔧',
  'Model Usage (24h)': '🤖',
  'Tool Usage (24h)': '🛠️'
}
const WINDOW_EMOJI: Record<string, string> = { [WEEKLY_WINDOW]: '📅', [MCP_WINDOW]: '🔌' }

/** `⏱️ 5h`, `📅 Weekly`, `🔌 MCP (1 Month)`; a window this plugin does not know keeps its raw name. */
function windowIcon(name: string): string {
  const icon = WINDOW_EMOJI[name] ?? (/^\d+h$/.test(name) ? '⏱️' : undefined)
  return icon ? `${icon} ${name}` : name
}

/** The Markdown of a table. */
function markdownTable(table: Table): string {
  const first = (name: string): string => (table.heading === 'Quota Limits' ? windowIcon(name) : name)
  const rows = table.rows.map((row) => `| ${[first(row[0]), ...row.slice(1)].join(' | ')} |`)
  return [
    `##### ${SECTION_EMOJI[table.heading.replace(/ \(\d+ keys\)/, '')]} ${table.heading}`,
    '',
    `| ${table.columns.join(' | ')} |`,
    `|${table.columns.map(() => '---').join('|')}|`,
    ...rows
  ].join('\n')
}

function markdownHeader(primary: KeyUsage, label: string): string {
  const level = dataOf(primary.quota)?.level
  return [
    `### 📊 Z.ai GLM Coding Plan${level ? ` — ${capitalize(level)}` : ''}`,
    '',
    `- **Platform**: ${platformName(primary.credentials.platform)}`,
    `- **Period**: ${primary.period[0]} → ${primary.period[1]}`,
    `- **Key**: ${label} (${primary.credentials.source})`
  ].join('\n')
}

/**
 * The Markdown report: header, key summary (with several keys), then the part
 * of every key, the key OpenCode is using first.
 * @param usages - Usage of every key, the key in use first
 * @returns The report; no keys gives an empty string
 */
export function markdownReport(usages: KeyUsage[]): string {
  const [primary, ...others] = usages
  if (!primary) return ''
  const labels = uniqueLabels(usages.map((usage) => usage.credentials.label))
  const parts = [markdownHeader(primary, labels[0])]
  if (others.length > 0) parts.push(markdownTable(summaryTable(usages, labels)))
  parts.push(...keyBlocks(primary).map(markdownBlock))
  others.forEach((usage, index) => {
    parts.push(`#### 🔑 ${labels[index + 1]} (${keyStatus(usage.credentials)}, ${usage.credentials.source})`)
    parts.push(...keyBlocks(usage).map(markdownBlock))
  })
  return parts.join('\n\n')
}

function markdownBlock(block: Block): string {
  return block instanceof UsageError ? block.toMarkdown() : markdownTable(block)
}

// ============================================================================
// PLAIN TEXT (the terminal dialog)
// ============================================================================

function textTable(table: Table): string[] {
  const widths = table.columns.map((column, index) => Math.max(column.length, ...table.rows.map((row) => row[index].length)))
  const line = (cells: string[]): string => `  ${cells.map((cell, index) => cell.padEnd(widths[index])).join('  ')}`
  return [table.heading, '', line(table.columns), line(widths.map((width) => '─'.repeat(width))), ...table.rows.map(line), '']
}

/** The same report as lines of plain text; every table lines up its columns. */
export function textReport(usages: KeyUsage[]): string[] {
  const [primary, ...others] = usages
  if (!primary) return []
  const labels = uniqueLabels(usages.map((usage) => usage.credentials.label))
  const level = dataOf(primary.quota)?.level
  const lines = [
    `Z.ai GLM Coding Plan${level ? ` — ${capitalize(level)}` : ''}`,
    '',
    `Platform  ${platformName(primary.credentials.platform)}`,
    `Period    ${primary.period[0]} -> ${primary.period[1]}`,
    `Key       ${labels[0]} (${primary.credentials.source})`,
    ''
  ]
  const keyPart = (usage: KeyUsage): string[] => [...keyBlocks(usage).flatMap((block) => (block instanceof UsageError ? [...block.toTextLines(), ''] : textTable(block)))]
  if (others.length > 0) lines.push(...textTable(summaryTable(usages, labels)))
  lines.push(...keyPart(primary))
  others.forEach((usage, index) => {
    lines.push(`${labels[index + 1]} (${keyStatus(usage.credentials)}, ${usage.credentials.source})`, '', ...keyPart(usage))
  })
  // Every part ends with a blank line; the report does not.
  return lines.at(-1) === '' ? lines.slice(0, -1) : lines
}

// ============================================================================
// FOOTER METER (the terminal footers)
// ============================================================================

/**
 * One line for the terminal footers: the share used in the short window and
 * in the weekly one of the key in use, each with the time left until it starts
 * over. Nothing is assumed about the plan: the windows are the ones the API reports.
 * @param result - The quota of the key in use, or why it could not be read; undefined while nothing is known yet
 * @returns The line and a tone for its colour, or null to show nothing
 */
export function footerMeter(result: QuotaData | UsageError | undefined): { text: string; tone: Tone } | null {
  if (!result) return null
  if (result instanceof UsageError) return { text: `Z.ai ⚠️ ${result.title}`, tone: 'critical' }
  // The first window that is not the monthly MCP pool is the short one the plan resets every few hours.
  const short = result.windows.find((window) => !isMcpWindow(window)) ?? result.windows[0]
  if (!short) return { text: 'Z.ai: no quota windows reported', tone: 'ok' }
  const weekly = result.windows.find((window) => window.name === WEEKLY_WINDOW && window !== short)
  const windows = [short, ...(weekly ? [weekly] : [])]

  const part = (window: QuotaWindow): string => {
    const minutes = minutesUntil(window.resetsAt, Date.now())
    return `${window.name} ${formatShare(usedShare(window))}${minutes === null ? '' : ` (${formatCountdown(minutes)})`}`
  }
  const remaining = 100 - usedShare(short)
  return {
    text: windows.every((window) => usedShare(window) === 0) ? 'Z.ai full' : `Z.ai ${windows.map(part).join(' | ')}`,
    tone: remaining > 30 ? 'ok' : remaining > 10 ? 'warn' : 'critical'
  }
}
