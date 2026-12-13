/**
 * OpenCode GLM Quota Plugin (V2 plugin API)
 *
 * Query Z.ai GLM Coding Plan usage statistics including quota limits,
 * model usage, and MCP tool usage.
 *
 * Layout of the source:
 * - quota.ts    - the model: the API responses are parsed there, once, into a
 *                 typed snapshot (`KeyUsage`); `queryAllKeys()` builds it.
 * - report.ts   - the Markdown report, a pure function of the snapshot.
 * - index.ts    - this file: the plugin definition and the tool executor.
 *
 * V2 notes:
 * - The plugin default-exports `Plugin.define({ id, setup(ctx) })` from
 *   `@opencode/plugin`; V1-style plugin functions do not load in OpenCode V2.
 * - The tool is registered through `ctx.tool.transform` and keeps the name
 *   `glm_quota`.
 * - `options: { codemode: true }` also exposes the tool to Code Mode.
 * - Credential discovery lives in `utils/credentials.ts` and reads the
 *   OpenCode v2 SQLite store (opencode.db) first, then auth.json, then env.
 *
 * Every stored key goes into one report; with several keys the report starts
 * with a per-key summary. Nothing is assumed about the plan: see quota.ts.
 */

import { Plugin } from '@opencode/plugin';
import { createCredentialError, formatReport } from './report.js';
import { queryAllKeys } from './quota.js';
import { listCredentials } from './utils/credentials.js';
import { createMarkdownError } from './utils/error-formatter.js';

/** Input of the `glm_quota` tool. */
interface GlmQuotaInput {
  /** Add a per-model usage breakdown */
  detailed?: boolean;
  /** Add a full report for every stored key */
  allKeys?: boolean;
}

/**
 * Execute the GLM quota query and return the Markdown report.
 * Testable core shared by the plugin tool executor and the test suite.
 * @param input - Tool input
 * @returns Markdown report or Markdown error message
 */
export async function executeGlmQuota(input?: GlmQuotaInput): Promise<string> {
  try {
    const credentials = await listCredentials();
    if (credentials.length === 0) {
      return createCredentialError();
    }
    const usages = await queryAllKeys(credentials);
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
          const args = (input ?? {}) as GlmQuotaInput;
          return { content: await executeGlmQuota(args) };
        }
      });
    });
  }
});
