/**
 * Quota model.
 *
 * The API responses are parsed here, once, into a typed snapshot (`KeyUsage`).
 * The report and the status line read the same snapshot; nothing downstream
 * touches the raw responses.
 *
 * Plan-agnostic by design:
 * - Windows and their lengths come from the response (`unit`/`number`); usage
 *   is "used / allowance" in whatever unit the plan uses.
 * - Legacy token-based plans (TOKENS_LIMIT) and credits-based plans
 *   (CREDIT_LIMIT) are handled alike. Nothing is divided by an assumed size.
 * - A limit type this module does not know is kept as it is, never dropped.
 */

import { getEndpoints } from './api/endpoints.js';
import { queryEndpoint } from './api/client.js';
import { getTimeWindow, getTimeWindowQueryParams } from './utils/time-window.js';
import type { TimeWindow } from './utils/time-window.js';
import { getTokenLimitLabel } from './utils/token-limits.js';
import type { Credentials } from './utils/credentials.js';

// ============================================================================
// CONSTANTS
// ============================================================================

export const MCP_LIMIT_LABEL = 'MCP usage(1 Month)';
const TOKEN_LIMIT_TYPE = 'TOKENS_LIMIT';
const CREDIT_LIMIT_TYPE = 'CREDIT_LIMIT';
export const TIME_LIMIT_TYPE = 'TIME_LIMIT';

// Window length codes seen in live responses and in the plan rules
// (a 5-hour limit and a weekly limit). Other codes are shown with their raw values.
const HOUR_UNIT = 3;
const WEEK_UNIT = 6;
export const WEEKLY_WINDOW = 'Weekly';
export const MCP_WINDOW = 'MCP (1 Month)';

// ============================================================================
// TYPES
// ============================================================================

/**
 * Quota limit item from API response, after normalization
 */
export interface QuotaLimitItem {
  type: string;
  rawType?: string;
  unit?: number;
  number?: number;
  percentage: number;
  currentValue?: number;
  total?: number;
  remaining?: number;
  usageDetails?: unknown;
  nextResetTime?: number; // Unix timestamp in milliseconds
}

/**
 * Processed quota limit response
 */
export interface ProcessedQuotaLimit {
  limits?: QuotaLimitItem[];
  [key: string]: unknown;
}

/**
 * Everything learned about one API key in one run
 */
export interface KeyUsage {
  credentials: Credentials;
  startTime: string;
  endTime: string;
  quotaData: ProcessedQuotaLimit | null;
  modelData: Record<string, unknown> | null;
  toolData: Record<string, unknown> | null;
  /** Markdown error of the first endpoint that failed for this key */
  error: string | null;
}

/**
 * 24h totals of the model-usage response
 */
export interface ModelUsageTotals {
  tokens: number | null;
  calls: number | null;
  /** True when the API total read zero and the per-model tokens were added up instead */
  tokensFromModels: boolean;
}

// ============================================================================
// VALUES
// ============================================================================

export function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// ============================================================================
// RESPONSE PROCESSING
// ============================================================================

/**
 * Normalize every limit of a quota response.
 *
 * Known usage windows (TOKENS_LIMIT / CREDIT_LIMIT) and the monthly MCP pool
 * (TIME_LIMIT) get a stable `type`; any other type is kept as it is so a new
 * plan's limits are still rendered. Absolute amounts are copied under their
 * report names (`usage` is the allowance, `currentValue` the spend).
 * @param data - Raw API response
 * @returns Processed response with normalized limits
 */
export function processQuotaLimit(data: unknown): ProcessedQuotaLimit {
  const result = { ...(data as Record<string, unknown>) } as ProcessedQuotaLimit;
  if (!Array.isArray(result.limits)) {
    return result;
  }
  const amount = (value: unknown): number | undefined => asNumber(value) ?? undefined;
  result.limits = result.limits.map((item) => {
    if (typeof item !== 'object' || item === null) {
      return item;
    }
    const limit = item as unknown as Record<string, unknown>;
    const usageWindow = limit.type === TOKEN_LIMIT_TYPE || limit.type === CREDIT_LIMIT_TYPE;
    const mcpWindow = limit.type === TIME_LIMIT_TYPE;
    return {
      type: usageWindow ? getTokenLimitLabel(limit) : mcpWindow ? MCP_LIMIT_LABEL : String(limit.type ?? 'Unknown'),
      rawType: typeof limit.type === 'string' ? limit.type : undefined,
      unit: amount(limit.unit),
      number: amount(limit.number),
      percentage: amount(limit.percentage) ?? 0,
      currentValue: amount(limit.currentValue),
      total: amount(limit.usage),
      remaining: amount(limit.remaining),
      nextResetTime: amount(limit.nextResetTime),
      usageDetails: Array.isArray(limit.usageDetails) ? limit.usageDetails : undefined
    };
  });
  return result;
}

export function isMcpWindow(limit: QuotaLimitItem): boolean {
  return limit.rawType === TIME_LIMIT_TYPE || limit.type === MCP_LIMIT_LABEL;
}

/**
 * Short name of a limit's window, built from the response so it fits any plan.
 * Hours and weeks are decoded; anything else keeps its raw codes.
 */
export function getWindowName(limit: QuotaLimitItem): string {
  if (isMcpWindow(limit)) {
    return MCP_WINDOW;
  }
  if (limit.unit === HOUR_UNIT && typeof limit.number === 'number') {
    return `${limit.number}h`;
  }
  if (limit.unit === WEEK_UNIT && (limit.number === undefined || limit.number === 1)) {
    return WEEKLY_WINDOW;
  }
  if (typeof limit.unit === 'number' && typeof limit.number === 'number') {
    return `usage(unit=${limit.unit}, number=${limit.number})`;
  }
  return limit.type || 'Unknown';
}

/**
 * The limits of a key, in the order the API lists them; empty without data.
 */
export function getLimits(usage: Pick<KeyUsage, 'quotaData'>): QuotaLimitItem[] {
  return usage.quotaData?.limits ?? [];
}

/**
 * The limit of a given window name, or undefined when the key has no such window.
 */
export function findLimit(usage: Pick<KeyUsage, 'quotaData'>, windowName: string): QuotaLimitItem | undefined {
  return getLimits(usage).find((limit) => getWindowName(limit) === windowName);
}

/**
 * The short usage window of a plan: the first one that is not the MCP pool.
 */
export function getCurrentWindowLimit(usage: Pick<KeyUsage, 'quotaData'>): QuotaLimitItem | undefined {
  return getLimits(usage).find((limit) => !isMcpWindow(limit));
}

/**
 * Share of a window that is used. Exact when the response carries absolute
 * amounts (the API's own `percentage` is a floored integer), else that integer.
 */
export function getUsedPercentage(limit: QuotaLimitItem): number {
  if (typeof limit.currentValue === 'number' && typeof limit.total === 'number' && limit.total > 0) {
    return (limit.currentValue / limit.total) * 100;
  }
  return typeof limit.percentage === 'number' ? limit.percentage : 0;
}

/**
 * 24h tokens and calls of the model-usage response.
 *
 * When the API total for tokens reads zero while the per-model list carries
 * tokens, the per-model tokens are added up instead, and `tokensFromModels`
 * says so.
 */
export function readModelUsageTotals(modelData: Record<string, unknown> | null): ModelUsageTotals {
  const totalUsage = modelData?.totalUsage as Record<string, unknown> | undefined;
  const tokens = asNumber(totalUsage?.totalTokensUsage);
  const calls = asNumber(totalUsage?.totalModelCallCount);
  if (tokens !== null && tokens > 0) {
    return { tokens, calls, tokensFromModels: false };
  }
  if (Array.isArray(totalUsage?.modelSummaryList)) {
    const sum = (totalUsage.modelSummaryList as Record<string, unknown>[])
      .map((model) => asNumber(model.totalTokens) ?? 0)
      .reduce((total, value) => total + value, 0);
    if (sum > 0) {
      return { tokens: sum, calls, tokensFromModels: true };
    }
  }
  return { tokens, calls, tokensFromModels: false };
}

/**
 * True when every endpoint failed for a key, so there is nothing to tabulate.
 */
export function isTotalFailure(usage: KeyUsage): boolean {
  return usage.error !== null && !usage.quotaData && !usage.modelData && !usage.toolData;
}

// ============================================================================
// QUERYING
// ============================================================================

/**
 * Query the three usage endpoints with one key.
 * A failing endpoint must not hide the others: its error is remembered for the
 * per-key summary and the missing data renders as absent.
 * @param credentials - API credentials
 * @param timeWindow - Report period shared by all keys
 * @param queryParams - Encoded `startTime`/`endTime` for the usage endpoints
 * @returns Everything learned about the key
 */
export async function queryKeyUsage(
  credentials: Credentials,
  timeWindow: TimeWindow = getTimeWindow(),
  queryParams: string = getTimeWindowQueryParams()
): Promise<KeyUsage> {
  const endpoints = getEndpoints(credentials.platform);
  let error: string | null = null;
  const captureError = (cause: unknown): null => {
    error ??= cause instanceof Error ? cause.message : String(cause);
    return null;
  };

  const [quotaResponse, modelResponse, toolResponse] = await Promise.all([
    queryEndpoint(endpoints, credentials.token, 'quotaLimit').catch(captureError),
    queryEndpoint(endpoints, credentials.token, 'modelUsage', queryParams).catch(captureError),
    queryEndpoint(endpoints, credentials.token, 'toolUsage', queryParams).catch(captureError)
  ]);

  return {
    credentials,
    startTime: timeWindow.startTime,
    endTime: timeWindow.endTime,
    quotaData: quotaResponse ? processQuotaLimit(quotaResponse.data) : null,
    modelData: modelResponse ? ((modelResponse.data || modelResponse) as Record<string, unknown>) : null,
    toolData: toolResponse ? ((toolResponse.data || toolResponse) as Record<string, unknown>) : null,
    error
  };
}

/**
 * Query every key at the same time over one shared period: the result waits
 * for the slowest key, not for the sum of them. The order of `credentials` is
 * kept whatever the order of the answers was.
 * @param credentials - Keys to query, the current key first
 * @returns One snapshot per key, same order as `credentials`
 */
export async function queryAllKeys(credentials: Credentials[]): Promise<KeyUsage[]> {
  const timeWindow = getTimeWindow();
  const queryParams = getTimeWindowQueryParams();
  return Promise.all(credentials.map((credential) => queryKeyUsage(credential, timeWindow, queryParams)));
}
