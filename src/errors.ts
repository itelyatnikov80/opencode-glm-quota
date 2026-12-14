/**
 * A failure in a form both reports can print: the Markdown report of the
 * `glm_quota` tool and the plain-text dialog of the terminal UI.
 */

/** Replaces every occurrence of the API key in a text with `***`. */
export function sanitizeToken(text: string, token?: string): string {
  return token ? text.replaceAll(token, '***') : text
}

export class UsageError extends Error {
  constructor(
    /** Short name, shown in the per-key summary: `Rate Limited`, `Server Error`, … */
    readonly title: string,
    message: string,
    /** What is known about the failure, printed as `key: value` */
    readonly details: Record<string, string> = {},
    /** Numbered instructions */
    readonly steps: string[] = []
  ) {
    super(message)
    this.name = 'UsageError'
  }

  /** The block the Markdown report shows. */
  toMarkdown(): string {
    const lines = [`### ⚠️ ${this.title}`]
    const entries = Object.entries(this.details)
    if (entries.length > 0) lines.push('', ...entries.map(([key, value]) => `- **${key}**: ${value}`))
    lines.push('', this.message)
    if (this.steps.length > 0) lines.push('', '**How to fix:**', ...this.steps.map((step, index) => `${index + 1}. ${step}`))
    return lines.join('\n')
  }

  /** The lines the terminal dialog shows. */
  toTextLines(): string[] {
    const lines = [`⚠️ ${this.title}`, ...Object.entries(this.details).map(([key, value]) => `  ${key}: ${value}`), `  ${this.message}`]
    if (this.steps.length > 0) lines.push('  How to fix:', ...this.steps.map((step, index) => `   ${index + 1}. ${step}`))
    return lines
  }
}

/** The given failure as a UsageError: itself, or wrapped with its message. */
export function toUsageError(error: unknown): UsageError {
  if (error instanceof UsageError) return error
  const message = error instanceof Error ? error.message : typeof error === 'string' && error ? error : 'Unknown error'
  return new UsageError('Error', message)
}

/** The error shown when no Z.ai or Zhipu key is stored anywhere. */
export const NO_CREDENTIALS = new UsageError('Credentials Not Found', 'Please authenticate first.', {}, [
  'Run `/connect` command in OpenCode TUI.',
  'Select "Z.AI Coding Plan", "Z.AI", or "Zhipu".',
  'For development and tests, set `ZAI_API_KEY` or `ZHIPU_API_KEY`.'
])
