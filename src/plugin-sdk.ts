/**
 * Local stand-in for the members of `@opencode/plugin` that this plugin uses.
 *
 * The SDK is deliberately not a dependency. OpenCode supplies the real module
 * whenever it loads a plugin, so an installed copy would only bring the SDK's
 * dependency tree into this repository. `tsconfig.json` maps the specifier to
 * this file for `tsc` and for the test runner; the compiled `dist/index.js`
 * keeps the bare `import ... from '@opencode/plugin'` that OpenCode resolves.
 *
 * CI type-checks `src/` against the real package (tsconfig.sdk.json), which is
 * where drift between this file and the SDK shows up. Keep the shapes below to
 * what src/index.ts actually uses.
 */

/** Tool definition as registered through `ctx.tool.transform`. */
export interface PluginTool<Input = unknown> {
  name: string;
  description: string;
  /** JSON Schema of the tool input. */
  input?: Record<string, unknown>;
  /** Tool options, for example `{ codemode: true }` to expose it to Code Mode. */
  options?: Record<string, unknown>;
  execute(input: Input, context?: unknown): Promise<unknown>;
}

export interface ToolEditor {
  add(tool: PluginTool): unknown;
}

export interface PluginContext {
  tool: {
    transform(edit: (editor: ToolEditor) => unknown): Promise<unknown>;
  };
}

export interface PluginDefinition {
  readonly id: string;
  readonly setup: (context: PluginContext) => Promise<void> | void;
}

export const Plugin = {
  /**
   * Returns the definition unchanged. The SDK's `Plugin.define(plugin: Plugin):
   * Plugin` does the same.
   */
  define(definition: PluginDefinition): PluginDefinition {
    return definition;
  }
};
