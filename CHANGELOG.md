# Changelog

All notable changes to GLM Status Plugin project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

### Added
- **Usage per API key** - Every key stored for the Z.AI / Zhipu providers is queried (OpenCode v2 `opencode.db`, then v1 `auth.json`, then environment variables; a key stored in several places is listed once). With two or more keys the report starts with a "Usage by API Key" table: one row per key with its label, active/inactive status, plan, one column per quota window the API reports, and 24h tokens and calls.
- `allKeys` input of the `glm_quota` tool - adds a full report for every stored key instead of only the active one.
- Keys that share a label are numbered in the report so the rows stay distinguishable.
- The OpenCode v2 credential store is read through `bun:sqlite` inside OpenCode, so the `sqlite3` CLI no longer has to be installed. The CLI stays as the fallback outside OpenCode (tests, other runtimes).
- **Terminal part** (`src/tui.ts`): a credit meter in the bottom line of the home screen and in the footer of a session (`Z.ai 5h 26.3% (1h 57m) | Weekly 66.0% (4h 47m)`, `Z.ai full` while nothing is used), refreshed every two minutes and coloured by the theme; and the `/zai-limits` command, which shows the report of every stored key in a scrollable dialog (`r` refreshes, `esc` closes). Neither calls a model or spends credits. OpenCode loads the part through the `./tui` export of `package.json`, so an installation folder holds `package.json` and `dist/`.
- `Release` workflow (`.github/workflows/release.yml`): a `vX.Y.Z` tag runs CI, checks that the tag, `package.json` and `CHANGELOG.md` name the same version, smoke-tests the tarball, publishes the package to npm through trusted publishing (a provenance statement, no stored token) and creates the GitHub release from the CHANGELOG section.

### Changed
- Ported to the OpenCode V2 plugin API (`Plugin.define`); credentials are read from the OpenCode v2 SQLite store first (see "Credential Priority" in the README).
- **Plan-agnostic rendering, aligned with the current Z.ai documentation** - GLM Coding Plan allowances are credits-based for plans sold since July 30, 2026 (`CREDIT_LIMIT`), while legacy subscriptions still answer `TOKENS_LIMIT`. Windows are named by their length from the response (`5h Window`, `Weekly Window`) instead of being called token windows, and usage is shown as `used / allowance (share)` in the plan's own unit.
- The used share is computed from the absolute amounts (`currentValue / usage`); the API's `percentage` is only used when amounts are missing, because it is a floored integer.
- The "MCP Tool Breakdown" section is rendered only when the plan has a monthly MCP allowance (`TIME_LIMIT`).
- `remaining` is carried through from the quota response.
- Development toolchain: ESLint 10 with a flat config (`eslint.config.js`) and `typescript-eslint` 8 replace ESLint 8 and `@typescript-eslint` 6; `c8` 12 replaces `c8` 10. **Node.js 20.19 or newer is required to build and test**, and CI tests Node 20, 22 and 24 instead of 18, 20 and 22.
- `overrides` in `package.json` now hold `minimatch` at `^11.0.13` (was `^9.0.7`) and `glob` at `^14.0.9`: the lint and coverage tools declare older ranges that still carry advisories.
- All stored keys are queried at the same time instead of one after the other. With several working keys the report now takes about as long as the slowest key instead of the sum of them. Measured against the live API on 2026-12-14: a call with two keys, one of them rejected, took 1.1-1.8 s; each additional working key used to add a full round of requests.
- `src/index.ts` is split in three: `quota.ts` parses the API responses once into a typed snapshot (`KeyUsage`), `report.ts` turns the snapshot into Markdown as a pure function, and `index.ts` only defines the plugin and the tool. The report output is unchanged.
- When the 24h token total of the API reads zero while the per-model list carries tokens, the per-model tokens are added up and the report marks the total with `(sum over models)`.
- **The source is rewritten around one typed snapshot.** `src/quota.ts` parses every API answer once (`KeyUsage`); `src/report.ts` renders the Markdown report, the text report of the dialog and the footer meter as pure functions of it; `src/credentials.ts`, `src/api.ts`, `src/errors.ts` and `src/values.ts` hold the rest; `src/index.ts` only registers the tool and `src/tui.ts` is the terminal part. Eight source files instead of `src/api/`, `src/utils/` and `src/plugin-sdk.ts`; the local SDK declarations live in `src/types/`.
- Requests go through `fetch` with a 10-second timeout instead of `node:https`. The three endpoints of a key are asked at the same time, and each one either delivers its data or fails on its own.
- No runtime dependency: `jsonc-parser` left with the installer.
- Report: windows are named `5h`, `Weekly` and `MCP (1 Month)`; "Quota Limits" shows `used / allowance unit (share)` and the reset time, without the progress bar; the per-model rows are always part of "Model Usage (24h)"; a failure is printed once, in the part of its key.
- The `glm_quota` tool takes no input: the flags `detailed` and `allKeys` are gone, every stored key always gets its part.
- Tests: one `node:test` file per source file, with helpers that isolate the credential stores and replace `fetch`.
- `npm run check:sdk` type-checks `src/` against the real `@opencode/plugin`, `@opencode/theme`, `solid-js` and `@opentui/solid` in one command; CI runs it.
- Documentation describes the current state: README, `docs/fork.ru.md`, a rewritten AGENTS.md and the technical parts of CONTRIBUTING.md.
- The footer meter reads the quota of the key in use with one request every two minutes, instead of the report of every key (three requests per key). The dialog reads the whole report when it opens and on `r`.
- The package is named `@itelyatnikov80/opencode-glm-quota`: `opencode-glm-quota` belongs to the upstream project. No release is on npm yet.

### Fixed
- 24-hour token totals are no longer divided by the 5-hour allowance. On credits-based plans the allowance is in credits, so the report printed values such as `286,434,508 (1022980% of 5h limit)`. The assumed fallback allowance of 40,000,000 tokens was removed.
- A key the API rejects with HTTP 200 and `success: false` (for example code `1000`, "身份验证失败") is reported as `API Returned Error` instead of empty "No data available" tables. With several keys the error is shown in that key's row and the other keys are still reported.
- A limit type the plugin does not know is shown with its raw values instead of being dropped from the per-key summary.
- Dead initializers in `src/api/client.ts` (`let message = ''` followed by an assignment on every branch), reported by ESLint 10's `no-useless-assignment`.
- Response bodies are decoded as one UTF-8 stream. A multi-byte character that was split across two network chunks turned into replacement characters, which garbled API messages outside ASCII (the API answers in Chinese as well).

### Removed
- `baseline-browser-mapping`, a development dependency that nothing used.
- The `postinstall` step: `npm install` no longer runs `bin/install.js`, which edited the OpenCode configuration (and wrote the name of the V1 upstream package into `plugins`). The installer still runs on purpose: `node bin/install.js`.
- Legacy code that nothing used: `src/utils/reset-timer.ts`, the unused exports of `token-limits.ts`, the `ZHIPU_DEV` endpoints, `createBoxedError` and the `BOX_WIDTH`/`HEADER` constants of the pre-Markdown output.
- `@opencode/plugin` as a dependency. OpenCode supplies the SDK whenever it loads a plugin, so the installed copy only brought its dependency tree into the repository: 222 packages of the lockfile, among them the 22 open `tar` advisories. The three SDK members the plugin uses are declared in `src/plugin-sdk.ts`, and CI type-checks the source against the real package (`tsconfig.sdk.json`). The only runtime dependency left is `jsonc-parser`, used by `bin/install.js`.
- The installer `bin/install.js` and the files of the Markdown command (`integration/`): the `/glm_quota` command, its executor agent and its skill. `/glm_quota` sent every report through an agent; `/zai-limits` replaces it without a model call.
- `scripts/query-usage.mjs`, the standalone query script of the V1 era. Nothing referred to it any more, and it read the v1 `auth.json` only.

### Security
- Dependencies brought to patched versions: `@opencode/plugin` 2.5.1 (it brings `cross-spawn` 7.1.2, which closes the critical alert), `tar` 7.5.24, `ws` 8.23.2, `js-yaml` 4.3.3, `brace-expansion` 2.1.8 and `glob` 13.0.7 under `@opencode/util`; `baseline-browser-mapping` 2.11.44, `tsx` 4.23.16 and `@types/node` 26.6.12.
- **No dependency alert remains open.** The last ones were `minimatch` below 11 and `glob` below 14, both pulled in by the lint and coverage tools. They closed with the toolchain upgrade and the two `overrides` entries; the coverage report was verified to be identical with `glob` 13 and `glob` 14.

## [1.8.1] - 2026-07-12

### Fixed
- **Windows credentials lookup resolves cross-platform auth path** - On Windows the plugin only checked `%LOCALAPPDATA%\opencode\auth.json`, but opencode stores `auth.json` at the XDG-compatible path `~/.local/share/opencode/auth.json` on ALL platforms (including Windows). The plugin now probes every candidate location (legacy LOCALAPPDATA first for back-compat, then the XDG path) and tries each one until valid credentials are found, so a stale or partial file at one location no longer masks valid credentials at another. Authenticated Windows users are no longer incorrectly reported as "Credentials Not Found" (Issues #39, #41).

## [1.8.0] - 2026-06-15

### Added
- **Reset timestamp display in local timezone** - The "Resets In" column now shows the actual clock time alongside the countdown (Issue #34):
  - Short durations: `4h 36m (01:34)` — countdown + local HH:MM
  - Long durations (≥24h): `6d 16h (Sat 13:48)` — countdown + weekday + local HH:MM
  - Uses native `Date` local time methods (`getHours()`, `getMinutes()`, `getDay()`) — no external dependencies, no unreliable timezone abbreviations

### Changed
- `formatResetCell()` in `src/index.ts` now appends local reset time after the countdown portion

### Technical
- Integration tests updated to use regex assertions (`assert.match`) for timezone-dependent output instead of exact string matching
- 117 tests passing (0 new tests, 2 updated assertions)
- Reported by @eagleii-dev (Pacific/Auckland, UTC+12)

## [1.7.0] - 2026-04-02

### Changed
- Switched plugin output from fixed-width ASCII boxes to GitHub-Flavored Markdown optimized for OpenCode's Glamour TUI.
- Quota, model usage, MCP breakdown, and tool usage sections now render as Markdown tables with emoji labels and Unicode progress bars.

### Fixed
- Credential, network, auth, API, and catch-block errors now render as Markdown headings with structured recovery steps instead of boxed text.
- Reset countdowns now display directly in quota table rows using compact `4h 42m` and `4d 12h` formats.

### Technical
- Removed the obsolete `tests/integration/box-alignment.test.ts` suite tied to box-width formatting.
- Added Markdown-focused integration coverage for full output structure and reset-time rendering.

## [1.6.3] - 2026-03-30

### Fixed
- **minimatch ReDoS vulnerabilities** - Added `minimatch` override (`^9.0.7`) in `package.json` to resolve HIGH severity Dependabot alerts (#7, #9)
  - `matchOne()` combinatorial backtracking via multiple non-adjacent GLOBSTAR segments
  - Affected transitive dev dependencies: `typescript-eslint`, `eslint`, `c8/test-exclude`

### Technical
- Added `"overrides": { "minimatch": "^9.0.7" }` to `package.json`
- Updated `sonar-project.properties` version from outdated `1.2.0` to `1.6.3`
- Updated wiki pages (Home, Quick-Reference, API-Documentation, Development-and-Contributing) with current test counts and version info
- `npm audit` now reports **0 vulnerabilities** (was 6 high)

## [1.6.2] - 2026-03-22

### Fixed
- **Windows path bug in installer** - `bin/install.js` now uses `fileURLToPath()` instead of `decodeURIComponent(new URL(import.meta.url).pathname)` to fix doubled drive letter bug on Windows (#28)

### Technical
- Added `fileURLToPath` import from Node.js `url` module

## [1.6.1] - 2026-02-26

### Fixed
- GitHub Packages publish workflow now completes successfully

## [1.6.0] - 2026-02-26

### Added
- **Weekly token quota support** - API now returns multiple token limit windows
  - Dynamic label mapping using `unit` and `number` fields from API
  - `unit: 3, number: 5` → "Token usage(5 Hour)"
  - `unit: 6, number: 1` → "Token usage(Weekly)"
  - Fallback labels for unknown combinations: "Token usage(unit=X, number=Y)"
- **Account level display** - Shows subscription tier (Lite, Pro, etc.) in header
- **Long duration reset times** - Formats as "X days and Y hours" for durations ≥ 24 hours

### Changed
- Token limit labels now derived from API fields instead of hardcoded
- `getTokenLimitInfo()` explicitly selects 5-hour window for calculations
- `formatTimeUntilReset()` now shows days for long durations

### Fixed
- Mislabeling of weekly quota as "Token usage(5 Hour)" (#26)

### Technical
- New utility module: `src/utils/token-limits.ts`
- New test file: `tests/functional/token-limits.test.ts`
- Added `rawType`, `unit`, `number` fields to `QuotaLimitItem` interface

## [1.5.2] - 2026-02-07

### Added
- Release workflow now publishes to GitHub Packages in addition to npmjs.

### Technical
- Added a GitHub Packages publish job that scopes the package name at publish time (`@<owner>/opencode-glm-quota`) and publishes to `https://npm.pkg.github.com`.

## [1.5.1] - 2026-02-07

### Fixed
- Installer now always writes OpenCode's valid `plugin` config key (singular) instead of `plugins`.
- Installer migrates legacy `plugins` arrays into `plugin` and removes the invalid key.
- Added regression integration tests for fresh install config generation and legacy key migration.

## [1.5.0] - 2026-02-02

### Changed
- Refactored output formatting helpers in `src/index.ts` for clearer model/tool usage rendering.
- Consolidated repeated error-detail formatting logic in `src/api/client.ts`.

### Technical
- Centralized quota limit constants to UPPER_SNAKE_CASE defaults.
- Tightened integration test typing by removing `any` usage.
- Added explicit workflow permissions for CI and SonarCloud workflows.

### Added
- **Integration error coverage (catch block)**
  - New integration tests in `tests/integration/plugin-catch-block.test.ts`
  - Verifies boxed error handling for thrown `Error`, string throws, and multiline errors

- **TLS fixtures for HTTPS tests**
  - Added `tests/fixtures/test-key.pem` and `tests/fixtures/test-cert.pem`
  - Enables real HTTPS server testing without EPROTO failures
- **500+ Server Error Handling** - Graceful server error messages:
  - Extended `formatApiError()` to handle HTTP 500, 502, 503, etc. responses
  - User-friendly boxed message: "Server error. Please try again later."
  - Token sanitization applied to prevent credential exposure in error details
  - 60-character boxed error format for consistency
  - 4 new tests for 500+ error handling (all passing)

- **429 Rate Limit Error Handling** - Graceful rate limiting error messages:
  - `formatApiError()` function for HTTP 429 responses
  - User-friendly boxed message: "Too many requests. Please try again later."
  - Token sanitization applied to prevent credential exposure in error details
  - 60-character boxed error format for consistency
  - 4 new tests for 429 error handling (all passing)

- **403 Forbidden Error Handling** - Graceful permission error messages:
  - Extended `formatAuthError()` to handle HTTP 403 responses
  - User-friendly boxed message: "Access denied. You don't have permission."
  - Token sanitization applied to prevent credential exposure in error details
  - 60-character boxed error format for consistency
  - 4 new tests for 403 error handling (all passing)

- **401 Unauthorized Error Handling** - Graceful authentication error messages:
  - `formatAuthError()` function for HTTP 401 responses
  - User-friendly boxed message: "Authentication failed. Please check your credentials."
  - Token sanitization applied to prevent credential exposure in error details
  - 60-character boxed error format for consistency
  - 4 new tests for auth error handling (all passing)

### Fixed
- **HTTPS test server connectivity**
  - `makeRequest()` now honors URL ports (required for local HTTPS test servers)
  - `tests/module/http-client.test.ts` now uses real TLS certs
- **Box dimension constants**: Replaced hardcoded `60` values with `BOX_WIDTH.TOTAL` constant from `src/utils/box-constants.ts` in all test files for consistency

### Technical
- Slice 5 Task 9 complete: 500+ server error handling with TDD methodology
- Slice 5 Task 8 complete: 429 rate limit error handling with TDD methodology
- Slice 5 Task 7 complete: 403 Forbidden error handling with TDD methodology
- Slice 5 Task 6 complete: 401 error handling with TDD methodology
- Test count: 89 tests passing (85 existing + 4 new from Task 9)
- Files modified: `tests/error-handling/api-errors.test.ts`, `tests/error-handling/auth-errors.test.ts`, `src/api/client.ts`, `AGENTS.md`
- Added guideline in AGENTS.md: Always use `BOX_WIDTH` constants instead of hardcoding dimensions
- Commit: `346ade7` - "feat: add 500+ server error handling (slice5-09)"

---

## [1.4.2] - 2026-01-31

### Changed
- **Progress bar rendering**: Switched default bar characters to ASCII (`#` and `-`) to avoid double-width rendering in some terminals (e.g., VTE-based) and keep 60-column box alignment stable

### Technical
- Updated progress bar tests to match ASCII defaults

---

## [1.4.1] - 2026-01-31

### Fixed
- **Box alignment**: Centralized box layout constants to ensure consistent 60-character width across all output lines
  - Added `BOX_WIDTH` constant object with `CONTENT`, `BORDER_CHARS`, and `TOTAL` values
  - Removed duplicate local constants from formatting functions
  - All output lines now exactly 60 characters wide

### Added
- **Alignment validation tests**: 10 comprehensive integration tests to prevent future alignment regressions
  - Validates all lines are exactly 60 characters wide
  - Checks border consistency and section divider alignment
  - Tests Unicode box-drawing characters render correctly
  - Verifies progress bar characters don't break alignment

### Technical
- Improved code maintainability by centralizing layout values
- Enhanced test coverage from 50 to 60 tests (total)

---

## [1.4.0] - 2026-01-31

### Changed
- **Agent configuration format**: Migrated from JSON merge to Markdown file approach
  - Agent now defined in `integration/agents/glm-quota-exec.md` with YAML frontmatter
  - Installer copies MD file to `~/.config/opencode/agents/` (plural directory)
  - Removed `integration/opencode.jsonc` (no longer needed)
  - Cleaner separation of concerns: agent definition separate from plugin config

### Added
- **Markdown agent file**: `integration/agents/glm-quota-exec.md` with YAML frontmatter
  - `description`: Human-readable agent purpose
  - `mode: subagent`: Agent type
  - `hidden: true`: Hide from user-facing lists
  - `permission.edit: deny`, `permission.bash: deny`: Security constraints
  - System prompt in body section (not in frontmatter)

### Fixed
- **Migration path**: Installer now removes old JSON agent config from user's opencode.json
- **Directory naming**: Uses `agents/` (plural) per OpenCode official documentation
- **Uninstaller**: Cleans up both MD file and legacy JSON agent config

### Removed
- `integration/opencode.jsonc` - Agent moved to Markdown format
- JSON-based agent merging logic from installer

### Technical
- Installer updated to handle Markdown agent files
- Uninstaller updated to remove both MD and legacy JSON configs
- Documentation updated to reflect new approach (README.md, AGENTS.md)

---

## [1.3.4] - 2026-01-26

### Fixed
- **Progress bar width**: Reduced from 24 to 11 to create visible gap before right border
- **2-space gap preservation**: Kept `formatProgressBoxLine()` to ensure consistent spacing before border
- **ASCII bar rendering**: Confirmed ASCII bars (`█`, `░`) for terminal compatibility
- **Box border alignment**: Display-width aware padding for emoji and wide characters
- **Emoji header compatibility**: Removed emoji headers (📊, 🤖, 🔧) replaced with ASCII labels for consistent terminal rendering

---

## [1.3.3] - 2026-01-25

### Added
- **Uninstall command**: `opencode-glm-quota uninstall` removes OpenCode integration files, plugin entry, and agent config
### Fixed
- **Box border alignment**: Display-width aware padding for emoji and wide characters
- **Emoji header compatibility**: Removed emoji headers (📊, 🤖, 🔧) replaced with ASCII labels for consistent terminal rendering
### Changed
- Uninstaller attempts `npm remove opencode-glm-quota` (supports `--global`)

---

## [1.3.2] - 2026-01-25

### Added
- **Uninstall command**: `opencode-glm-quota uninstall` removes OpenCode integration files, plugin entry, and agent config

### Changed
- Uninstaller attempts `npm remove opencode-glm-quota` (supports `--global`)

---

## [1.3.1] - 2026-01-25

### Fixed
- **Installer crash on empty configs**: Initialize agent config before assigning glm-quota-exec to avoid postinstall failures
- **Duplicate merge logic**: Removed redundant merge block that referenced an undefined variable
- **Quota box alignment**: Narrowed progress bars to keep right border aligned in output table

---

## [1.3.0] - 2026-01-22

### Added
- **Global Installation & Setup Command** - Automatic OpenCode configuration:
  - `integration/` directory structure with command/, skill/, and opencode.jsonc
  - `bin/install.js` installer script that copies files to `~/.config/opencode/`
  - `npx @opencode-glm-quota/plugin install` command for easy setup
  - Config merging: preserves existing user configuration while adding glm-quota-exec agent
  - `--force` flag support for overwriting existing files
  - jsonc-parser dependency for parsing JSON with comments

### Changed
- Moved integration files from `.opencode/` to `integration/` directory
- Converted `opencode.json` to `opencode.jsonc` with helpful comments
- Updated package.json with bin entry and integration/ in files array
- Simplified installation: users can now run installer after npm install

### Technical
- New installer: `bin/install.js` (pure JavaScript)
- Integration files shipped with npm package:
  - `integration/command/glm_quota.md`
  - `integration/skills/glm-quota/SKILL.md` (plural directory, uppercase filename per OpenCode spec)
  - `integration/opencode.jsonc` (JSONC format with comments)
- Deep merge utility for safe config merging
- Error handling for permission, parse, and file operation errors
- Skill directory follows OpenCode specification: `skills/<name>/SKILL.md`

### Fixed
- **Installation package name**: Fixed README.md and installer to use `opencode-glm-quota` instead of scoped `@opencode-glm-quota/plugin`
- **Circular dependency**: Removed `opencode-glm-quota` from package.json dependencies (package was depending on itself)
- **Bin command name**: Changed `opencode-glm-quota-install` to `opencode-glm-quota` in package.json
- **Installer entry point**: Removed fragile condition, installer now always runs main() function
- **Empty plugins array**: Fixed installer to only create the array being used (either `plugin` or `plugins`), not both
- **Skill directory structure**: Renamed `integration/skill/` to `integration/skills/` (plural per OpenCode spec)
- **Skill file naming**: Renamed `glm-quota-skill.md` to `skills/glm-quota/SKILL.md` (uppercase per spec)
- **Manual config step**: Removed from README - installer now automatically adds plugin to config
- **Documentation project structure**: Updated README.md to reflect correct directory layout

### Files
- ✅ Installer tested successfully
- ✅ Files copied to ~/.config/opencode/ correctly
- ✅ Config merging preserves existing settings
- ✅ All files shipped with npm package

---

## [1.2.0] - 2026-01-21

### Added
- **Next Reset Time Countdown** - Dynamic reset timing display for quota management:
  - `formatTimeUntilReset()` utility function for human-readable countdowns
  - Enhanced `QuotaLimitItem` interface with `nextResetTime?: number` field
  - Displays "Resets in X hours Y minutes" under quota limits when available
  - Graceful fallback for missing or past reset timestamps
  - Edge case handling: null, undefined, past timestamps, invalid values

### Changed
- Updated `processQuotaLimit()` to preserve `nextResetTime` from TOKENS_LIMIT API responses
- Enhanced `formatOutput()` to display reset countdown under quota limits section
- Improved user experience with dynamic timing information instead of static percentages

### Technical
- New utility module: `src/utils/reset-timer.ts` (46 lines)
- Comprehensive test coverage: 13 new tests (9 functional + 4 integration)
- Total test count: 50 tests passing (37 existing + 13 new)
- All edge cases tested and passing (100% pass rate)

### Files
- `src/utils/reset-timer.ts` - Reset time formatting utility (NEW)
- `tests/functional/reset-timer.test.ts` - 9 functional tests (NEW)
- `tests/integration/reset-time-display.test.ts` - 4 integration tests (NEW)
- `src/index.ts` - Updated with reset countdown logic

### Quality
- ✅ TypeScript compiles without errors
- ✅ ESLint passes (0 errors, 0 warnings)
- ✅ All 50 tests passing (100%)
- ✅ Code follows AGENTS.md guidelines
- ✅ Pure functions, no side effects
- ✅ Type-safe with strict mode
- ✅ SonarCloud quality gate passing

### Fixed
- Removed duplicate `formatHeader()` function (TypeScript compilation error)
- Removed unused constants `LINE_CONTENT` and `LINE_INDENT` from formatHeader
- Added explicit return type to `getTokenLimitInfo()` function
- CI workflow now generates coverage reports (fixes missing artifact warning)

### Git Commits
- `17e300b` - "feat: add next reset time countdown display"
- `95cae50` - "fix: resolve all SonarCloud and linting issues"
- `fdace5a` - "ci: generate coverage reports in CI workflow"
- Branch: `feature/slice-4.5-reset-time` (committed and pushed to remote)

---

## [1.1.0] - 2026-01-18

### Added
- **Complete GLM Quota Plugin** with full functionality:
  - Real-time quota monitoring (5-hour token cycle, monthly MCP usage)
  - Model usage statistics (24-hour rolling window)
  - MCP tool usage tracking (web_search, web_reader, zread)
  - ASCII table output with visual progress bars (╔ ═ ╗ ║ ╠ ╣ ╚)
  - Cross-platform support (Linux, macOS, Windows)

### Changed
- Migrated from standalone script to complete OpenCode plugin architecture
- Full API integration replacing placeholder messages
- Enhanced credential discovery with multi-format support

### Technical
- 462 lines TypeScript (7 modules)
- 3 API endpoints: quota limits, model usage, tool usage
- 2 platforms: Z.AI (global), ZHIPU (China)
- Native HTTPS client with timeout and error handling

### Files
- `src/api/client.ts`, `endpoints.ts`, `platforms.ts`
- `src/utils/date-formatter.ts`, `progress-bar.ts`, `time-window.ts`
- `.opencode/command/glm_quota.md`, `opencode.json`, `plugin/`, `skill/`

---

## [1.0.0] - 2026-01-18

### Added
- Complete OpenCode plugin implementation with full GLM quota querying functionality
- **Authentication & Credential Discovery**:
  - OpenCode auth.json file reading (cross-platform: Linux, macOS, Windows)
  - Environment variable fallback (ZAI_API_KEY, ZHIPU_API_KEY, ZHIPUAI_API_KEY)
  - Support for multiple provider IDs (zai-coding-plan, zai, z-ai, z.ai, zhipu, zhipuai)
  - Flexible API key extraction (supports apiKey, api_key, token, key, accessToken, auth_token)

- **Platform Detection**:
  - Z.AI (Global) platform support with api.z.ai endpoints
  - ZHIPU (China) platform support with open.bigmodel.cn / dev.bigmodel.cn endpoints
  - Provider ID to platform mapping with validation

- **API Integration**:
  - Native HTTPS client with timeout handling and connection cleanup
  - Three monitoring endpoints: quota limits, model usage, tool/MCP usage
  - Time window calculation (24-hour rolling window)
  - Query parameter encoding and URL construction
  - Token sanitization in error messages

- **Response Processing**:
  - Quota limit parsing with human-readable type labels
  - Model usage statistics aggregation
  - MCP tool usage breakdown (Network Searches, Web Reads, ZRead calls)
  - Usage percentage calculations

- **Output Formatting**:
  - ASCII table rendering with box-drawing characters (╔, ╠, ║, ╚, ╟, ╢)
  - Progress bar visualization (█ █ ▒ ░)
  - Platform and time period headers
  - Token formatting with thousand separators

- **OpenCode Integration**:
  - `/glm_quota` slash command
  - Minimal executor agent configuration for low context usage
  - Skill documentation for TUI discovery

### Changed
- **Architecture**: Complete rewrite from standalone script to OpenCode plugin architecture
- **Authentication**: Migrated from URL parsing to provider ID-based platform detection
- **Output**: Replaced simple text output with formatted ASCII tables
- **Dependencies**: Reduced to minimal set (@opencode-ai/plugin only)

### Technical Details
- **Lines of Code**: ~462 (TypeScript) + ~500 (tests, configs, docs)
- **Modules**: 7 (index, client, endpoints, platforms, date-formatter, progress-bar, time-window)
- **Test Coverage**: Functional tests for all utility modules, platform detection, credential discovery
- **Platforms**: Z.AI (Global) and ZHIPU (China)
- **API Endpoints**: 3 (quota/limit, model-usage, tool-usage)

### Files Added
```
src/api/client.ts          # HTTPS client with timeout and error handling
src/api/endpoints.ts       # Platform-specific endpoint definitions
src/api/platforms.ts       # Platform detection and naming
src/utils/date-formatter.ts # Date/time formatting utilities
src/utils/progress-bar.ts  # Progress bar rendering
src/utils/time-window.ts   # Rolling window calculation
.opencode/command/glm_quota.md    # Slash command configuration
.opencode/opencode.json           # Agent configuration
.opencode/plugin/glm-quota.ts     # Plugin configuration
.opencode/skill/glm-quota-skill.md # Skill documentation
tests/functional/date-formatter.test.ts
tests/functional/progress-bar.test.ts
tests/functional/time-window.test.ts
tests/module/platform-detection.test.ts
scripts/query-usage.mjs    # Standalone query utility
```

### Removed
- Legacy standalone script architecture
- Duplicate test files (.test.js versions)
- Temporary documentation files (COMPLETE_FIX_GUIDE.md, PLUGIN_TROUBLESHOOTING.md, TESTING_SLICE1.md)
- Old query-usage.mjs in docs/

### Security
- Token masking in error messages
- File permission validation for auth.json (0600 check on Unix)
- Silent credential parsing failures (no sensitive data in logs)

---

## [0.1.0] - 2026-01-17

### Added
- Initial changelog file created to track architectural transformation from standalone Claude Code script to OpenCode plugin architecture
- AGENTS.md updated to reference changelog for developer guidance
- Proper versioned changelog format following Keep a Changelog standard

---

### Changed
- OpenCode plugin architecture documentation updated to reflect correct authentication system (provider ID-based, not URL parsing)
- Environment variables documented as fallback for development/testing only (not primary method)
- Fail-fast philosophy documented (no retry logic, user controls retries)
- Security requirements documented (token masking, file permissions)
- Request timeout and connection cleanup added to PRD and AGENTS.md
- Platform detection changed from URL parsing to provider ID mapping
- Dev platform support (dev.bigmodel.cn) added
- Code style guidelines updated to match OpenCode plugin architecture
- Testing section updated to remove retry logic tests, add security tests
- Documentation updated to reference CHANGELOG.md

### Deprecated
- Old summary document (UPDATE-SUMMARY.md) replaced with proper changelog format
- Manual authentication setup instructions removed (OpenCode handles this automatically)

### Fixed
- Typo in "GLM" corrected to "GLM" throughout documents
- Platform detection inconsistencies resolved (now consistent with provider ID approach)
- Authentication approach aligned with OpenCode's plugin system (no direct auth.json reading)
- Error handling philosophy clarified (fail-fast, no retry logic)
- Environment variable role clarified (fallback for dev/testing only)
