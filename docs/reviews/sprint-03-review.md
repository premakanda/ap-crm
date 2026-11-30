# Sprint 03 — Backend & Clean Architecture Self Review

## 1. Executive Summary

Дата 2026-11-30, Africa/Cairo. Репозиторий ap-crm, ветка main. Владелец разрешил сначала коммит Sprint 02, затем установку Deno и выполнение Sprint 03. Принятый Sprint 02 зафиксирован локальным коммитом adda594. Push не выполнялся. Коммита Sprint 03 нет.

Deno 2.9.8 установлен portable в .tools/deno без изменения системного PATH. Реализованы Domain, Application, Infrastructure, Adapters, внутренние сценарии CRM и первая Edge Function create-lead. Локальное исполнение через gateway подтверждено с действительными user JWT, ролями из profiles и отрицательными проверками.

Приёмочные команды прошли. Deno check/lint/fmt, 10 unit-тестов и 3 integration-теста завершились exit 0. Unit-тест переходов перебирает все 49 пар статусов Lead. npm run check, build и test:db -- --cleanup прошли, в предыдущем прогоне Sprint 03 на каждой из двух новых БД проверены 129 pgTAP assertions. После review fixes SQL не менялся и test:db повторно не запускался.

Статус — подготовлено к независимому ревью. Sprint 03 не объявляется принятым. Принятые миграции, frontend и npm lockfile сохранены. Telegram, AI, RAG, облачные ресурсы и deployment не подключались.

## 2. Requirements Checklist

| Требование | Статус | Файлы и результат |
| --- | --- | --- |
| Изучить документы, проверить Sprint 02 в main | PASS | AGENTS, project-context, requirements, ADR и SQL прочитаны. На входе Sprint 02 был APPROVED в рабочем дереве, после отдельного разрешения создан adda594 в main |
| Проверить и согласовать Deno | PASS | Deno отсутствовал. Владелец разрешил локальную установку, установлен 2.9.8. Системный PATH сохранён |
| Четыре слоя Backend | PASS | supabase/functions/_shared/domain, application, infrastructure, adapters |
| Clean Architecture, SOLID, GRASP, Repository и DI | PASS в реализованном объёме | Domain/Application зависят от собственных типов и интерфейсов. Репозитории, Clock и IdGenerator внедряются, композиция в create-lead/index.ts |
| Клиент, диалог, сообщение, заявка и статусы | PASS | application/crm.ts. Создание/поиск клиентов и диалогов по ID и каналу, сохранение сообщений, создание Lead, переходы, close/reopen |
| InMemory и Supabase repositories | PASS | infrastructure/in-memory.ts, supabase-repositories.ts. Проверены unit и настоящим PostgreSQL |
| Идемпотентность и конкуренция | PASS | 10 конкурентных повторов в памяти и 4 через PostgreSQL дают один ID. Иное содержимое с тем же ID отклоняется. CAS по updated_at допускает одно из двух обновлений одного snapshot |
| Защищённая Edge Function | PASS | create-lead/index.ts, config.jsonc verify_jwt=true. ADMIN/MANAGER создают Lead, invalid/missing JWT, service key вместо user JWT и отсутствие профиля отклоняются |
| Роль только из БД | PASS | Auth getUser проверяет token, profiles читается по data.user.id. Ложная ADMIN в metadata и role в body не дают доступа |
| Валидация, ошибки и безопасные логи | PASS | HTTP adapter, BackendError и mapping ошибок repository. Body 16 KiB, whitelist полей, UUID/priority/description, безопасные коды и requestId. Логи содержат только requestId/code/status |
| Unit и Integration Tests | PASS | tests/unit.test.ts 10/10, integration.test.ts и endpoint.test.ts 3/3 |
| C4 Component и ADR-007 | PASS | docs/architecture/c3-backend.md, docs/adr/007-backend-architecture.md. Mermaid C4Component разобран |
| README и серверные команды | PASS | backend:check/lint/fmt/test/test:integration, scripts/backend.mjs, docs/development/backend.md |
| Остальные приёмочные проверки | PASS | npm run check/build и test:db -- --cleanup exit 0 |
| Ограничения | PASS | Миграции Sprint 02, frontend и package-lock.json без diff. Новый Sprint 04 не начат |

## 3. Project Structure

~~~text
supabase/functions/
  deno.json
  deno.lock
  _shared/domain/        models.ts, errors.ts, rules.ts
  _shared/application/   ports.ts, crm.ts
  _shared/infrastructure/in-memory.ts, supabase-repositories.ts
  _shared/adapters/      create-lead-http.ts
  create-lead/index.ts
  tests/unit.test.ts, integration.test.ts, endpoint.test.ts
scripts/backend.mjs
docs/architecture/c3-backend.md
docs/adr/007-backend-architecture.md
docs/development/backend.md
~~~

Единственный опубликованный endpoint создаёт заявку. Остальные сценарии представлены внутренним Application API для доверенных адаптеров. Это граница текущего спринта, будущие endpoints потребуют авторизации и валидации.

## 4. Tools and Dependency Versions

Git 2.48.1.windows.1, Node 22.20.0, npm 10.9.3, Docker Client/Engine 28.0.1 Linux, Supabase CLI 3.4.0. Новая установка Deno ниже.

~~~json
{
  "version": "v2.9.8",
  "source": "https://github.com/denoland/deno/releases/download/v2.9.8/deno-x86_64-pc-windows-msvc.zip",
  "sha256": "cba84b26e0df5ae7f74fc66b86a95b866872a86292ebd84fa1e959927edd93bf"
}
~~~

Deno --version вернул 2.9.8, V8 15.0.245.2-rusty, TypeScript 6.0.3. SDK закреплён npm:@supabase/supabase-js@2.49.8, транзитивные зависимости Deno CLI записаны в supabase/functions/deno.lock. Исполнение TypeScript в локальном Edge Runtime подтверждено реальными HTTP-тестами. Бинарник, zip установки и кеш не входят в Git и review-пакет.

## 5. Architecture Review

Domain содержит сущности, ошибки, правила переходов Lead и структуры сообщения. Application Crm использует интерфейсы репозиториев и внедрённые Clock/IdGenerator. Импортов SDK, Deno.env и внешних API в этих слоях нет.

HTTP adapter преобразует проверенный запрос в команду и возвращает безопасный ответ. Composition root связывает Auth client, серверный client, SupabaseRepositories, Crm и handler. Класс Crm объединяет именованные use cases без отдельных пустых классов-обёрток. Это сохраняет небольшой объём и явную ответственность.

Repository Pattern реализован в памяти и через Supabase. Роль сотрудника читается из profiles по verified user.id. Серверные записи используют service_role после авторизации. Клиентские RLS/grants сохранены.

Message дедуплицируется существующим частичным индексом. После 23505 репозиторий читает строку по conversation_id/external_message_id, сравнивает существенные поля и возвращает старый ID либо CONFLICT. Содержимое сообщения сохраняется с исходными пробелами и переносами. Без внешнего ID идемпотентность не обещается.

Lead и Conversation обновляются фильтром по исходному updated_at. Если запись уже изменена, UPDATE не возвращает строку и даёт CONFLICT. Даты SCHEDULED/COMPLETED валидируются. Close выставляет closedAt, reopen очищает его, принятую схему изменять не потребовалось.

Операции создания Customer и Conversation независимы, каждая выполняет одну атомарную запись. Составная транзакция для будущего Telegram workflow должна проектироваться вместе с этим сценарием в Sprint 04.

## 6. Technical Checks and Test Results

Команды выполнены из C:/JS_2025/ap-crm. Для Docker, Deno/npm registry и дочерних процессов потребовался разрешённый запуск вне песочницы. Credentials local status читались только в память и передавались тестам через env.

### npm.cmd run backend:check

Exit code 0.

~~~text

> aqua-prema-crm@0.0.0 backend:check
> node scripts/backend.mjs check

Task check deno check create-lead/index.ts tests/unit.test.ts tests/integration.test.ts tests/endpoint.test.ts
Check create-lead/index.ts
Check tests/unit.test.ts
Check tests/integration.test.ts
Check tests/endpoint.test.ts

~~~

### npm.cmd run backend:lint

Exit code 0.

~~~text

> aqua-prema-crm@0.0.0 backend:lint
> node scripts/backend.mjs lint

Task lint deno lint _shared create-lead tests
Checked 13 files

~~~

### npm.cmd run backend:fmt

Exit code 0.

~~~text

> aqua-prema-crm@0.0.0 backend:fmt
> node scripts/backend.mjs fmt

Task fmt deno fmt --check _shared create-lead tests deno.json
Checked 14 files

~~~

### npm.cmd run backend:test

Exit code 0.

~~~text

> aqua-prema-crm@0.0.0 backend:test
> node scripts/backend.mjs test

running 10 tests from ./tests/unit.test.ts
customer creation and lookup preserve nullable fields ... ok (1ms)
conversation identity scopes and validation ... ok (1ms)
messages are idempotent under concurrent retries and reject identity conflicts ... ok (1ms)
all lead transition pairs match the approved matrix ... ok (1ms)
scheduled and completed dates, lead permissions and optimistic concurrency ... ok (1ms)
closing and reopening clear closedAt, repeated operations are safe ... ok (861µs)
HTTP authentication, role spoofing, validation and safe errors ... ok (12ms)
invalid message structures are rejected ... ok (515µs)
HTTP priority rejects invalid types and values before calling the use case ... ok (3ms)
fixture cleanup attempts all steps and preserves test and deletion failures ... ok (1ms)

ok | 10 passed | 0 failed (33ms)

Task test deno test tests/unit.test.ts
Check tests/unit.test.ts

~~~

### npm.cmd run backend:test:integration

Exit code 0.

~~~text

> aqua-prema-crm@0.0.0 backend:test:integration
> node scripts/backend.mjs test:integration

------- pre-test output -------
(node:32844) [DEP0040] DeprecationWarning: The `punycode` module is deprecated. Please use a userland alternative instead.
----- pre-test output end -----
running 2 tests from ./tests/integration.test.ts
PostgreSQL fixtures are removed after injected setup and assertion failures ... ok (128ms)
PostgreSQL repository integration: scenarios, concurrency and message idempotency ... ok (171ms)
------- post-test output -------
(node:32844) [DEP0040] DeprecationWarning: The `punycode` module is deprecated. Please use a userland alternative instead.
----- post-test output end -----
running 1 test from ./tests/endpoint.test.ts
Local Edge Function: verified JWT, database roles, validation and safe responses ... ok (1s)

ok | 3 passed | 0 failed (1s)

Task test:integration deno test --allow-env --allow-net tests/integration.test.ts tests/endpoint.test.ts
Check tests/integration.test.ts
Check tests/endpoint.test.ts

~~~

### npm.cmd run check

Exit code 0.

~~~text

> aqua-prema-crm@0.0.0 check
> npm run typecheck && npm run lint && npm test && npm run test:infra


> aqua-prema-crm@0.0.0 typecheck
> npm run typecheck --workspace @aquaprema/web


> @aquaprema/web@0.0.0 typecheck
> tsc --noEmit


> aqua-prema-crm@0.0.0 lint
> npm run lint --workspace @aquaprema/web


> @aquaprema/web@0.0.0 lint
> eslint . --max-warnings=0


> aqua-prema-crm@0.0.0 test
> npm run test --workspace @aquaprema/web


> @aquaprema/web@0.0.0 test
> vitest run


 RUN  v4.1.12 C:/JS_2025/ap-crm/apps/web


 Test Files  1 passed (1)
      Tests  1 passed (1)
   Start at  13:59:55
   Duration  2.47s (transform 167ms, setup 0ms, import 547ms, tests 173ms, environment 1.51s)


> aqua-prema-crm@0.0.0 test:infra
> node --test scripts/infra.test.mjs

TAP version 13
# Subtest: rejects remote Docker context before CLI and mutations
ok 1 - rejects remote Docker context before CLI and mutations
  ---
  duration_ms: 2.093
  type: 'test'
  ...
# Subtest: rejects remote DOCKER_HOST override
ok 2 - rejects remote DOCKER_HOST override
  ---
  duration_ms: 0.8238
  type: 'test'
  ...
# Subtest: rejects existing unsafe containers before network changes or CLI
ok 3 - rejects existing unsafe containers before network changes or CLI
  ---
  duration_ms: 1.2417
  type: 'test'
  ...
# Subtest: rejects unsafe existing network before CLI
ok 4 - rejects unsafe existing network before CLI
  ---
  duration_ms: 0.9249
  type: 'test'
  ...
# Subtest: stops only new containers when post-start bindings are unsafe
ok 5 - stops only new containers when post-start bindings are unsafe
  ---
  duration_ms: 1.7927
  type: 'test'
  ...
# Subtest: checks partial CLI failure and stops newly exposed containers
ok 6 - checks partial CLI failure and stops newly exposed containers
  ---
  duration_ms: 0.9468
  type: 'test'
  ...
# Subtest: starts safely with local context and loopback bindings
ok 7 - starts safely with local context and loopback bindings
  ---
  duration_ms: 1.7633
  type: 'test'
  ...
1..7
# tests 7
# suites 0
# pass 7
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 97.6961

~~~

### npm.cmd run build

Exit code 0.

~~~text

> aqua-prema-crm@0.0.0 build
> npm run build --workspace @aquaprema/web


> @aquaprema/web@0.0.0 build
> tsc --noEmit && vite build

vite v7.3.8 building client environment for production...
transforming...
✓ 30 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   0.51 kB │ gzip:  0.36 kB
dist/assets/index-xsARfRgj.css    1.44 kB │ gzip:  0.68 kB
dist/assets/index-p1CPHGdB.js   224.12 kB │ gzip: 70.13 kB
✓ built in 1.04s

~~~

### npm.cmd run test:db -- --cleanup

Exit code 0.

~~~text
> aqua-prema-crm@0.0.0 test:db
> node scripts/test-database.mjs --cleanup

ap_crm_s02_1796038755445_9187d4d2_a migrations and seed passed; tests 129
ap_crm_s02_1796038755445_9187d4d2_b migrations and seed passed; tests 129
~~~

### SQL reproducibility and cleanup — предыдущий прогон Sprint 03

- ap_crm_s02_1796038755445_9187d4d2_a: 129 assertions, schema SHA-256 f645da3cb60fdb8a4798167e8fefe4e931a5e5ac65f732847eab5e4bc1a33aa2
- ap_crm_s02_1796038755445_9187d4d2_b: 129 assertions, schema SHA-256 f645da3cb60fdb8a4798167e8fefe4e931a5e5ac65f732847eab5e4bc1a33aa2

~~~json
{
  "runId": "1796038755445_9187d4d2",
  "cleanup": true,
  "databases": [
    {
      "database": "ap_crm_s02_1796038755445_9187d4d2_a",
      "oid": "52977",
      "status": "removed"
    },
    {
      "database": "ap_crm_s02_1796038755445_9187d4d2_b",
      "oid": "55943",
      "status": "removed"
    }
  ]
}
~~~

### Действительное исполнение Edge Function

Запущено npx --offline --cache .npm-cache --yes supabase@3.4.0 functions serve create-lead --network-id ap-crm-local. CLI сообщил Serving functions на loopback gateway. verify_jwt=true задан в config.jsonc. Положительные HTTP-тесты вернули 201 и реальные Lead IDs, source=CRM и status=NEW.

Проверены ADMIN и MANAGER, отсутствие заголовка, invalid token, service key вместо user JWT, Auth-user без profiles при user_metadata.role=ADMIN, body.role/status/source, неверные customerId/priority/description, отсутствие клиента и неправильный метод. Число вставленных заявок совпало с двумя разрешёнными вызовами.

Fixture-идентичности имели случайные пароли только в памяти. После integration tests удалены только созданные ими leads/messages/conversations/customer/profiles/Auth-users. Снимок локальных количеств после проверки:

~~~text
{"customers" : 4, "conversations" : 4, "messages" : 12, "leads" : 5, "profiles" : 2, "auth_users" : 2}
~~~

Mermaid повторно разобрал Context, Container, Deployment, ERD, stateDiagram и C4Component. Node --check scripts/backend.mjs прошёл. После тестов functions serve остановлен через Ctrl+C; npm run infra:stop завершился exit 0 с сохранением volumes и данных.

### Исправленные проблемы разработки

PowerShell создал Deno JSON с UTF-8 BOM, который CLI отклонил. Новые файлы нормализованы в UTF-8 без BOM. В unit-тесте синхронный конфликт InMemory был передан assert.rejects до создания Promise, тест исправлен async-обёрткой. Для SDK client в тесте Auth добавлена явная аннотация типа из-за TS6 inference. Финальные прогоны полностью прошли.

## 7. Security Review

Проверка JWT платформой сохранена. Handler дополнительно вызывает auth.getUser(jwt) через отдельный anon client. Роль берётся из profiles, metadata/body не доверяются. service_role применяется только внутри composition root и инфраструктуры после проверки actor.

Вход ограничен JSON-объектом с customerId, description, priority. Неизвестные поля отвергаются. Статус и source назначаются сервером. Тело ограничено 16 KiB потоковым чтением, UUID и справочники валидируются.

Ошибки SDK преобразуются по коду без копирования raw message. Неизвестная ошибка даёт безопасный INTERNAL. Тест подтвердил отсутствие внутренней детали и customer ID в логах. Структура логов строго requestId/code/status. Ответ содержит безопасный message и requestId.

Платформенный gateway может вернуть собственный 401 до входа в handler. Его формат отличается от ошибок приложения. Это сохранённая платформа проверки JWT, в документации граница явно описана.

Integration helper использует только loopback URL и локальный Docker context. Пароли, JWT и service key не записываются в файлы. Unit-тесты работают без env/net permissions. Опубликованные порты Docker после functions serve остались 127.0.0.1.

Перед упаковкой выполнены поиск распространённых шаблонов секретов и проверка исходного набора: findings=[], 63 файла, локальные ссылки корректны, manifest соответствует lockfile. Поиск не гарантирует обнаружение всех возможных форматов. .tools и .deno-cache исключены дополнительно к прежним правилам.

## 8. Changed Files

- .gitignore — локальный Deno и кеш.
- package.json, scripts/backend.mjs — серверные команды и безопасная передача local credentials.
- supabase/config.jsonc — create-lead enabled, verify_jwt=true и entrypoint.
- supabase/functions — модели, правила, сценарии, контракты, реализации, HTTP adapter, composition root, тесты, deno.json и deno.lock.
- README.md, docs/development/backend.md, local-infrastructure.md, database.md — установка, команды, endpoint, scope и актуальное состояние.
- docs/architecture/c3-backend.md, c4.md, deployment-local.md, erd.md — реализация Backend, переходы и локальное исполнение.
- docs/adr/007-backend-architecture.md — архитектурные решения.
- docs/reviews/sprint-03-review.md — этот отчёт.

Принятые SQL-миграции, frontend и package-lock.json не изменены. Project-context не объявляет Sprint 03 завершённым, его историческое отсутствие коммита Sprint 02 уточняется фактическим adda594 в main.

## 9. Git Status

Создание коммита Sprint 02 отдельно разрешено владельцем в начале задачи. Новые изменения Sprint 03 остаются незакоммиченными. main опережает origin/main на локальный adda594. Push не выполнялся.

### git status --short

Exit code 0.

~~~text
M .gitignore
 M README.md
 M docs/architecture/c4.md
 M docs/architecture/deployment-local.md
 M docs/architecture/erd.md
 M docs/development/database.md
 M docs/development/local-infrastructure.md
 M package.json
 M supabase/config.jsonc
?? docs/adr/007-backend-architecture.md
?? docs/architecture/c3-backend.md
?? docs/development/backend.md
?? docs/reviews/sprint-03-review.md
?? scripts/backend.mjs
?? supabase/functions/
~~~

### git branch --show-current

Exit code 0.

~~~text
main
~~~

### git remote -v

Exit code 0.

~~~text
origin	git@github.com:premakanda/ap-crm.git (fetch)
origin	git@github.com:premakanda/ap-crm.git (push)
~~~

### git diff --stat

Exit code 0.

~~~text
.gitignore                               |  2 ++
 README.md                                |  9 ++++++++-
 docs/architecture/c4.md                  |  2 +-
 docs/architecture/deployment-local.md    |  4 ++--
 docs/architecture/erd.md                 |  2 +-
 docs/development/database.md             |  4 ++--
 docs/development/local-infrastructure.md | 15 +++------------
 package.json                             |  5 +++++
 supabase/config.jsonc                    |  7 +++++++
 9 files changed, 31 insertions(+), 19 deletions(-)
~~~

### git diff --cached --stat

Exit code 0.

~~~text
(пустой вывод)
~~~

### git ls-files

Exit code 0.

~~~text
.env.example
.gitignore
AGENTS.md
README.md
apps/web/eslint.config.js
apps/web/index.html
apps/web/package.json
apps/web/src/App.module.css
apps/web/src/App.test.tsx
apps/web/src/App.tsx
apps/web/src/index.css
apps/web/src/main.tsx
apps/web/tsconfig.json
apps/web/vite.config.ts
docs/adr/001-monorepo-and-module-boundaries.md
docs/adr/002-domain-and-integration-identity.md
docs/adr/003-website-api-boundary.md
docs/adr/004-ai-privacy-and-human-approval.md
docs/adr/005-repository-strategy.md
docs/adr/006-data-model-identity-and-access.md
docs/architecture/c4.md
docs/architecture/deployment-local.md
docs/architecture/erd.md
docs/development/database.md
docs/development/local-infrastructure.md
docs/project-context.md
docs/requirements.md
docs/reviews/sprint-00-review.md
docs/reviews/sprint-01-review.md
docs/reviews/sprint-02-review.md
docs/roadmap.md
package-lock.json
package.json
scripts/infra.mjs
scripts/infra.test.mjs
scripts/test-database.mjs
supabase/.gitignore
supabase/config.jsonc
supabase/migrations/20261130000100_crm_schema.sql
supabase/migrations/20261130000200_conversation_closed_at.sql
supabase/seed.sql
supabase/tests/001_crm.test.sql
supabase/tests/002_conversation_closed_at.test.sql
~~~

### git ls-files --others --exclude-standard

Exit code 0.

~~~text
docs/adr/007-backend-architecture.md
docs/architecture/c3-backend.md
docs/development/backend.md
docs/reviews/sprint-03-review.md
scripts/backend.mjs
supabase/functions/_shared/adapters/create-lead-http.ts
supabase/functions/_shared/application/crm.ts
supabase/functions/_shared/application/ports.ts
supabase/functions/_shared/domain/errors.ts
supabase/functions/_shared/domain/models.ts
supabase/functions/_shared/domain/rules.ts
supabase/functions/_shared/infrastructure/in-memory.ts
supabase/functions/_shared/infrastructure/supabase-repositories.ts
supabase/functions/create-lead/index.ts
supabase/functions/deno.json
supabase/functions/deno.lock
supabase/functions/tests/endpoint.test.ts
supabase/functions/tests/fixture-cleanup.ts
supabase/functions/tests/integration.test.ts
supabase/functions/tests/unit.test.ts
~~~

## 10. Known Limitations

- P3 — integration runtime выводит deprecation warning punycode из транзитивных Node-совместимых зависимостей SDK. На тесты это не повлияло. Автоматическое обновление frontend зависимостей не выполнялось.
- Gateway 401 имеет форму Supabase до handler, ошибки приложения имеют собственную единую форму.
- Опубликован только create-lead. Остальные Application-сценарии доступны доверенным внутренним адаптерам.
- CORS и интеграция UI с новым endpoint, Telegram, составные workflows и production provisioning не входили в текущий объём.
- Unit InMemory реализует бизнес-контракты, реляционные ограничения и RLS отдельно проверяются PostgreSQL/pgTAP и integration tests.

P0/P1 по выполненному self review не обнаружены. Независимая приёмка ещё не проведена.

## 11. Preliminary Verdict and Archive

Предварительно готово к независимому ревью Sprint 03. Окончательная приёмка остаётся за владельцем после ревью.

Архив C:/JS_2025/ap-crm/aquaprema-crm-sprint-03-review.zip содержит текущие исходники, документацию, тесты, конфигурации, оба lockfile и этот отчёт. Исключаются .git, node_modules, .tools, .deno-cache, сборки, кеши, дампы, backups, секретные env-файлы и все ZIP. После записи каждая запись распаковывается в память и побайтово сравнивается с исходником.

## 12. Independent Review Fixes — IR-301 / IR-302 / IR-303

| Замечание | Статус | Исправления, файлы и проверка |
| --- | --- | --- |
| IR-301 | PASS | _shared/adapters/create-lead-http.ts: typeof priority === string и точный enum без String(). tests/unit.test.ts: 16 невалидных значений, включая массивы, null, объекты, числа, boolean и строки, возвращают 400 / VALIDATION и 0 вызовов Use Case. Оmitted/NORMAL/HIGH/URGENT дают 201. endpoint.test.ts повторяет отрицательные случаи через локальный gateway, остаётся только 2 разрешённых заявки |
| IR-302 | PASS | tests/fixture-cleanup.ts: защищён весь setup и тело теста, все удаления проверяются, последующие шаги выполняются после ошибки, AggregateError сохраняет исходную ошибку и безопасные имена шагов. integration.test.ts и endpoint.test.ts заранее выделяют ID, очищают только собственные ресурсы. allSettled завершает конкурентные записи до cleanup. Unit fault injection проверяет ошибки удаления, PostgreSQL fault injection проверяет удаление после setup/assertion failure |
| IR-303 | PASS | docs/project-context.md не изменён. Актуализация только после окончательной приёмки владельцем |

Дополнительно обновлён docs/development/backend.md: контракт priority и поведение очистки. Новая tests/fixture-cleanup.ts включена в архив. Семь обязательных команд повторены после исправлений, все exit 0; 10/10 unit, 3/3 integration, 1/1 frontend smoke, 7/7 инфраструктурных тестов.

Первый прогон fixes выявил два lint-замечания в новых тестах (throw в finally и async без await); устранены. Финальный полный прогон прошёл. Фактические выводы финального прогона приведены в разделе 6.

При недоступной БД физическое удаление гарантировать невозможно: ошибка любого удаления делает тест неуспешным. Все остальные шаги очистки всё равно предпринимаются; ошибки SDK не копируются в диагностические сообщения cleanup. Auth 404 разрешён только для точного предварительно выделенного ID текущего теста.

После проверки локальные сервисы остановлены с сохранением данных. Изменения не закоммичены, push и переход к Sprint 04 не выполнялись. Пакет ожидает независимой приёмки.
