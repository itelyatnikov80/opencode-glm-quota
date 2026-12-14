# AGENTS.md

Guidance for coding agents working on this repository: `opencode-glm-quota`, a fork of
[guyinwonder168/opencode-glm-quota](https://github.com/guyinwonder168/opencode-glm-quota) maintained by
itelyatnikov80. It is an OpenCode V2 plugin for the Z.ai GLM Coding Plan.

## What the plugin is

One package, two parts, both loaded by OpenCode:

- the **tool** `glm_quota`, for agents and Code Mode: the usage of every stored key as a Markdown report;
- the **terminal part**: a credit meter in the footers and the `/zai-limits` dialog.

Neither part calls a model. For people: [README.md](README.md) (English) and [docs/fork.ru.md](docs/fork.ru.md)
(Russian, detailed). Read them before changing behaviour: they describe what the plugin does today.

## Commands

```bash
npm install             # development dependencies only; nothing runs afterwards
npm run build           # tsc: src/ -> dist/
npm run lint            # eslint src/
npm test                # node:test through tsx
npm run test:coverage   # the same tests under c8
npx tsx --test tests/report.test.ts     # one file
npm run check:sdk       # type-check src/ against the real plugin SDK and UI packages
```

`check:sdk` installs `@opencode/plugin`, `@opencode/theme`, `solid-js` and `@opentui/solid` without saving them;
`package-lock.json` stays untouched. Run `npm ci` afterwards to drop them again.

## Layout

| File | What it is |
|---|---|
| `src/index.ts` | The plugin object and the `glm_quota` tool. No logic of its own |
| `src/credentials.ts` | `listCredentials()`: every distinct key, `opencode.db` → `auth.json` → environment; the first one is the key OpenCode is using |
| `src/api.ts` | `getJson()`: one GET per endpoint over `fetch`; every failure becomes a `UsageError` |
| `src/quota.ts` | The model. The API answers are parsed here, once, into a typed snapshot (`KeyUsage`); `queryAllKeys()` asks every key at the same time; `readQuota()` reads the quota of one key with a single request |
| `src/report.ts` | Pure functions of the snapshot: `markdownReport` (the tool), `textReport` and `footerMeter` (the terminal part) |
| `src/tui.ts` | The terminal part: the meter in two footers and the `/zai-limits` dialog |
| `src/errors.ts` | `UsageError`: a failure in a form both reports can print |
| `src/values.ts` | Reading values out of untyped JSON without throwing |
| `src/types/` | Local declarations of the SDK members in use. No runtime role |
| `tests/` | One `node:test` file per source file, and `tests/helpers/` |
| `scripts/release-notes.mjs` | Prints a CHANGELOG section as release notes |
| `docs/fork.ru.md` | Detailed documentation of this fork |

Put new parsing in `quota.ts` and new formatting in `report.ts`. I/O stays in `api.ts` and `credentials.ts`.
`index.ts` and `tui.ts` only connect those to OpenCode.

## Rules of this fork

1. **The plan is never assumed.** Render what the API returns: windows by `unit`/`number`, usage as
   `used / allowance`. Never hardcode plan sizes, tier names, a window name or a token allowance. Z.ai plans
   already changed three times (tokens → prompts → credits).
2. **Every stored key is queried and gets its part.** One failing key, or one failing endpoint, must not hide
   the others.
3. **HTTP 200 with `success: false` in the body is an API error.**
4. **No dependency at runtime, and none for the SDK.** Do not add `@opencode/plugin`, `solid-js` or
   `@opentui/solid` to `dependencies` or `devDependencies`: OpenCode supplies them when it loads a plugin, and
   their trees are what carried most dependency alerts. `tsconfig.json` maps the specifiers to `src/types/`, and
   `npm run check:sdk` (CI) type-checks against the real packages, so drift fails the build.
5. **A key never reaches a report, a log or an error message.** Rows are named by the label stored in OpenCode;
   `sanitizeToken` scrubs the key from anything the API said.
6. **Fake secrets in tests.** Before adding a test with a fake secret, run gitleaks on it. If it is flagged, end
   that line with `// gitleaks:allow`. Never commit a real key.
7. **Git author:** commit as the fork owner. Commit messages follow Conventional Commits.
8. **Checks:** `CI` and `Secret Scan` must be green on every pull request. Run
   `gitleaks dir . --config .gitleaks.toml` before pushing. The SonarCloud job runs only in the upstream
   repository.
9. **The branch `feat/v2-plugin-api`** is the head of upstream PR #52. Do not rewrite or delete it.
10. **Documentation follows the code.** A change in behaviour or output updates `README.md`, `docs/fork.ru.md`
    and the `Unreleased` section of `CHANGELOG.md` in the same pull request.

## Code style

- TypeScript: ES2022, NodeNext, strict. Functions have explicit return types (the linter warns without them).
- No semicolons, single quotes, two spaces. Relative imports carry the `.js` extension.
- `unknown` for untyped data. Read it with `isRecord` and `numberOr` from `src/values.ts` instead of casting.
- A failure the user should see is a `UsageError`; anything else is a bug and may throw.
- A doc comment on an exported function says what it is for, not what the syntax does.
- Keep it simple. The smallest correct solution wins: no abstraction for a single use, no code without a test,
  nothing added for a need that is not here yet.

## Tests first

Every change goes red → green → refactor:

1. Write the failing test that describes the behaviour. Run it and see it fail.
2. Write the least code that makes it pass.
3. Clean up with the tests green.

One test at a time. A bug gets a test that reproduces it before it gets a fix. Tests never read the developer's
credentials and never use the network: `tests/helpers/stores.ts` points the plugin at temporary stores and
`tests/helpers/fetch-stub.ts` replaces `fetch`.

## The terminal part (`src/tui.ts`)

It cannot run outside OpenCode: `solid-js` and `@opentui/solid` come from the host. So it is plain `tsc` output,
with elements written as `jsx(tag, props)` calls, because `tsc` cannot compile Solid's reactive JSX. OpenCode loads
`dist/tui.js` through the `./tui` export of `package.json`, so an installation folder holds `package.json` and
`dist/`.

Facts of the host, found in the real terminal UI on OpenCode 2.1.2 and confirmed on 2.5.1:

- An element can only be created while the renderer draws. Create it inside the `render` function of the slot,
  never in `setup` (otherwise: `No renderer found`).
- A slash command appears in the command list only from a keymap layer with `mode: 'global'`. It does not appear
  in the command palette.
- Keys reach a plugin layer while a dialog is open only when that layer is global and is created inside the
  dialog component. `esc` is handled by the host.
- Colours come from the theme: `context.theme.text.feedback.{success,warning,error}.base` and
  `context.theme.text.muted`.
- Keep the scroll box of the dialog at `renderer.height - 19` rows: the status line is drawn over whatever
  reaches its row.
- The meter reads the quota of the key in use with one request every two minutes. The whole report costs three
  requests per key and is read only when the dialog opens or is refreshed. Keep it that way.
- `--standalone` starts a private server. With `XDG_CONFIG_HOME` and `XDG_DATA_HOME` pointing elsewhere, a run
  leaves the background service and the real configuration alone.
- Do not run `opencode plugin add`, `list`, `update` or `remove` to try something out, not even with those
  variables set: these commands talk to the real background service and reload every location it serves.

`src/tui.ts` has no test file. When you touch it, or the output `report.ts` hands to it, look at the result in
the real terminal UI: build, point `plugins` at a folder with `package.json` and `dist/`, run `/reload`, then
check the bottom line of the home screen, the footer of a session and `/zai-limits`.

## Releases

The package is `@itelyatnikov80/opencode-glm-quota`; the name `opencode-glm-quota` belongs to upstream. A tag
`vX.Y.Z` runs `.github/workflows/release.yml`, which publishes to npm through trusted publishing: there is no npm
token, and nothing is published by hand. Before the tag, set `version` in `package.json` and turn the
`Unreleased` section of `CHANGELOG.md` into `## [X.Y.Z] - YYYY-MM-DD`; the workflow fails when the tag, the
version and the CHANGELOG disagree.

## Before you push

```bash
npm run lint && npm run build && npm test
npm run check:sdk && npm ci
gitleaks dir . --config .gitleaks.toml
```

Then open a pull request. It is merged when `CI` and `Secret Scan` are green.
