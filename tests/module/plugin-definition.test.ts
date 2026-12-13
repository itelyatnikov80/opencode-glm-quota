import { describe, it } from 'node:test'
import * as assert from 'node:assert'
import plugin from '../../src/index.js'
import type { PluginContext, PluginTool } from '../../src/plugin-sdk.js'
import { isolateCredentialStore, restoreCredentialStore } from '../helpers/credential-env.js'

/** Context stub that records what the plugin registers. */
function createRecordingContext(): { context: PluginContext; added: PluginTool[] } {
  const added: PluginTool[] = []
  return {
    added,
    context: {
      tool: {
        transform: async (edit) => {
          await edit({ add: (tool) => added.push(tool) })
        }
      }
    }
  }
}

describe('plugin definition', () => {
  it('is an OpenCode V2 plugin that registers exactly the glm_quota tool', async () => {
    const { context, added } = createRecordingContext()

    await plugin.setup(context)

    assert.strictEqual(plugin.id, 'glm-quota')
    assert.strictEqual(added.length, 1)
    assert.strictEqual(added[0].name, 'glm_quota')
    assert.strictEqual(added[0].options?.codemode, true, 'The tool stays available to Code Mode')
    assert.deepStrictEqual(added[0].input, {
      type: 'object',
      properties: {
        detailed: { type: 'boolean', description: 'Show detailed usage breakdown (per-model token usage)' },
        allKeys: { type: 'boolean', description: 'Show a full report for every stored API key, not only the active one' }
      },
      required: [],
      additionalProperties: false
    })
  })

  it('runs the quota query through the tool executor', async () => {
    isolateCredentialStore()
    try {
      const { context, added } = createRecordingContext()
      await plugin.setup(context)

      const result = (await added[0].execute({})) as { content: string }

      assert.strictEqual(typeof result.content, 'string')
      assert.ok(result.content.startsWith('### ⚠️ '), 'Without any stored key the tool returns the Markdown credential error')
    } finally {
      restoreCredentialStore()
    }
  })
})
