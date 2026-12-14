/**
 * OpenCode plugin `glm-quota`, terminal part.
 *
 * - A credit meter in the bottom line of the home screen and in the footer of
 *   a session: the share used in the short window and in the weekly one, with
 *   the time left until each starts over. It reads what the API reports, so it
 *   fits every plan, and it is refreshed every two minutes. Its colour follows
 *   what is left of the short window: green above 30 %, yellow above 10 %, red
 *   after that.
 * - The `/zai-limits` command: a scrollable dialog with the report of every
 *   stored key. `r` refreshes it, `esc` closes it. No agent, no model call.
 *
 * Both read the same quota snapshot as the `glm_quota` tool. OpenCode loads
 * this part in its terminal UI and supplies `solid-js` and `@opentui/solid`;
 * the plugin installs nothing for that. Elements are written as `jsx(...)`
 * calls on purpose: a plain `tsc` build cannot compile the reactive JSX of
 * Solid, and OpenCode imports this file as it is.
 */
import type { Context } from '@opencode/plugin/tui/context'
import { jsx } from '@opentui/solid/jsx-runtime'
import { createSignal } from 'solid-js'
import { listCredentials } from './credentials.js'
import { NO_CREDENTIALS, toUsageError, UsageError } from './errors.js'
import { footerMeter, textReport } from './report.js'
import { queryAllKeys } from './quota.js'
import type { KeyUsage } from './quota.js'

type Snapshot = KeyUsage[] | UsageError | null

const MINUTE_MS = 60_000
const REFRESH_EVERY_MINUTES = 2
/** `large` is 88 columns wide, `xlarge` 116. */
const XLARGE_FROM = 116

export default {
  id: 'glm-quota',
  setup(context: Context): () => void {
    const {
      theme: { text },
      renderer
    } = context
    const [snapshot, setSnapshot] = createSignal<Snapshot>(null)
    const [refreshing, setRefreshing] = createSignal(false)
    // Counted once a minute, so that the countdowns move between two refreshes.
    const [minute, setMinute] = createSignal(0)
    let inFlight = false

    /** Reads the keys and their usage once. A refresh that already runs is not started again. */
    async function refresh(): Promise<void> {
      if (inFlight) return
      inFlight = true
      setRefreshing(true)
      try {
        const credentials = await listCredentials()
        setSnapshot(credentials.length > 0 ? await queryAllKeys(credentials) : NO_CREDENTIALS)
      } catch (error) {
        setSnapshot(toUsageError(error))
      } finally {
        inFlight = false
        setRefreshing(false)
      }
    }

    const usageOfFirstKey = (): KeyUsage | undefined => {
      minute()
      const current = snapshot()
      return Array.isArray(current) ? current[0] : undefined
    }

    // ---------------------------------------------------------------- footers
    // The getters are read again by the renderer whenever a signal they used
    // changes, so the text and its colour stay current without rebuilding the element.
    const tone = { ok: text.feedback.success.base, warn: text.feedback.warning.base, critical: text.feedback.error.base }
    // An element can only be created while the renderer draws, so each slot builds its own on first render.
    const meter = (): object =>
      jsx('text', {
        get fg() {
          return tone[footerMeter(usageOfFirstKey())?.tone ?? 'ok']
        },
        get content() {
          return footerMeter(usageOfFirstKey())?.text ?? ''
        }
      })
    // The bottom line of the home screen always carries the meter. The footer of the prompt is that
    // same line inside a session, but a narrow row inside the prompt box on the home screen.
    const inSession = (input: { sessionID?: string }): object | null => (input.sessionID ? meter() : null)
    const footers = [
      context.ui.slot({ append: 'home.footer.status', render: meter }),
      context.ui.slot({ append: 'prompt.footer.status', render: inSession })
    ]

    // ----------------------------------------------------------------- dialog
    function LimitsDialog(): object {
      // Keys reach a plugin layer while a dialog is open only when the layer is
      // global. Created here, the layer lives exactly as long as the dialog;
      // `esc` is handled by the dialog itself.
      context.keymap.layer(() => ({ mode: 'global', commands: [{ id: 'glm-quota.refresh', bind: 'r', run: (): void => void refresh() }] }))

      const lines = (): string[] => {
        const current = snapshot()
        if (current === null) return ['Loading…']
        return current instanceof UsageError ? current.toTextLines() : textReport(current)
      }
      // The dialog hangs from a fixed row near the top and the status line is drawn over whatever
      // reaches its row: leave room for the frame, the padding, the hint and that line.
      const rows = Math.max(6, Math.min(lines().length, renderer.height - 19))
      return jsx('box', {
        title: ' Z.ai GLM Coding Plan ',
        border: true,
        focused: true,
        style: { padding: 1 },
        flexDirection: 'column',
        children: () => [
          jsx('scrollbox', {
            focused: true,
            style: { width: '100%', height: rows },
            children: () => lines().map((content) => jsx('text', { content }))
          }),
          jsx('text', {
            fg: text.muted,
            get content() {
              return refreshing() ? 'Refreshing…' : 'r refresh   esc close'
            }
          })
        ]
      })
    }

    context.keymap.layer(() => ({
      mode: 'global',
      commands: [
        {
          id: 'glm-quota.limits',
          title: 'Show Z.ai plan limits',
          slash: { name: 'zai-limits' },
          run: (): void => {
            context.ui.dialog.show(LimitsDialog)
            context.ui.dialog.set({ size: renderer.width >= XLARGE_FROM ? 'xlarge' : 'large' })
          }
        }
      ]
    }))

    // ------------------------------------------------------------------ clock
    let minutes = 0
    const clock = setInterval(() => {
      minutes += 1
      setMinute(minutes)
      if (minutes % REFRESH_EVERY_MINUTES === 0) void refresh()
    }, MINUTE_MS)
    void refresh()

    return () => {
      clearInterval(clock)
      footers.forEach((remove) => remove())
    }
  }
}
