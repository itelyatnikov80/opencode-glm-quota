/**
 * Local declarations of the OpenCode plugin SDK members this plugin uses.
 *
 * The SDK is deliberately not a dependency: OpenCode supplies the real
 * modules whenever it loads a plugin, so an installed copy would only bring
 * the SDK's dependency tree into this repository. `tsconfig.json` maps the
 * specifiers to these files for the build and the tests.
 *
 * CI type-checks the sources against the published packages
 * (`tsconfig.sdk.json`), which is where drift between these declarations and
 * the SDK shows up. Keep them to what `src/index.ts` and `src/tui.ts` use.
 */

/** The server context of a promise-based plugin, as far as `glm_quota` needs it. */
export interface Context {
  tool: { transform(edit: (editor: { add(tool: unknown): void }) => void): Promise<unknown> }
}
