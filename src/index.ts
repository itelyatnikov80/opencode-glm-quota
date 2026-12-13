/**
 * OpenCode GLM Quota Plugin (V2 plugin API)
 *
 * Query Z.ai GLM Coding Plan usage statistics including quota limits,
 * model usage, and MCP tool usage.
 *
 * V2 notes:
 * - The plugin default-exports `Plugin.define({ id, setup(ctx) })` from
 *   `@opencode/plugin`; V1-style plugin functions do not load in OpenCode V2.
 * - The tool is registered through `ctx.tool.transform` and keeps the name
 *   `glm_quota`, so the existing `/glm_quota` command and the
 *   `glm-quota-exec` agent keep working.
 * - `options: { codemode: true }` also exposes the tool to Code Mode.
 * - Credential discovery lives in `utils/credentials.ts` and reads the
 *   OpenCode v2 SQLite store (opencode.db) first, then auth.json, then env.
 *
 * Plan-agnostic rendering:
 * - Every stored key is queried. With several keys the report starts with a
 *   per-key summary; `allKeys: true` adds a full report for each key.
 * - Windows and their lengths come from the response (`unit`/`number`) and
 *   usage is "used / allowance" in whatever unit the plan uses, so legacy
 *   token-based plans (TOKENS_LIMIT) and credits-based plans (CREDIT_LIMIT)
 *   render the same way. Nothing is divided by an assumed plan size.
 * - A limit type this plugin does not know is shown as-is, never dropped.
 */

import { Plugin } from '@opencode/plugin';
import { getPlatformName } from './api/platforms.js';
import { getEndpoints } from './api/endpoints.js';
import { queryEndpoint } from './api/client.js';
import { getTimeWindow, getTimeWindowQueryParams } from './utils/time-window.js';
import type { TimeWindow } from './utils/time-window.js';
import { formatPercentage, formatProgressLine } from './utils/progress-bar.js';
import {
  KEY_SECTION_PREFIX,
  MAIN_TITLE_PREFIX,
  ROW_EMOJI,
  SECTION_HEADERS
} from './utils/markdown-constants.js';
import { createMarkdownError } from './utils/error-formatter.js';
import { getTokenLimitLabel } from './utils/token-limits.js';
import type { Credentials } from './utils/credentials.js';
import { listCredentials } from './utils/credentials.js';

// ============================================================================
// CONSTANTS
// ============================================================================

const MCP_LIMIT_LABEL = 'MCP usage(1 Month)';
const TOKEN_LIMIT_TYPE = 'TOKENS_LIMIT';
const CREDIT_LIMIT_TYPE = 'CREDIT_LIMIT';
const TIME_LIMIT_TYPE = 'TIME_LIMIT';

// Window length codes seen in live responses and in the plan rules
// (a 5-hour limit and a weekly limit). Other codes are shown with their raw values.
const HOUR_UNIT = 3;
const WEEK_UNIT = 6;
const WEEKLY_WINDOW = 'Weekly';
const MCP_WINDOW = 'MCP (1 Month)';
const MAIN_TITLE = '### 📊 Z.ai GLM Coding Plan';

// ============================================================================
// TYPES
// ============================================================================

/**
 * Quota limit item from API response
 */
interface QuotaLimitItem {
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
interface ProcessedQuotaLimit {
  limits?: QuotaLimitItem[];
  [key: string]: unknown;
}

/**
 * Everything learned about one API key in one run
 */
interface KeyUsage {
  credentials: Credentials;
  startTime: string;
  endTime: string;
  quotaData: ProcessedQuotaLimit | null;
  modelData: Record<string, unknown> | null;
  toolData: Record<string, unknown> | null;
  /** Markdown error of the first endpoint that failed for this key */
  error: string | null;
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
function processQuotaLimit(data: unknown): ProcessedQuotaLimit {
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

// ============================================================================
// OUTPUT FORMATTING
// ============================================================================

/**
 * Format number with thousand separators
 */
function formatNumber(num: number): string {
  return num.toLocaleString('en-US');
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function formatPlanLevel(level: string): string {
  return level.charAt(0).toUpperCase() + level.slice(1).toLowerCase();
}

function formatResetCell(resetTime: number | undefined): string {
  const resetAt = asNumber(resetTime);
  if (resetAt === null) {
    return '—';
  }
  const diffMs = resetAt - Date.now();
  if (diffMs <= 0) {
    return '—';
  }
  const totalMinutes = Math.floor(diffMs / (1000 * 60));
  // Format countdown portion
  let countdown: string;
  if (totalMinutes >= 24 * 60) {
    const totalHours = Math.floor(totalMinutes / 60);
    countdown = `${Math.floor(totalHours / 24)}d ${totalHours % 24}h`;
  } else {
    countdown = `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`;
  }
  // Format local reset time portion (Issue #34: show actual clock time)
  const resetDate = new Date(resetAt);
  const hh = String(resetDate.getHours()).padStart(2, '0');
  const mm = String(resetDate.getMinutes()).padStart(2, '0');
  if (totalMinutes >= 24 * 60) {
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return `${countdown} (${dayNames[resetDate.getDay()]} ${hh}:${mm})`;
  }
  return `${countdown} (${hh}:${mm})`;
}

function formatMarkdownTable(headers: string[], separator: string[], rows: string[][]): string {
  const tableRows = rows.map((row) => `| ${row.join(' | ')} |`);
  return [`| ${headers.join(' | ')} |`, `|${separator.join('|')}|`, ...tableRows].join('\n');
}

function isMcpWindow(limit: QuotaLimitItem): boolean {
  return limit.rawType === TIME_LIMIT_TYPE || limit.type === MCP_LIMIT_LABEL;
}

/**
 * Short name of a limit's window, built from the response so it fits any plan.
 * Hours and weeks are decoded; anything else keeps its raw codes.
 */
function getWindowName(limit: QuotaLimitItem): string {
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

function formatQuotaWindowLabel(limit: QuotaLimitItem): string {
  const name = getWindowName(limit);
  if (name === MCP_WINDOW) {
    return `${ROW_EMOJI.MCP} ${MCP_WINDOW}`;
  }
  if (name === WEEKLY_WINDOW) {
    return `${ROW_EMOJI.WEEKLY} Weekly Window`;
  }
  if (/^\d+h$/.test(name)) {
    return `${ROW_EMOJI.TOKEN} ${name} Window`;
  }
  return name;
}

/**
 * Share of a window that is used. Exact when the response carries absolute
 * amounts (the API's own `percentage` is a floored integer), else that integer.
 */
function getUsedPercentage(limit: QuotaLimitItem): number {
  if (typeof limit.currentValue === 'number' && typeof limit.total === 'number' && limit.total > 0) {
    return (limit.currentValue / limit.total) * 100;
  }
  return typeof limit.percentage === 'number' ? limit.percentage : 0;
}

/**
 * "used / allowance (share)" in the plan's own unit, or just the share when
 * the response has no absolute amounts.
 */
function formatUsageCell(limit: QuotaLimitItem): string {
  const percentage = formatPercentage(getUsedPercentage(limit));
  return typeof limit.currentValue === 'number' && typeof limit.total === 'number'
    ? `${formatNumber(limit.currentValue)} / ${formatNumber(limit.total)} (${percentage})`
    : percentage;
}

function formatAmount(limit: QuotaLimitItem | undefined): string {
  return typeof limit?.currentValue === 'number' && typeof limit.total === 'number'
    ? `**${formatNumber(limit.currentValue)} / ${formatNumber(limit.total)}**`
    : '—';
}

function formatQuotaLimitsTable(quotaData: ProcessedQuotaLimit | null): string {
  const limits = quotaData?.limits ?? [];
  const rows = limits.length
    ? limits.map((limit) => [
        formatQuotaWindowLabel(limit),
        formatUsageCell(limit),
        formatProgressLine(limit.type || 'Unknown', getUsedPercentage(limit)),
        isMcpWindow(limit) ? '—' : formatResetCell(limit.nextResetTime)
      ])
    : [['No quota data available', '—', '—', '—']];
  return formatMarkdownTable(['Window', 'Usage', 'Progress', 'Resets In'], ['--------', '------:', '----------', '-----------'], rows);
}

function formatQuotaUsageTable(quotaData: ProcessedQuotaLimit | null): string {
  const limits = quotaData?.limits ?? [];
  // The first usage window is the short one the plan resets every few hours.
  const current = limits.find((limit) => !isMcpWindow(limit));
  const currentName = current ? getWindowName(current) : 'current window';
  return formatMarkdownTable(['Metric', 'Value'], ['--------', '------:'], [
    [`💰 **Used (${currentName})**`, formatAmount(current)],
    ['🔌 **MCP Used**', formatAmount(limits.find(isMcpWindow))]
  ]);
}

function formatMcpToolLabel(modelCode: string): string {
  if (modelCode === 'search-prime') {
    return '🔍 Network Searches';
  }
  if (modelCode === 'web-reader') {
    return '🌐 Web Reads';
  }
  if (modelCode === 'zread') {
    return '📖 ZRead Calls';
  }
  return modelCode;
}

function formatMcpBreakdownTable(quotaData: ProcessedQuotaLimit | null): string {
  const details = (quotaData?.limits ?? []).find(isMcpWindow)?.usageDetails;
  const entries = Array.isArray(details) ? details : [];
  const rows = entries.length
    ? entries.map((detail) => {
        const entry = (detail ?? {}) as Record<string, unknown>;
        return [formatMcpToolLabel(String(entry.modelCode)), formatNumber(Number(entry.usage))];
      })
    : [['No MCP data available', '—']];
  return formatMarkdownTable(['Tool', 'Count'], ['------', '------:'], rows);
}

function formatModelUsageTable(modelData: Record<string, unknown> | null, detailed: boolean): string {
  const totalUsage = modelData?.totalUsage as Record<string, unknown> | undefined;
  const rows: string[][] = [];
  const tokens = asNumber(totalUsage?.totalTokensUsage);
  const calls = asNumber(totalUsage?.totalModelCallCount);
  // Token totals stand on their own: the window allowance may be in credits,
  // so a token count is never presented as a share of it.
  if (tokens !== null) {
    rows.push(['🔢 Total Tokens (24h)', formatNumber(tokens)]);
  }
  if (calls !== null) {
    rows.push(['📞 Total Calls (24h)', formatNumber(calls)]);
  }
  if (detailed && Array.isArray(totalUsage?.modelSummaryList)) {
    for (const model of totalUsage.modelSummaryList as Record<string, unknown>[]) {
      const name = typeof model.modelName === 'string' ? model.modelName : 'Unknown';
      const modelTokens = asNumber(model.totalTokens);
      rows.push([`🤖 ${name}`, modelTokens === null ? '—' : formatNumber(modelTokens)]);
    }
  }
  return formatMarkdownTable(['Metric', 'Value'], ['--------', '------:'], rows.length > 0 ? rows : [['No model usage data available', '—']]);
}

function formatToolUsageTable(toolData: Record<string, unknown> | null): string {
  const totalUsage = toolData?.totalUsage as Record<string, unknown> | undefined;
  const counts: [string, number | null][] = [
    ['🔍 Network Searches', asNumber(totalUsage?.totalNetworkSearchCount)],
    ['🌐 Web Reads', asNumber(totalUsage?.totalWebReadMcpCount)],
    ['🎭 ZRead Calls', asNumber(totalUsage?.totalZreadMcpCount)]
  ];
  const rows = counts
    .filter(([, count]) => count !== null)
    .map(([label, count]) => [label, formatNumber(count as number)]);
  return formatMarkdownTable(['Tool', 'Count'], ['------', '------:'], rows.length > 0 ? rows : [['No tool usage data available', '—']]);
}

// ============================================================================
// PER-KEY REPORT
// ============================================================================

function formatKeyStatus(credentials: Credentials): string {
  return credentials.active === false ? 'inactive' : 'active';
}

/** Title line of a Markdown error block, without the "### ⚠️ " prefix. */
function formatErrorTitle(error: string): string {
  return error.split('\n')[0].replace(/^### ⚠️ /, '');
}

/** True when every endpoint failed for a key, so there is nothing to tabulate. */
function isTotalFailure(usage: KeyUsage): boolean {
  return usage.error !== null && !usage.quotaData && !usage.modelData && !usage.toolData;
}

/** Keep rows distinguishable when several keys carry the same label. */
function uniqueLabels(labels: string[]): string[] {
  const seen = new Map<string, number>();
  return labels.map((label) => {
    const count = (seen.get(label) ?? 0) + 1;
    seen.set(label, count);
    return count === 1 ? label : `${label} (${count})`;
  });
}

function formatMarkdownHeader(usage: KeyUsage, label: string): string {
  const level = usage.quotaData?.level;
  const title = level ? `${MAIN_TITLE_PREFIX}${formatPlanLevel(String(level))}` : MAIN_TITLE;
  const lines = [
    title,
    '',
    `- **Platform**: ${getPlatformName(usage.credentials.platform)}`,
    `- **Period**: ${usage.startTime} → ${usage.endTime}`,
    `- **Key**: ${label} (${usage.credentials.source})`
  ];
  return lines.join('\n');
}

/**
 * One row per key, one column per window any of them reports.
 * @param usages - Usage of every key, in the order they will be listed
 * @param labels - Display labels, same order as `usages`
 */
function formatKeySummaryTable(usages: KeyUsage[], labels: string[]): string {
  const windows: string[] = [];
  for (const usage of usages) {
    for (const limit of usage.quotaData?.limits ?? []) {
      const name = getWindowName(limit);
      if (!windows.includes(name)) {
        windows.push(name);
      }
    }
  }

  const rows = usages.map((usage, index) => {
    const failure = isTotalFailure(usage) && usage.error !== null ? usage.error : null;
    const level = usage.quotaData?.level;
    const totalUsage = usage.modelData?.totalUsage as Record<string, unknown> | undefined;
    const tokens = asNumber(totalUsage?.totalTokensUsage);
    const calls = asNumber(totalUsage?.totalModelCallCount);
    const cells = windows.map((window) => {
      const limit = failure ? undefined : usage.quotaData?.limits?.find((item) => getWindowName(item) === window);
      return limit ? formatPercentage(getUsedPercentage(limit)) : '—';
    });
    return [
      labels[index],
      formatKeyStatus(usage.credentials),
      failure ? `⚠️ ${formatErrorTitle(failure)}` : level ? formatPlanLevel(String(level)) : '—',
      ...cells,
      tokens === null ? '—' : formatNumber(tokens),
      calls === null ? '—' : formatNumber(calls)
    ];
  });

  const headers = ['Key', 'Status', 'Plan', ...windows, 'Tokens (24h)', 'Calls (24h)'];
  return formatMarkdownTable(headers, headers.map((header) => '-'.repeat(header.length)), rows);
}

/** All tables of one key. A key the API rejects gets its error instead. */
function formatKeyBody(usage: KeyUsage, detailed: boolean): string {
  if (isTotalFailure(usage) && usage.error !== null) {
    return usage.error;
  }
  const sections = [
    `${SECTION_HEADERS.QUOTA_LIMITS}\n\n${formatQuotaLimitsTable(usage.quotaData)}`,
    `${SECTION_HEADERS.QUOTA_USAGE}\n\n${formatQuotaUsageTable(usage.quotaData)}`
  ];
  // The monthly MCP pool is a separate limit that not every plan has.
  if (usage.quotaData?.limits?.some(isMcpWindow)) {
    sections.push(`${SECTION_HEADERS.MCP_BREAKDOWN}\n\n${formatMcpBreakdownTable(usage.quotaData)}`);
  }
  sections.push(`${SECTION_HEADERS.MODEL_USAGE}\n\n${formatModelUsageTable(usage.modelData, detailed)}`);
  sections.push(`${SECTION_HEADERS.TOOL_USAGE}\n\n${formatToolUsageTable(usage.toolData)}`);
  return sections.join('\n\n');
}

/**
 * Assemble the report: key summary (several keys only), then the full report of
 * the key OpenCode is using, then — with `allKeys` — one per remaining key.
 * @param usages - Usage of every key, current key first
 * @param detailed - Include a per-model usage breakdown
 * @param allKeys - Include a full report for every key
 */
function formatReport(usages: KeyUsage[], detailed: boolean, allKeys: boolean): string {
  const labels = uniqueLabels(usages.map((usage) => usage.credentials.label));
  const [primary, ...others] = usages;
  const parts = [formatMarkdownHeader(primary, labels[0])];
  if (others.length > 0) {
    parts.push(`${SECTION_HEADERS.KEY_SUMMARY} (${usages.length} keys)\n\n${formatKeySummaryTable(usages, labels)}`);
  }
  parts.push(formatKeyBody(primary, detailed));
  if (allKeys) {
    others.forEach((usage, index) => {
      const heading = `${KEY_SECTION_PREFIX}${labels[index + 1]} (${formatKeyStatus(usage.credentials)}, ${usage.credentials.source})`;
      parts.push(`${heading}\n\n${formatKeyBody(usage, detailed)}`);
    });
  }
  return parts.join('\n\n');
}

// ============================================================================
// CREDENTIAL ERROR
// ============================================================================

/**
 * Create error message for missing credentials
 * @returns Error message with Markdown formatting
 */
function createCredentialError(): string {
  return createMarkdownError('Credentials Not Found', {}, 'Please authenticate first.', [
    'Run `/connect` command in OpenCode TUI.',
    'Select "Z.AI Coding Plan", "Z.AI", or "Zhipu".',
    'OpenCode v2 keeps keys in `~/.local/share/opencode/opencode.db` (table `credential`) — check there is an active Z.AI row and that the `sqlite3` CLI is available.',
    'For development/testing, set `ZAI_API_KEY` or `ZHIPU_API_KEY`.'
  ]);
}

// ============================================================================
// MAIN QUERY FUNCTION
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
async function queryKeyUsage(credentials: Credentials, timeWindow: TimeWindow, queryParams: string): Promise<KeyUsage> {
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
 * Execute the GLM quota query and return the Markdown report.
 * Testable core shared by the plugin tool executor and the test suite.
 * @param input - Tool input: `detailed` adds a per-model usage breakdown,
 *   `allKeys` adds a full report for every stored key
 * @returns Markdown report or Markdown error message
 */
export async function executeGlmQuota(input?: { detailed?: boolean; allKeys?: boolean }): Promise<string> {
  try {
    const credentials = await listCredentials();
    if (credentials.length === 0) {
      return createCredentialError();
    }
    const timeWindow = getTimeWindow();
    const queryParams = getTimeWindowQueryParams();
    // Every key is queried at the same time: the report waits for the slowest
    // key, not for the sum of them. Promise.all keeps the credential order.
    const usages = await Promise.all(
      credentials.map((credential) => queryKeyUsage(credential, timeWindow, queryParams))
    );
    return formatReport(usages, input?.detailed === true, input?.allKeys === true);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    if (errorMessage.trim().startsWith('### ⚠️ ')) {
      return errorMessage;
    }
    return createMarkdownError('Error', {}, errorMessage);
  }
}

// ============================================================================
// PLUGIN (V2)
// ============================================================================

export default Plugin.define({
  id: 'glm-quota',
  async setup(ctx) {
    await ctx.tool.transform((editor) => {
      editor.add({
        name: 'glm_quota',
        description:
          'Query Z.ai GLM Coding Plan usage statistics including quota limits, model usage, and MCP tool usage',
        input: {
          type: 'object',
          properties: {
            detailed: {
              type: 'boolean',
              description: 'Show detailed usage breakdown (per-model token usage)'
            },
            allKeys: {
              type: 'boolean',
              description: 'Show a full report for every stored API key, not only the active one'
            }
          },
          required: [],
          additionalProperties: false
        },
        options: { codemode: true },
        async execute(input: unknown) {
          const args = (input ?? {}) as { detailed?: boolean; allKeys?: boolean };
          return { content: await executeGlmQuota(args) };
        }
      });
    });
  }
});
