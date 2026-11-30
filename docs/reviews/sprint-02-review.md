# Sprint 02 — Database & Data Modeling Self Review после исправлений

## 1. Executive Summary

Дата 2026-11-30, Africa/Cairo. Репозиторий ap-crm, ветка main. Базовый Sprint 01 зафиксирован коммитом 6c2a9aa. Sprint 02 реализован в рабочем дереве, commit/push не выполнялись.

По IR-201 добавлена новая аддитивная миграция conversations.closed_at и 12 pgTAP-проверок. По IR-202 добавлен явный --cleanup для удаления только БД текущего процесса, default ничего не удаляет. По IR-203 project-context сохранён без изменения до окончательной приёмки.

Итоговые прогоны дали 129 проверок pgTAP на каждой из четырёх новых изолированных БД и 129 на основной локальной CRM-БД. Default-запуск сохранил свою пару, --cleanup удалил свою пару. Имена и OID исходных 12 тестовых БД сохранены. Check, build и синтаксическая проверка runner завершились exit 0.

Статус — исправления подготовлены к независимой приёмке. Сброс основной БД, удаление volumes, commit, push и переход к Sprint 03 не выполнялись.

## 2. Review Fixes and Requirements Checklist

| Замечание | Статус | Файлы и результат |
| --- | --- | --- |
| IR-201 | PASS | supabase/migrations/20261130000200_conversation_closed_at.sql, supabase/tests/002_conversation_closed_at.test.sql, ERD, ADR-006 и database guide. CLOSED требует closed_at, остальные статусы требуют NULL. Reopen требует очистки даты в том же UPDATE. Первая применённая миграция сохранена |
| IR-202 | PASS | scripts/test-database.mjs, README и database guide. --cleanup явный, имена генерируются с random suffix. Записываются точные name/OID созданных текущим процессом БД, перед DROP повторно сверяются с каталогом. Исходные имена исключены. Две ветви проверены на реальном PostgreSQL |
| IR-203 | PASS | docs/project-context.md не изменён, SHA-256 совпал. Приёмка спринта в нём не объявляется |

| Требование Sprint 02 | Статус | Подтверждение |
| --- | --- | --- |
| Семь таблиц, типы, PK/FK/CHECK/UNIQUE, индексы | PASS | Первая миграция и 117 базовых pgTAP assertions. UUID, timestamptz, numeric(12,2), интеграционные ключи и индексы |
| updated_at и безопасное удаление | PASS | Триггеры на всех 7 таблицах, сохранение created_at, FK RESTRICT. Тесты прошли |
| Уникальность интеграций и сообщений | PASS | Ключи channel/integration_key/external ID, partial UNIQUE сообщений. Повторы внутри области запрещены, между областями разрешены |
| Auth profiles и RLS | PASS | ADMIN/MANAGER чтение, профили по роли, webhook только доверенному серверу. Anonymous и пользователь Auth без профиля не имеют доступа |
| Запрет повышения роли и обхода RLS | PASS | SET LOCAL ROLE под реальными authenticated/anon/service_role, проверены current_user и отсутствие SUPERUSER/BYPASSRLS у браузерных ролей. Проверены direct writes, временный UPDATE grant, row_security=off и JWT metadata |
| Seed | PASS | 2 сотрудника, 4 клиента, 4 канала, 4 диалога, 12 сообщений, 5 заявок. Повтор seed проверен. Все seed-диалоги OPEN, поэтому seed не менялся для closed_at |
| ERD и ADR-006 | PASS | Модель дополнена closed_at и его инвариантом. Аддитивная стратегия документирована |
| Переходы Lead | PASS документации | Основной путь, отмены, возвраты и обязательные даты описаны. Реализация автомата остаётся Sprint 03 |
| Миграции и воспроизводимость | PASS | Обе миграции на новых БД из template0, seed дважды, schema hashes совпали в каждой паре |
| Self Review и ZIP | Подготовлены | Актуальный отчёт и полный исходный набор. Целостность архива проверяется после записи отчёта |

## 3. Architecture and Schema Review

Исходная миграция 20261130000100_crm_schema.sql не переписывалась. Новая миграция выполняется в транзакции, добавляет closed_at timestamptz и CHECK ((status = CLOSED) = (closed_at IS NOT NULL)). Статус сам по себе не меняется триггером.

Закрытие задаёт status=CLOSED и closed_at одновременно. Повторное открытие задаёт OPEN или WAITING_CUSTOMER и closed_at=NULL одним UPDATE. Попытки оставить старую дату или закрыть без даты отклоняются CHECK. Это инвариант строки, не новый автомат переходов.

Для старых CLOSED-записей отсутствует точное событие закрытия. Backfill берёт прежний updated_at как приближённую дату. Это допущение указано в миграции, ERD, ADR и developer guide. В основной синтетической базе все четыре диалога OPEN, поэтому backfill исторической CLOSED-строки на основной БД не требовался.

Сохраняются семь таблиц, приватный helper роли с пустым search_path, отсутствие browser write grants, RLS enabled/forced и RESTRICT по FK. Frontend, config.jsonc, lockfile и прежние ADR-001–ADR-005 не изменены.

## 4. Test Database Lifecycle and Security

До любого создания runner разбирает аргументы. Единственный разрешённый флаг --cleanup. Контекст Docker проверяется как локальный. Исходный набор имён БД фиксируется до создания. Идентификатор нового запуска содержит timestamp и случайный hex suffix.

После успешного CREATE DATABASE runner получает OID и записывает имя/OID в process-local Map. Default-ветвь помечает БД retained и не выполняет DROP. В finally при --cleanup удаление допускается только по элементам этой Map после сверки OID и проверки отсутствия имени в исходном наборе. Удаление по LIKE или префиксу не используется.

DROP DATABASE не использует FORCE. Чужие активные сессии не завершаются, volumes не удаляются. Если OID изменился, удаление отклоняется. При ошибке cleanup runner возвращает ошибку и сохраняет результат в database-lifecycle.json. При аварийном завершении процесса или сбое регистрации OID новая БД может остаться, но существующие БД не становятся кандидатами очистки.

Исходные 12 name/OID до проверки:

~~~text
17613|ap_crm_s02_1796035907170_a
18196|ap_crm_s02_1796035925084_a
18949|ap_crm_s02_1796035925084_b
19709|ap_crm_s02_1796036012114_a
21573|ap_crm_s02_1796036040905_a
23433|ap_crm_s02_1796036070522_a
25297|ap_crm_s02_1796036086677_a
27157|ap_crm_s02_1796036086677_b
29029|ap_crm_s02_1796036169820_a
30889|ap_crm_s02_1796036169820_b
34047|ap_crm_s02_1796036240744_a
35911|ap_crm_s02_1796036240744_b
~~~

Результат default-запуска:

~~~json
{
  "runId": "1796037035742_0cc74387",
  "cleanup": false,
  "databases": [
    {
      "database": "ap_crm_s02_1796037035742_0cc74387_a",
      "oid": "38883",
      "status": "retained"
    },
    {
      "database": "ap_crm_s02_1796037035742_0cc74387_b",
      "oid": "41849",
      "status": "retained"
    }
  ]
}
~~~

Результат явного --cleanup:

~~~json
{
  "runId": "1796037042398_af52fab0",
  "cleanup": true,
  "databases": [
    {
      "database": "ap_crm_s02_1796037042398_af52fab0_a",
      "oid": "44819",
      "status": "removed"
    },
    {
      "database": "ap_crm_s02_1796037042398_af52fab0_b",
      "oid": "47789",
      "status": "removed"
    }
  ]
}
~~~

После обоих запусков каталог содержал исходные 12 БД и 2 новые retained-БД. Все 12 исходных строк name/OID совпали. Оба имени cleanup-запуска отсутствуют после завершения. Никакие старые тестовые БД не удалены.

## 5. Technical Checks and Results

Все команды выполнены из C:/JS_2025/ap-crm. npm.cmd используется для совместимости с политикой PowerShell. Docker и дочерние процессы запускались с разрешением окружения. Raw start/status с credentials не сохранялись.

### Изолированные SQL-прогоны

~~~text
npm.cmd run test:db
Exit code 0
> aqua-prema-crm@0.0.0 test:db
> node scripts/test-database.mjs

ap_crm_s02_1796037035742_0cc74387_a migrations and seed passed; tests 129
ap_crm_s02_1796037035742_0cc74387_b migrations and seed passed; tests 129
~~~

~~~text
npm.cmd run test:db -- --cleanup
Exit code 0
> aqua-prema-crm@0.0.0 test:db
> node scripts/test-database.mjs --cleanup

ap_crm_s02_1796037042398_af52fab0_a migrations and seed passed; tests 129
ap_crm_s02_1796037042398_af52fab0_b migrations and seed passed; tests 129
~~~

Схемы внутри каждой пары совпали по SHA-256:

- Default ap_crm_s02_1796037035742_0cc74387_a — f645da3cb60fdb8a4798167e8fefe4e931a5e5ac65f732847eab5e4bc1a33aa2

- Default ap_crm_s02_1796037035742_0cc74387_b — f645da3cb60fdb8a4798167e8fefe4e931a5e5ac65f732847eab5e4bc1a33aa2

- Cleanup ap_crm_s02_1796037042398_af52fab0_a — f645da3cb60fdb8a4798167e8fefe4e931a5e5ac65f732847eab5e4bc1a33aa2

- Cleanup ap_crm_s02_1796037042398_af52fab0_b — f645da3cb60fdb8a4798167e8fefe4e931a5e5ac65f732847eab5e4bc1a33aa2

В каждой БД применены обе миграции с нуля, seed дважды. pgTAP-файл 001 дал 117 assertions, файл 002 дал 12. Все TAP plans проверены runner. Тесты выполняются в транзакциях с rollback.

### Миграция основной локальной БД

~~~text
npx.cmd --offline --cache .npm-cache --yes supabase@3.4.0 migration up --local
Exit code 0
npx.cmd : Warning: --local isn't needed (local is the default) and will be removed in v4
строка:2 знак:9
+ $output=npx.cmd --offline --cache .npm-cache --yes supabase@3.4.0 mig ...
+         ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
    + CategoryInfo          : NotSpecified: (Warning: --loca...e removed in v4:String) [], RemoteException
    + FullyQualifiedErrorId : NativeCommandError

Target: local stack (127.0.0.1:54322)
Applying migration 20261130000200_conversation_closed_at.sql...
{"applied":["C:\\JS_2025\\ap-crm\\supabase\\migrations\\20261130000200_conversation_closed_at.sql"],"message":"Migrations applied","target":{"kind":"local","host":"127.0.0.1","port":54322}}
~~~

Оба pgTAP-файла затем прошли на основной локальной БД. Exit psql 0, все 129 assertions ok. Fixtures, временные grants и изменения диалогов откатились.

~~~text
ok 1 - table customers
ok 2 - table customer_channels
ok 3 - table conversations
ok 4 - table messages
ok 5 - table leads
ok 6 - table profiles
ok 7 - table webhook_events
ok 8 - conversations RLS enabled and forced
ok 9 - customer_channels RLS enabled and forced
ok 10 - customers RLS enabled and forced
ok 11 - leads RLS enabled and forced
ok 12 - messages RLS enabled and forced
ok 13 - profiles RLS enabled and forced
ok 14 - webhook_events RLS enabled and forced
ok 15 - four synthetic customers
ok 16 - four conversations
ok 17 - twelve messages
ok 18 - five leads
ok 19 - two staff profiles
ok 20 - four channel identities
ok 21 - UUID identity
ok 22 - timestamptz
ok 23 - numeric cost
ok 24 - customers primary key
ok 25 - customer_channels primary key
ok 26 - conversations primary key
ok 27 - messages primary key
ok 28 - leads primary key
ok 29 - profiles primary key
ok 30 - webhook_events primary key
ok 31 - updated_at trigger on all seven tables
ok 32 - channel integration user uniqueness
ok 33 - same external user in another integration
ok 34 - conversation scope uniqueness
ok 35 - chat identity in another integration
ok 36 - Telegram chat ID required
ok 37 - external message unique per conversation
ok 38 - external message may repeat in another conversation
ok 39 - incoming Telegram ID required
ok 40 - outgoing delivery status required
ok 41 - message channel matches conversation
ok 42 - multiple pending messages with null external ID
ok 43 - server records webhook
ok 44 - webhook unique per integration
ok 45 - webhook identity across integrations
ok 46 - customer FK enforced
ok 47 - customer delete preserves history
ok 48 - conversation delete preserves messages
ok 49 - profile deletion preserves message authors
ok 50 - auth user delete blocked while profile exists
ok 51 - profile requires Auth user
ok 52 - negative prices rejected
ok 53 - assigned employee FK
ok 54 - NaN prices rejected
ok 55 - channel tokens canonical uppercase
ok 56 - scheduled requires date
ok 57 - completed requires date
ok 58 - priority checked
ok 59 - category checked
ok 60 - staff role checked
ok 61 - empty message rejected
ok 62 - required description

ok 63 - timestamps enforced on update
ok 64 - transaction rollback removes customer
ok 65 - transaction rollback removes dependent lead
10000000-0000-0000-0000-000000000001
ok 66 - ADMIN test uses real authenticated role
ok 67 - authenticated cannot bypass RLS
ok 68 - ADMIN reads all profiles
ok 69 - ADMIN reads customers
ok 70 - ADMIN reads messages
ok 71 - ADMIN reads leads
ok 72 - ADMIN browser cannot read webhook events
ok 73 - ADMIN browser cannot insert
ok 74 - ADMIN browser cannot delete
ok 75 - ADMIN browser cannot change roles
ok 76 - authenticated is not a service_role member
10000000-0000-0000-0000-000000000002
ok 77 - MANAGER reads own profile only
ok 78 - own profile is manager
ok 79 - MANAGER reads all customers
ok 80 - MANAGER reads channel identities
ok 81 - MANAGER reads conversations
ok 82 - MANAGER reads messages
ok 83 - MANAGER reads leads
ok 84 - MANAGER cannot promote self
ok 85 - cannot insert elevated profile
ok 86 - MANAGER cannot read webhooks
ok 87 - browser writes blocked
ok 88 - row_security off cannot bypass policies
{"app_metadata":{"role":"ADMIN"},"role":"authenticated","sub":"10000000-0000-0000-0000-000000000002"}
ok 89 - JWT role metadata cannot override database profile
10000000-0000-0000-0000-000000000099
ok 90 - unprofiled user reads no customers
ok 91 - unprofiled user reads no profiles
ok 92 - unprofiled user reads no conversations
ok 93 - unprofiled user reads no messages
ok 94 - unprofiled user reads no leads
ok 95 - unprofiled user reads no channel identities
ok 96 - unprofiled user cannot bootstrap ADMIN
ok 97 - customers has no browser write grants
ok 98 - customer_channels has no browser write grants
ok 99 - conversations has no browser write grants
ok 100 - messages has no browser write grants
ok 101 - leads has no browser write grants
ok 102 - profiles has no browser write grants
ok 103 - webhook_events has no browser write grants
10000000-0000-0000-0000-000000000002
ok 104 - RLS blocks promotion even with UPDATE grant
ok 105 - anonymous test uses actual anon role
ok 106 - anon cannot bypass RLS
ok 107 - anonymous denied customer_channels
ok 108 - anonymous denied conversations
ok 109 - anonymous denied messages
ok 110 - anonymous denied leads
ok 111 - anonymous read denied
ok 112 - anonymous profile read denied
ok 113 - anonymous webhook read denied
ok 114 - anonymous writes denied
ok 115 - server test uses actual service role
ok 116 - trusted server writes webhook
ok 117 - trusted server reads webhook
1..117

ok 1 - closed_at timestamptz
ok 2 - closed_at optional while open
ok 3 - CLOSED requires close date
ok 4 - OPEN rejects close date
ok 5 - closing assigns date atomically
ok 6 - closed date stored
ok 7 - reopen requires clearing date
ok 8 - reopen clears date in same statement
ok 9 - reopened date is null
ok 10 - waiting conversation rejects close date
ok 11 - close again
ok 12 - reopen to waiting clears date
1..12
~~~

### Обязательные проверки приложения

#### npm.cmd run check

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
   Start at  13:13:17
   Duration  2.85s (transform 214ms, setup 0ms, import 747ms, tests 208ms, environment 1.50s)


> aqua-prema-crm@0.0.0 test:infra
> node --test scripts/infra.test.mjs

TAP version 13
# Subtest: rejects remote Docker context before CLI and mutations
ok 1 - rejects remote Docker context before CLI and mutations
  ---
  duration_ms: 2.4722
  type: 'test'
  ...
# Subtest: rejects remote DOCKER_HOST override
ok 2 - rejects remote DOCKER_HOST override
  ---
  duration_ms: 1.0553
  type: 'test'
  ...
# Subtest: rejects existing unsafe containers before network changes or CLI
ok 3 - rejects existing unsafe containers before network changes or CLI
  ---
  duration_ms: 1.3124
  type: 'test'
  ...
# Subtest: rejects unsafe existing network before CLI
ok 4 - rejects unsafe existing network before CLI
  ---
  duration_ms: 1.0119
  type: 'test'
  ...
# Subtest: stops only new containers when post-start bindings are unsafe
ok 5 - stops only new containers when post-start bindings are unsafe
  ---
  duration_ms: 3.4539
  type: 'test'
  ...
# Subtest: checks partial CLI failure and stops newly exposed containers
ok 6 - checks partial CLI failure and stops newly exposed containers
  ---
  duration_ms: 1.2832
  type: 'test'
  ...
# Subtest: starts safely with local context and loopback bindings
ok 7 - starts safely with local context and loopback bindings
  ---
  duration_ms: 1.2063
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
# duration_ms 115.0938
~~~

#### npm.cmd run build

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
✓ built in 1.17s
~~~

#### node --check scripts/test-database.mjs

Exit code 0.

~~~text

~~~

Mermaid повторно разобрал C4 Context, Container, Deployment, ERD и stateDiagram-v2, exit 0. Прямой browser/login-прогон не повторялся, frontend не менялся. npm ci и audit в fixes не требовались и не повторялись, зависимости и lockfile сохранены.

## 6. Security Review

RLS проверяется под эффективными PostgreSQL-ролями authenticated, anon и service_role, административная session_user используется только для подготовки и переключения. Assertions подтверждают отсутствие SUPERUSER/BYPASSRLS у клиентских ролей. Это проверка авторизации PostgreSQL, а не HTTP/JWT-аутентификации.

Прямые записи, чтение webhook и повышение роли из browser context запрещены. Дополнительный временный grant UPDATE на profiles не позволяет повысить роль благодаря RLS. Fake JWT metadata не заменяет запись profiles.

Seed содержит synthetic данные и email .invalid без паролей. Секретные env-файлы, токены и реальные клиентские данные не добавлялись. При упаковке повторяются поиск шаблонов секретов и проверка исключений. Поиск не гарантирует обнаружение всех возможных форматов секретов.

## 7. Documentation and Preserved Files

Обновлены README, docs/development/database.md, docs/architecture/erd.md, ADR-006 и этот отчёт. Документация различает default retain и явный cleanup, описывает name/OID guard и closed_at при повторном открытии. Seed не менялся, поскольку его OPEN-диалоги совместимы с новым CHECK.

Контрольные хеши исходной миграции и project-context на входе fixes:

~~~json
[
  {
    "Path": "C:\\JS_2025\\ap-crm\\supabase\\migrations\\20261130000100_crm_schema.sql",
    "Hash": "F8841805C05A4FCF4BA51E55EABC248F59BCFE7941B794653F549B63027567D8"
  },
  {
    "Path": "C:\\JS_2025\\ap-crm\\docs\\project-context.md",
    "Hash": "B0689CB94F0DE99BCEB45C00E86B8FE3B4A4F47EF6AA50D703EA11907FBCCFDC"
  }
]
~~~

После применения изменений хеши повторно сверены и совпали. IR-203 соблюдён, project-context будет актуализирован после окончательной приёмки отдельным заданием.

## 8. Changed Files

- supabase/migrations/20261130000200_conversation_closed_at.sql — новая аддитивная миграция.
- supabase/tests/002_conversation_closed_at.test.sql — 12 проверок closed_at.
- scripts/test-database.mjs — --cleanup, process-owned name/OID и finally.
- docs/architecture/erd.md — closed_at и повторное открытие.
- docs/adr/006-data-model-identity-and-access.md — дополнение IR-201.
- docs/development/database.md — lifecycle и контракт даты.
- README.md — явная команда cleanup.
- docs/reviews/sprint-02-review.md — этот отчёт.

Предыдущие файлы реализации Sprint 02 остаются в рабочем дереве и включаются в ZIP. Первая миграция и project-context не изменены.

## 9. Git Status

Ветка main. Commit/push не выполнялись. Снимок сделан до последней записи отчёта.

### git status --short

Exit code 0.

~~~text
M README.md
 M docs/architecture/c4.md
 M docs/requirements.md
 M package.json
?? docs/adr/006-data-model-identity-and-access.md
?? docs/architecture/erd.md
?? docs/development/database.md
?? docs/reviews/sprint-02-review.md
?? scripts/test-database.mjs
?? supabase/migrations/
?? supabase/seed.sql
?? supabase/tests/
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
cmd.exe : warning: in the working copy of 'README.md', LF will be replaced by CRLF the next time Git touches it
строка:4 знак:10
+  $output=& cmd.exe /d /s /c $command 2>&1 | Out-String
+          ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
    + CategoryInfo          : NotSpecified: (warning: in the... Git touches it:String) [], RemoteException
    + FullyQualifiedErrorId : NativeCommandError

warning: in the working copy of 'docs/architecture/c4.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'docs/requirements.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'package.json', LF will be replaced by CRLF the next time Git touches it
 README.md               |  6 ++++++
 docs/architecture/c4.md |  4 ++--
 docs/requirements.md    | 13 ++++++++-----
 package.json            |  1 +
 4 files changed, 17 insertions(+), 7 deletions(-)
~~~

### git diff --cached --stat

Exit code 0.

~~~text
(пустой вывод)
~~~

### git ls-files --others --exclude-standard

Exit code 0.

~~~text
docs/adr/006-data-model-identity-and-access.md
docs/architecture/erd.md
docs/development/database.md
docs/reviews/sprint-02-review.md
scripts/test-database.mjs
supabase/migrations/20261130000100_crm_schema.sql
supabase/migrations/20261130000200_conversation_closed_at.sql
supabase/seed.sql
supabase/tests/001_crm.test.sql
supabase/tests/002_conversation_closed_at.test.sql
~~~

### git diff --check

Exit code 0.

~~~text
cmd.exe : warning: in the working copy of 'README.md', LF will be replaced by CRLF the next time Git touches it
строка:4 знак:10
+  $output=& cmd.exe /d /s /c $command 2>&1 | Out-String
+          ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
    + CategoryInfo          : NotSpecified: (warning: in the... Git touches it:String) [], RemoteException
    + FullyQualifiedErrorId : NativeCommandError

warning: in the working copy of 'docs/architecture/c4.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'docs/requirements.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'package.json', LF will be replaced by CRLF the next time Git touches it
~~~

## 10. Known Limitations

- Точное время закрытия исторических CLOSED-строк отсутствует, backfill использует прежний updated_at как приближение.
- Default test:db продолжает сохранять свою пару и занимать место. Удалить старые 12 БД этим флагом невозможно.
- Cleanup при аварийном завершении процесса или недоступном Engine не гарантируется, новые БД остаются для последующей проверки.
- Исполнение серверных сценариев, автомат переходов Lead, Auth UI и HTTP-login остаются вне Sprint 02.

IR-201–IR-203 по self review выполнены. P0/P1 в проверенном объёме не обнаружены. Окончательная приёмка остаётся независимому ревьюеру и владельцу.

## 11. Preliminary Verdict and Archive

Материалы подготовлены к повторной независимой приёмке Sprint 02. Спринт не объявляется принятым, Sprint 03 не начат.

Архив C:/JS_2025/ap-crm/aquaprema-crm-sprint-02-review.zip пересобирается с актуальным исходным деревом, включая обе миграции, оба pgTAP-файла, документацию, конфигурации, lockfile и этот отчёт. Исключаются .git, node_modules, сборки, кеши, дампы, backups, секретные env-файлы и все ZIP. При проверке каждая запись распаковывается в память и побайтово сравнивается с исходником.
Финальные проверки исходных name/OID подтвердили сохранность всех 12 старых БД, наличие default-пары и отсутствие cleanup-пары, всего осталось 14 тестовых БД. Журнал локальных миграций содержит 20261130000100 и 20261130000200. Финальная infra:stop завершилась exit code 0, контейнеры проекта остановлены, том PostgreSQL сохранён. Статический поиск секретов совпадений не дал, проверены 23 локальные ссылки.
