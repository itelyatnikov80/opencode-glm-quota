# opencode-glm-quota

[![CI](https://github.com/itelyatnikov80/opencode-glm-quota/actions/workflows/ci.yml/badge.svg)](https://github.com/itelyatnikov80/opencode-glm-quota/actions/workflows/ci.yml)
[![Secret Scan](https://github.com/itelyatnikov80/opencode-glm-quota/actions/workflows/secrets.yml/badge.svg)](https://github.com/itelyatnikov80/opencode-glm-quota/actions/workflows/secrets.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

OpenCode plugin to query Z.ai GLM Coding Plan usage statistics: quota windows, model usage and MCP tool usage, for every API key stored in OpenCode.

> **Requires OpenCode V2.** The plugin uses the V2 plugin API (`Plugin.define`). V1 plugin implementations do not load in OpenCode V2.

> [!NOTE]
> **This is a fork** of [guyinwonder168/opencode-glm-quota](https://github.com/guyinwonder168/opencode-glm-quota) (MIT), maintained by [itelyatnikov80](https://github.com/itelyatnikov80). The original work and its authors are credited under [License](#license) and [Acknowledgments](#acknowledgments). Everything that differs from the upstream repository is described here and in detail, in Russian, in [docs/fork.ru.md](docs/fork.ru.md).

## What differs from upstream

| | Upstream `main` (1.8.1) | This fork |
|---|---|---|
| Plugin API | OpenCode V1 (`@opencode-ai/plugin`) | OpenCode V2 (`Plugin.define`, tool registered with `ctx.tool.transform`) |
| Credentials | `auth.json`, environment variables | OpenCode v2 SQLite store (`opencode.db`) first, then `auth.json`, then environment variables |
| Keys in the report | The first key found | Every stored key, with a per-key summary |
| Plan model | Token-based plans (`TOKENS_LIMIT`), assumed allowance of 40,000,000 tokens | Whatever the plan reports: credits-based (`CREDIT_LIMIT`) and legacy token-based plans render the same way, nothing is assumed |
| API rejections | Empty "No data available" tables | The API error is shown, in the row of the key it belongs to |
| Dependencies | `@opencode-ai/plugin`, `baseline-browser-mapping`, … | `jsonc-parser` is the only runtime dependency; the plugin SDK is supplied by OpenCode |
| Development toolchain | ESLint 8, `@typescript-eslint` 6, `c8` 10, Node.js 18 | ESLint 10, `typescript-eslint` 8, `c8` 12; Node.js 20.19 or newer to build and test |

## Features

- 🔑 **Usage per API key** - every key stored in OpenCode is queried. With two or more keys the report starts with a summary table: one row per key with its label, active/inactive status, plan, one column per quota window, and 24h tokens and calls.
- 📊 **Quota windows as the plan defines them** - windows are named by their length (`5h Window`, `Weekly Window`) and usage is shown as `used / allowance (share)` in the plan's own unit, so credits-based and token-based plans read the same.
- 🤖 Model usage statistics for a 24-hour rolling window, with an optional per-model breakdown.
- 🔧 MCP tool usage (web search, web reader, Zread) and the monthly MCP allowance when the plan has one.
- 🌍 Supports both Global (api.z.ai) and CN (open.bigmodel.cn) platforms.
- 🔐 Automatic credential discovery; a key stored in several places is listed once.
- ⏰ Reset countdown with the local clock time (`3h 42m (18:15)`).
- ⚡ Fail-fast error handling (no retry logic - you decide when to retry). A key the API rejects is reported in its own row and does not hide the other keys.

## Installation

### Requirements

- OpenCode V2.
- Node.js 20.19 or newer to build and test. The lint and coverage tools (`eslint` 10, `c8` 12) need it; CI tests Node 20, 22 and 24. The plugin itself runs inside OpenCode, and `bin/install.js` works on older Node.js versions.
- No `sqlite3` command-line tool: inside OpenCode the plugin reads the v2 credential store through the runtime's built-in `bun:sqlite`. The `sqlite3` CLI is only the fallback outside OpenCode (tests, other runtimes).

### Option 1: build from this repository

The npm package `opencode-glm-quota` is published by the upstream project and still uses the V1 plugin API. This fork's V2 port is not published to npm, so install it from source:

```bash
git clone https://github.com/itelyatnikov80/opencode-glm-quota.git
cd opencode-glm-quota
npm install        # dependencies only: nothing touches your OpenCode configuration
npm run build      # compiles TypeScript to dist/
mkdir -p ~/.config/opencode/plugins/opencode-glm-quota
cp -R dist/. ~/.config/opencode/plugins/opencode-glm-quota/
```

**Every directory with an `index.js` under `~/.config/opencode/plugins/` is loaded automatically**, so no `plugins` entry is needed, and listing the same directory again does not load it twice. Pointing `plugins` at the `dist` directory works as well:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/opencode-glm-quota/dist"]
}
```

**The `/glm_quota` command.** To get the command, the skill and the agent, copy the three integration files (without them the tool still works through agents and in Code Mode):

```bash
mkdir -p ~/.config/opencode/command ~/.config/opencode/skills/glm-quota ~/.config/opencode/agents
cp integration/command/glm_quota.md      ~/.config/opencode/command/
cp integration/skills/glm-quota/SKILL.md ~/.config/opencode/skills/glm-quota/
cp integration/agents/glm-quota-exec.md  ~/.config/opencode/agents/
```

Keep one copy of the plugin in that directory: two copies give two plugins with the same `id`, and running sessions keep answering with the previous one. If an earlier version of this plugin lives there, move it elsewhere; the directory is watched, so no reload is needed for that. After you change the `plugins` entry, run `/reload`: OpenCode applies configuration changes live, but a plugin that was already loaded stays active in running sessions until they are reloaded.

`bin/install.js` is no longer started by `npm install` (it used to run through `postinstall`). It copies the integration files, but also writes the **package name** `opencode-glm-quota` into `plugins`, and that name resolves to the upstream npm package, which is V1-only. Run it only on purpose: `node bin/install.js --force`.

Observed with OpenCode 2.1.2.

### Option 2: npm (upstream package, V1 only)

```bash
npm install opencode-glm-quota
npx opencode-glm-quota install
```

This installs the upstream 1.x plugin. It does not load in OpenCode V2.

### Uninstall (source install)

Remove the `plugins` entry from `~/.config/opencode/opencode.json(c)` and delete the copied files: `~/.config/opencode/command/glm_quota.md`, `~/.config/opencode/skills/glm-quota/` and `~/.config/opencode/agents/glm-quota-exec.md`.

## Quick Start

Authenticate once with `/connect` in OpenCode (choose "Z.AI Coding Plan", "Z.AI" or "Zhipu"), then run:

```bash
/glm_quota
```

The plugin finds the stored keys by itself and prints the report.

## Usage

The `/glm_quota` command calls the `glm_quota` tool without arguments. The tool (also available to agents and in Code Mode) accepts two optional flags:

| Input | Default | Effect |
|-------|---------|--------|
| `detailed` | `false` | Adds a per-model token breakdown to the "Model Usage" table |
| `allKeys` | `false` | Adds a full report for every stored key, not only the active one |

### Output example

Two keys are stored. The active one is on a credits-based plan; the other one is rejected by the API.

```markdown
### 📊 Z.ai GLM Coding Plan — Max

- **Platform**: Z.AI
- **Period**: 2026-12-12 14:00:00 → 2026-12-13 14:59:59
- **Key**: Work key (opencode.db)

##### 🔑 Usage by API Key (2 keys)

| Key | Status | Plan | 5h | Weekly | Tokens (24h) | Calls (24h) |
|---|------|----|--|------|------------|-----------|
| Work key | active | Max | 14.5% | 12.3% | 12,500,000 | 1,234 |
| Old key | inactive | ⚠️ API Returned Error | — | — | — | — |

##### 🪙 Quota Limits

| Window | Usage | Progress | Resets In |
|--------|------:|----------|-----------|
| ⏱️ 5h Window | 4,050 / 28,000 (14.5%) | `██░░░░░░░░░░` | 3h 42m (18:15) |
| 📅 Weekly Window | 17,200 / 140,000 (12.3%) | `█░░░░░░░░░░░` | 3d 12h (Sat 15:10) |

##### 📊 Quota Usage

| Metric | Value |
|--------|------:|
| 💰 **Used (5h)** | **4,050 / 28,000** |
| 🔌 **MCP Used** | — |

##### 🤖 Model Usage (24h)

| Metric | Value |
|--------|------:|
| 🔢 Total Tokens (24h) | 12,500,000 |
| 📞 Total Calls (24h) | 1,234 |

##### 🛠️ Tool Usage (24h)

| Tool | Count |
|------|------:|
| 🔍 Network Searches | 0 |
```

With a single stored key there is no summary table and the report is just the active key's part. Numbers in this example are illustrative.

### How the report is built

- **Nothing is assumed about the plan.** The plugin does not know plan sizes, tier names or units. It prints what the API returns for the key.
- **Windows** come from `unit` and `number` of each limit: `unit: 3` is hours (`5h Window`), `unit: 6` is weeks (`Weekly Window`), `TIME_LIMIT` is the monthly MCP pool. Any other code is shown with its raw values (`usage(unit=2, number=30)`) rather than dropped.
- **Usage** is `currentValue / usage`. The used share is computed from these amounts; the API's own `percentage` is only used when amounts are missing, because it is a floored integer.
- **Token totals stand on their own.** On a credits-based plan the allowance is in credits, so a token count is never divided by it.
- **`level`** (Lite, Pro, Max, …) is printed as the API reports it.
- The "MCP Tool Breakdown" table appears only when the plan has a monthly MCP allowance.

### Authentication

Keys are stored by OpenCode itself: `/connect`. For development and tests only, the plugin also reads environment variables:

```bash
export ZAI_API_KEY="your-api-key"          # Global platform (api.z.ai)
export ZHIPU_API_KEY="your-api-key"        # CN platform (open.bigmodel.cn)
```

### Error handling

The plugin fails fast: no retries. An API rejection is rendered as a Markdown error block with the code and message of the response, for example `API Returned Error`, `- **Code**: 1000`. With several keys the error goes to the row of that key and the other keys are still reported.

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

Keys are collected in this order; the first one is the key OpenCode is using and gets the full report:

1. **OpenCode v2 credential store** - SQLite `~/.local/share/opencode/opencode.db`, table `credential`, read in read-only mode (`bun:sqlite` inside OpenCode, the `sqlite3` CLI elsewhere). Rows are taken active first, then most recently updated; the active flag is kept and shown in the report. `XDG_DATA_HOME` is respected.
2. **OpenCode v1 `auth.json`** - `~/.local/share/opencode/auth.json`, plus the legacy `%LOCALAPPDATA%\opencode\auth.json` on Windows.
3. **Environment variables** - `ZAI_API_KEY`, `ZHIPU_API_KEY` or `ZHIPUAI_API_KEY` (development and tests only).

A key that appears in several sources is listed once, from the first source. Keys themselves never reach the report: rows are identified by the label stored in OpenCode, and keys that share a label are numbered (`Plan`, `Plan (2)`).

## Development

```bash
npm install          # dependencies only; nothing touches your OpenCode configuration
npm run build        # compile TypeScript to dist/
npm run lint         # eslint src/
npm test             # all tests (node:test through tsx)
npm run test:coverage
npx tsx --test tests/integration/per-key-usage.test.ts   # one file
```

Tests never read your real credentials: they point the plugin at temporary stores. Tests that need the `sqlite3` CLI are skipped where it is missing.

### Project structure

```
src/
  index.ts              # Plugin definition and the tool executor
  quota.ts              # The model: API responses are parsed here, once, into a typed snapshot
  report.ts             # The Markdown report, a pure function of that snapshot
  plugin-sdk.ts         # Local stand-in for the three members of the plugin SDK in use
  api/
    client.ts           # HTTPS client: timeout, UTF-8 decoding, HTTP and envelope errors
    endpoints.ts        # Monitoring endpoints per platform
    platforms.ts        # Provider ID -> platform
  utils/
    credentials.ts      # Credential discovery (opencode.db -> auth.json -> env), listCredentials()
    auth-path.ts        # Candidate paths of auth.json
    countdown.ts        # Reset countdown and local clock time
    time-window.ts      # 24-hour rolling window
    token-limits.ts     # Window label helper
    progress-bar.ts, markdown-constants.ts, error-formatter.ts, date-formatter.ts
  types/bun-sqlite.d.ts # The part of bun:sqlite the credential reader uses
integration/
  command/glm_quota.md          # /glm_quota slash command
  agents/glm-quota-exec.md      # Minimal executor agent
  skills/glm-quota/SKILL.md     # Skill description
bin/
  install.js                    # Copies integration files, updates the OpenCode config
tests/                          # functional, module, error-handling and integration tests
docs/fork.ru.md                 # Detailed documentation of this fork (Russian)
.gitleaks.toml                  # Secret scanning rules
tsconfig.sdk.json               # Type-check of src/ against the real plugin SDK (CI)
```

For coding conventions see [AGENTS.md](AGENTS.md).

### Dependencies

| Package | Kind | Used for |
|---------|------|----------|
| `jsonc-parser` | runtime | Reads the commented OpenCode config in `bin/install.js`. The only runtime dependency |
| `typescript`, `tsx` | development | Build; test runner |
| `eslint`, `@eslint/js`, `typescript-eslint` | development | Lint (ESLint 10, flat config in `eslint.config.js`) |
| `c8` | development | Test coverage |
| `@types/node` | development | Node.js types |

**The plugin SDK is not a dependency.** OpenCode supplies `@opencode/plugin` whenever it loads a plugin, so an installed copy would only bring the SDK's dependency tree into the repository. `src/plugin-sdk.ts` declares the three members this plugin uses (`Plugin.define`, `ctx.tool.transform`, `editor.add`); `tsconfig.json` maps the specifier to that file for the build and the tests. The compiled `dist/index.js` keeps the bare import that OpenCode resolves. CI type-checks `src/` against the real package with `tsconfig.sdk.json`, so drift between the stand-in and the SDK fails the build.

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
| CI | CI | Lint, build and tests on Node 18, 20 and 22 |

**Known alerts.** None is open (checked on 2026-12-13). Two transitive packages are held by `overrides` in `package.json`, because the lint and coverage tools declare ranges that still carry advisories: `minimatch` 11 and `glob` 14 (the latter for `c8`; its coverage report was verified to be identical with `glob` 13 and 14). Details: [CHANGELOG.md](CHANGELOG.md) and [docs/fork.ru.md](docs/fork.ru.md).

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
