// Part of the local SDK declarations; see opencode-plugin.d.ts.
// The terminal UI of OpenCode supplies the real modules; a plugin must not install its own copy.

export declare function createSignal<T>(value: T): [() => T, (value: T) => void]
