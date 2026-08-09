# SDD — пересбор скиллов по стадиям конвейера

Дата: 2026-08-09 · Журнал: `tj-e9hxg01vnv` · Источник каталога:
`playerok/pl-api/.docs/skills-guide.md` (срез от 07.08.2026)

---

## 1. Цель

Каждая стадия конвейера Loom должна опираться на лучший доступный скилл-метод, а
не на случайный набор. Всё, что стадия называет в промпте, должно **приезжать
вместе с установкой Loom** — ни один скилл не может зависеть от того, что юзер
случайно поставил себе плагин.

### Не-цели

- Не переписываем сами стадии, движок конвейера и модель сессии.
- Не тащим в Loom скиллы, знающие чужой стек (NestJS/Sequelize/Kafka из pl-api) —
  Loom работает с произвольным репо пользователя.
- Не заводим второй каталог скиллов и не строим механизм «пользователь выбирает
  скилл» — это отдельная тема (слот-конфиг L6 уже существует).

---

## 2. Что сейчас (проверено по коду)

Стадия → где зашита инструкция:

| Стадия | Файл:строка | Скиллы в промпте |
|---|---|---|
| analysis | `src/core/pipeline/stage-runners.ts:69` | — (свой промпт + token-pilot) |
| brainstorm | `src/core/pipeline/stage-runners.ts:134` | `brainstorming` |
| spec | `src/core/pipeline/stage-runners.ts:246` | `writing-plans` |
| rd | `src/web/api.ts:1094` | `writing-plans` |
| impl | `src/web/api.ts:1096`, `:1100` | `executing-plans`, `test-driven-development`, `systematic-debugging`, `subagent-driven-development` |
| review | `src/web/api.ts:399-418` | `requesting-code-review` + `/simplify`, самописный ralph, `adversarial-review` |
| qa | `src/web/api.ts:891` | `verification-before-completion`, `/qa-skills:run-qa smoke` |
| pr / done | `src/core/pipeline/pr-done.ts:84`, `src/web/api.ts:1411` | — (описание собирается механически) |

Поставка скиллов: `src/core/install/bundled-skills.ts:16` (14 штук копируются в
`~/.claude/skills`), плагины — `src/core/install/bootstrap.ts:51-137` (7 штук:
token-pilot, task-journal, caveman, qa-skills, canary, context-mode, superpowers).

### Найденные дефекты

1. **5 из 14 вендоренных скиллов мертвы** — ставятся пользователю, но ни один
   промпт их не зовёт: `receiving-code-review`, `code-review-format`,
   `finishing-a-development-branch`, `pr-description-format`,
   `natural-language-response`. Проверено grep по `src/`.
2. **Плагин canary ставится зря** — `bootstrap.ts:103` его устанавливает, QA-промпт
   (`api.ts:891`) о нём не знает.
3. **`adversarial-review` требует Codex CLI** (`skills/adversarial-review/SKILL.md:8`).
   В песочнице с egress-allowlist codex может быть недоступен или неавторизован,
   и пасс молча выродится в обычное ревью — то есть отчёт скажет «adversarial
   пройден», а его не было.

---

## 3. Утверждённый набор по стадиям

| Стадия | Итоговый набор | Изменение |
|---|---|---|
| analysis | свой промпт (без скиллов) | без изменений |
| brainstorm | `brainstorming` (дефолт) + `grilling` (глубокий режим) | +grilling |
| spec | `writing-plans` + существующий swarm-судья | без изменений |
| rd | `to-tickets` (декомпозиция) поверх `writing-plans` (форма) + `wayfinder` для ultracode | +to-tickets, +wayfinder |
| impl | `executing-plans` + `test-driven-development` + `systematic-debugging` + `subagent-driven-development` + `surgical-change` + `implement` (адаптированный); `focused-fix` для `class=bug` | +surgical-change, +implement, +focused-fix |
| review | self (`requesting-code-review` + `/simplify`) → `named-persona-adversarial-review` → `security-review`; `adversarial-review` только при живом codex; `api-design-reviewer` когда дифф трогает публичный API; `receiving-code-review` + `code-review-format` в fix-loop | замена ralph, +2 пасса, +оживление 2 скиллов |
| qa | `verification-before-completion` + `canary:verify` + `/qa-skills:run-qa`; `adversarial-audit` в режиме full | +canary, +adversarial-audit |
| pr / done | `pr-description-format` + `natural-language-response` + `finishing-a-development-branch`; `task-explainer-pro` опционально | оживление 3 скиллов, +1 опция |

---

## 4. Механика поставки

Три канала, выбираются по природе скилла:

**A. Вендоринг (основной).** Markdown-скилл копируется в `loom-host/skills/<name>/`
и добавляется в `BUNDLED_SKILLS` (`src/core/install/bundled-skills.ts:16`). Уже
работающий путь: `installBundledSkills` копирует их в `~/.claude/skills` на первом
запуске и никогда не затирает одноимённый скилл пользователя.

Вендорим (все MIT, оба источника проверены):

| Скилл | Источник | Объём |
|---|---|---|
| `surgical-change` | глобальный, `~/.claude/skills` | 8 КБ |
| `implement` (адаптированный) | mattpocock-skills 1.2.0, MIT | 16 КБ |
| `to-tickets` | mattpocock-skills 1.2.0, MIT | 20 КБ |
| `wayfinder` | mattpocock-skills 1.2.0, MIT | 24 КБ |
| `grilling` | mattpocock-skills 1.2.0, MIT | 16 КБ |
| `named-persona-adversarial-review` | engineering-skills 2.9.0, MIT | 28 КБ |
| `api-design-reviewer` | engineering-advanced-skills 2.9.0, MIT | 212 КБ → урезать |
| `focused-fix` | engineering-advanced-skills 2.9.0, MIT | 20 КБ |
| `task-explainer-pro` | глобальный, `~/.claude/skills` | 112 КБ → урезать |

Правила вендоринга:

- Копируем `SKILL.md` и только те `references/`, на которые он реально ссылается.
  Примеры, ассеты и демо-материалы отсекаем — пакет уезжает в npm.
- Каждый вендоренный чужой скилл получает в начале `SKILL.md` строку атрибуции:
  источник, версия, лицензия MIT, автор. Оригинальный `LICENSE` кладём в
  `skills/<name>/LICENSE`.
- Адаптации помечаем явно: `implement` теряет шаги «сам себя отревьюй» и
  «закоммить» — в Loom это делают стадия review и авто-коммит хоста. Причина
  адаптации записывается в шапке файла.

**B. Плагин — НЕ канал поставки скиллов** (решение пользователя, 2026-08-09).
Плагин, который Loom тянет с GitHub при онбординге, живёт на машине
пользователя, а не в Loom: у того, кто поставит Loom завтра, его может не
оказаться. Поэтому **промпт стадии не имеет права называть `/плагин:команду`** —
только скилл, который лежит в `loom-host/skills` и уезжает в npm-пакете. Это
проверяется тестом `test/core/pipeline/stage-prompt-skills.test.ts`.

Тем же правилом связаны и тела самих вендоренных скиллов: ссылка вида
`superpowers:writing-plans` внутри скилла уводит агента в плагин мимо нашей
копии, поэтому такие ссылки переписаны на голое имя (и это записано в
`adapted`). Гейт: `test/core/install/vendored-skills.test.ts`.

Установочный unit остаётся законным только для того, что физически не влезает в
npm-пакет — бинарь, браузеры Playwright, MCP-сервер. Скилл-разметка при этом всё
равно вендорится, а промпт формулируется так, чтобы стадия деградировала честно,
если бинаря нет.

**Итог по плагинам (2026-08-09).** Из `INSTALL_UNITS` убраны четыре: `superpowers`
(его 13 скиллов вендорены), `caveman` (не звался ни одним промптом — его unit
заявлял «code-review capability», которой Loom не пользовался), `qa-skills` и
`canary` (нужные скиллы вендорены; их рантайм — отдельные задачи `loom-srkh` /
`loom-aprb`). Остались: `claude` (сам AI-CLI), `token-pilot`, `task-journal`
(наши модули, MCP-серверы) и `context-mode` (token-pilot ссылается на него в
своём коде).

**C. Встроенное в Claude Code.** `security-review` и `/simplify` не требуют ничего —
достаточно назвать в промпте.

---

## 5. Правки промптов

| Что | Где | Суть |
|---|---|---|
| brainstorm deep-режим | `stage-runners.ts:134` | ветка промпта на `grilling`, включается настройкой задачи; формат «один вопрос за раз» сохраняется |
| rd | `api.ts:1095` | ссылка на `to-tickets` рядом с `writing-plans`; `wayfinder` добавляется только при `ultracode.<taskId>` |
| impl | `api.ts:1097` | добавить `surgical-change` и `implement`; для `class=bug` — отдельный промпт на `focused-fix` |
| review: замена ralph | `api.ts:407-411` | пасс `ralph` → `named-persona-adversarial-review` (Торвальдс / Кармак / Кент Бек), ключ пасса и накопление findings не меняются |
| review: security | `api.ts:399` | новый пасс `security`, вызывает `/security-review`, включается когда дифф трогает auth / платежи / ввод / секреты |
| review: codex-guard | `api.ts:413-417` | перед `adversarial` проверить наличие и авторизацию codex; нет — пасс помечается `skipped` с причиной, не выдаёт себя за пройденный |
| review: api-контракт | `api.ts:399` | условный пасс `api-design-reviewer`, когда дифф трогает публичный API |
| review: fix-loop | fix-цикл в `api.ts` | назвать `receiving-code-review` (проверять находки, а не соглашаться) и `code-review-format` (формат findings) |
| qa | `api.ts:891` | добавить `canary:verify` (план проверки по диффу); `adversarial-audit` в режиме full (`src/core/quality/qa-mode.ts`) |
| pr | `pr-done.ts:84` / `api.ts:1411` | описание PR пишет агент по `pr-description-format` + `natural-language-response`, а не механическая сборка |
| done | `pr-done.ts` | `finishing-a-development-branch` при завершении ветки; `task-explainer-pro` — опциональный артефакт «что сделано» на карточке |

---

## 6. Защита от повторной смерти скиллов

Дефект «скилл в пакете, но его никто не зовёт» возник тихо. Добавляем тест-гейт:
каждое имя из `BUNDLED_SKILLS` обязано встречаться хотя бы в одном промпте стадии
(или быть в явном списке исключений с причиной). Тест падает, если скилл добавили
в поставку и забыли подключить — или наоборот, промпт зовёт скилл, которого нет в
поставке.

---

## 7. Риски

- **Вес промптов.** Каждое имя скилла — это загрузка его тела в контекст сессии.
  Условные пассы (api-design-reviewer, focused-fix, wayfinder, grilling) включаются
  по признаку задачи, а не всегда, именно поэтому.
- **Размер npm-пакета.** Сырой вендоринг добавит ~460 КБ; после отсечения примеров
  ожидаем ~150 КБ. Проверяется на упаковке.
- **Чужие скиллы устаревают.** Вендоренная копия не обновляется автоматически.
  Фиксируем версию источника в атрибуции, обновление — ручное и осознанное.
- **codex-guard может ложно срабатывать.** Если проверка наличия codex окажется
  ненадёжной, лучше пометить пасс пропущенным, чем выдать непройденное ревью за
  пройденное — поведение выбрано в эту сторону намеренно.

---

## 8. Критерии приёмки

1. Ни один скилл, названный в промпте стадии, не требует от пользователя ручной
   установки — всё приезжает с Loom.
2. `BUNDLED_SKILLS` и промпты сходятся: тест-гейт из §6 зелёный.
3. Каждый вендоренный чужой скилл несёт атрибуцию и `LICENSE`.
4. Пасс `adversarial` при отсутствующем codex помечается пропущенным с причиной,
   а не выдаёт себя за выполненный.
5. Описание PR пишется агентом по `pr-description-format`, читается человеком.
6. Полный прогон задачи (feature) и задачи-бага проходит конвейер до PR; для бага
   impl идёт по `focused-fix`, брейншторм и spec пропускаются маршрутом.
7. `npm test`, `tsc` по хосту и вебу, `npm run check:ds` — зелёные.
