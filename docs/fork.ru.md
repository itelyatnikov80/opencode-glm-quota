# opencode-glm-quota: документация fork

Подробное описание этого репозитория: откуда он взялся, чем отличается от первоисточника, как устроен, как проверялся и как им пользоваться.

- Краткая версия на английском: [README.md](../README.md).
- Все факты о внешних системах (Z.ai, OpenCode, GitHub) проверены 13.12.2026; где проверка не проводилась, это указано прямо.

## Содержание

1. [Происхождение](#1-происхождение)
2. [Отличия от первоисточника](#2-отличия-от-первоисточника)
3. [Установка и подключение](#3-установка-и-подключение)
4. [Как читать отчёт](#4-как-читать-отчёт)
5. [Сверка с документацией Z.ai](#5-сверка-с-документацией-zai)
6. [Как устроен плагин](#6-как-устроен-плагин)
7. [Безопасность репозитория](#7-безопасность-репозитория)
8. [CI и релизы](#8-ci-и-релизы)
9. [Синхронизация с upstream](#9-синхронизация-с-upstream)
10. [Разработка](#10-разработка)
11. [Известные ограничения](#11-известные-ограничения)
12. [Источники](#12-источники)

## 1. Происхождение

```
zai-org/zai-coding-plugins  ── адаптация ──▶  guyinwonder168/opencode-glm-quota  ── fork ──▶  itelyatnikov80/opencode-glm-quota
(официальный плагин Z.ai                     (исходный плагин для OpenCode,                 (этот репозиторий)
 «glm-plan-usage»)                            MIT, версия 1.8.1)
```

| Репозиторий | Роль | Ссылка |
|---|---|---|
| `zai-org/zai-coding-plugins` | Первоисточник запросов к API. Официальный плагин Z.ai `glm-plan-usage`; описан в документации: [Usage Query Plugin](https://docs.z.ai/devpack/extension/usage-query-plugin) | <https://github.com/zai-org/zai-coding-plugins> |
| `guyinwonder168/opencode-glm-quota` | Исходный плагин для OpenCode и его автор. Публикуется в npm как `opencode-glm-quota` (1.8.1) | <https://github.com/guyinwonder168/opencode-glm-quota> |
| `itelyatnikov80/opencode-glm-quota` | Этот fork | <https://github.com/itelyatnikov80/opencode-glm-quota> |

Лицензия у всех звеньев — MIT. Файл [LICENSE](../LICENSE) сохранён без изменений; авторство исходной работы указано в [README.md](../README.md#license).

**Зачем понадобился fork.** Исходный плагин написан под plugin API OpenCode V1. В OpenCode V2 такие плагины не загружаются. Порт на V2 оформлен как [upstream PR #52](https://github.com/guyinwonder168/opencode-glm-quota/pull/52); пока он не принят, fork — способ пользоваться и развивать V2-версию.

## 2. Отличия от первоисточника

| Область | Upstream `main` (1.8.1) | Этот fork |
|---|---|---|
| Plugin API | OpenCode V1 (`@opencode-ai/plugin`) | OpenCode V2: `Plugin.define`, инструмент регистрируется через `ctx.tool.transform` |
| Учётные данные | `auth.json`, переменные окружения | Сначала хранилище OpenCode v2 (`opencode.db`), затем `auth.json`, затем переменные окружения |
| Ключи в отчёте | Первый найденный ключ | Все сохранённые ключи; сверху сводная таблица |
| Модель тарифа | Токены (`TOKENS_LIMIT`), запасной лимит 40 000 000 токенов | То, что возвращает API: кредитные (`CREDIT_LIMIT`) и токеновые планы выводятся одинаково, ничего не предполагается |
| Ошибки API | Пустые таблицы «No data available» | Показывается ошибка API в строке соответствующего ключа |
| Типы лимитов | Известные три, остальные пропускаются | Неизвестный тип выводится с его исходными кодами |
| CI | CI, SonarCloud, публикация в npm | Добавлены `Secret Scan` на каждый pull request и Dependabot; SonarCloud и публикация выполняются только в upstream |

Что и где изменено:

| Изменение | Где | Комментарий |
|---|---|---|
| Порт на OpenCode V2, чтение `opencode.db` | ветка `feat/v2-plugin-api` | `dafcf63` — тот же коммит, что стоит во главе upstream PR #52, без изменений |
| Сводка по ключам, `allKeys`, независимый от плана вывод, обработка `success: false` | ветка `feat/per-key-usage` | `21ed834` |
| `Secret Scan`, `.gitleaks.toml`, `dependabot.yml`, guard для upstream-only jobs | ветка `chore/ci-security` | PR #5 |
| Документация, метаданные пакета | ветка `docs/fork` | этот файл |
| Зависимости: удалены неиспользуемые, SDK плагина больше не зависимость, инструментарий обновлён до версий без уязвимостей | PR #23, #24 | [раздел 7](#7-безопасность-репозитория) |

## 3. Установка и подключение

### Требования

- OpenCode V2.
- Node.js 20.19 или новее для сборки и тестов: этого требуют линтер и инструмент покрытия (CI проверяет 20, 22 и 24). Сам плагин выполняется внутри OpenCode; `bin/install.js` работает и на более старых версиях Node.js.
- Утилита `sqlite3` — через неё плагин читает хранилище ключей OpenCode v2. В macOS она есть; в Linux поставьте пакет `sqlite3`. Без неё плагин молча переходит к `auth.json` и переменным окружения.

### Сборка из репозитория

Пакет `opencode-glm-quota` в npm публикует upstream, и это V1-версия. V2-порт этого fork в npm не опубликован, поэтому его собирают из исходников:

```bash
git clone https://github.com/itelyatnikov80/opencode-glm-quota.git
cd opencode-glm-quota
npm install        # заодно запускает bin/install.js (postinstall)
npm run build      # компилирует TypeScript в dist/
```

При `npm install` срабатывает `postinstall` → `bin/install.js`. Он копирует в `~/.config/opencode/` команду `/glm_quota`, skill и агента и дописывает в массив `plugins` файла `~/.config/opencode/opencode.json(c)` **имя пакета** `opencode-glm-quota`. Это имя указывает на upstream-пакет из npm, который работает только на V1.

Чтобы загружалась сборка из этого репозитория, замените имя путём к каталогу `dist`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/абсолютный/путь/к/opencode-glm-quota/dist"]
}
```

По [документации OpenCode](https://opencode.ai/docs/build/plugins) каталог без `package.json` загружается по файлу `index.js` в корне, а запись в `plugins` может быть путём.

Проще всего скопировать сборку в `~/.config/opencode/plugins/opencode-glm-quota/` (`cp -R dist/. ~/.config/opencode/plugins/opencode-glm-quota/`). **Каждый каталог с `index.js` в `~/.config/opencode/plugins/` загружается автоматически**, поэтому запись в `plugins` для него не нужна, а повторная запись того же каталога не загружает его дважды.

Держите в этом каталоге одну копию плагина: две копии дают два плагина с одним `id`, и открытые сессии продолжают отвечать прежней версией. Если там лежит более ранняя версия — перенесите её в другое место; состав каталога отслеживается вживую, перезагрузка для этого не нужна.

**После смены записи в `plugins` выполните `/reload`.** OpenCode подхватывает изменения конфигурации без перезапуска, но уже загруженный плагин остаётся активным в открытых сессиях, пока они не перезагружены.

Проверено в OpenCode 2.1.2 (13–14.12.2026): `GET /api/config` показывает `~/.config/opencode` как источник типа `directory`; `GET /api/plugin` перечисляет `plugins/opencode-glm-quota` как локальный плагин, ошибок загрузки в журнале нет. Когда рядом лежал прежний standalone-плагин, были загружены оба с `id: glm-quota`, и инструмент отвечал прежней версией; после переноса прежнего каталога остался один новый, без перезагрузки.

### Удаление (установка из исходников)

Удалите запись из `plugins` в `~/.config/opencode/opencode.json(c)` и скопированные файлы: `~/.config/opencode/command/glm_quota.md`, `~/.config/opencode/skills/glm-quota/`, `~/.config/opencode/agents/glm-quota-exec.md`.

## 4. Как читать отчёт

Вызов — команда `/glm_quota`. У инструмента `glm_quota` два необязательных флага:

| Флаг | По умолчанию | Действие |
|---|---|---|
| `detailed` | `false` | Добавляет в «Model Usage» разбивку по моделям |
| `allKeys` | `false` | Добавляет полный отчёт по каждому сохранённому ключу, а не только по активному |

### Пример

Сохранено два ключа; активный — на кредитном тарифе, второй API отклоняет. Числа условные.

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

Если ключ один, сводной таблицы нет — отчёт состоит только из разделов этого ключа.

### Правила вывода

- **О плане ничего не предполагается.** Плагин не знает размеров тарифов, названий уровней и единиц. Печатается то, что вернул API для конкретного ключа.
- **Окна** берутся из полей `unit` и `number`: `unit: 3` — часы (`5h Window`), `unit: 6` — недели (`Weekly Window`), `TIME_LIMIT` — месячный пул MCP. Прочие коды выводятся как есть (`usage(unit=2, number=30)`) и не теряются.
- **Расход** — это `currentValue / usage`. Доля вычисляется из этих чисел; поле `percentage` из ответа используется только когда абсолютных значений нет, потому что оно целочисленное и округлено вниз.
- **Токены за 24 часа не делятся на лимит окна.** В кредитных тарифах лимит выражен в кредитах, и такое деление лишено смысла (раньше печаталось `286,434,508 (1022980% of 5h limit)`).
- **Столбцы сводки** — это объединение окон по всем ключам. У ключей могут быть разные тарифы; отсутствующее у ключа окно показывается как `—`.
- **`level`** (Lite, Pro, Max, …) печатается так, как его называет API.
- Таблица «MCP Tool Breakdown» появляется только если у тарифа есть месячный лимит MCP.

## 5. Сверка с документацией Z.ai

Сверка выполнена 13.12.2026. Использовались только официальные страницы docs.z.ai и официальный репозиторий `zai-org/zai-coding-plugins`.

### 5.1. Что задокументировано официально

| Страница | Что подтверждает |
|---|---|
| [Usage Query Plugin](https://docs.z.ai/devpack/extension/usage-query-plugin) | Единственный описанный способ узнавать расход: плагин `glm-plan-usage`. «This plugin is only available for the Personal plan». Node.js 18+ |
| [GLM Coding Plan overview](https://docs.z.ai/devpack/overview) | Лимиты в кредитах: Lite 2 000 / Pro 12 000 / Max 28 000 за 5 часов; 10 000 / 60 000 / 140 000 в неделю. Правила сброса и формула расчёта кредитов |
| [Plan Update Announcement](https://docs.z.ai/devpack/notice/usage-revision) (30.07.2026) | Переход на кредитные тарифы. Прежние планы (Legacy V1, V2) продолжают работать до конца оплаченного периода |
| [API Key Management Guide](https://docs.z.ai/devpack/notice/api-key-management) (16.10.2026) | Ключи разделены: Standard API Key, ключ личного тарифа, Team Plan Key. Ключ каждого типа списает свой ресурс |
| [Credits Pack User Guide](https://docs.z.ai/devpack/credits-pack) | Дополнительные кредиты сверх лимита тарифа: «does not affect the plan's credit cap or reset cycle» |

Мониторинговые эндпоинты **не входят** в публичный [API Reference](https://docs.z.ai/api-reference/introduction) Z.ai. Это эндпоинты, которыми пользуется официальный плагин и консоль плана, — они могут меняться без предварительного объявления.

### 5.2. Сверка вызовов

Официальный эталон — скрипт `plugins/glm-plan-usage/skills/usage-query-skill/scripts/query-usage.mjs` (последнее изменение 25.12.2025, коммит `64cebffd`).

| Элемент вызова | Официальный скрипт | Этот плагин | Итог |
|---|---|---|---|
| Хосты | `api.z.ai`, `open.bigmodel.cn`, `dev.bigmodel.cn` | `src/api/endpoints.ts`: ZAI → `api.z.ai`, ZHIPU → `open.bigmodel.cn` | Совпадает |
| Пути | `/api/monitor/usage/quota/limit`, `/model-usage`, `/tool-usage` | Те же | Совпадает |
| Метод | `GET` | `GET` | Совпадает |
| `Authorization` | Ключ как есть, без `Bearer` | Так же | Совпадает |
| Прочие заголовки | `Accept-Language: en-US,en`, `Content-Type: application/json` | Те же | Совпадает |
| Параметры | `startTime`, `endTime` у usage-эндпоинтов | Передаются у обоих | Совпадает |
| Формат времени | `yyyy-MM-dd HH:mm:ss` | `src/utils/time-window.ts` | Совпадает |
| Окно | вчера HH:00:00 → сегодня HH:59:59 | То же | Совпадает |
| Разбор ответа | `json.data`; известны только `TOKENS_LIMIT` и `TIME_LIMIT` | `CREDIT_LIMIT`, `TOKENS_LIMIT`, `TIME_LIMIT` и неизвестные типы | Расширено под кредитные тарифы |
| Ошибки в конверте | Не проверяются | `success: false` → ошибка API | Добавлено |

**Вывод: сами HTTP-вызовы менять не нужно, они совпадают с официальным скриптом.** Обновлена интерпретация ответа: официальный скрипт написан до перехода на кредиты и помечает любой `TOKENS_LIMIT` как «5 Hour».

### 5.3. Модель ответа

Конверт: `{ "code": 200, "msg": "…", "data": { … }, "success": true }`.

| Поле | Значение |
|---|---|
| `data.level` | Уровень тарифа (`lite`, `pro`, `max`, …) |
| `data.limits[]` | Окна квоты |
| `type` | `CREDIT_LIMIT` — кредитное окно, `TOKENS_LIMIT` — токеновое (прежние тарифы), `TIME_LIMIT` — месячные вызовы MCP |
| `unit`, `number` | Длина окна: `unit: 3, number: 5` — 5 часов, `unit: 6, number: 1` — неделя |
| `usage` | Лимит окна |
| `currentValue` | Израсходовано |
| `remaining` | Остаток по расчёту сервера |
| `percentage` | Доля израсходованного, целое, округлено вниз |
| `nextResetTime` | Время сброса, Unix-миллисекунды; может отсутствовать |

Значения кодов `unit`, кроме 3 и 6, в официальной документации не опубликованы, поэтому плагин расшифровывает только эти два, а остальные показывает исходными кодами.

### 5.4. Зафиксированные ответы живого API (13.12.2026)

| Ситуация | Ответ |
|---|---|
| Активный ключ, тариф Max | HTTP 200, `success: true`, два окна `CREDIT_LIMIT`: `usage` 28 000 (5h) и 140 000 (weekly) — совпадает с таблицей лимитов в [overview](https://docs.z.ai/devpack/overview) |
| Неактивный сохранённый ключ | HTTP 200, `success: false`, `code: 1000`, `msg: "身份验证失败。"` |
| `model-usage` без параметров | HTTP 200, `success: false`, `code: 500`, `msg: "Parameter validation failed: invalid or missing request parameters"` |

Отсюда два правила плагина: параметры `startTime`/`endTime` обязательны; ответ с `success: false` — это отказ, даже при статусе 200. Поле `msg` приходит на китайском независимо от `Accept-Language`, поэтому в отчёте рядом выводится и код.

## 6. Как устроен плагин

```
opencode.db ─┐
auth.json  ─┼─▶ listCredentials() ─▶ для каждого ключа: 3 запроса ─▶ отчёт
ENV        ─┘   (уникальные ключи)    (ключи опрашиваются по очереди)
```

1. **`src/utils/credentials.ts` — `listCredentials()`.** Собирает ключи провайдеров `zai-coding-plan`, `zai`, `z-ai`, `z.ai`, `zhipu`, `zhipuai` из трёх источников по порядку: OpenCode v2 (`~/.local/share/opencode/opencode.db`, таблица `credential`, только чтение, сначала активные, затем по времени обновления; учитывается `XDG_DATA_HOME`), затем `auth.json`, затем переменные окружения. Одинаковые ключи дедуплицируются. Первый в списке — ключ, которым пользуется OpenCode.
2. **`src/api/client.ts`.** `GET` с таймаутом 10 секунд. Ошибки HTTP (401, 403, 429, 5xx), сети и разбора JSON превращаются в Markdown-блоки; токен из сообщений удаляется. Ответ с `success: false` — тоже ошибка.
3. **`src/index.ts`.** Для каждого ключа выполняются три запроса, результаты нормализуются (`processQuotaLimit`). Ошибка одного эндпоинта не скрывает остальные: она запоминается и попадает в строку ключа. Затем собирается отчёт: заголовок активного ключа → сводная таблица (если ключей больше одного) → разделы активного ключа → при `allKeys` разделы остальных ключей.
4. **Инструмент `glm_quota`** регистрируется через `ctx.tool.transform` и доступен также в Code Mode.

Сам ключ в отчёт не попадает никогда: строки идентифицируются меткой, сохранённой в OpenCode.

## 7. Безопасность репозитория

| Механизм | Где включён | Что делает |
|---|---|---|
| Secret scanning и push protection | Настройки GitHub | Блокирует push с известными форматами секретов, уведомляет об утечках |
| Dependabot alerts и malware alerts | Настройки GitHub → Advanced Security | Уязвимости и вредоносные пакеты в зависимостях |
| Dependabot security updates | Настройки GitHub | Автоматические PR с исправлениями |
| Dependabot version updates | [`.github/dependabot.yml`](../.github/dependabot.yml) | Еженедельные PR с обновлениями npm и GitHub Actions |
| CodeQL | Code scanning (default setup) | Статический анализ JavaScript/TypeScript |
| **Secret Scan** | [`.github/workflows/secrets.yml`](../.github/workflows/secrets.yml) | Проверка каждого pull request и push в `main` |
| Ruleset для `main` | Настройки репозитория → Rules | Слияние в `main` возможно только при зелёных `Secret Scan`, `Build & Test` (Node 20, 22, 24) и `Validate Documentation`. Исключений нет: владелец не может обойти правило (проверено 13.12.2026 на заведомо красном PR) |

### Secret Scan

GitHub не знает формат ключа Z.ai (`32 шестнадцатеричных цифры`, точка, `16 букв и цифр`). Голый ключ в документе, фикстуре или логе проходит незамеченным. Поэтому в CI работает [gitleaks](https://github.com/gitleaks/gitleaks) с правилами из [`.gitleaks.toml`](../.gitleaks.toml):

- все стандартные правила gitleaks (известные форматы токенов, приватные ключи, универсальные API-ключи);
- `zai-api-key` — формат ключа Z.ai / Zhipu;
- `hardcoded-password` — пароль или секрет, присвоенный строковому литералу. Стандартное правило требует высокой энтропии и пропускает «человеческие» пароли.

В задании есть **самопроверка**: при каждом запуске генерируются поддельный ключ Z.ai и пароль, и задание падает, если правило перестало их находить. Так сканер не может «сломаться молча».

**Ложное срабатывание.** Если тесту нужен намеренно поддельный секрет, добавьте комментарий в конец строки:

```ts
const secret = 'sk-auth-secret' // gitleaks:allow
```

Либо добавьте исключение в `.gitleaks.toml` (`[[rules.allowlists]]`). Файл [`.gitleaksignore`](../.gitleaksignore) содержит fingerprint'ы фиктивных значений в тех коммитах upstream, где они появились; fingerprint привязан к коммиту, поэтому та же строка в новом коммите снова будет найдена.

**Запуск локально:**

```bash
gitleaks dir . --config .gitleaks.toml     # рабочее дерево
gitleaks git . --config .gitleaks.toml     # вся история коммитов
```

**Результат проверки при внедрении (13.12.2026):** рабочее дерево — 0 находок; вся история коммитов — 8 находок до `.gitleaksignore`, все это фиктивные значения в тестах санитизации (коммиты `3417ba8`, `d13252a`); реальных секретов нет. Одноразовый самоподписанный ключ `CN=localhost` из `tests/fixtures/test-key.pem` исключён по пути.

### Состав зависимостей и состояние алертов (13.12.2026)

| Зависимость | Тип | Назначение |
|---|---|---|
| `jsonc-parser` | runtime | Читает `opencode.json(c)` с комментариями в `bin/install.js`. Единственная runtime-зависимость |
| `typescript`, `tsx` | development | Сборка и запуск тестов |
| `eslint`, `@eslint/js`, `typescript-eslint` | development | Линтинг (ESLint 10, flat config в `eslint.config.js`) |
| `c8` | development | Покрытие тестами |
| `@types/node` | development | Типы Node.js |

**SDK плагина не устанавливается.** OpenCode сам предоставляет `@opencode/plugin`, когда загружает плагин, поэтому установленная копия приносила в репозиторий только своё дерево зависимостей: 222 пакета в lockfile, включая все 22 открытых алерта по `tar`. Три члена SDK, которые использует плагин, объявлены локально в `src/plugin-sdk.ts`, а CI проверяет типы `src/` против настоящего пакета (`tsconfig.sdk.json`) — расхождение ломает сборку.

**Удалено:** `baseline-browser-mapping` — нигде не использовалась; SDK `@opencode/plugin` — как зависимость (см. выше).

**Инструментарий обновлён**, чтобы закрыть оставшиеся алерты: ESLint 10 с flat config (`eslint.config.js`) и `typescript-eslint` 8 вместо ESLint 8 и `@typescript-eslint` 6, `c8` 12 вместо `c8` 10. Поэтому для сборки и тестов нужен Node.js 20.19 или новее; CI проверяет Node 20, 22 и 24.

**Открытых алертов нет** (проверено 13.12.2026). Два транзитивных пакета удерживаются в `overrides` файла `package.json`, потому что инструменты, которые их требуют, объявляют старые диапазоны с опубликованными уязвимостями:

- `minimatch` `^11.0.13`;
- `glob` `^14.0.9` — его требует `test-exclude` из `c8` с диапазоном `^13`. Отчёт покрытия сравнён при `glob` 13 и `glob` 14: данные совпадают, `node_modules` в отчёт не попадает.

**Рассмотрено и оставлено.** Встроенное в Node измерение покрытия позволяет было бы убрать `c8` и ещё 39 пакетов, но отчётчик `lcov` и фильтры покрытия появились только в Node 22, а `c8` работает и на Node 20 и даёт отчёт, на который рассчитан SonarCloud в upstream.

### Что не проверяет ни один механизм

Сканеры распознают форматы. Ключ Z.ai, вставленный в файл по частям или в закодированном виде, не будет найден. Если ключ попал в репозиторий в любом виде — считайте его скомпрометированным и перевыпустите.

## 8. CI и релизы

| Workflow | Когда запускается | В этом fork |
|---|---|---|
| `CI` | pull request, push в `main` | Работает: lint, сборка, тесты на Node 18/20/22, проверка ссылок в документации |
| `Secret Scan` | pull request, push в `main`, вручную | Работает. Ручной запуск сканирует всю историю |
| `CI with SonarCloud` | pull request, push | Пропускается: проект SonarCloud и токен принадлежат upstream |
| `Publish to npm` | публикация release | Пропускается по той же причине |

Guard реализован условием `if: github.repository == 'guyinwonder168/opencode-glm-quota'` на уровне job. Если изменения попадут в upstream, там эти job продолжат выполняться.

**Релизы.** Публиковать в npm из fork нечего: имя `opencode-glm-quota` принадлежит upstream. Версия в `package.json` — `2.0.0`, она не опубликована и не отмечена тегом.

## 9. Синхронизация с upstream

```bash
git remote add upstream https://github.com/guyinwonder168/opencode-glm-quota   # один раз
git fetch upstream
git merge upstream/main        # или отдельная ветка и pull request
npm ci && npm run build && npm run lint && npm test
```

Ожидаемые конфликты: `src/index.ts` (в fork переписан вывод отчёта), `package-lock.json`, `README.md`, `CHANGELOG.md`, workflow-файлы с guard-условиями. После слияния прогоните `gitleaks dir .`: в upstream могут добавить фиктивные секреты в тесты без пометок.

Ветка `feat/v2-plugin-api` — заголовок upstream PR #52. Её не следует переписывать или удалять, пока PR открыт.

## 10. Разработка

```bash
npm install                        # зависимости (запускает и инсталлятор — см. раздел 3)
npm run build                      # TypeScript → dist/
npm run lint                       # eslint src/
npm test                           # все тесты
npx tsx --test tests/integration/per-key-usage.test.ts    # один файл
```

Правила кода — в [AGENTS.md](../AGENTS.md): сначала тест, потом реализация; никаких абстракций «на будущее»; внешние модули из точки входа плагина не экспортируются.

**Тесты не читают ваши реальные ключи.** Хелперы `tests/helpers/` направляют плагин во временные хранилища: `credential-env.ts` подменяет `XDG_DATA_HOME`, `auth-json-fixture.ts` — домашний каталог, `credential-db-fixture.ts` создаёт временный `opencode.db`. Тесты, которым нужна утилита `sqlite3`, пропускаются там, где её нет.

Основной набор — `tests/integration/per-key-usage.test.ts`: кредитный и токеновый тарифы в одном отчёте, неизвестный тип окна, отклонённый ключ, реальный ответ с `success: false`.

## 11. Известные ограничения

| Ограничение | Причина | Что делать |
|---|---|---|
| Инсталлятор пишет в `plugins` имя `opencode-glm-quota` | Имя рассчитано на опубликованный пакет; в npm под ним лежит V1-версия upstream | Заменить имя путём к `dist/` (раздел 3) |
| V2-порт не опубликован в npm | Имя пакета принадлежит upstream; публикация под новым именем — отдельное решение | Собирать из исходников |
| Загрузка каталога `dist/` в OpenCode V2 не проверена вживую | Не менялась рабочая конфигурация | Проверить на своей машине |
| Team Plan не поддерживается | По документации официальный плагин работает только с Personal plan; для Team нужны отдельные параметры и заголовки, которых нет в публичной документации | — |
| Эндпоинты мониторинга не входят в публичный API Z.ai | Z.ai может изменить их без уведомления | При поломке сверить с официальным скриптом (раздел 5.2) |
| Нужна утилита `sqlite3` | Плагин читает `opencode.db` без нативных зависимостей | Установить пакет или пользоваться `auth.json` / переменными окружения |
| Опрашиваются все сохранённые ключи, включая неактивные | Так задумано: это и есть статистика в разрезе ключей | — |

## 12. Источники

Проверены 13.12.2026.

**Z.ai**

- [Usage Query Plugin](https://docs.z.ai/devpack/extension/usage-query-plugin)
- [GLM Coding Plan overview](https://docs.z.ai/devpack/overview)
- [Plan Update Announcement](https://docs.z.ai/devpack/notice/usage-revision)
- [API Key Management Guide](https://docs.z.ai/devpack/notice/api-key-management)
- [Credits Pack User Guide](https://docs.z.ai/devpack/credits-pack)
- [Team Plan Benefits](https://docs.z.ai/devpack/teamplan)
- [Usage Policy](https://docs.z.ai/devpack/usage-policy)
- [zai-org/zai-coding-plugins](https://github.com/zai-org/zai-coding-plugins) — официальный плагин `glm-plan-usage`

**OpenCode**

- [Building plugins](https://opencode.ai/docs/build/plugins)
- [OpenCode configuration](https://opencode.ai/docs/config)

**GitHub и инструменты**

- [Dependabot options reference](https://docs.github.com/code-security/dependabot/working-with-dependabot/dependabot-options-reference)
- [gitleaks](https://github.com/gitleaks/gitleaks) и [gitleaks-action](https://github.com/gitleaks/gitleaks-action)

**Исходный проект**

- [guyinwonder168/opencode-glm-quota](https://github.com/guyinwonder168/opencode-glm-quota)
