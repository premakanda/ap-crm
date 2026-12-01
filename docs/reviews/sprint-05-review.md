# Sprint 05 — CRM Frontend & Realtime: Self Review

Дата: 2026-11-30. Ветка: main. Статус: реализация и Self Review завершены, независимая приёмка ожидается.

## Final Fixes — IR-501–IR-503, 2026-12-01

Исправления подготовлены к повторной приёмке. Основа — commit `66b5a1e` в main; текущие изменения не закоммичены. Sprint 06 не начат, project-context до приёмки не изменён. Результаты основного Self Review ниже относятся к прежним запускам, а не к текущему повторному прогону.

| Замечание | Статус Self Review | Исправление и файлы |
| --- | --- | --- |
| IR-501 | PASS | core/controller.ts: единая версия операций и lifecycle; устаревшие resolve/reject session/retry не меняют новую сессию, logout блокирует восстановление старыми событиями, повторный вход во время logout отклоняется. Login вызывает controller.signIn. api/supabase.ts отбрасывает вытесненные отложенные onAuth callbacks и callbacks после unsubscribe. |
| IR-502 | PASS | core/model.ts: типизированный AccessError без SDK. Adapter отличает 401/403, JWT/session errors и SQL permission errors от сетевой недоступности. Controller очищает user/profile/data, loaded/syncing и Realtime при недействительной сессии, утрате профиля/роли или отказе защищённой команды; устаревшие подписки не восстанавливают состояние. Сетевая ошибка обновления сохраняет рабочие данные с предупреждением. Все три команды UI проходят через Controller, включая createLead/changeLead. |
| IR-503 | PASS | ui/CRM.tsx: известный статус сообщения из БД имеет приоритет над локальным HTTP-результатом; поздний HTTP PENDING не маскирует SENT/FAILED из Realtime. Пока send активен, ручная разблокировка disabled и дополнительно защищена синхронным ref; повторный submit блокируется. |

Новые точечные регрессии: core/session-regression.test.ts, api/auth-regression.test.ts, ui/composer-regression.test.tsx. Все пути указаны относительно apps/web/src.

Проверки текущего завершения (2026-12-01):

- `npm.cmd run typecheck` — **exit 0**.
- `npm.cmd exec --workspace @aquaprema/web -- vitest run src/core/session-regression.test.ts src/api/auth-regression.test.ts src/ui/composer-regression.test.tsx` — **exit 0, 16/16**. Проверены гонки session/onAuth, resolve/reject retry после logout, порядок retry, logout/login, lifecycle cleanup, очистка доступа/подписок, сеть против Auth, отложенная ошибка старой команды, приоритет DB SENT/FAILED и запрет разблокировки/повторного submit в активной отправке.
- В предыдущем рабочем проходе этих исправлений (2026-11-30) выборочно выполнены существующие сценарии: `npm.cmd exec --workspace @aquaprema/web -- vitest run src/App.test.tsx src/core/controller.test.ts -t 'protects all routes|denies users|blocks automatic|revoked profile|late snapshot|event arrives while'` — **exit 0, 6 passed, 9 skipped**. Они не выдаются за новый запуск 1 декабря.
- Промежуточная повторная команда ранее не выполнилась из-за лимита сервиса автоматического согласования; итоговые результаты выше получены фактическим новым запуском после возобновления.

По прямому ограничению владельца **NOT RUN в этом исправлении**: полный npm run check, lint, backend tests, pgTAP, build, npm ci и browser E2E. SQL, Backend, зависимости и визуальное оформление не менялись. Проверка ZIP включает точный inventory исходников/untracked, исключение env/credentials/зависимостей/кешей, secret-pattern scan, чтение каждого entry и побайтовое сравнение с исходниками. Это упаковочная проверка, не повтор предыдущих тестовых наборов.

Независимая приёмка этих исправлений ожидается. Commit/push и переход к следующему спринту не выполнялись.

## 1. Executive Summary

Реализована локальная CRM с Auth, четырьмя разделами, чтением PostgreSQL через RLS, Realtime для диалогов/сообщений и защищёнными серверными командами. После входа сотрудник открывает «Диалоги» — выбор подтверждён владельцем. Существующие прямые ссылки на карточки сохраняются.

Перед началом проверены AGENTS.md, project-context.md, requirements.md, roadmap, ADR и Backend. Git HEAD main и origin/main совпадали: `3274f7cc26c560e22979fa9224e79c0c56506a09` — сохранённые Sprint 04/04.1 и исправления. project-context ещё описывает более ранний этап; фактическое состояние сверено с кодом, Git и review-отчётами. Контекст не менялся до приёмки Sprint 05.

Итог: 61 автоматический JS/TS/Deno тест прошёл: frontend 18, infra 7, Telegram Live mocks 14, Backend unit 18, Backend integration 4. Дополнительно 167/167 pgTAP assertions на каждой из двух новых БД; обе схемы совпали, seed выполнен дважды. Browser проверка подтвердила реальные локальные Auth, Realtime/reconnect и backend команды. npm audit: 0 vulnerabilities.

Настоящий бот, ngrok, AI, облачные ресурсы и deployment не использовались. Commit/push не выполнялись. Sprint 06 не начат.

## 2. Requirements Checklist

| Требование Sprint 05 | Статус | Реализация и проверка | Недостатки / границы |
| --- | --- | --- | --- |
| React/TS/Vite, CSS Modules, Mobile First | PASS | apps/web/src/App.tsx, App.module.css, index.css, ui/CRM.tsx; Chrome 375/1440 px, сборка | Desktop и mobile проверены в Chrome; Safari/Firefox NOT RUN |
| Auth: вход, выход, восстановление, защищённые маршруты, роли | PASS | api/supabase.ts, core/controller.ts; UI tests, реальный локальный login/reload/logout; endpoint tests ADMIN/MANAGER/NONE | Создание сотрудников выполняется локальным администратором, не через CRM |
| Dashboard | PASS | ui/CRM.tsx: реальные счётчики, статусы заявок, последние обращения; route test | Нет искусственных трендов; четыре чтения не образуют транзакционный snapshot |
| Dialogs: список и переписка | PASS | поиск/фильтры, карточка, сообщения; UI tests и browser | Только текстовые Telegram диалоги для отправки |
| Customers: список и карточки | PASS | имя/телефон, связанные диалоги и заявки; navigation test и чтение с RLS | Редактирование клиента не входит в задачу |
| Leads: список, статусы, приоритеты | PASS | фильтр, создание, карточка и переходы; UI + endpoint + browser/БД | Матрица UI — подсказка; окончательное решение принимает сервер |
| Realtime dialogs/messages, дедупликация и reconnect | PASS | migration 004, api.watch, controller.refresh, normalized; mocked races и настоящая вставка PostgreSQL → browser; offline/backfill | Большие наборы требуют будущей оптимизации |
| send-message/create-lead и защищённая смена статуса | PASS | существующие endpoints + change-lead-status; реальные user JWT и БД; browser создание и смена статуса | Отправка без настоящего Telegram: повтор заранее зарезервированного SENT |
| PENDING/SENT/FAILED, запрет слепого повтора | PASS | core/pending.ts, Composer, UI tests unknown/remount/FAILED; Backend regression | Явная разблокировка после проверки чата не меняет старый PENDING |
| Loading, Empty, Error | PASS | session gate, первоначальная загрузка, пустые списки/карточки, ошибки/retry; тест восстановления загрузки | При ошибке обновления показаны прежние данные с предупреждением |
| UI / сценарии / API разделены, нет server keys в browser | PASS | CrmApi port, Controller без React/SDK, Supabase adapter; config rejection tests, source review | Runtime server keys остаются только в server composition roots |
| Тесты, C4 Frontend, ADR-009, README | PASS | App/core/api tests; browser-unit/endpoint tests; c3-frontend.md, ADR-009, frontend.md, README | Независимое ревью этого пакета ещё не проведено |

## 3. Project Structure

```text
apps/web/
  PRODUCT.md, DESIGN.md
  src/
    App.tsx, App.module.css, index.css, App.test.tsx
    core/       model, controller, pending, tests и синтетический test fixture
    api/        Supabase adapter и config tests
    ui/CRM.tsx  SessionRoot, Login, Workspace, четыре экрана и формы
supabase/
  migrations/20261130000400_crm_realtime.sql
  tests/004_realtime.test.sql
  functions/
    change-lead-status/index.ts
    _shared/adapters/browser-cors.ts, change-lead-status-http.ts
    tests/browser-unit.test.ts, endpoint.test.ts
docs/
  architecture/c3-frontend.md, c3-backend.md, c4.md
  adr/009-frontend-auth-and-realtime.md
  development/frontend.md, backend.md
  reviews/sprint-05-review.md, assets/sprint-05-dialogs-*.png
```

Полное актуальное исходное дерево, включая untracked-файлы, включено в ZIP. Принятые миграции 001–003 и project-context не изменялись; проверено git diff --exit-code.

## 4. Technology Stack and Versions

| Инструмент / пакет | Фактическая версия |
| --- | --- |
| Node.js / npm | 22.20.0 / 10.9.3 |
| Git | 2.48.1.windows.1 |
| React / React DOM | 19.3.1 / 19.3.1, существующий lock |
| TypeScript Frontend | 5.9.3 |
| Vite / Vitest / ESLint | 7.3.8 / 4.1.12 / 10.15.0 |
| Supabase JS Frontend | 2.120.0, новая точная зависимость |
| Supabase JS Backend | 2.49.8, существующая Deno npm-зависимость без обновления |
| Supabase CLI | 3.4.0, вызван явно через npx |
| Deno CLI | 2.9.8, portable .tools/deno/deno.exe |
| Edge Runtime | 1.79.5, совместимость Deno 2.1.4 |
| PostgreSQL | 17.12 |
| Docker context | desktop-linux, локальный npipe endpoint |

Новая зависимость — только frontend Supabase SDK. package-lock обновлён npm install, автоматического обновления остальных зависимостей и audit fix не было. TypeScript компилятора Deno 6.0.3 не заменяет frontend TypeScript 5.9.3.

## 5. Architecture Review

- Monorepo сохранён; frontend находится в apps/web, Backend — в supabase/functions. Публичный сайт не затронут.
- Domain/Application Backend не импортируют SDK/React. Новый HTTP adapter вызывает существующий Crm.changeLeadStatus; SupabaseRepositories обеспечивает прежний optimistic concurrency.
- Frontend core зависит только от порта CrmApi. UI получает Controller; SDK изолирован в api. Dependency Injection позволяет проверять ошибки и Realtime без сервиса. Модели frontend — проекции ответа, не замена серверного Domain.
- KISS/YAGNI: четыре hash-маршрута без отдельной библиотеки, общий читаемый snapshot вместо сложного CDC-кеша, без Redux и новых абстрактных слоёв.
- C4 Frontend добавлен, C4 Backend и Container актуализированы. ADR-001–008 сохранены, ADR-009 объясняет Auth, CORS, Realtime, повтор отправки и ограничения.
- Существующий service_role используется только сервером после проверки getUser и профиля. Browser получает публичный ключ и пользовательский JWT. Значения roles из metadata/body не предоставляют полномочий.

Дизайн расширяет существующие тёмный teal, аквамарин и светлый фон. Использован skill impeccable; PRODUCT/DESIGN фиксируют решения. Ручной detector по четырём изменённым UI-файлам выполнился с exit 1: две style warnings `side-tab` для цветной границы ошибки и выбранной строки. Они рассмотрены: это функциональные состояния error/selection с текстом и aria-current, а не украшение карточек. Требованиям и accessibility не противоречат; обязательных проверок этот detector не заменяет.

## 6. Technical Checks and Test Results

Все команды выполнены из C:\JS_2025\ap-crm. В Windows использованы npm.cmd/npx.cmd. Exit codes ниже — фактические итоговые результаты. Запуски Vitest/esbuild, Deno tests, Docker и browser потребовали выхода из ограниченного sandbox для дочерних процессов/IPC; это не изменение кода и не отключение тестов.

| Команда / проверка | Exit code | Результат |
| --- | --- | --- |
| npm install --workspace @aquaprema/web @supabase/supabase-js@2.120.0 --save-exact --cache .npm-cache | 0 | Добавлены SDK и его зависимости, lock актуализирован |
| npm run infra:start | 0 | Существующая БД поднята из сохранённого volume; статус с локальными credentials не включён в отчёт |
| npx --yes supabase@3.4.0 migration up | 0 | Применена только новая 004, сброса нет |
| functions serve --env-file .browser-preview/sprint04/.env.local --network-id ap-crm-local | Запущен, штатно остановлен | Только синтетические Telegram настройки; четыре endpoint; verify_jwt сохранён для staff endpoints |
| npm run check | 0 | typecheck + lint + frontend 18/18 + infra 7/7 + Telegram Live mocks 14/14 |
| npm run build | 0 | 78 modules; JS 488.22 kB / gzip 141.03 kB; CSS 11.32 kB / gzip 3.03 kB |
| npm run backend:check | 0 | Все функции и tests/*.test.ts проходят Deno check |
| npm run backend:lint | 0 | 27 файлов |
| npm run backend:fmt | 0 | 28 файлов |
| npm run backend:test | 0 | 18/18, без внешних сервисов |
| npm run backend:test:integration | 0 | 4/4; настоящий local Auth/PostgreSQL/Edge HTTP, синтетический транспорт |
| npm run test:db -- --cleanup | 0 | 167/167 на каждой из двух БД; seed ×2, схема идентична |
| npm audit --cache .npm-cache | 0 | 0 vulnerabilities |
| Chrome CDP browser.mjs | 0 | Реальный login/restore, Dialogs, 375/1440 px без горизонтального переполнения |
| Chrome CDP operations.mjs | 0 | Real Realtime, offline/reconnect, create/change lead, safe send-message repeat, logout |
| git diff --check | 0 | Ошибок whitespace нет; сообщения LF→CRLF являются настройкой Git |
| git diff --cached --stat | 0 | Индекс пуст |
| git check-ignore env-файлы и review ZIP | 0 | Все проверенные файлы игнорируются |

### Что проверено внутри тестов

Frontend: запрет маршрутов без сессии; вход; отсутствие staff profile; очистка при logout и отзыве профиля; игнорирование запоздалого snapshot; событие во время чтения; маршрутизация; клиенты/dashboard; создание заявки; SCHEDULED требует даты; SENT/FAILED/неопределённый результат; блокировка повтора после remount; повреждённый storage; reconnect/дедупликация; запрет cloud URL и server keys.

Backend: сохранены все прежние бизнес-тесты, добавлены CORS и строгий status input/ошибки. Настоящий change-lead-status проверен ADMIN/MANAGER: запрещённый переход 409, валидные 200, SCHEDULED без даты 400 и с датой 200. NONE/invalid JWT отклоняются, role из body не повышает доступ. Очистка тестовых данных проверяет ошибки и сохраняет независимые попытки удаления.

SQL: 117 schema/access assertions, 12 closed_at, 35 Telegram workflow, 3 Realtime. RLS проверяется под реальными PostgreSQL anon/authenticated/service_role, включая запрет bootstrap ADMIN и role escalation. Результаты одинаковы на двух чистых изолированных схемах. SHA-256 схемы: `81aba9864e3e1460b5f936a67420d44167bf68ac931115d01a011c2c18400af0`. Обе БД текущего успешного запуска удалены по OID и имени; 14 прежних тестовых БД сохранены.

### Браузерная проверка

Использован отдельный headless Chrome с локальным профилем, собственный синтетический MANAGER и собственные Customer/Conversation/Message/Lead UUID. Вход выполнен через форму; после reload сессия восстановилась. Вставка сообщения доверенным тестовым клиентом появилась в role=log без reload. Затем Chrome переведён offline, в БД записано второе сообщение, сеть восстановлена: текст появился один раз, контрольный маркер документа сохранился — перезагрузки не было.

Создание заявки и NEW→QUALIFICATION выполнены кнопками UI через реальные Edge endpoints с JWT сотрудника; изменения сверены с БД. Для send-message тестовый CDP перехватил единственный запрос, заранее зарезервировал **тот же requestId/content/actor/conversation** в БД и установил синтетический SENT, затем пропустил исходный запрос в настоящий endpoint. Endpoint подтвердил существующую запись без Telegram API; UI показал SENT. Это проверка browser/API/idempotent-response пути, не новый live-тест доставки. Полный transport workflow отдельно покрыт существующими PostgreSQL + mock TelegramAdapter тестами. В production-код тестовые обходы не добавлялись.

После теста собственные сообщения, заявка, диалог, клиент, profile и Auth user удалены, каждый delete проверен. Старые записи live-теста Sprint 04.1 не менялись. Пароли/JWT и service key не включены в отчёт или архив.

Скриншоты: [375 px](assets/sprint-05-dialogs-mobile.png), [1440 px](assets/sprint-05-dialogs-desktop.png). На них только синтетические записи и ранее согласованные тестовые маркеры, без реальных клиентских данных.

### Неудачные промежуточные запуски

- npm.ps1 заблокирован ExecutionPolicy, использован npm.cmd. Vitest/esbuild EPERM и Deno IPC panic внутри sandbox устранены повтором с разрешённым локальным subprocess/IPC. Проверки не пропускались.
- Исправлены ошибки типов новой тестовой фикстуры/HTTP-теста, lint require-await, fmt/BOM и слишком широкий UI query (текст одновременно в preview и переписке). Итоговые команды прошли.
- Первый новый pgTAP файл не указал extensions в search_path: test:db exit 1. Исправлен только новый тест, повтор exit 0. Временная БД неудачного запуска очищена разрешённым cleanup.
- Первая browser fixture не содержала обязательных channel/author_type сообщения: setup exit 1. Собственные частичные записи очищены, setup исправлен и повторён.
- Первый functions serve был без network-id; Kong вернул HTTP 500 с DNS resolution failed до handler. Перезапущен только Runtime с ap-crm-local. Повтор integration прошёл. Зафиксировано в инструкции запуска.
- Browser fixture однажды конфликтовала с guard synthetic-sprint04: тест корректно отказал до изменения чужих данных. Собственная fixture удалена, integration и browser проверки выполнены последовательно.
- Локальный Kong возвращает CORS `*` вместо origin из handler; wire assertion исправлен, adapter отказ неизвестным origins отдельно проверен. Глобальный no-verify-jwt не использовался.

## 7. Security Review

Исходники, документация и ZIP проверены на форматы Telegram-токенов, JWT, private keys, cloud/VCS credentials и подозрительные строковые присваивания token/password/secret/api_key. Значения совпадений не выводятся. .env.example содержит только пустые публичные/серверные переменные и localhost URL. Активные .env.telegram.live.local/.env.ngrok.local не использовались; игнорируются вместе с apps/web/.env.local и review ZIP.

Новая migration только включает две таблицы в publication. Grants, FORCE RLS и запрет browser write не ослаблены; webhook_events не опубликован. Browser UI не импортирует server env или Backend SDK. Backend не доверяет роли клиента. Логируются только безопасные код/статус/requestId. URL ограничен локальным Supabase; секреты не попадают в browser responses.

Все опубликованные CRM-порты проверены: 127.0.0.1:54321–54324. Runtime не имеет опубликованного порта. Другие Docker-проекты не менялись. Существующая основная БД не сбрасывалась; volumes не удалялись. Реальный бот/ngrok и внешний webhook в этом спринте NOT RUN по ограничениям задания, а не непроверенный критерий приёмки.

## 8. Git Status

Только main, HEAD прежний. Commit/push/новые ветки не создавались. Индекс пуст. Remote проверен read-only: `git@github.com:premakanda/ap-crm.git` (origin fetch/push). git status/diff/ls-files/untracked сохранены в безопасной ведомости ниже. Архив игнорируется, локальные env/кеши в Git не включены.

## 9. Known Issues

- **P0/P1:** по выполненным проверкам не обнаружены. Это Self Review, не независимая приёмка.
- **P2:** для больших объёмов полное перечитывание четырёх таблиц станет дорогим; сейчас ограничение 100000 строк на таблицу выдаёт явную ошибку вместо неполных показателей. Переход на пагинацию/агрегации требует отдельного объёма и измерений.
- **P3:** общая согласованность snapshot между таблицами не транзакционная; после конкурентной записи возможен кратковременный рассинхрон до следующего refresh.
- **P3:** локальный Kong меняет CORS заголовки; production gateway/CORS и другие браузеры в Sprint 05 не проверялись.
- **P3:** цена отображается в BYN как рабочее допущение для АкваПрема в Беларуси; перед эксплуатацией подтвердить валюту, модель БД валюту не хранит. Редактирование стоимости не добавлялось.
- **P3:** ручная разблокировка неизвестного результата опирается на проверку чата сотрудником. Глобальный reconciliation не реализован; auto resend отсутствует.

## 10. Recommendations

Провести независимое ревью ADR-009, auth/controller races, PENDING UX, HTTP/CORS и additive publication. При необходимости повторить локальные инструкции с новой синтетической учётной записью. Не использовать сохранившиеся seed profiles как готовый вход. Зафиксировать организационный процесс первого рабочего ADMIN перед будущим production.

project-context актуализировать после приёмки. Commit/push выполняются только после отдельного разрешения владельца. Sprint 06 не начинать без задания.

## 11. Final Assessment

### Дополнение от 2026-11-30 — показ пароля

По запросу владельца в форму входа добавлена кнопка-глазик. Изменены только ui/CRM.tsx и App.module.css: пароль скрыт по умолчанию, кнопка type=button переключает видимость без отправки формы и без изменения значения. У кнопки динамические accessible name/title, aria-controls и aria-pressed; область нажатия 44×44 px. Пароль не записывается в код, логи или отчёт.

Повторные npm run check и npm run build: exit 0 (18 frontend, 7 infra, 14 Telegram Live mock tests). Отдельная Chrome-проверка password-toggle.mjs: exit 0 — исходное скрытие, показ/скрытие, сохранение ввода, отсутствие отправки формы, 375/1440 px без overflow; мобильный screenshot просмотрен. Detector: те же две ранее рассмотренные style warnings вне области кнопки, новых замечаний нет. Backend и SQL не менялись, их предыдущие результаты сохранены. ZIP пересоздан и повторно проверен. По последующему запросу владельца локальные CRM-сервисы оставлены запущенными; тестовый Chrome закрыт. Локальная тестовая учётная запись хранится отдельно от исходников; её credentials не включены в пакет.

**Готово к независимому техническому и архитектурному ревью Sprint 05.** Все обязательные локальные проверки прошли. Проверка доставки через настоящий Telegram сознательно не проводилась. Приёмка владельцем ожидается.

Пакет: `C:\JS_2025\ap-crm\aquaprema-crm-sprint-05-review.zip`. ZIP включает текущее исходное дерево и этот отчёт. Перед передачей проверяются inventory, распаковка каждого entry, побайтовое совпадение с исходниками, обязательные файлы и отсутствие запрещённых путей/секретов. Итоговый размер сообщается отдельно, чтобы не создавать самоссылку размера архива внутри него.


## Appendix — Git inventory and final verification

Read-only команды: git status --short, git branch --show-current, git remote -v, git diff --stat, git diff --cached --stat, git ls-files, git ls-files --others --exclude-standard; exit 0. Credentials в remote отсутствуют.

```text
M .env.example
 M README.md
 M apps/web/package.json
 M apps/web/src/App.module.css
 M apps/web/src/App.test.tsx
 M apps/web/src/App.tsx
 M apps/web/src/index.css
 M docs/architecture/c3-backend.md
 M docs/architecture/c4.md
 M docs/development/backend.md
 M package-lock.json
 M supabase/config.jsonc
 M supabase/functions/_shared/adapters/messaging-http.ts
 M supabase/functions/create-lead/index.ts
 M supabase/functions/deno.json
 M supabase/functions/send-message/index.ts
 M supabase/functions/tests/endpoint.test.ts
?? apps/web/DESIGN.md
?? apps/web/PRODUCT.md
?? apps/web/src/api/
?? apps/web/src/core/
?? apps/web/src/ui/
?? docs/adr/009-frontend-auth-and-realtime.md
?? docs/architecture/c3-frontend.md
?? docs/development/frontend.md
?? docs/reviews/assets/
?? docs/reviews/sprint-05-review.md
?? supabase/functions/_shared/adapters/browser-cors.ts
?? supabase/functions/_shared/adapters/change-lead-status-http.ts
?? supabase/functions/change-lead-status/
?? supabase/functions/tests/browser-unit.test.ts
?? supabase/migrations/20261130000400_crm_realtime.sql
?? supabase/tests/004_realtime.test.sql
```

Tracked diff (новые файлы показаны выше как ??):

```text
.env.example                                       |   5 +-
 README.md                                          |  16 +-
 apps/web/package.json                              |   1 +
 apps/web/src/App.module.css                        | 712 +++++++++++++++++++--
 apps/web/src/App.test.tsx                          | 189 +++++-
 apps/web/src/App.tsx                               |  57 +-
 apps/web/src/index.css                             |  74 ++-
 docs/architecture/c3-backend.md                    |  13 +-
 docs/architecture/c4.md                            |  12 +-
 docs/development/backend.md                        |   2 +
 package-lock.json                                  | 108 ++++
 supabase/config.jsonc                              |   5 +
 .../functions/_shared/adapters/messaging-http.ts   |   5 +-
 supabase/functions/create-lead/index.ts            |   5 +-
 supabase/functions/deno.json                       |   8 +-
 supabase/functions/send-message/index.ts           |   8 +-
 supabase/functions/tests/endpoint.test.ts          |  38 ++
 17 files changed, 1117 insertions(+), 141 deletions(-)
```

Проверка исходников: 111 файлов, 16 test files, 54 локальные Markdown-ссылки; secret-pattern findings: 0, lock/manifests согласованы. Все 7 Mermaid диаграмм разобраны parser без ошибок. Бинарные screenshots также проверяются внутри ZIP. npm run infra:stop exit 0; БД и volumes сохранены. Vite и functions serve остановлены через Ctrl+C (exit 1 при прерывании, не ошибка проверки). Изолированный тестовый Chrome закрыт.
