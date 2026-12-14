import { afterEach, beforeEach, describe, it } from 'node:test'
import * as assert from 'node:assert'
import plugin from '../src/index.js'
import { stubFetch } from './helpers/fetch-stub.js'
import { useIsolatedStores } from './helpers/stores.js'

type Tool = { name: string; description: string; input?: unknown; options?: unknown; execute(input: unknown): Promise<unknown> }

/** Context stub that records what the plugin registers. */
function recordingContext(): { context: { tool: { transform(edit: (editor: { add(tool: Tool): void }) => void): Promise<void> } }; tools: Tool[] } {
  const tools: Tool[] = []
  return {
    tools,
    context: {
      tool: {
        transform: async (edit) => {
          await edit({ add: (tool) => void tools.push(tool) })
        }
      }
    }
  }
}

/** The live answers of a key on a credits-based plan. */
const LIVE_ANSWERS: Record<string, unknown> = {
  '/api/monitor/usage/quota/limit': {
    code: 200,
    data: {
      level: 'max',
      limits: [
        { type: 'CREDIT_LIMIT', unit: 3, number: 5, usage: 28000, currentValue: 2408, remaining: 25591, percentage: 8, nextResetTime: 1797239997511 },
        { type: 'CREDIT_LIMIT', unit: 6, number: 1, usage: 140000, currentValue: 53432, remaining: 86567, percentage: 38, nextResetTime: 1797492797511 }
      ]
    },
    success: true
  },
  '/api/monitor/usage/model-usage': { code: 200, data: { totalUsage: { totalModelCallCount: 1579, totalTokensUsage: 652574113 } }, success: true },
  '/api/monitor/usage/tool-usage': { code: 200, data: { totalUsage: { totalNetworkSearchCount: 0, totalWebReadMcpCount: 0, totalZreadMcpCount: 0 } }, success: true }
}

describe('glm_quota tool', () => {
  let restore: () => void

  beforeEach(() => {
    restore = useIsolatedStores()
  })
  afterEach(() => restore())

  it('is registered by an OpenCode V2 plugin, takes no input and stays available to Code Mode', async () => {
    const { context, tools } = recordingContext()

    await plugin.setup(context)

    assert.strictEqual(plugin.id, 'glm-quota')
    assert.strictEqual(tools.length, 1)
    assert.strictEqual(tools[0].name, 'glm_quota')
    assert.deepStrictEqual(tools[0].input, { type: 'object', properties: {}, required: [], additionalProperties: false })
    assert.deepStrictEqual(tools[0].options, { codemode: true })
    assert.ok(tools[0].description.includes('Z.ai'))
  })

  it('tells how to store a key when none is stored', async () => {
    const { context, tools } = recordingContext()
    await plugin.setup(context)

    const result = (await tools[0].execute({})) as { content: string }

    assert.ok(result.content.startsWith('### ⚠️ Credentials Not Found'))
    assert.ok(result.content.includes('Please authenticate first'))
  })

  it('answers with the Markdown report of every stored key', async () => {
    process.env.ZAI_API_KEY = 'test-token'
    process.env.ZHIPU_API_KEY = 'test-token-cn'
    // The first key is accepted at every endpoint; the CN key is rejected the way the live API rejects it.
    const rejected = { code: 1000, msg: '身份验证失败。', success: false }
    const fetch = stubFetch((path, token) => ({ body: token === 'test-token' ? LIVE_ANSWERS[path] ?? rejected : rejected }))
    const { context, tools } = recordingContext()
    await plugin.setup(context)

    const result = (await tools[0].execute({})) as { content: string }

    assert.ok(result.content.includes('### 📊 Z.ai GLM Coding Plan — Max'))
    assert.ok(result.content.includes('##### 🔑 Usage by API Key (2 keys)'))
    assert.ok(result.content.includes('⚠️ API Returned Error'), 'The key the API rejects is reported in its own row')
    assert.ok(!result.content.includes('test-token'), 'The keys themselves never reach the report')
    // Three requests per key, to the host of the platform of each key.
    assert.deepStrictEqual(
      fetch.requests.map((request) => new URL(request.url).host).sort(),
      ['api.z.ai', 'api.z.ai', 'api.z.ai', 'open.bigmodel.cn', 'open.bigmodel.cn', 'open.bigmodel.cn']
    )
    fetch.restore()
  })

  it('turns an unexpected failure into a Markdown error', async () => {
    process.env.ZAI_API_KEY = 'test-token'
    const { context, tools } = recordingContext()
    await plugin.setup(context)
    const RealDate = global.Date
    global.Date = class extends RealDate {
      constructor() {
        super()
        throw new Error('Date failure')
      }
    } as DateConstructor

    try {
      const result = (await tools[0].execute({})) as { content: string }

      assert.ok(result.content.startsWith('### ⚠️ Error'))
      assert.ok(result.content.includes('Date failure'))
      assert.ok(!result.content.includes('╔') && !result.content.includes('╚'), 'No box borders')
    } finally {
      global.Date = RealDate
    }
  })
})
