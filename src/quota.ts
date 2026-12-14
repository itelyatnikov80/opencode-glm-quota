/**
 * Quota model.
 *
 * The API answers are parsed here, once, into a typed snapshot (`KeyUsage`).
 * The reports and the footer meter read that snapshot; nothing downstream
 * touches the raw responses.
 *
 * Plan-agnostic by design:
 * - Windows and their lengths come from the response (`unit`/`number`); usage
 *   is "used / allowance" in whatever unit the plan uses.
 * - Credits-based plans (`CREDIT_LIMIT`) and legacy token plans (`TOKENS_LIMIT`)
 *   are handled alike. Nothing is divided by an assumed size.
 * - A limit type this module does not know is kept as it is, never dropped.
 */
import { getJson, ORIGINS } from './api.js'
import type { Credentials } from './credentials.js'
import { toUsageError, UsageError } from './errors.js'
import { isRecord, numberOr } from './values.js'

export interface QuotaWindow {
  /** Built from the response: `5h`, `Weekly`, `MCP (1 Month)`, else the raw codes */
  name: string
  /** What `used` and `allowance` count, named after the limit type: credits, tokens, calls */
  unit: string
  /** Spent in the window; absent when the response has only `percentage` */
  used?: number
  /** What the plan allows in the window */
  allowance?: number
  /** The share the API computed, an integer rounded down; read only when the amounts are missing */
  percentage: number
  /** When the window starts over, Unix milliseconds; the monthly MCP pool has none */
  resetsAt?: number
  /** Of the monthly MCP pool: what each tool used */
  tools?: { tool: string; usage: number }[]
}

export interface QuotaData {
  /** The plan tier as the API names it: `lite`, `pro`, `max`, … */
  level?: string
  windows: QuotaWindow[]
}

export interface ModelUsage {
  tokens: number | null
  calls: number | null
  /** True when the API total read zero and the per-model tokens were added up instead */
  tokensFromModels: boolean
  models: { name: string; tokens: number | null }[]
}

export interface ToolUsage {
  tools: { name: string; count: number | null }[]
}

/**
 * Everything learned about one key in one run. Each endpoint either delivered
 * its data or failed; one failure never hides the data of the others.
 */
export interface KeyUsage {
  credentials: Credentials
  /** Start and end of the 24 hours the usage endpoints were asked about, `yyyy-MM-dd HH:mm:ss` */
  period: [string, string]
  quota: QuotaData | UsageError
  models: ModelUsage | UsageError
  tools: ToolUsage | UsageError
}

const USAGE_PATH = '/api/monitor/usage'
export const MCP_WINDOW = 'MCP (1 Month)'
export const WEEKLY_WINDOW = 'Weekly'
// Window length codes seen in live responses. Other codes are shown with their raw values.
const HOUR_UNIT = 3
const WEEK_UNIT = 6

const UNIT_BY_TYPE: Record<string, string> = { CREDIT_LIMIT: 'credits', TOKENS_LIMIT: 'tokens', TIME_LIMIT: 'calls' }

/** `search-prime`, `web-reader` and `zread` are the MCP tools of the plan; the API names them by code. */
const TOOL_BY_CODE: Record<string, string> = {
  'search-prime': 'Network Searches',
  'web-reader': 'Web Reads',
  zread: 'ZRead Calls',
  totalNetworkSearchCount: 'Network Searches',
  totalWebReadMcpCount: 'Web Reads',
  totalZreadMcpCount: 'ZRead Calls'
}

// ============================================================================
// VALUES
// ============================================================================

/** The used share of a window: exact from the absolute amounts, else the rounded integer of the API. */
export function usedShare(window: QuotaWindow): number {
  const { used, allowance, percentage } = window
  return used !== undefined && allowance !== undefined && allowance > 0 ? (used / allowance) * 100 : percentage
}

/** The monthly MCP pool is the one window that is not a usage window. */
export function isMcpWindow(window: QuotaWindow): boolean {
  return window.name === MCP_WINDOW
}

/** The failure of an endpoint result, or undefined when it delivered data. */
export function failureOf(result: unknown): UsageError | undefined {
  return result instanceof UsageError ? result : undefined
}

/** The data of an endpoint result, or undefined when it failed. */
export function dataOf<T>(result: T | UsageError): T | undefined {
  return result instanceof UsageError ? undefined : (result as T)
}

/**
 * The 24 hours that end with the current hour, the way the usage endpoints
 * take them: yesterday at the current hour to the end of the current hour.
 * @param now - Current time
 * @returns Start and end as `yyyy-MM-dd HH:mm:ss`, and the encoded query string
 */
export function reportPeriod(now = new Date()): { start: string; end: string; query: string } {
  const pad = (value: number): string => String(value).padStart(2, '0')
  const stamp = (date: Date): string =>
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  const start = stamp(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, now.getHours(), 0, 0, 0))
  const end = stamp(new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), 59, 59, 59))
  return { start, end, query: `startTime=${encodeURIComponent(start)}&endTime=${encodeURIComponent(end)}` }
}

// ============================================================================
// RESPONSES
// ============================================================================

/** The name of a window from its codes: hours and weeks are decoded, anything else keeps the raw values. */
function windowName(limit: Record<string, unknown>): string {
  const { unit, number } = limit
  if (limit.type === 'TIME_LIMIT') return MCP_WINDOW
  if (unit === HOUR_UNIT && typeof number === 'number') return `${number}h`
  if (unit === WEEK_UNIT && (number === undefined || number === 1)) return WEEKLY_WINDOW
  if (typeof unit === 'number' && typeof number === 'number') return `usage(unit=${unit}, number=${number})`
  return String(limit.type ?? 'Unknown')
}

function parseWindow(limit: Record<string, unknown>): QuotaWindow {
  const name = windowName(limit)
  const type = String(limit.type ?? 'Unknown')
  const used = numberOr(limit.currentValue)
  const allowance = numberOr(limit.usage)
  const resetsAt = numberOr(limit.nextResetTime)
  const tools = Array.isArray(limit.usageDetails) ? limit.usageDetails.filter(isRecord) : undefined
  return {
    name,
    unit: UNIT_BY_TYPE[type] ?? type,
    percentage: numberOr(limit.percentage) ?? 0,
    ...(used !== undefined && { used }),
    ...(allowance !== undefined && { allowance }),
    ...(resetsAt !== undefined && { resetsAt }),
    ...(tools && { tools: tools.map((detail) => ({ tool: TOOL_BY_CODE[String(detail.modelCode)] ?? String(detail.modelCode), usage: numberOr(detail.usage) ?? 0 })) })
  }
}

function parseQuota(data: unknown): QuotaData {
  const quota: Record<string, unknown> = isRecord(data) ? data : {}
  return {
    level: typeof quota.level === 'string' ? quota.level : undefined,
    windows: Array.isArray(quota.limits) ? quota.limits.filter(isRecord).map(parseWindow) : []
  }
}

function totalUsageOf(data: unknown): Record<string, unknown> {
  return isRecord(data) && isRecord(data.totalUsage) ? data.totalUsage : {}
}

function parseModels(data: unknown): ModelUsage {
  const usage = totalUsageOf(data)
  const models = Array.isArray(usage.modelSummaryList)
    ? usage.modelSummaryList.filter(isRecord).map((model) => ({ name: String(model.modelName ?? 'Unknown'), tokens: numberOr(model.totalTokens) ?? null }))
    : []
  const tokens = numberOr(usage.totalTokensUsage) ?? null
  const calls = numberOr(usage.totalModelCallCount) ?? null
  // The API total can read zero while the models carry tokens: their sum is the total then.
  const sum = models.reduce((total, model) => total + (model.tokens ?? 0), 0)
  return tokens === 0 && sum > 0 ? { tokens: sum, calls, tokensFromModels: true, models } : { tokens, calls, tokensFromModels: false, models }
}

function parseTools(data: unknown): ToolUsage {
  const usage = totalUsageOf(data)
  return { tools: ['totalNetworkSearchCount', 'totalWebReadMcpCount', 'totalZreadMcpCount'].map((counter) => ({ name: TOOL_BY_CODE[counter], count: numberOr(usage[counter]) ?? null })) }
}

// ============================================================================
// QUERYING
// ============================================================================

/** Runs one request and keeps its failure apart from the results of the others. */
async function settle<T>(request: Promise<T>): Promise<T | UsageError> {
  try {
    return await request
  } catch (error) {
    return toUsageError(error)
  }
}

/** The URL of one usage endpoint, on the host of the platform of the key. */
function usageUrl(credentials: Credentials, endpoint: string, query = ''): string {
  return `${ORIGINS[credentials.platform]}${USAGE_PATH}/${endpoint}${query ? `?${query}` : ''}`
}

/** Queries the three usage endpoints with one key; every endpoint either delivers its data or fails on its own. */
async function queryKeyUsage(credentials: Credentials, now = new Date()): Promise<KeyUsage> {
  const period = reportPeriod(now)
  const get = (endpoint: string, query = ''): Promise<unknown> => getJson(usageUrl(credentials, endpoint, query), credentials.token)

  const [quota, models, tools] = await Promise.all([
    settle(get('quota/limit').then(parseQuota)),
    settle(get('model-usage', period.query).then(parseModels)),
    settle(get('tool-usage', period.query).then(parseTools))
  ])

  return { credentials, period: [period.start, period.end], quota, models, tools }
}

/**
 * Read the quota of one key alone. One request: what the footer meter needs
 * between two full reports.
 * @param credentials - The key and the platform it belongs to
 * @returns The quota windows, or the failure of the request
 */
export async function readQuota(credentials: Credentials): Promise<QuotaData | UsageError> {
  return settle(getJson(usageUrl(credentials, 'quota/limit'), credentials.token).then(parseQuota))
}

/**
 * Query every key at the same time over one shared period: the result waits
 * for the slowest key, not for the sum of them. The order of `credentials` is
 * kept whatever the order of the answers was.
 * @param credentials - Keys to query, the key in use first
 * @param now - End of the 24 hours asked about
 * @returns One snapshot per key, same order as `credentials`
 */
export function queryAllKeys(credentials: Credentials[], now = new Date()): Promise<KeyUsage[]> {
  return Promise.all(credentials.map((credential) => queryKeyUsage(credential, now)))
}
