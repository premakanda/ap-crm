# Sprint 04 — Telegram Integration Self Review

## 1. Executive Summary

Дата: 30.11.2026, Africa/Cairo. Репозиторий ap-crm, ветка main. На входе рабочее дерево было чистым, HEAD и origin/main совпадали: 16a6dafd14c1cc971d6f340876ee540f6d5c0c14 (Sprint 03 и его review fixes). Прочитаны AGENTS.md, project-context.md, требования, ADR и действующий Backend. План показан до реализации.

Реализованы MessagingProvider, TelegramAdapter на fetch, атомарный receive workflow и защищённый ручной send-message. Только telegram-webhook отключает JWT, вместо него проверяет secret header. Первая и вторая миграции, frontend, lockfiles и project-context.md сохранены. Контекст обновляется после приёмки.

Все восемь обязательных команд прошли: Deno check/lint/fmt, 16 unit, 4 integration, npm check/build и test:db -- --cleanup. На каждой из двух новых изолированных БД прошли 164 pgTAP assertions (129 прежних + 35 новых). Это Self Review, независимый повторный запуск не заявляется.

Реальный бот и внешний HTTPS-туннель не подключались. Исходящий Telegram transport заменён синтетическим fetch. Supabase оставался на loopback; cloud, AI, deployment, commit и push не выполнялись. Sprint 05 не начинался.

## 2. Requirements Checklist

| Требование | Статус | Файлы и проверка |
| --- | --- | --- |
| Проверить завершение Sprint 03 в main | PASS | Git HEAD=origin/main=16a6daf, чистое исходное дерево, project-context и отчёт Sprint 03 изучены |
| MessagingProvider и TelegramAdapter без библиотек | PASS | application/messaging.ts, infrastructure/telegram-adapter.ts; обычный fetch, только chat_id/text, таймаут, redirect:error, без платных параметров и повторов |
| telegram-webhook: секрет, POST, JSON, размер | PASS | adapters/messaging-http.ts, telegram-webhook/index.ts; SHA-256 comparison, 64 KiB streaming bound, безопасные 400/401/405; unit и настоящий gateway |
| JWT отключён только для webhook | PASS | config.jsonc: telegram-webhook=false, create-lead/send-message=true; invalid/missing JWT и service key отклонены gateway/handler |
| Только private text | PASS | parseTelegramText: safe integer IDs, is_bot=false, private chat=user ID, текст не более 4096 UTF-16 units; groups/media/edited/callback ignored, malformed supported payload=400 |
| Регистрация event и вся обработка одной транзакцией | PASS | 20261130000300_telegram_workflows.sql, receive_telegram_text: event/customer/channel/conversation/reopen/message/PROCESSED |
| Дубли и конкурентные запросы | PASS | UNIQUE + scoped advisory lock + payload fingerprint; 10 параллельных webhook дают одно сообщение, изменение payload конфликтует; pgTAP проверяет повтор message с другим event |
| Reopen и closed_at | PASS | Новый inbound открывает закрытый диалог и очищает дату; старый повтор message не переоткрывает; pgTAP и integration |
| Rollback без частичных данных | PASS | pgTAP trigger намеренно падает на финальном INSERT messages: event/customer/channel/conversation отсутствуют. HTTP integration вызывает конфликт customer/conversation после первых вставок, новые данные откатываются |
| send-message: user JWT и staff role из profiles | PASS | send-message/index.ts, messaging-runtime.ts, HTTP adapter и reserve RPC; actual ADMIN/MANAGER JWT, metadata spoof без profile=403, неизвестный body.role=400 |
| Сохранение PENDING / SENT / FAILED и внешнего ID | PASS | reserve_telegram_reply, SupabaseMessagingStore.finish; PostgreSQL + handler + TelegramAdapter с mock fetch. Реальный endpoint проверен безопасным повтором уже зарезервированного ID |
| Нет слепой повторной отправки | PASS | requestId=messages.id, только created=true вызывает provider; 6 параллельных команд дают один API-вызов. SENT/FAILED/PENDING replay не отправляет снова; потерянный ответ и save failure остаются PENDING |
| Серверное окружение без реальных секретов | PASS | .env.example содержит пустые TELEGRAM_* шаблоны, включая INTEGRATION_KEY. Для тестов только синтетический игнорируемый env-файл |
| Безопасные инструкции @aquaprema_bot | PASS (подготовлены) | docs/development/telegram.md, scripts/telegram-webhook.mjs; getMe проверяет username, статус редактирован, setWebhook/deleteWebhook сохраняют очередь, configure требует отдельно согласованный маршрут |
| Unit, integration, pgTAP и прежние проверки | PASS | tests/messaging-unit.test.ts, telegram-integration.test.ts, 003_telegram_workflows.test.sql и все прежние suites |
| ADR-008, C4, README | PASS | docs/adr/008-telegram-integration.md, c3-backend.md, c4.md, erd.md, README и Telegram/database/backend инструкции |
| Реальный бот / HTTPS-туннель | NOT RUN | Отдельно согласуется владельцем. Реальный Bot API не вызывался, Supabase не открывался в интернет |
| Ограничения scope | PASS | Нет автоматических Lead, AI, frontend changes, переписывания принятых миграций, Git mutations и Sprint 05 |

## 3. Project Structure and Changed Files

Новые файлы:

- supabase/migrations/20261130000300_telegram_workflows.sql — additive fingerprint и защищённые RPC.
- supabase/tests/003_telegram_workflows.test.sql — 35 pgTAP assertions.
- supabase/functions/_shared/application/messaging.ts — сценарии и контракты MessagingProvider/MessagingStore.
- supabase/functions/_shared/adapters/messaging-http.ts — webhook и staff HTTP boundaries.
- supabase/functions/_shared/infrastructure/telegram-adapter.ts — Bot API fetch.
- supabase/functions/_shared/infrastructure/supabase-messaging.ts — RPC, reservation и финализация.
- supabase/functions/_shared/infrastructure/messaging-runtime.ts — общая сборка server clients, provider и auth.
- supabase/functions/telegram-webhook/index.ts и send-message/index.ts — точки входа.
- supabase/functions/tests/messaging-unit.test.ts и telegram-integration.test.ts — новые suites.
- scripts/telegram-webhook.mjs — будущие операторские status/configure/disable.
- docs/adr/008-telegram-integration.md, docs/development/telegram.md, docs/reviews/sprint-04-review.md.

Обновлены .env.example, README, supabase/config.jsonc, functions/deno.json, C4 Context/Container/Component, ERD, database/backend инструкции. Новых npm/Deno-зависимостей нет.

## 4. Technology Stack and Versions

Проверены Git 2.48.1.windows.1, Node 22.20.0, npm 10.9.3, Deno 2.9.8 (V8 15.0.245.2-rusty, TypeScript 6.0.3), Docker Client/Engine 28.0.1 и context desktop-linux, Supabase CLI 3.4.0. SDK остаётся закреплённым @supabase/supabase-js@2.49.8. Frontend использует прежний lockfile.

## 5. Architecture Review

Clean Architecture: Application зависит от собственных контрактов и доменных типов. Supabase и Telegram реализуют эти контракты. Composition root связывает зависимости; HTTP-adapter преобразует внешний payload в IncomingText/ReplyInput. Domain/Application не импортируют SDK, fetch или Deno.env. SOLID/GRASP: разделены парсинг, orchestration, persistence и delivery; DI позволяет заменить transport. Новые инфраструктурные пакеты/worker не добавлялись (KISS/YAGNI).

SQL выбран для действительно необходимой транзакционной границы, отсутствующей у набора независимых REST-вставок. Обе RPC SECURITY INVOKER, search_path пустой, execute только service_role. Browser grants/RLS не расширены. Lock берётся на integration_key + private user ID, UNIQUE остаётся окончательной защитой. SHA-256 значимых полей обнаруживает изменение payload того же event. Raw payload не хранится.

Reserve-dispatch-finish имеет явный разрыв между commit БД и сетью. Exactly-once delivery не обещается: при crash после резервирования либо потере ответа остаётся PENDING. Автоматического повторного захвата нет. Reconciliation и ручное подтверждение реальной доставки требуют будущего интерфейса/операционной процедуры; новый requestId допустим лишь после проверки чата сотрудником. Повтор того же ID с иным content/actor/conversation даёт конфликт.

Поддерживается одно настроенное подключение Telegram на функции. integration_key сохраняется между рестартами. Новая интеграция образует отдельное пространство идентичности. Бизнес-транзакция не создаёт Lead.

## 6. Technical Checks and Test Results

Все команды из C:/JS_2025/ap-crm. Docker и многопроцессные Deno-тесты выполнялись в разрешённом режиме вне песочницы. Локальные ключи status читались только в память и передавались в env дочернего процесса.

### npm.cmd run backend:check

Exit code: 0.

~~~text
> aqua-prema-crm@0.0.0 backend:check
> node scripts/backend.mjs check

Task check deno check create-lead/index.ts telegram-webhook/index.ts send-message/index.ts tests/*.test.ts
Check create-lead/index.ts
Check telegram-webhook/index.ts
Check send-message/index.ts
Check tests/endpoint.test.ts
Check tests/integration.test.ts
Check tests/messaging-unit.test.ts
Check tests/telegram-integration.test.ts
Check tests/unit.test.ts
~~~

### npm.cmd run backend:lint

Exit code: 0.

~~~text
> aqua-prema-crm@0.0.0 backend:lint
> node scripts/backend.mjs lint

Task lint deno lint _shared create-lead telegram-webhook send-message tests
Checked 23 files
~~~

### npm.cmd run backend:fmt

Exit code: 0.

~~~text
> aqua-prema-crm@0.0.0 backend:fmt
> node scripts/backend.mjs fmt

Task fmt deno fmt --check _shared create-lead telegram-webhook send-message tests deno.json
Checked 24 files
~~~

### npm.cmd run backend:test

Exit code: 0.

~~~text
> aqua-prema-crm@0.0.0 backend:test
> node scripts/backend.mjs test

running 10 tests from ./tests/unit.test.ts
customer creation and lookup preserve nullable fields ... ok (1ms)
conversation identity scopes and validation ... ok (1ms)
messages are idempotent under concurrent retries and reject identity conflicts ... ok (1ms)
all lead transition pairs match the approved matrix ... ok (1ms)
scheduled and completed dates, lead permissions and optimistic concurrency ... ok (1ms)
closing and reopening clear closedAt, repeated operations are safe ... ok (601µs)
HTTP authentication, role spoofing, validation and safe errors ... ok (13ms)
invalid message structures are rejected ... ok (287µs)
HTTP priority rejects invalid types and values before calling the use case ... ok (3ms)
fixture cleanup attempts all steps and preserves test and deletion failures ... ok (2ms)
running 6 tests from ./tests/messaging-unit.test.ts
Telegram integration settings reject arbitrary connections and unverified direct runs ... ok (1ms)
Telegram parser accepts only valid private text and preserves content ... ok (1ms)
webhook authenticates before parsing, bounds size and ignores unsupported updates ... ok (13ms)
send-message authenticates staff and rejects role spoofing and invalid input before use case ... ok (3ms)
TelegramAdapter sends plain text once and classifies confirmed versus uncertain results ... ok (2ms)
outgoing reservations prevent blind resend for SENT, FAILED, UNKNOWN and thrown transport errors ... ok (1ms)

ok | 16 passed | 0 failed (145ms)

Task test deno test tests/unit.test.ts tests/messaging-unit.test.ts
Check tests/unit.test.ts
Check tests/messaging-unit.test.ts
~~~

### npm.cmd run backend:test:integration

Exit code: 0.

~~~text
> aqua-prema-crm@0.0.0 backend:test:integration
> node scripts/backend.mjs test:integration

------- pre-test output -------
(node:33604) [DEP0040] DeprecationWarning: The `punycode` module is deprecated. Please use a userland alternative instead.
----- pre-test output end -----
running 2 tests from ./tests/integration.test.ts
PostgreSQL fixtures are removed after injected setup and assertion failures ... ok (166ms)
PostgreSQL repository integration: scenarios, concurrency and message idempotency ... ok (176ms)
------- post-test output -------
(node:33604) [DEP0040] DeprecationWarning: The `punycode` module is deprecated. Please use a userland alternative instead.
----- post-test output end -----
running 1 test from ./tests/endpoint.test.ts
Local Edge Function: verified JWT, database roles, validation and safe responses ... ok (1s)
------- post-test output -------
(node:33604) [DEP0040] DeprecationWarning: The `punycode` module is deprecated. Please use a userland alternative instead.
----- post-test output end -----
running 1 test from ./tests/telegram-integration.test.ts
Telegram local webhook and PostgreSQL: concurrent dedup, rollback, authorization and safe outgoing dispatch ... ok (1s)

ok | 4 passed | 0 failed (2s)

Task test:integration deno test --allow-env --allow-net tests/integration.test.ts tests/endpoint.test.ts tests/telegram-integration.test.ts
~~~

### npm.cmd run check

Exit code: 0.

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
   Start at  18:12:24
   Duration  4.48s (transform 270ms, setup 0ms, import 1.04s, tests 235ms, environment 2.76s)


> aqua-prema-crm@0.0.0 test:infra
> node --test scripts/infra.test.mjs

TAP version 13
# Subtest: rejects remote Docker context before CLI and mutations
ok 1 - rejects remote Docker context before CLI and mutations
  ---
  duration_ms: 3.2243
  type: 'test'
  ...
# Subtest: rejects remote DOCKER_HOST override
ok 2 - rejects remote DOCKER_HOST override
  ---
  duration_ms: 1.3377
  type: 'test'
  ...
# Subtest: rejects existing unsafe containers before network changes or CLI
ok 3 - rejects existing unsafe containers before network changes or CLI
  ---
  duration_ms: 1.8027
  type: 'test'
  ...
# Subtest: rejects unsafe existing network before CLI
ok 4 - rejects unsafe existing network before CLI
  ---
  duration_ms: 1.3787
  type: 'test'
  ...
# Subtest: stops only new containers when post-start bindings are unsafe
ok 5 - stops only new containers when post-start bindings are unsafe
  ---
  duration_ms: 2.2849
  type: 'test'
  ...
# Subtest: checks partial CLI failure and stops newly exposed containers
ok 6 - checks partial CLI failure and stops newly exposed containers
  ---
  duration_ms: 1.2498
  type: 'test'
  ...
# Subtest: starts safely with local context and loopback bindings
ok 7 - starts safely with local context and loopback bindings
  ---
  duration_ms: 1.705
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
# duration_ms 106.5554
~~~

### npm.cmd run build

Exit code: 0.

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
✓ built in 1.09s
~~~

### npm.cmd run test:db -- --cleanup

Exit code: 0.

~~~text
> aqua-prema-crm@0.0.0 test:db
> node scripts/test-database.mjs --cleanup

ap_crm_s02_1796055154842_5b69eb2c_a migrations and seed passed; tests 164
ap_crm_s02_1796055154842_5b69eb2c_b migrations and seed passed; tests 164
~~~

### Применение локальной миграции и HTTP execution

После успешной проверки изолированных БД новая миграция применена к локальной CRM через Get-Content ...00300_telegram_workflows.sql | docker exec -i supabase_db_ap-crm psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres; exit 0. Затем npx --offline --cache .npm-cache --yes supabase@3.4.0 migration repair --status applied 20261130000300; exit 0. Это только регистрация уже применённой схемы. Журнал содержит 20261130000100, 20261130000200, 20261130000300. Повтор migration up exit 0, pending migrations нет. CLI 3.4.0 выбирает local по умолчанию; флаг --local у migration up отсутствует, инструкция исправлена по фактическому --help.

Запуск: npx --offline --cache .npm-cache --yes supabase@3.4.0 functions serve --env-file .browser-preview/sprint04/.env.local --network-id ap-crm-local. Глобальный --no-verify-jwt не применялся. Только синтетический bot token, webhook secret и integration_key. Gateway telegram-webhook проверен без JWT с правильным secret header и с неверным secret.

Настоящий send-message проверен с ADMIN/MANAGER JWT и заранее зарезервированными ID, поэтому внешнего вызова нет. Полная reserve→TelegramAdapter→finish цепочка проверена in-process HTTP-handler с реальным PostgreSQL и mock fetch. Это явное ограничение сетевого теста, не утверждение об отправке настоящим ботом.

Операторский скрипт: node --check scripts/telegram-webhook.mjs exit 0; status/configure/disable против Telegram NOT RUN. Внешние API не вызывались.

### Воспроизводимость и cleanup

- ap_crm_s02_1796055154842_5b69eb2c_a: 164 assertions, schema SHA-256 81aba9864e3e1460b5f936a67420d44167bf68ac931115d01a011c2c18400af0
- ap_crm_s02_1796055154842_5b69eb2c_b: 164 assertions, schema SHA-256 81aba9864e3e1460b5f936a67420d44167bf68ac931115d01a011c2c18400af0

~~~json
{
  "runId": "1796055154842_5b69eb2c",
  "cleanup": true,
  "databases": [
    {
      "database": "ap_crm_s02_1796055154842_5b69eb2c_a",
      "oid": "79317",
      "status": "removed"
    },
    {
      "database": "ap_crm_s02_1796055154842_5b69eb2c_b",
      "oid": "83400",
      "status": "removed"
    }
  ]
}
~~~

После integration counts: customers=4, customer_channels=4, conversations=4, messages=12, leads=5, profiles=2, webhook_events=0, auth_users=2. Все свои фикстуры удалены; проверки удаления обязательны. Параллельные записи/запросы завершаются через allSettled до cleanup. Старые тестовые БД и volumes не удалялись.

После проверок functions serve остановлен через Ctrl+C; npm run infra:stop exit 0 с сохранением данных. Mermaid Context/Container/Component/Deployment/ERD/stateDiagram и ссылки проверяются перед упаковкой. git diff --exit-code по frontend, двум принятым миграциям, project-context и lockfile exit 0. git diff --check exit 0.

В ходе разработки исправлены: TS6 inference потребовал явные Response/string annotations в integration suite; pgTAP под anon/authenticated потребовал временный grant usage on extensions в транзакции теста. Многопроцессный Deno test в песочнице первоначально завершился Windows named-pipe panic; разрешённый запуск вне песочницы прошёл. Версия Deno не менялась.

## 7. Security Review

JWT не отключён у staff endpoints. getUser и profiles используются вместо metadata/body ролей. RPC доступны только service_role; pgTAP проверяет реальные anon/authenticated permissions и запрещённый execute. Серверный client не передаётся браузеру. Secret header проверяется до parsing, JSON ограничен потоковым чтением, лишние поля send-message отвергаются. Неизвестные исключения дают безопасный INTERNAL.

Логи содержат только requestId/code/status. TelegramAdapter не пробрасывает raw fetch errors (URL содержит bot token), API description не копируется в ответы. Секреты и raw payload не записываются. SHA-256 fingerprint не считается анонимизацией. Публичные порты Docker проверены: только 127.0.0.1:54321–54324; Edge Runtime не имеет публикации. Туннель отсутствует.

P1, устранено до упаковки: первый security scan обнаружил в .env.example непустое значение формата Telegram-токена. Оно сохранено в отдельном локальном .env.telegram.recovered-*.local (игнорируется .gitignore), исходная строка шаблона очищена. Значение не выводилось в отчёты или tool output, не использовалось для Bot API и не коммитилось. Локальный файл исключён из ZIP. Повторный scan должен подтвердить отсутствие совпадений перед упаковкой.

При подготовке архива сканируются текущие tracked/untracked исходники на распространённые ключи, JWT, private keys и присваивания секретов. .env.example остаётся безопасным шаблоном. Синтетический env тестирования игнорируется и не входит в ZIP. Сканирование не гарантирует выявление всех неизвестных форматов секретов.

## 8. Git Status

В начале HEAD=origin/main=16a6daf, main, рабочее дерево чистое. Ни add/commit/push, ни новые ветки в Sprint 04 не выполнялись. Ниже финальный снимок до упаковки (отчёт также untracked).

### git status --short

Exit code: 0.

~~~text
M .env.example
 M README.md
 M docs/architecture/c3-backend.md
 M docs/architecture/c4.md
 M docs/architecture/erd.md
 M docs/development/backend.md
 M docs/development/database.md
 M scripts/backend.mjs
 M supabase/config.jsonc
 M supabase/functions/deno.json
?? docs/adr/008-telegram-integration.md
?? docs/development/telegram.md
?? docs/reviews/sprint-04-review.md
?? scripts/audit-telegram-secrets.mjs
?? scripts/telegram-webhook.mjs
?? supabase/functions/_shared/adapters/messaging-http.ts
?? supabase/functions/_shared/application/messaging.ts
?? supabase/functions/_shared/infrastructure/messaging-runtime.ts
?? supabase/functions/_shared/infrastructure/supabase-messaging.ts
?? supabase/functions/_shared/infrastructure/telegram-adapter.ts
?? supabase/functions/send-message/
?? supabase/functions/telegram-webhook/
?? supabase/functions/tests/messaging-unit.test.ts
?? supabase/functions/tests/telegram-fixture-safety.ts
?? supabase/functions/tests/telegram-integration.test.ts
?? supabase/migrations/20261130000300_telegram_workflows.sql
?? supabase/tests/003_telegram_workflows.test.sql
~~~

### git branch --show-current

Exit code: 0.

~~~text
main
~~~

### git remote -v

Exit code: 0.

~~~text
origin	git@github.com:premakanda/ap-crm.git (fetch)
origin	git@github.com:premakanda/ap-crm.git (push)
~~~

### git diff --stat

Exit code: 0.

~~~text
.env.example                    |  1 +
 README.md                       |  4 +++-
 docs/architecture/c3-backend.md | 20 +++++++++++++++++++-
 docs/architecture/c4.md         | 14 +++++++-------
 docs/architecture/erd.md        |  3 ++-
 docs/development/backend.md     |  2 +-
 docs/development/database.md    |  6 +++++-
 scripts/backend.mjs             | 32 ++++++++++++++++++++++++++++++++
 supabase/config.jsonc           | 10 ++++++++++
 supabase/functions/deno.json    | 10 +++++-----
 10 files changed, 85 insertions(+), 17 deletions(-)
~~~

### git diff --cached --stat

Exit code: 0.

~~~text
(пустой вывод)
~~~

### git ls-files

Exit code: 0.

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
docs/adr/007-backend-architecture.md
docs/architecture/c3-backend.md
docs/architecture/c4.md
docs/architecture/deployment-local.md
docs/architecture/erd.md
docs/development/backend.md
docs/development/database.md
docs/development/local-infrastructure.md
docs/project-context.md
docs/requirements.md
docs/reviews/sprint-00-review.md
docs/reviews/sprint-01-review.md
docs/reviews/sprint-02-review.md
docs/reviews/sprint-03-review.md
docs/roadmap.md
package-lock.json
package.json
scripts/backend.mjs
scripts/infra.mjs
scripts/infra.test.mjs
scripts/test-database.mjs
supabase/.gitignore
supabase/config.jsonc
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
supabase/migrations/20261130000100_crm_schema.sql
supabase/migrations/20261130000200_conversation_closed_at.sql
supabase/seed.sql
supabase/tests/001_crm.test.sql
supabase/tests/002_conversation_closed_at.test.sql
~~~

### git ls-files --others --exclude-standard

Exit code: 0.

~~~text
docs/adr/008-telegram-integration.md
docs/development/telegram.md
docs/reviews/sprint-04-review.md
scripts/audit-telegram-secrets.mjs
scripts/telegram-webhook.mjs
supabase/functions/_shared/adapters/messaging-http.ts
supabase/functions/_shared/application/messaging.ts
supabase/functions/_shared/infrastructure/messaging-runtime.ts
supabase/functions/_shared/infrastructure/supabase-messaging.ts
supabase/functions/_shared/infrastructure/telegram-adapter.ts
supabase/functions/send-message/index.ts
supabase/functions/telegram-webhook/index.ts
supabase/functions/tests/messaging-unit.test.ts
supabase/functions/tests/telegram-fixture-safety.ts
supabase/functions/tests/telegram-integration.test.ts
supabase/migrations/20261130000300_telegram_workflows.sql
supabase/tests/003_telegram_workflows.test.sql
~~~

## 9. Known Issues and Limits

- P3 — транзитивный SDK выводит punycode deprecation warning; проверки проходят. Автоматического обновления нет.
- Ограничение протокола — PENDING не доказывает недоставку. Нет exactly-once, фонового resend и UI reconciliation. Это явное решение ADR-008 для исключения слепых повторов.
- NOT RUN — реальный @aquaprema_bot, webhook через согласованный HTTPS route, реальная доставка ответа и вызовы операторского скрипта. Требуют отдельного задания; Supabase нельзя публиковать целиком.
- Операционная граница — закрытый диалог не принимает новую ручную отправку, media/группы/редактирования не обрабатываются. Неподдерживаемые события не создают webhook_events.
- При сбое БД cleanup может быть физически невозможен; тест не скрывает ошибки удаления и предпринимает остальные шаги.
- Платформенный JWT 401 может иметь формат gateway до входа в безопасный JSON-handler.

Открытых P0/P1 после исправления найденного токена в шаблоне не осталось по выполненному Self Review. Независимый ревьюер должен проверить принятые ограничения PENDING и сетевую границу.

## 10. Recommendations

Перед реальным ботом отдельно согласовать webhook-only HTTPS forwarder/tunnel, проверить запрет всех остальных маршрутов и выполнить один synthetic end-to-end обмен. Сначала проверить getMe для aquaprema_bot, не менять очередь pending updates без решения владельца. Перед будущим production спроектировать reconciliation, наблюдаемость и операционные действия при неопределённой доставке. Sprint 05 не начинать до отдельного задания.

## 11. Final Assessment and Review Package

Предварительно готово к независимому техническому и архитектурному ревью Sprint 04. Приёмка владельцем ещё не заявляется. docs/project-context.md не актуализирован до приёмки.

ZIP: C:/JS_2025/ap-crm/aquaprema-crm-sprint-04-review.zip. Включены все актуальные исходники, untracked-файлы, SQL, тесты, документация, конфигурации, оба lockfile и этот отчёт. Исключены .git, node_modules, .tools, .deno-cache, сборки, кеши, .browser-preview, дампы, backups, секретные env и все ZIP. После создания проверяются полный список, распаковка каждого файла, побайтовое соответствие исходнику и шаблоны секретов; размер и фактический результат проверки сообщаются в итоговом ответе.

## 12. Independent Review Fixes — IR-401 / IR-402

| Замечание | Статус | Изменения и проверка |
| --- | --- | --- |
| IR-401 | PASS (аудит выполнен) | scripts/audit-telegram-secrets.mjs проверяет рабочие файлы, все стадии индекса и все доступные локальные blob/commit/tag Git objects, включая недостижимые объекты. Выводит только расположение/число совпадений. Публикуемые файлы, индекс и Git objects: 0 находок. Игнорируемый recovered env: 1 находка, файл не раскрывается и не входит в ZIP. gitignore checks 8/8 PASS. История и индекс не изменялись |
| IR-402 | PASS | scripts/backend.mjs разрешает только фиксированный synthetic-sprint04 и синтетические secret/token, проверяет фактическую Config.Env локального Edge Runtime в памяти. Иные TEST overrides отклоняются до тестов; у дочернего процесса удалены наследованные TELEGRAM_* значения. tests/telegram-fixture-safety.ts проверяет пустую namespace и свободные UUID, получает уникальный lease, повторяет preflight, регистрирует собственные ID и удаляет точные PK. telegram-integration.test.ts проверяет отказ второму запуску с сохранением существующей фикстуры; messaging-unit.test.ts проверяет запрещённые конфигурации |

Изменённые файлы fixes: scripts/backend.mjs, новый scripts/audit-telegram-secrets.mjs, новый supabase/functions/tests/telegram-fixture-safety.ts, tests/telegram-integration.test.ts, tests/messaging-unit.test.ts, docs/development/telegram.md и этот отчёт. .gitignore проверен, действующие правила корректны и не требуют изменения. Production use cases, SQL-миграции, frontend и project-context.md в fixes не менялись.

### IR-401 — фактический read-only аудит

Команда: node scripts/audit-telegram-secrets.mjs. Exit code 0. Ни Git diff с содержимым токена, ни совпавшие строки не выводились. Аудит охватывает только доступное локальное хранилище объектов, не сторонние клоны/незагруженную удалённую историю. ZIP отдельно проверяется перед передачей.

~~~json
{
  "commands": [
    "git ls-files --stage -z",
    "git cat-file blob <index-oid>",
    "git cat-file --batch-all-objects --batch-check",
    "git cat-file --batch",
    "git check-ignore --quiet --no-index -- <path>"
  ],
  "coverage": {
    "workingTreeFiles": 1172,
    "indexEntries": 63,
    "localGitObjects": 144
  },
  "exclusions": [
    ".git",
    "node_modules",
    ".deno-cache",
    ".npm-cache",
    ".tools",
    "dist",
    "build",
    "coverage",
    "ZIP and binary assets; review ZIP checked separately"
  ],
  "findings": {
    "publishableWorkingTree": [],
    "ignoredWorkingTree": [
      {
        "file": ".env.telegram.recovered-b4ece566-09b7-4695-aa0e-ae0c5dcec78e.local",
        "matches": 1
      }
    ],
    "index": [],
    "gitObjects": []
  },
  "ignoreChecks": [
    {
      "file": ".env",
      "expectedIgnored": true,
      "ignored": true,
      "pass": true
    },
    {
      "file": ".env.telegram.local",
      "expectedIgnored": true,
      "ignored": true,
      "pass": true
    },
    {
      "file": ".env.telegram.real.local",
      "expectedIgnored": true,
      "ignored": true,
      "pass": true
    },
    {
      "file": "apps/web/.env.local",
      "expectedIgnored": true,
      "ignored": true,
      "pass": true
    },
    {
      "file": "supabase/functions/.env.local",
      "expectedIgnored": true,
      "ignored": true,
      "pass": true
    },
    {
      "file": "aquaprema-crm-sprint-04-review.zip",
      "expectedIgnored": true,
      "ignored": true,
      "pass": true
    },
    {
      "file": ".env.example",
      "expectedIgnored": false,
      "ignored": false,
      "pass": true
    },
    {
      "file": "supabase/migrations/20261130000300_telegram_workflows.sql",
      "expectedIgnored": false,
      "ignored": false,
      "pass": true
    }
  ]
}
~~~

Подтверждения перевыпуска токена владельцем нет: статус NOT RUN / OWNER ACTION. Игнорируемое хранение не является доказательством отзыва. Это остаётся обязательным условием перед Sprint 04.1. Реальный Telegram не вызывался, запросы getMe/setWebhook не выполнялись.

### IR-402 — безопасный отказ и ownership

Произвольные integration key/secret проверены отрицательными запусками. Exit 1 здесь ожидается и означает PASS: тестовые сценарии не стартовали, записи в БД не выполнялись.

~~~json
[
  {
    "test": "arbitrary integration key rejected before tests",
    "command": "node scripts/backend.mjs test:integration (invalid TEST override)",
    "exitCode": 1,
    "expectedExitCode": 1,
    "result": "PASS"
  },
  {
    "test": "arbitrary webhook secret rejected before tests",
    "command": "node scripts/backend.mjs test:integration (invalid TEST override)",
    "exitCode": 1,
    "expectedExitCode": 1,
    "result": "PASS"
  }
]
~~~

Фиксированная синтетическая namespace должна быть пустой: customer_channels/conversations/webhook_events проверяются до lease и после его получения. Второй процесс не может получить тот же unique lease. При preflight conflict cleanup не усыновляет и не удаляет чужие записи. Очистка собственного lease разрешена только по его точному UUID. Старые остатки сами не удаляются.

До создания проверяются UUID customer/profile/Auth-user/reply. Подтверждённые Auth/profile IDs регистрируются сразу после успешной вставки. Для атомарно созданных inbound записей exact IDs восстанавливаются только в принадлежащей тесту, предварительно пустой namespace, по плановым chat/event IDs и графу собственных клиентов/диалогов. Сообщения ограничены входящими external IDs 1/2 и заранее выделенными UUID исходящих. Удаление производится только по записанным PK, без DELETE всей namespace или всех сообщений диалога. Неожиданные связи сохраняются: FK RESTRICT отклонит удаление родителя. Ошибки удаления проверяются, остальные cleanup steps продолжаются.

В реальном PostgreSQL второй SyntheticTelegramFixtures был вызван при существующих канале/диалоге первого запуска. acquire был отклонён, его cleanup не удалил чужие записи; исходный channel ID сохранился. Основной сценарий после проверки продолжился и завершился успешно.

Полный повтор восьми команд: все exit 0. Unit 16/16, integration 4/4, frontend smoke 1/1, infra 7/7; pgTAP 164/164 на каждой из двух новых БД, обе удалены только текущим --cleanup. После integration снова customers=4, channels=4, conversations=4, messages=12, leads=5, profiles=2, webhook_events=0, auth_users=2. Команды и выводы финального прогона приведены в разделе 6.

Исправления подготовлены к повторному независимому ревью. Commit/push и переписывание истории не выполнялись. Sprint 04.1 не начат. Локальные функции и инфраструктура остановлены с сохранением данных. Review ZIP пересоздаётся с текущими fixes и этим отчётом; локальные env и любые предыдущие ZIP исключены.
