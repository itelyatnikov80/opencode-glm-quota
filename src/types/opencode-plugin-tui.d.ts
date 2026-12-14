// Part of the local SDK declarations; see opencode-plugin.d.ts.

interface Command {
  id: string
  title?: string
  bind?: string
  slash?: { name: string }
  run: () => void
}

/** The terminal context, as far as the footers and the dialog need it. */
export interface Context {
  theme: {
    text: {
      muted: unknown
      feedback: { success: { base: unknown }; warning: { base: unknown }; error: { base: unknown } }
    }
  }
  renderer: { width: number; height: number }
  ui: {
    slot(claim: { append: 'home.footer.status' | 'prompt.footer.status'; render: (input: { sessionID?: string }) => object | null }): () => void
    dialog: {
      show(render: () => object, onClose?: () => void): void
      set(options: { size: 'medium' | 'large' | 'xlarge' }): void
    }
  }
  keymap: { layer(layer: () => { mode: 'global'; commands: Command[] }): void }
}
