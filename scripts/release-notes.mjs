#!/usr/bin/env node
// Prints the release notes of a version: its section of CHANGELOG.md.
//   node scripts/release-notes.mjs v2.1.0
import { readFileSync } from 'node:fs'

const version = (process.argv[2] ?? '').replace(/^v/, '')
const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8')

// Sections start at "## [version] - date"; everything before the first one is the preamble.
const section = changelog
  .split(/^## /m)
  .slice(1)
  .find((text) => text.split('\n')[0].trim().startsWith(`[${version}]`))

if (!section) {
  console.error(`CHANGELOG.md has no section for ${version || '(no version given)'}`)
  process.exit(1)
}
console.log(section.slice(section.indexOf('\n') + 1).trim())
