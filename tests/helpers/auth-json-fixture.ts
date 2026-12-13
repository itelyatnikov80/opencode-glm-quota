import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import * as os from 'node:os'
import * as path from 'node:path'

const require = createRequire(import.meta.url)
const osModule = require('node:os') as typeof import('node:os')

export type FakeAuthHome = {
  /** Temp directory that os.homedir() now returns. */
  home: string
  /** Restore the real home directory and remove the temp dir. */
  restore: () => void
}

/**
 * Point os.homedir() at a fresh temp dir so tests never read the developer's
 * real `~/.local/share/opencode/auth.json`.
 *
 * @returns The fake home and its restore function
 */
export function useFakeAuthHome(): FakeAuthHome {
  const home = mkdtempSync(path.join(os.tmpdir(), 'glm-quota-home-'))
  const originalHomedir = osModule.homedir
  osModule.homedir = () => home
  syncBuiltinESMExports()

  return {
    home,
    restore: () => {
      osModule.homedir = originalHomedir
      syncBuiltinESMExports()
      rmSync(home, { recursive: true, force: true })
    }
  }
}

/**
 * Write an OpenCode v1 auth.json (provider id → key entry) into a fake home.
 *
 * @param home - Value returned by useFakeAuthHome()
 * @param authJson - Object stored as `~/.local/share/opencode/auth.json`
 */
export function writeAuthJson(home: string, authJson: Record<string, unknown>): void {
  const authDir = path.join(home, '.local', 'share', 'opencode')
  mkdirSync(authDir, { recursive: true })
  writeFileSync(path.join(authDir, 'auth.json'), JSON.stringify(authJson))
}
