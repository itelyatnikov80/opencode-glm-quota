/**
 * OpenCode plugin `glm-quota`, server part: the `glm_quota` tool.
 *
 * Layout of the source:
 * - credentials.ts - the stored Z.ai / Zhipu keys
 * - api.ts         - the usage monitoring API
 * - quota.ts       - the model: the API answers are parsed there, once, into a typed snapshot (`KeyUsage`)
 * - report.ts      - the reports, pure functions of that snapshot
 * - index.ts      - this file: the plugin and its tool
 * - tui.ts         - the terminal part: a credit meter in the footers and the `/zai-limits` dialog
 *
 * Every stored key goes into one report. Nothing is assumed about the plan:
 * see quota.ts. The plugin needs no SDK at runtime: a plugin is a plain object
 * with an `id` and a `setup`, and OpenCode supplies the context.
 */
import type { Context } from '@opencode/plugin/promise/plugin'
import { listCredentials } from './credentials.js'
import { NO_CREDENTIALS, toUsageError } from './errors.js'
import { markdownReport } from './report.js'
import { queryAllKeys } from './quota.js'

/** The Markdown report of every stored key. A failure never escapes: it becomes part of the report. */
async function quotaReport(): Promise<string> {
  try {
    const credentials = await listCredentials()
    return credentials.length > 0 ? markdownReport(await queryAllKeys(credentials)) : NO_CREDENTIALS.toMarkdown()
  } catch (error) {
    return toUsageError(error).toMarkdown()
  }
}

export default {
  id: 'glm-quota',
  async setup(context: Context): Promise<void> {
    await context.tool.transform((editor) => {
      editor.add({
        name: 'glm_quota',
        description:
          'Query Z.ai GLM Coding Plan usage for every API key stored in OpenCode: quota windows with their reset times, model usage and MCP tool usage of the last 24 hours',
        input: { type: 'object', properties: {}, required: [], additionalProperties: false },
        options: { codemode: true },
        async execute() {
          return { content: await quotaReport() }
        }
      })
    })
  }
}
