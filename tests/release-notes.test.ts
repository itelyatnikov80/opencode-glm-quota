import { describe, it } from 'node:test'
import * as assert from 'node:assert'
import { spawnSync } from 'node:child_process'

const notes = (version: string) => spawnSync('node', ['scripts/release-notes.mjs', version], { encoding: 'utf8' })

describe('release notes', () => {
  it('prints the CHANGELOG.md section of a version, without its heading', () => {
    const result = notes('v1.8.1')

    assert.strictEqual(result.status, 0, result.stderr)
    assert.ok(result.stdout.startsWith('### Fixed'))
    assert.ok(result.stdout.includes('Windows credentials lookup resolves cross-platform auth path'))
    assert.ok(!result.stdout.includes('## [1.8.1]'))
    assert.ok(!result.stdout.includes('## [1.8.0]'))
  })

  it('accepts the version with or without the leading v', () => {
    assert.strictEqual(notes('v1.8.0').stdout, notes('1.8.0').stdout)
  })

  it('fails when the version has no section', () => {
    const result = notes('v0.0.1')

    assert.strictEqual(result.status, 1)
    assert.ok(result.stderr.includes('CHANGELOG.md has no section for 0.0.1'))
  })
})
