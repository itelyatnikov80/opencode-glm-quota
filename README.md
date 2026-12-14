# opencode-glm-quota

[![CI](https://github.com/itelyatnikov80/opencode-glm-quota/actions/workflows/ci.yml/badge.svg)](https://github.com/itelyatnikov80/opencode-glm-quota/actions/workflows/ci.yml)
[![Secret Scan](https://github.com/itelyatnikov80/opencode-glm-quota/actions/workflows/secrets.yml/badge.svg)](https://github.com/itelyatnikov80/opencode-glm-quota/actions/workflows/secrets.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

OpenCode plugin for the Z.ai GLM Coding Plan: a credit meter in the terminal footers, a `/zai-limits` dialog and the `glm_quota` tool, with the usage of every API key stored in OpenCode. Neither the meter nor the dialog calls a model.

> **Requires OpenCode V2.** The plugin is a plain V2 plugin object (`{ id, setup }`). V1 plugin implementations do not load in OpenCode V2.

> [!NOTE]
> **This is a fork** of [guyinwonder168/opencode-glm-quota](https://github.com/guyinwonder168/opencode-glm-quota) (MIT), maintained by [itelyatnikov80](https://github.com/itelyatnikov80). The original work and its authors are credited under [License](#license) and [Acknowledgments](#acknowledgments). Everything that differs from the upstream repository is described here and in detail, in Russian, in [docs/fork.ru.md](docs/fork.ru.md).

## What differs from upstream

| | Upstream `main` (1.8.1) | This fork |
|---|---|---|
| Plugin API | OpenCode V1 (`@opencode-ai/plugin`) | OpenCode V2: a plain `{ id, setup }` object, the tool registered with `ctx.tool.transform` |
| Terminal UI | Markdown command, run through an agent (a model call per report) | A credit meter in the footers and a `/zai-limits` dialog; no agent, no model call |
| Credentials | `auth.json`, environment variables | OpenCode v2 SQLite store (`opencode.db`) first, then `auth.json`, then environment variables |
| Keys in the report | The first key found | Every stored key, with a per-key summary |
| Plan model | Token-based plans (`TOKENS_LIMIT`), assumed allowance of 40,000,000 tokens | Whatever the plan reports: credits-based (`CREDIT_LIMIT`) and legacy token-based plans render the same way, nothing is assumed |
| API rejections | Empty "No data available" tables | The API error is shown, in the row of the key it belongs to |
| Dependencies | `@opencode-ai/plugin`, `baseline-browser-mapping`, … | None at runtime: OpenCode supplies the plugin SDK and the UI runtime |
| Development toolchain | ESLint 8, `@typescript-eslint` 6, `c8` 10, Node.js 18 | ESLint 10, `typescript-eslint` 8, `c8` 12; Node.js 20.19 or newer to build and test |

## Features

- 🔑 **Usage per API key** - every key stored in OpenCode is queried. With two or more keys the report starts with a summary table: one row per key with its label, active/inactive status, plan, one column per quota window, and 24h tokens and calls.
- 📉 **Credit meter in the terminal** - the bottom line shows the share used in the plan's windows and the time left until each starts over, refreshed every two minutes.
- 🪟 **`/zai-limits` dialog** - the whole report in a scrollable dialog; `r` refreshes it, `esc` closes it.
- 📊 **Quota windows as the plan defines them** - windows are named by their length (`5h`, `Weekly`, `MCP (1 Month)`) and usage is shown as `used / allowance unit (share)`, so credits-based and token-based plans read the same.
- 🤖 Model usage of the last 24 hours, total and per model.
- 🔧 MCP tool usage (web search, web reader, Zread) and the monthly MCP allowance when the plan has one.
- 🌍 Supports both Global (api.z.ai) and CN (open.bigmodel.cn) platforms.
- 🔐 Automatic credential discovery; a key stored in several places is listed once.
- ⏰ Reset countdown with the local clock time (`3h 42m (18:15)`).
- ⚡ Fail-fast error handling (no retry logic - you decide when to retry). Each endpoint either delivers its data or fails on its own: a key the API rejects is reported in its own row and does not hide the other keys.

## Installation

### Requirements

- OpenCode V2.
- Node.js 20.19 or newer to build and test. The lint and coverage tools (`eslint` 10, `c8` 12) need it; CI tests Node 20, 22 and 24. The plugin itself runs inside OpenCode.
- No `sqlite3` command-line tool: inside OpenCode the plugin reads the v2 credential store through the runtime's built-in `bun:sqlite`. The `sqlite3` CLI is only the fallback outside OpenCode (tests, other runtimes).

### Option 1: npm

```
opencode plugin add @itelyatnikov80/opencode-glm-quota
```

OpenCode installs the package from npm and updates it on its own. Pin a version with `@itelyatnikov80/opencode-glm-quota@3.0.0`. Then restart OpenCode or run `/reload`.

**The name without the scope is the upstream package.** `opencode-glm-quota` (without `@itelyatnikov80/`) is published by the upstream project and still uses the V1 plugin API; it does not load in OpenCode V2.

### Option 2: build from this repository

To run the code of this repository, or a change that is not released yet, build it yourself:

```bash
git clone https://github.com/itelyatnikov80/opencode-glm-quota.git
cd opencode-glm-quota
npm install             # development dependencies only; nothing runs after the install
npm run build           # compiles TypeScript to dist/
mkdir -p ~/.config/opencode/plugins/opencode-glm-quota
cp package.json ~/.config/opencode/plugins/opencode-glm-quota/
cp -R dist ~/.config/opencode/plugins/opencode-glm-quota/
```

Then point OpenCode at that folder. `package.json` belongs in it: OpenCode loads the terminal part through its `./tui` export.

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/Users/you/.config/opencode/plugins/opencode-glm-quota"]
}
```

**Coming from an earlier version of this fork?** Delete the files it copied into `~/.config/opencode`: `command/glm_quota.md`, `agents/glm-quota-exec.md` and `skills/glm-quota/`. The Markdown command `/glm_quota` sent every report through an agent; `/zai-limits` is a command of the terminal UI and needs no files.

Keep one copy of the plugin: two copies give two plugins with the same `id`, and running sessions keep answering with the previous one. If an earlier version lives in `~/.config/opencode/plugins/`, move it elsewhere. After you change the `plugins` entry, run `/reload`: OpenCode applies configuration changes live, but a plugin that was already loaded stays active in running sessions until they are reloaded.

There is no installer: nothing is copied into your configuration and nothing runs at `npm install`.

Observed with OpenCode 2.1.2 and 2.5.1.

### Uninstall

From npm: `opencode plugin remove @itelyatnikov80/opencode-glm-quota`. From source: remove the `plugins` entry from `~/.config/opencode/opencode.json(c)` and delete the plugin folder. If an earlier version left them, also delete `~/.config/opencode/command/glm_quota.md`, `~/.config/opencode/skills/glm-quota/` and `~/.config/opencode/agents/glm-quota-exec.md`.

## Quick Start

Authenticate once with `/connect` in OpenCode (choose "Z.AI Coding Plan", "Z.AI" or "Zhipu"). The meter appears in the bottom line by itself, `/zai-limits` opens the report, and agents can ask the `glm_quota` tool.

## Usage

### Terminal UI

OpenCode loads the terminal part of the plugin next to the tool, through the `./tui` export of `package.json`. It needs no files in your configuration.

- **Credit meter.** The bottom line of the home screen, and the footer of the prompt inside a session, show one line for the key OpenCode is using:

  ```
  Z.ai 5h 26.3% (1h 57m) | Weekly 66.0% (4h 47m)
  ```

  Each window the plan reports appears with the share used and the time left until it starts over. The line reads `Z.ai full` while nothing is used, and `Z.ai ⚠️ <error>` when the usage could not be read. Its colour follows what is left of the first window: green above 30 %, yellow above 10 %, red after that, in the colours of the OpenCode theme. The quota of that key is read again every two minutes, with a single request; the countdowns move every minute.
- **`/zai-limits`.** Opens the report of every stored key in a scrollable dialog (arrow keys, PgUp and PgDn). The whole report is read when the dialog opens and on `r`; `esc` closes the dialog. The command is in the list of slash commands; it is not in the command palette.

### The `glm_quota` tool

The tool takes no input. Agents and Code Mode receive the Markdown report shown below; the dialog prints the same report as plain text.

### Output example

Two keys are stored. The active one is on a credits-based plan; the other one is rejected by the API. Numbers are illustrative.

```markdown
### 📊 Z.ai GLM Coding Plan — Max

- **Platform**: Z.AI
- **Period**: 2026-12-12 14:00:00 → 2026-12-13 14:59:59
- **Key**: Work key (opencode.db)

##### 🔑 Usage by API Key (2 keys)

| Key | Status | Plan | 5h | Weekly | Tokens (24h) | Calls (24h) |
|---|---|---|---|---|---|---|
| Work key | active | Max | 14.5% | 12.3% | 12,500,000 | 1,234 |
| Old key | inactive | ⚠️ API Returned Error | — | — | — | — |

##### 🪙 Quota Limits

| Window | Used | Resets In |
|---|---|---|
| ⏱️ 5h | 4,050 / 28,000 credits (14.5%) | 3h 42m (18:15) |
| 📅 Weekly | 17,200 / 140,000 credits (12.3%) | 3d 12h (Sat 15:10) |

##### 🤖 Model Usage (24h)

| Model | Tokens | Calls |
|---|---|---|
| Total | 12,500,000 | 1,234 |
| GLM-5.4 | 12,300,000 | — |
| GLM-5.3-Flash | 200,000 | — |

##### 🛠️ Tool Usage (24h)

| Tool | Count |
|---|---|
| Network Searches | 0 |
| Web Reads | 0 |
| ZRead Calls | 0 |

#### 🔑 Old key (inactive, opencode.db)

### ⚠️ API Returned Error

- **Code**: 1000
- **Msg**: 身份验证失败。

The Z.ai monitoring API rejected the request.

**How to fix:**
1. Run `/connect` to re-authenticate.
2. Check if your subscription has expired.
```

With a single stored key there is no summary table and the report is just that key's part.

### How the report is built

- **Nothing is assumed about the plan.** The plugin does not know plan sizes, tier names or units. It prints what the API returns for the key.
- **Windows** come from `unit` and `number` of each limit: `unit: 3` is hours (`5h`), `unit: 6` is weeks (`Weekly`), `TIME_LIMIT` is the monthly MCP pool (`MCP (1 Month)`). Any other code is shown with its raw values (`usage(unit=2, number=30)`) rather than dropped.
- **Usage** is `currentValue / usage`, in the unit named after the limit type (credits, tokens, calls). The used share is computed from these amounts; the API's own `percentage` is only used when amounts are missing, because it is a floored integer.
- **Token totals stand on their own.** On a credits-based plan the allowance is in credits, so a token count is never divided by it.
- **`level`** (Lite, Pro, Max, …) is printed as the API reports it.
- The "MCP Tool Breakdown" table appears only when the plan has a monthly MCP allowance.
- Every key gets its own part. A failure is printed once per key, in that key's part, and never instead of the other keys.

### Authentication

Keys are stored by OpenCode itself: `/connect`. For development and tests only, the plugin also reads environment variables:

```bash
export ZAI_API_KEY="your-api-key"          # Global platform (api.z.ai)
export ZHIPU_API_KEY="your-api-key"        # CN platform (open.bigmodel.cn)
```

### Error handling

The plugin fails fast: no retries. An API rejection is rendered as an error block with the code and message of the response, for example `API Returned Error`, `- **Code**: 1000`. The three endpoints of a key are asked at the same time, and each one either delivers its data or fails on its own, so a timeout on one endpoint costs only that table.

## API Reference

The plugin makes the same three requests as the official Z.ai usage query plugin (see [Sources](#sources)):

| Endpoint | Purpose | Query params |
|----------|---------|--------------|
| `/api/monitor/usage/quota/limit` | Quota windows of the plan | none |
| `/api/monitor/usage/model-usage` | Model usage | `startTime`, `endTime` (required) |
| `/api/monitor/usage/tool-usage` | MCP tool usage | `startTime`, `endTime` (required) |

**Request format.** `GET` over HTTPS. The key goes into the `Authorization` header as is, without a `Bearer` prefix:

```http
Authorization: {api-key}
Accept-Language: en-US,en
Content-Type: application/json
```

`startTime` and `endTime` are URL-encoded as `yyyy-MM-dd HH:mm:ss`. The plugin asks for a 24-hour rolling window: yesterday at the current hour to the end of the current hour (`2026-12-12 14:00:00` → `2026-12-13 14:59:59`).

**Response envelope.** `{ "code": 200, "msg": "…", "data": { … }, "success": true }`. A rejection can arrive with HTTP status 200: `success` is then `false` and `code`/`msg` say why (`1000` for an invalid key, `500` for missing parameters).

**Quota response (`data`).**

| Field | Meaning |
|-------|---------|
| `level` | Plan tier as the API names it (`lite`, `pro`, `max`, …) |
| `limits[]` | One entry per quota window |
| `limits[].type` | `CREDIT_LIMIT` (credits-based plans), `TOKENS_LIMIT` (legacy token-based plans), `TIME_LIMIT` (monthly MCP tool calls) |
| `limits[].unit`, `limits[].number` | Window length: `unit: 3, number: 5` is a 5-hour window, `unit: 6, number: 1` a weekly one |
| `limits[].usage` | The allowance of the window |
| `limits[].currentValue` | What is used |
| `limits[].remaining` | What is left, as the server computes it |
| `limits[].percentage` | Used share, a floored integer |
| `limits[].nextResetTime` | Reset time, Unix milliseconds; may be absent |
| `limits[].usageDetails[]` | For `TIME_LIMIT`: usage per tool (`search-prime`, `web-reader`, `zread`) |

**Usage responses (`data.totalUsage`).** `totalTokensUsage`, `totalModelCallCount` and `modelSummaryList[]` for models; `totalNetworkSearchCount`, `totalWebReadMcpCount` and `totalZreadMcpCount` for tools.

The monitoring endpoints are not part of the public Z.ai API reference; they are the endpoints the official usage query plugin and the plan's console use, and they may change. Only the Personal plan is covered by the official plugin.

### Platform detection

The platform is detected from the provider ID the key is stored under:

| Provider ID | Platform | API base URL |
|-------------|----------|--------------|
| `zai-coding-plan`, `zai`, `z-ai`, `z.ai` | ZAI | `https://api.z.ai` |
| `zhipu`, `zhipuai` | ZHIPU | `https://open.bigmodel.cn` |

### Credential sources

Keys are collected in this order. Every key found goes into the report; the first one is the key OpenCode is using and feeds the meter:

1. **OpenCode v2 credential store** - SQLite `~/.local/share/opencode/opencode.db`, table `credential`, read in read-only mode (`bun:sqlite` inside OpenCode, the `sqlite3` CLI elsewhere). Rows are taken active first, then most recently updated; the active flag is kept and shown in the report. `XDG_DATA_HOME` is respected.
2. **OpenCode v1 `auth.json`** - `~/.local/share/opencode/auth.json`, plus the legacy `%LOCALAPPDATA%\opencode\auth.json` on Windows.
3. **Environment variables** - `ZAI_API_KEY`, `ZHIPU_API_KEY` or `ZHIPUAI_API_KEY` (development and tests only).

A key that appears in several sources is listed once, from the first source. Keys themselves never reach the report: rows are identified by the label stored in OpenCode, and keys that share a label are numbered (`Plan`, `Plan (2)`).

## Development

```bash
npm install             # development dependencies only
npm run build           # compile TypeScript to dist/
npm run lint            # eslint src/
npm test                # all tests (node:test through tsx)
npm run test:coverage
npx tsx --test tests/report.test.ts     # one file
npm run check:sdk       # type-check src/ against the real plugin SDK and UI packages
```

`check:sdk` installs `@opencode/plugin`, `@opencode/theme`, `solid-js` and `@opentui/solid` without saving them, so `package-lock.json` stays untouched; run `npm ci` afterwards to drop them again.

Tests never read your real credentials: they point the plugin at temporary stores. Tests that need the `sqlite3` CLI are skipped where it is missing.

The terminal part cannot run outside OpenCode (its runtime modules come from the host), so it is checked by the build, by the type-check against the real packages and by hand in the terminal UI: build, point `plugins` at a folder with `package.json` and `dist/`, run `/reload`, then look at the bottom line and at `/zai-limits`.

### Project structure

```
src/
  index.ts        # The plugin and the glm_quota tool
  quota.ts        # The model: API responses are parsed here, once, into a typed snapshot (KeyUsage)
  report.ts       # The Markdown report, the text report of the dialog and the footer meter
  tui.ts          # The terminal part: the meter in the footers and the /zai-limits dialog
  credentials.ts  # The stored keys (opencode.db -> auth.json -> environment)
  api.ts          # The usage monitoring API: one GET per endpoint, every failure a UsageError
  errors.ts       # UsageError: a failure in a form both reports can print
  values.ts       # Reading values out of untyped JSON without throwing
  types/          # Local declarations of the SDK members in use (no runtime role)
tests/            # node:test files, one per source file, and their helpers
scripts/
  release-notes.mjs  # Entry of the CHANGELOG section as release notes
docs/fork.ru.md   # Detailed documentation of this fork (Russian)
.gitleaks.toml    # Secret scanning rules
tsconfig.sdk.json # Type-check of src/ against the real plugin SDK (CI: npm run check:sdk)
```

For coding conventions see [AGENTS.md](AGENTS.md).

### Dependencies

| Package | Kind | Used for |
|---------|------|----------|
| `typescript`, `tsx` | development | Build; test runner |
| `eslint`, `@eslint/js`, `typescript-eslint` | development | Lint (ESLint 10, flat config in `eslint.config.js`) |
| `c8` | development | Test coverage |
| `@types/node` | development | Node.js types |

The plugin has no runtime dependency.

**The plugin SDK is not a dependency either.** OpenCode supplies `@opencode/plugin` whenever it loads a plugin, so an installed copy would only bring the SDK's dependency tree into this repository. `src/types/` declares the members this plugin uses; `tsconfig.json` maps the specifiers to those files for the build and the tests, and the compiled files keep the bare imports that OpenCode resolves. `npm run check:sdk` (CI) type-checks `src/` against the real packages, so drift between the declarations and the SDK fails the build.

### Releases

The fork is published to npm as `@itelyatnikov80/opencode-glm-quota`: the name `opencode-glm-quota` belongs to the upstream project.

1. **Once, on npmjs.com**: in the settings of the package, add a trusted publisher for GitHub Actions with the organization or user `itelyatnikov80`, the repository `opencode-glm-quota`, the workflow file `release.yml`, and *npm publish* allowed. No token is stored in the repository. The form is described in [npm's documentation](https://docs.npmjs.com/trusted-publishers/); a new trusted publisher has to publish successfully within two days.
2. **Cut a release**: set `version` in `package.json`, turn the `Unreleased` section of `CHANGELOG.md` into `## [X.Y.Z] - YYYY-MM-DD`, commit, tag `vX.Y.Z` and push the tag.
3. The `Release` workflow runs CI, checks that the tag, `package.json` and the CHANGELOG name the same version, smoke-tests the tarball, publishes it with a provenance statement and creates the GitHub release from the CHANGELOG section.

### Secret scan locally

Every pull request is scanned for secrets (see [Security checks](#security-checks)). Run the same scan before pushing:

```bash
gitleaks dir . --config .gitleaks.toml     # working tree
gitleaks git . --config .gitleaks.toml     # commit history
```

If a test needs an intentional fake value, add `// gitleaks:allow` at the end of that line.

## Security checks

| Check | Where | What it does |
|-------|-------|--------------|
| Secret scanning, push protection | GitHub settings | Blocks pushes with known secret formats, alerts on leaks |
| **Secret Scan** | CI, every pull request and push to `main` | gitleaks with the default rules plus the Z.ai key format and hardcoded passwords. A self-test makes sure the project rules still fire |
| Dependabot alerts, malware alerts, security updates | GitHub settings | Vulnerability and malware advisories for dependencies; automatic fix pull requests |
| Dependabot version updates | `.github/dependabot.yml` | Weekly pull requests for npm and GitHub Actions updates |
| CodeQL | GitHub code scanning default setup | Static analysis of the JavaScript/TypeScript code |
| CI | CI | Lint, build and tests on Node 20, 22 and 24, and a type-check of `src/` against the real plugin SDK |

**Known alerts.** None is open (checked on 2026-12-14). Two transitive packages are held by `overrides` in `package.json`, because the lint and coverage tools declare ranges that still carry advisories: `minimatch` 11 and `glob` 14 (the latter for `c8`; its coverage report was verified to be identical with `glob` 13 and 14). Details: [CHANGELOG.md](CHANGELOG.md) and [docs/fork.ru.md](docs/fork.ru.md).

## Contributing

Pull requests are welcome. A pull request is merged when **CI** and **Secret Scan** are green. Never commit a real API key: tests use fake values, and an intentional fake that the scanner flags gets a `// gitleaks:allow` comment.

Guidelines for code style and commits are in [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md).

## License

MIT © 2026. See [LICENSE](LICENSE).

This repository is a fork of [opencode-glm-quota](https://github.com/guyinwonder168/opencode-glm-quota) by [guyinwonder168](https://github.com/guyinwonder168) and contributors. Their work is kept under the same MIT license; changes made in this fork are published under it as well.

## Acknowledgments

- **[guyinwonder168/opencode-glm-quota](https://github.com/guyinwonder168/opencode-glm-quota)** - the original OpenCode plugin this fork continues.
- **[zai-org/zai-coding-plugins](https://github.com/zai-org/zai-coding-plugins)** - Z.ai's official coding plugins, the origin of the usage query and of the original plugin.
- Built for [OpenCode](https://opencode.ai).

### Sources

Checked against these pages on 2026-12-13:

- [Usage Query Plugin](https://docs.z.ai/devpack/extension/usage-query-plugin) - the official `glm-plan-usage` plugin and its request format.
- [GLM Coding Plan overview](https://docs.z.ai/devpack/overview) - credit allowances per plan (Lite 2,000 / Pro 12,000 / Max 28,000 per 5 hours) and the credit calculation.
- [Plan Update Announcement](https://docs.z.ai/devpack/notice/usage-revision) - the move to credits-based plans on July 30, 2026.
- [API Key Management Guide](https://docs.z.ai/devpack/notice/api-key-management) - Standard, Coding Plan and Team Plan keys since October 16, 2026.
- [Credits Pack User Guide](https://docs.z.ai/devpack/credits-pack) - extra credits beyond the plan's allowance.
- [Building plugins](https://opencode.ai/docs/build/plugins) - how OpenCode V2 loads plugins.

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for version history and detailed changes.
