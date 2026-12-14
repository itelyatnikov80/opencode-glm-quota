# opencode-glm-quota: документация fork

Подробное описание этого репозитория: откуда он взялся, чем отличается от первоисточника, как устроен, как проверялся и как им пользоваться.

- Краткая версия на английском: [README.md](../README.md).
- Все факты о внешних системах (Z.ai, OpenCode, GitHub) проверены 13.12.2026, поведение в OpenCode 2.5.1 — 14.12.2026; где проверка не проводилась, это указано прямо.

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
| Plugin API | OpenCode V1 (`@opencode-ai/plugin`) | OpenCode V2: обычный объект `{ id, setup }`, инструмент регистрируется через `ctx.tool.transform` |
| Терминальный интерфейс | Markdown-команда, каждый отчёт выполняется через агента (вызов модели) | Счётчик в футерах и диалог `/zai-limits`; без агента и без вызова модели |
| Учётные данные | `auth.json`, переменные окружения | Сначала хранилище OpenCode v2 (`opencode.db`), затем `auth.json`, затем переменные окружения |
| Ключи в отчёте | Первый найденный ключ | Все сохранённые ключи; сверху сводная таблица |
| Модель тарифа | Токены (`TOKENS_LIMIT`), запасной лимит 40 000 000 токенов | То, что возвращает API: кредитные (`CREDIT_LIMIT`) и токеновые планы выводятся одинаково, ничего не предполагается |
| Ошибки API | Пустые таблицы «No data available» | Показывается ошибка API в строке соответствующего ключа |
| Типы лимитов | Известные три, остальные пропускаются | Неизвестный тип выводится с его исходными кодами |
| Зависимости | `@opencode-ai/plugin`, `baseline-browser-mapping`, … | В рантайме нет: SDK плагина и UI-среду предоставляет OpenCode |
| CI | CI, SonarCloud, публикация в npm | Добавлены `Secret Scan` на каждый pull request, Dependabot и свой `Release`: публикация в npm под именем `@itelyatnikov80/opencode-glm-quota`; SonarCloud выполняется только в upstream |

Что и где изменено:

| Изменение | Где | Комментарий |
|---|---|---|
| Порт на OpenCode V2, чтение `opencode.db` | ветка `feat/v2-plugin-api` | `dafcf63` — тот же коммит, что стоит во главе upstream PR #52, без изменений |
| Сводка по ключам, `allKeys`, независимый от плана вывод, обработка `success: false` | ветка `feat/per-key-usage` | `21ed834` |
| `Secret Scan`, `.gitleaks.toml`, `dependabot.yml`, guard для upstream-only jobs | ветка `chore/ci-security` | PR #5 |
| Документация, метаданные пакета | ветка `docs/fork` | этот файл |
| Зависимости: удалены неиспользуемые, SDK плагина больше не зависимость, инструментарий обновлён до версий без уязвимостей | PR #23, #24 | [раздел 7](#7-безопасность-репозитория) |
| Терминальная часть: счётчик в футерах и диалог `/zai-limits`; исходник переработан — без зависимостей, запросы через `fetch` | ветка `feat/tui` | [разделы 4](#4-как-читать-отчёт) и [6](#6-как-устроен-плагин) |

## 3. Установка и подключение

### Требования

- OpenCode V2.
- Node.js 20.19 или новее для сборки и тестов: этого требуют линтер и инструмент покрытия (CI проверяет 20, 22 и 24). Сам плагин выполняется внутри OpenCode.
- Утилита `sqlite3` не нужна: внутри OpenCode плагин читает хранилище ключей v2 через встроенный в среду выполнения модуль `bun:sqlite`. Утилита остаётся запасным путём вне OpenCode (тесты, другие среды выполнения).

### Из npm

```
opencode plugin add @itelyatnikov80/opencode-glm-quota
```

OpenCode сам установит пакет из npm и будет его обновлять. Версию можно закрепить: `@itelyatnikov80/opencode-glm-quota@3.0.0`. Затем перезапустите OpenCode или выполните `/reload`.

**Имя без scope — это пакет upstream.** `opencode-glm-quota` (без `@itelyatnikov80/`) публикует upstream, и это V1-версия: в OpenCode V2 она не загружается.

### Сборка из репозитория

Чтобы запустить код этого репозитория или ещё не выпущенное изменение, соберите его сами:

```bash
git clone https://github.com/itelyatnikov80/opencode-glm-quota.git
cd opencode-glm-quota
npm install             # только зависимости для разработки; после установки ничего не запускается
npm run build           # компилирует TypeScript в dist/
mkdir -p ~/.config/opencode/plugins/opencode-glm-quota
cp package.json ~/.config/opencode/plugins/opencode-glm-quota/
cp -R dist ~/.config/opencode/plugins/opencode-glm-quota/
```

Затем укажите OpenCode этот каталог. `package.json` должен лежать в нём: через его экспорт `./tui` OpenCode находит терминальную часть.

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/Users/you/.config/opencode/plugins/opencode-glm-quota"]
}
```

**Если у вас стоит более ранняя версия этого fork**, удалите скопированные ею файлы в `~/.config/opencode`: `command/glm_quota.md`, `agents/glm-quota-exec.md` и `skills/glm-quota/`. Прежняя команда `/glm_quota` была Markdown-командой и отправляла каждый отчёт через агента (вызов модели); `/zai-limits` — команда терминального интерфейса, файлы для неё не нужны.

Держите одну копию плагина: две копии дают два плагина с одним `id`, и открытые сессии продолжают отвечать прежней версией. Если в `~/.config/opencode/plugins/` лежит более ранняя версия — перенесите её в другое место.

**После смены записи в `plugins` выполните `/reload`.** OpenCode подхватывает изменения конфигурации без перезапуска, но уже загруженный плагин остаётся активным в открытых сессиях, пока они не перезагружены.

Инсталлятора нет: ничего не копируется в конфигурацию и ничего не запускается при `npm install`.

**Что проверено.**

- OpenCode 2.5.1 (14.12.2026), изолированная конфигурация: плагин, указанный в `plugins` путём к каталогу с `package.json` и `dist/`, загружается обеими частями — счётчик появляется в нижней строке домашнего экрана и в футере сессии, `/zai-limits` есть в списке команд и открывает диалог, `r` и `esc` работают (13 проверок из 13).
- OpenCode 2.1.2 (13–14.12.2026), прежняя сборка без терминальной части, каталог с `index.js` в корне: `GET /api/config` показывает `~/.config/opencode` как источник типа `directory`; `GET /api/plugin` перечисляет `plugins/opencode-glm-quota` как локальный плагин, ошибок загрузки в журнале нет. Когда рядом лежал прежний standalone-плагин, были загружены оба с `id: glm-quota`, и инструмент отвечал прежней версией; после переноса прежнего каталога остался один новый, без перезагрузки.

**Что не проверено.** Автоматическая загрузка из `~/.config/opencode/plugins/` для каталога нового вида (с `package.json`): на живой конфигурации не проверялась. Рассчитывайте на запись в `plugins`.

### Удаление

Из npm: `opencode plugin remove @itelyatnikov80/opencode-glm-quota`. Из исходников: удалите запись из `plugins` в `~/.config/opencode/opencode.json(c)` и каталог плагина. Если более ранняя версия оставила их — также `~/.config/opencode/command/glm_quota.md`, `~/.config/opencode/skills/glm-quota/` и `~/.config/opencode/agents/glm-quota-exec.md`.

## 4. Как читать отчёт

Отчёт один и тот же, в двух видах. Диалог `/zai-limits` показывает его простым текстом; инструмент `glm_quota` (для агентов и Code Mode) отдаёт его в Markdown. Входных параметров у инструмента нет.

### Терминальный интерфейс

OpenCode загружает терминальную часть плагина рядом с инструментом, через экспорт `./tui` в `package.json`. Файлы в конфигурацию для неё не копируются.

- **Счётчик.** В нижней строке домашнего экрана и в футере поля ввода внутри сессии — одна строка по ключу, которым пользуется OpenCode:

  ```
  Z.ai 5h 26.3% (1h 57m) | Weekly 66.0% (4h 47m)
  ```

  Каждое окно, о котором сообщает тариф, показано с долей израсходованного и временем до сброса. Пока ничего не израсходовано — `Z.ai full`; если данные получить не удалось — `Z.ai ⚠️ <ошибка>`. Цвет зависит от остатка первого окна: зелёный выше 30 %, жёлтый выше 10 %, красный дальше; цвета берутся из темы OpenCode. Квота этого ключа перечитывается каждые две минуты одним запросом; отсчёты обновляются каждую минуту.
- **`/zai-limits`.** Открывает отчёт по всем сохранённым ключам в прокручиваемом диалоге (стрелки, PgUp, PgDn). Отчёт целиком читается при открытии диалога и по `r`; `esc` закрывает диалог.

Ни счётчик, ни диалог не вызывают модель и не тратят кредиты: это те же GET-запросы к мониторинговому API, что делает инструмент.

### Пример

Сохранено два ключа; активный — на кредитном тарифе, второй API отклоняет. Числа условные.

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

Если ключ один, сводной таблицы нет — отчёт состоит только из разделов этого ключа.

### Правила вывода

- **О плане ничего не предполагается.** Плагин не знает размеров тарифов, названий уровней и единиц. Печатается то, что вернул API для конкретного ключа.
- **Окна** берутся из полей `unit` и `number`: `unit: 3` — часы (`5h`), `unit: 6` — недели (`Weekly`), `TIME_LIMIT` — месячный пул MCP (`MCP (1 Month)`). Прочие коды выводятся как есть (`usage(unit=2, number=30)`) и не теряются.
- **Расход** — это `currentValue / usage` в единице, названной по типу лимита (кредиты, токены, вызовы). Доля вычисляется из этих чисел; поле `percentage` из ответа используется только когда абсолютных значений нет, потому что оно целочисленное и округлено вниз.
- **Токены за 24 часа не делятся на лимит окна.** В кредитных тарифах лимит выражен в кредитах, и такое деление лишено смысла (раньше печаталось `286,434,508 (1022980% of 5h limit)`).
- **Столбцы сводки** — это объединение окон по всем ключам. У ключей могут быть разные тарифы; отсутствующее у ключа окно показывается как `—`.
- **`level`** (Lite, Pro, Max, …) печатается так, как его называет API.
- Таблица «MCP Tool Breakdown» появляется только если у тарифа есть месячный лимит MCP.
- **Каждый ключ получает свой раздел.** Ошибка печатается один раз на ключ, в его разделе, и никогда — вместо остальных ключей.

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
| Хосты | `api.z.ai`, `open.bigmodel.cn`, `dev.bigmodel.cn` | `src/api.ts`: ZAI → `api.z.ai`, ZHIPU → `open.bigmodel.cn` | Совпадает |
| Пути | `/api/monitor/usage/quota/limit`, `/model-usage`, `/tool-usage` | Те же | Совпадает |
| Метод | `GET` | `GET` | Совпадает |
| `Authorization` | Ключ как есть, без `Bearer` | Так же | Совпадает |
| Прочие заголовки | `Accept-Language: en-US,en`, `Content-Type: application/json` | Те же | Совпадает |
| Параметры | `startTime`, `endTime` у usage-эндпоинтов | Передаются у обоих | Совпадает |
| Формат времени | `yyyy-MM-dd HH:mm:ss` | `src/quota.ts`, `reportPeriod` | Совпадает |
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
auth.json  ─┼─▶ listCredentials() ─┬─▶ queryAllKeys(): все ключи сразу, по 3 запроса ─▶ KeyUsage[] ─┬─▶ markdownReport() ─▶ инструмент glm_quota
ENV        ─┘   уникальные ключи   │                                                        └─▶ textReport()     ─▶ диалог /zai-limits
                                   └─▶ readQuota(): первый ключ, 1 запрос ─▶ QuotaData ─────── footerMeter()     ─▶ счётчик в футерах
```

1. **`src/credentials.ts` — `listCredentials()`.** Собирает ключи провайдеров `zai-coding-plan`, `zai`, `z-ai`, `z.ai`, `zhipu`, `zhipuai` из трёх источников по порядку: OpenCode v2 (`~/.local/share/opencode/opencode.db`, таблица `credential`, только чтение, сначала активные, затем по времени обновления; учитывается `XDG_DATA_HOME`), затем `auth.json`, затем переменные окружения. Одинаковые ключи дедуплицируются. Первый в списке — ключ, которым пользуется OpenCode.
2. **`src/api.ts`.** Один `GET` на эндпоинт через `fetch`, таймаут 10 секунд. Ошибки HTTP (401, 403, 429, 5xx), сети и разбора JSON превращаются в `UsageError`; токен из сообщений удаляется. Ответ с `success: false` — тоже ошибка.
3. **`src/quota.ts`.** Ответы трёх эндпоинтов каждого ключа разбираются один раз в типизированный снимок `KeyUsage`. Каждый эндпоинт либо отдаёт данные, либо падает сам по себе: ошибка одного не скрывает остальные. `readQuota()` читает только квоту одного ключа, одним запросом: это всё, что нужно счётчику.
4. **`src/report.ts`.** Чистые функции снимка: Markdown для инструмента, выровненный текст для диалога и строка счётчика. Отчёт: заголовок первого ключа → сводная таблица (если ключей больше одного) → разделы каждого ключа, первым — ключ OpenCode.
5. **`src/index.ts`.** Плагин и инструмент `glm_quota`: инструмент регистрируется через `ctx.tool.transform` и доступен также в Code Mode.
6. **`src/tui.ts`.** Терминальная часть: счётчик в двух футерах и диалог `/zai-limits`. Счётчик каждые две минуты читает квоту первого ключа одним запросом; диалог читает полный отчёт при открытии и по `r`.

SDK плагина в рантайме не импортируется: плагин — обычный объект `{ id, setup }`, контекст предоставляет OpenCode. Сам ключ в отчёт не попадает никогда: строки идентифицируются меткой, сохранённой в OpenCode.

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

**Результат проверки при внедрении (13.12.2026):** рабочее дерево — 0 находок; вся история коммитов — 8 находок до `.gitleaksignore`, все это фиктивные значения в тестах санитизации (коммиты `3417ba8`, `d13252a`); реальных секретов нет. Сами файлы удалены в переработке исходника, а записи остались: fingerprint привязан к коммиту, и они нужны для сканирования всей истории. По той же причине в `.gitleaks.toml` оставлено исключение по пути для одноразового самоподписанного ключа `CN=localhost` (`tests/fixtures/test-key.pem` в истории upstream, сертификат истёк в марте 2026): без него полная история даёт одну находку (проверено 14.12.2026).

### Состав зависимостей и состояние алертов (14.12.2026)

| Зависимость | Тип | Назначение |
|---|---|---|
| `typescript`, `tsx` | development | Сборка и запуск тестов |
| `eslint`, `@eslint/js`, `typescript-eslint` | development | Линтинг (ESLint 10, flat config в `eslint.config.js`) |
| `c8` | development | Покрытие тестами |
| `@types/node` | development | Типы Node.js |

Зависимостей для рантайма нет.

**SDK плагина не устанавливается.** OpenCode сам предоставляет `@opencode/plugin`, когда загружает плагин, поэтому установленная копия приносила в репозиторий только своё дерево зависимостей: 222 пакета в lockfile, включая все 22 открытых алерта по `tar`. Члены SDK, которые использует плагин, объявлены локально в `src/types/`, а `npm run check:sdk` (CI) проверяет типы `src/` против настоящих пакетов `@opencode/plugin`, `@opencode/theme`, `solid-js` и `@opentui/solid` — расхождение ломает сборку. Пакеты ставятся на время проверки и в lock-файл не попадают; само их дерево на момент установки приносит одну «высокую» уязвимость (`tar`), в lock-файле репозитория уязвимостей нет.

**Удалено:** `jsonc-parser` — читал конфигурацию OpenCode в инсталляторе, а инсталлятора больше нет; `baseline-browser-mapping` — нигде не использовалась; SDK `@opencode/plugin` — как зависимость (см. выше).

**Инструментарий обновлён**, чтобы закрыть оставшиеся алерты: ESLint 10 с flat config (`eslint.config.js`) и `typescript-eslint` 8 вместо ESLint 8 и `@typescript-eslint` 6, `c8` 12 вместо `c8` 10. Поэтому для сборки и тестов нужен Node.js 20.19 или новее; CI проверяет Node 20, 22 и 24.

**Открытых алертов нет** (проверено 14.12.2026: `npm audit` — 0 уязвимостей). Два транзитивных пакета удерживаются в `overrides` файла `package.json`, потому что инструменты, которые их требуют, объявляют старые диапазоны с опубликованными уязвимостями:

- `minimatch` `^11.0.13`;
- `glob` `^14.0.9` — его требует `test-exclude` из `c8` с диапазоном `^13`. Отчёт покрытия сравнён при `glob` 13 и `glob` 14: данные совпадают, `node_modules` в отчёт не попадает.

**Рассмотрено и оставлено.** Встроенное в Node измерение покрытия позволяет было бы убрать `c8` и ещё 39 пакетов, но отчётчик `lcov` и фильтры покрытия появились только в Node 22, а `c8` работает и на Node 20 и даёт отчёт, на который рассчитан SonarCloud в upstream.

### Что не проверяет ни один механизм

Сканеры распознают форматы. Ключ Z.ai, вставленный в файл по частям или в закодированном виде, не будет найден. Если ключ попал в репозиторий в любом виде — считайте его скомпрометированным и перевыпустите.

## 8. CI и релизы

| Workflow | Когда запускается | В этом fork |
|---|---|---|
| `CI` | pull request, push в `main` | Работает: lint, сборка, тесты с покрытием на Node 20/22/24, проверка типов против настоящего SDK (`npm run check:sdk`), проверка ссылок в документации |
| `Secret Scan` | pull request, push в `main`, вручную | Работает. Ручной запуск сканирует всю историю |
| `CI with SonarCloud` | pull request, push | Пропускается: проект SonarCloud и токен принадлежат upstream |
| `Publish to npm` | публикация release | Пропускается: это workflow upstream с токеном из секрета. В fork его заменяет `Release` |
| `Release` | push тега `v*` | Работает: CI, сверка версий, smoke-test tarball, публикация `@itelyatnikov80/opencode-glm-quota` в npm через доверенную публикацию, GitHub-релиз |

Guard реализован условием `if: github.repository == 'guyinwonder168/opencode-glm-quota'` на уровне job. Если изменения попадут в upstream, там эти job продолжат выполняться.

**Релизы.** Пакет называется `@itelyatnikov80/opencode-glm-quota`: имя `opencode-glm-quota` принадлежит upstream.

1. **Один раз, на npmjs.com:** в настройках пакета добавить доверенного издателя (trusted publisher) для GitHub Actions — пользователь или организация `itelyatnikov80`, репозиторий `opencode-glm-quota`, файл workflow `release.yml`, с разрешением прямого `npm publish`. Токен в репозитории не хранится. Форма описана в [документации npm](https://docs.npmjs.com/trusted-publishers/); новый доверенный издатель должен успешно опубликовать пакет в течение двух суток.
2. **Выпустить релиз:** задать `version` в `package.json`, превратить раздел `Unreleased` в `CHANGELOG.md` в `## [X.Y.Z] - YYYY-MM-DD`, закоммитить, поставить тег `vX.Y.Z` и отправить его.
3. Workflow `Release` прогоняет CI, сверяет, что тег, `package.json` и CHANGELOG называют одну версию, делает smoke-test tarball, публикует его с отчётом о происхождении (provenance) и создаёт GitHub-релиз из раздела CHANGELOG.



## 9. Синхронизация с upstream

```bash
git remote add upstream https://github.com/guyinwonder168/opencode-glm-quota   # один раз
git fetch upstream
git merge upstream/main        # или отдельная ветка и pull request
npm ci && npm run build && npm run lint && npm test
```

Ожидаемые конфликты: весь `src/` (в fork переписан), `tests/`, `package.json`, `package-lock.json`, `README.md`, `CHANGELOG.md`, workflow-файлы с guard-условиями. После слияния прогоните `gitleaks dir .`: в upstream могут добавить фиктивные секреты в тесты без пометок.

Ветка `feat/v2-plugin-api` — заголовок upstream PR #52. Её не следует переписывать или удалять, пока PR открыт.

## 10. Разработка

```bash
npm install                        # только зависимости для разработки
npm run build                      # TypeScript → dist/
npm run lint                       # eslint src/
npm test                           # все тесты
npm run test:coverage              # те же тесты под c8
npx tsx --test tests/report.test.ts    # один файл
npm run check:sdk                  # типы src/ против настоящих пакетов SDK; после него — npm ci
```

Правила кода — в [AGENTS.md](../AGENTS.md): сначала тест, потом реализация; никаких абстракций «на будущее»; о плане ничего не предполагается.

**Тесты не читают ваши реальные ключи и не ходят в сеть.** `tests/helpers/stores.ts` направляет плагин во временные хранилища (`XDG_DATA_HOME`, домашний каталог, окружение без переменных с ключами) и создаёт временный `opencode.db`; `tests/helpers/fetch-stub.ts` подменяет `fetch`. Тесты, которым нужна утилита `sqlite3`, пропускаются там, где её нет.

По одному файлу на файл исходника: `api`, `credentials`, `errors`, `quota`, `report`, `plugin` и `release-notes`. Основные наборы — `tests/quota.test.ts` (разбор ответов кредитного и токенового тарифов, неизвестный тип окна, отказ на одном эндпоинте, отклонённый ключ) и `tests/report.test.ts` (отчёт по одному и по нескольким ключам, строка счётчика).

Терминальная часть (`src/tui.ts`) вне OpenCode не запускается: её модули поставляет хост. Её проверяют сборка, проверка типов против настоящих пакетов и живой прогон: собрать, указать каталог с `package.json` и `dist/` в `plugins`, выполнить `/reload`, посмотреть на нижнюю строку и на `/zai-limits`.

## 11. Известные ограничения

| Ограничение | Причина | Что делать |
|---|---|---|
| Обновление пакета из npm | Обновляет сам OpenCode, при запуске и раз в сутки | Закрепить версию: `@itelyatnikov80/opencode-glm-quota@3.0.0` |
| Автозагрузка из `~/.config/opencode/plugins/` для каталога с `package.json` не проверена | Вживую проверялась только запись пути в `plugins` | Указывать путь в `plugins` (раздел 3) |
| `/zai-limits` есть в списке slash-команд, но не в палитре команд | У команды не задан вход в палитру; проверено 14.12.2026 на OpenCode 2.5.1 (встроенные `Reload`, `Plugins` в палитре есть) | Набирать `/zai-limits` |
| Терминальная часть зависит от API плагинов OpenCode, который меняется от версии к версии | Вживую проверено на OpenCode 2.1.2 и 2.5.1, о других версиях ничего не известно | После обновления OpenCode проверить счётчик и диалог |
| Team Plan не поддерживается | По документации официальный плагин работает только с Personal plan; для Team нужны отдельные параметры и заголовки, которых нет в публичной документации | — |
| Эндпоинты мониторинга не входят в публичный API Z.ai | Z.ai может изменить их без уведомления | При поломке сверить с официальным скриптом (раздел 5.2) |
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
