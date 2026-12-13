/**
 * Markdown report.
 *
 * A pure function of the quota snapshot (`KeyUsage[]` from quota.ts): no I/O,
 * and `Date.now()` only for the reset countdowns. The same snapshot can feed
 * other presentations (a status line, a dialog) without touching this file.
 */

import { getPlatformName } from './api/platforms.js';
import {
  asNumber,
  getCurrentWindowLimit,
  getLimits,
  getUsedPercentage,
  getWindowName,
  isMcpWindow,
  isTotalFailure,
  readModelUsageTotals
} from './quota.js';
import type { KeyUsage, ModelUsageTotals, ProcessedQuotaLimit, QuotaLimitItem } from './quota.js';
import type { Credentials } from './utils/credentials.js';
import { formatCountdown, formatResetClock, minutesUntilReset } from './utils/countdown.js';
import { createMarkdownError } from './utils/error-formatter.js';
import {
  KEY_SECTION_PREFIX,
  MAIN_TITLE_PREFIX,
  ROW_EMOJI,
  SECTION_HEADERS
} from './utils/markdown-constants.js';
import { formatPercentage, formatProgressLine } from './utils/progress-bar.js';

const MAIN_TITLE = '### 📊 Z.ai GLM Coding Plan';
const WEEKLY_WINDOW_LABEL = 'Weekly Window';

// ============================================================================
// SMALL PIECES
// ============================================================================

/**
 * Format number with thousand separators
 */
function formatNumber(num: number): string {
  return num.toLocaleString('en-US');
}

function formatPlanLevel(level: string): string {
  return level.charAt(0).toUpperCase() + level.slice(1).toLowerCase();
}

function formatResetCell(resetTime: number | undefined): string {
  const minutes = minutesUntilReset(resetTime);
  if (minutes === null) {
    return '—';
  }
  // Countdown, then the local clock time (Issue #34: show actual clock time)
  const clock = formatResetClock(resetTime as number);
  return minutes >= 24 * 60
    ? `${formatCountdown(minutes)} (${clock.day} ${clock.clock})`
    : `${formatCountdown(minutes)} (${clock.clock})`;
}

function formatMarkdownTable(headers: string[], separator: string[], rows: string[][]): string {
  const tableRows = rows.map((row) => `| ${row.join(' | ')} |`);
  return [`| ${headers.join(' | ')} |`, `|${separator.join('|')}|`, ...tableRows].join('\n');
}

function formatQuotaWindowLabel(limit: QuotaLimitItem): string {
  const name = getWindowName(limit);
  if (name === 'MCP (1 Month)') {
    return `${ROW_EMOJI.MCP} ${name}`;
  }
  if (name === 'Weekly') {
    return `${ROW_EMOJI.WEEKLY} ${WEEKLY_WINDOW_LABEL}`;
  }
  if (/^\d+h$/.test(name)) {
    return `${ROW_EMOJI.TOKEN} ${name} Window`;
  }
  return name;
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

function formatKeyStatus(credentials: Credentials): string {
  return credentials.active === false ? 'inactive' : 'active';
}

/** Title line of a Markdown error block, without the "### ⚠️ " prefix. */
function formatErrorTitle(error: string): string {
  return error.split('\n')[0].replace(/^### ⚠️ /, '');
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

// ============================================================================
// TABLES OF ONE KEY
// ============================================================================

function formatQuotaLimitsTable(quotaData: ProcessedQuotaLimit | null): string {
  const limits = getLimits({ quotaData });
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
  const limits = getLimits({ quotaData });
  // The first usage window is the short one the plan resets every few hours.
  const current = getCurrentWindowLimit({ quotaData });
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
  const details = getLimits({ quotaData }).find(isMcpWindow)?.usageDetails;
  const entries = Array.isArray(details) ? details : [];
  const rows = entries.length
    ? entries.map((detail) => {
        const entry = (detail ?? {}) as Record<string, unknown>;
        return [formatMcpToolLabel(String(entry.modelCode)), formatNumber(Number(entry.usage))];
      })
    : [['No MCP data available', '—']];
  return formatMarkdownTable(['Tool', 'Count'], ['------', '------:'], rows);
}

/** Token total, marked when it was added up from the per-model list. */
function formatTokenTotal(totals: ModelUsageTotals): string {
  if (totals.tokens === null) {
    return '—';
  }
  return formatNumber(totals.tokens) + (totals.tokensFromModels ? ' (sum over models)' : '');
}

function formatModelUsageTable(modelData: Record<string, unknown> | null, detailed: boolean): string {
  const totalUsage = modelData?.totalUsage as Record<string, unknown> | undefined;
  const totals = readModelUsageTotals(modelData);
  const rows: string[][] = [];
  // Token totals stand on their own: the window allowance may be in credits,
  // so a token count is never presented as a share of it.
  if (totals.tokens !== null) {
    rows.push(['🔢 Total Tokens (24h)', formatTokenTotal(totals)]);
  }
  if (totals.calls !== null) {
    rows.push(['📞 Total Calls (24h)', formatNumber(totals.calls)]);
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
// REPORT
// ============================================================================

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
    for (const limit of getLimits(usage)) {
      const name = getWindowName(limit);
      if (!windows.includes(name)) {
        windows.push(name);
      }
    }
  }

  const rows = usages.map((usage, index) => {
    const failure = isTotalFailure(usage) && usage.error !== null ? usage.error : null;
    const level = usage.quotaData?.level;
    const totals = readModelUsageTotals(usage.modelData);
    const cells = windows.map((window) => {
      const limit = failure ? undefined : getLimits(usage).find((item) => getWindowName(item) === window);
      return limit ? formatPercentage(getUsedPercentage(limit)) : '—';
    });
    return [
      labels[index],
      formatKeyStatus(usage.credentials),
      failure ? `⚠️ ${formatErrorTitle(failure)}` : level ? formatPlanLevel(String(level)) : '—',
      ...cells,
      totals.tokens === null ? '—' : formatNumber(totals.tokens),
      totals.calls === null ? '—' : formatNumber(totals.calls)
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
  if (getLimits(usage).some(isMcpWindow)) {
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
 * @returns The Markdown report; empty input gives an empty string
 */
export function formatReport(usages: KeyUsage[], detailed: boolean, allKeys: boolean): string {
  const [primary, ...others] = usages;
  if (!primary) {
    return '';
  }
  const labels = uniqueLabels(usages.map((usage) => usage.credentials.label));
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

/**
 * The error shown when no key is stored anywhere.
 * @returns Error message with Markdown formatting
 */
export function createCredentialError(): string {
  return createMarkdownError('Credentials Not Found', {}, 'Please authenticate first.', [
    'Run `/connect` command in OpenCode TUI.',
    'Select "Z.AI Coding Plan", "Z.AI", or "Zhipu".',
    'OpenCode v2 keeps keys in `~/.local/share/opencode/opencode.db` (table `credential`) — check there is a Z.AI row.',
    'For development/testing, set `ZAI_API_KEY` or `ZHIPU_API_KEY`.'
  ]);
}
