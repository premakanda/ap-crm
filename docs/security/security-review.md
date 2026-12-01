# Security Review

## Дополнение Sprint 11 — 01.12.2026

IR-1101 исправлен: рабочая global квота больше не списывается внешним HTTP wrapper до авторизации. Staff JWT/профиль/роль и webhook secret проверяются до счётчиков; callback afterAuthentication расположен после проверки секрета и до чтения JSON. Лимиты/RPC и fail-closed сохранены. Новый выборочный прогон: 4/4 изменённых/регрессионных security-теста и typecheck затронутых entrypoints прошли. Неавторизованные 132 staff и 245 webhook запросов не вызвали списания; последующие корректные запросы разрешены. Базовые результаты ниже исторические, полный повтор не выполнялся.

Подготовлены и локально проверены изменения, закрывающие прикладную часть отложенных вопросов Sprint 06:

| Вопрос | Текущее состояние |
| --- | --- |
| Production CORS | PASS новых unit-сценариев: точный HTTPS allowlist из server env; неизвестный Origin не вызывает handler, wildcard/HTTP/path/localhost в production отвергаются при старте |
| CSP/headers | PASS точечных конфигурационных проверок и production build: точные HTTPS/WSS назначения в CSP meta, без unsafe-inline/eval; framing/nosniff/referrer/permissions/HSTS headers подготовлены в vercel.json. Проверка на публичном хосте NOT RUN |
| Общая квота Edge | PASS новых unit и локальной integration: PostgreSQL UPSERT, несколько workers используют один счётчик, 8 конкурентных вызовов при лимите 3 дают 3 разрешения/5 отказов. Проверены rollover, invalid args и запрет RPC/таблицы anon/authenticated. HTTP 429/Retry-After и fail-closed 503 проверены точечно |
| Логи | PASS нового unit: allowlist requestId/code/status отбрасывает extra fields и не отражает исключения. Все пять composition roots используют безопасный logger/guard |
| Локальный smoke | PASS: вход синтетического сотрудника → profiles/роль → синтетический диалог → ai-assistant HTTP 200; без JWT — 401. Локальная БД не сбрасывалась |

Production **не опубликован**. Платформенные Auth/gateway logs, фактический retention/redaction, реальные gateway CORS/HTTP headers и ingress/DoS limits остаются внешними launch gates: в репозитории их нельзя считать проверенными на ещё не выбранном облачном проекте. Ограничение fixed window допускает граничный burst и не защищает сеть от DDoS. AI_PROVIDER по умолчанию mock, external режим запрещён до отдельного адаптера/согласования/проверки обезличивания. Backup/restore процедура описана, практическое восстановление в production NOT RUN.

Команды, первоначальные ошибки тестовой подготовки и результаты — [Self Review Sprint 11](../reviews/sprint-11-review.md); выпуск и операционные действия — [Deployment Guide](../development/deployment.md). Новые зависимости, реальные данные/AI, Telegram/ngrok и deployment не использовались. Исторические результаты ниже не выдаются за текущий прогон.

## Исторический отчёт Sprint 06

Дата: 01.12.2026. Scope: локальная CRM, main `3037914e36d59150805b03c71397e3424fcc629d`. Sprint 05 — APPROVED владельцем. Перед работой `git fetch origin main` подтвердил 0/0 расхождений, дерево было чистым. Sprint 06 ожидает независимой приёмки.

**Итог:** в проверенном локальном scope новых P0/P1 не обнаружено; исходники приложения, SQL и зависимости не изменены. Это выборочный аудит, не заключение о готовности к production.

## Проверенные границы

| Область | Результат и основание |
| --- | --- |
| Auth/JWT/RBAC | PASS: getUser проверяет user JWT, роль читается из profiles по проверенному ID. Staff endpoints имеют verify_jwt=true. Реальный локальный endpoint test: ADMIN/MANAGER разрешены, без JWT/с неверным JWT — 401, без профиля — 403; роль в metadata/body не даёт полномочий. |
| RLS / повышение роли | PASS: 37 выбранных существующих pgTAP assertions под настоящими ролями authenticated/anon. MANAGER не повышает роль и не создаёт ADMIN, даже после временного UPDATE grant; row_security=off не обходит RLS. Без профиля нет бизнес-данных; anon не читает и не пишет. Изменения тестовой транзакции откатились. |
| Прямые записи / RPC | PASS по коду и выбранным RLS-тестам: browser write grants отсутствуют на 7 таблицах; нет разрешающих write policies. Webhook events и Telegram RPC не доступны browser. RPC — security invoker с пустым search_path, execute только service_role; current_staff_role — ограниченный definer с auth.uid(). |
| Валидация | PASS: whitelist полей, UUID, строгие типы/enum, даты и переходы. Потоковые лимиты JSON: create-lead 16 KiB, send-message 32 KiB, change-lead-status 8 KiB, webhook 64 KiB. Тесты проверяют отказ до Use Case. SQL использует параметры SDK/RPC и CHECK/UNIQUE, внешние строки не подставляются в SQL. |
| CORS | PASS для HTTP adapter: только localhost/127.0.0.1 на 5173/4173, неизвестный Origin отклоняется до сценария. Без Origin по-прежнему требуется JWT. OPTIONS не вызывает Use Case. PARTIAL для внешнего размещения: локальный Kong меняет response ACAO на `*`; CORS не заменяет авторизацию. |
| XSS | PASS статического просмотра: тексты сообщений/клиентов/заявок выводятся React как текст; нет dangerouslySetInnerHTML, innerHTML, eval или исполнения Markdown/HTML. Hash IDs ограничены; нет пользовательских URL в href. Browser exploit/CSP-тесты NOT RUN. |
| Секреты | Текущие исходники и ZIP проверены на Telegram-токены, JWT, private/cloud/VCS keys и подозрительные присваивания. Локальные env исключены, .env.example безопасен. Server key отсутствует во frontend; local URL/key guard сохранён. История Git заново не сканировалась: прежняя ротация токена подтверждена в Sprint 04.1, чистота всей истории здесь не заявляется. |
| Ошибки и логи | PASS прикладного кода: только requestId/code/status, внутренние SDK/transport ошибки не отражаются; Telegram URL с токеном не логируется. Тесты проверяют отсутствие внутренних деталей и customer ID в логах. PARTIAL платформенных логов — см. риски. |
| Telegram webhook | PASS: JWT отключён только у webhook; секрет проверяется до JSON через SHA-256 digest comparison, ошибки не раскрывают значение. Только private text, проверенные safe integer IDs, максимум 4096 символов текста. Ограничения метода/type/body и игнорирование неподдерживаемых событий покрыты существующим mock-тестом. Атомарность/дедупликация RPC неизменны, использован результат Sprint 04/05. |

## Фактически выполнено в Sprint 06

Все команды ниже завершились **exit 0**, кроме указанной первоначальной ошибки запуска. Новые тесты не создавались.

1. Из `supabase/functions`, с DENO_DIR на локальный кеш:

   ```sh
   ../../.tools/deno/deno.exe test --filter '/HTTP authentication|HTTP priority|webhook authenticates|send-message authenticates|Browser CORS|Change lead adapter/' tests/unit.test.ts tests/messaging-unit.test.ts tests/browser-unit.test.ts
   ```

   **6 passed, 12 filtered out.** Без net/env permissions. Первый запуск из корня не смог разрешить Backend SDK 2.49.8 относительно frontend node_modules; тесты тогда не выполнялись. Повтор из правильного Deno workspace прошёл, зависимости не устанавливались.

2. Существующий `tests/endpoint.test.ts`: **1 passed**. Запущен Deno `test --allow-env --allow-net=127.0.0.1:54321 tests/endpoint.test.ts` из Backend workspace. Локальные URL/ANON/SERVICE_ROLE получены CLI status только в память и переданы как TEST_* env. Сеть ограничена loopback, Telegram env удалены из дочернего процесса. Синтетические ADMIN/MANAGER/NONE и клиент создаются существующим тестом; независимые cleanup steps проверяют ошибки удаления. Проверены реальные create-lead/change-lead-status, 401/403, metadata/body spoofing, 400/409 и успешные команды. Telegram endpoint с настоящим ботом не вызывался.

3. Из `supabase/tests/001_crm.test.sql` выбран блок MANAGER → unprofiled → write grants → anon: **37/37 assertions** на существующей локальной БД в BEGIN/ROLLBACK. Добавлены только setup pgTAP/search_path и SET LOCAL ROLE; исходные проверки не переписаны. Исключён один не относящийся к безопасности exact seed count customers=4, поскольку локальная БД содержит согласованный live test customer. Проверки schema/seed/моделирования/миграций и service_role positive writes не повторялись. Тестовый UPDATE grant откатился вместе с транзакцией; SQL-файлы не менялись.

4. Read-only Docker metadata: CRM-порты только 127.0.0.1:54321–54324, Edge Runtime без публикации; Auth signup/anonymous отключены в config. Прочитаны только несекретные GOTRUE_RATE_LIMIT_* значения и безопасные метрики последних 10 минут логов: Auth — 18 email occurrences, все `.invalid`; Kong/Runtime — 0 email. JWT и Telegram token patterns — 0 во всех трёх выборках. Сырые логи, email и credentials не выводились. Это ограниченное окно, не аудит всей истории логов.

Вспомогательные запускатели/метрики находились в игнорируемой .browser-preview/sprint06; production-код и новые test cases не добавлялись.

## Rate limiting и остаточные риски

- **P2 — отсутствие отдельной квоты Edge/webhook.** Auth имеет собственные ограничения: в локальном контейнере, например, TOKEN_REFRESH=150 и VERIFY=30; EMAIL_SENT=360000 — настройка локального тестового окружения, не production policy. Наличие env не считается проверкой реального 429. Auth limits не ограничивают прикладные Edge commands. Механизмы описаны в [Supabase Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits).
- В текущем scope сервисы доступны только через loopback, signup выключен, внешний webhook/туннель не запускались. Поэтому отсутствие отдельного limiter не классифицировано как P0/P1 и код не добавлялся. До внешнего доступа нужны согласованные квоты на входящий webhook (глобально/подключение/отправитель) и staff commands (user ID), bounded burst/concurrency, ответ 429 с понятным retry policy и наблюдение за злоупотреблением. Дедупликация защищает от повторной записи, но не от вычислительной нагрузки и спама с новыми update IDs. InMemory limiter одной Edge worker не гарантирует общую квоту; вариант со счётчиком и общим хранилищем показан в [документации Supabase](https://supabase.com/docs/guides/functions/examples/rate-limiting). Новые сервисы и зависимости сейчас не подключались.
- **P2 — платформенные логи.** Прикладные handlers минимальны, но Auth audit пишет email, а gateway access logs могут включать путь/query с идентификаторами. В проверенном окне email только синтетические; отсутствие реальных данных во всех прошлых/будущих логах не гарантируется. До реальных клиентов определить redaction, доступ, retention и log exports; payload logging оставить отключённым. Настройки контейнеров в этом спринте не менялись.
- **P2 — защита браузерной сессии.** SDK хранит токены в localStorage; отдельного CSP в Vite dev нет. React escaping снижает текущую XSS-поверхность, но не защищает от исполнения вредоносного same-origin кода. Production CSP/headers и зависимости — отдельная проверка до публикации. Простой локальный тестовый ADMIN/его пароль не переносить в production; значения исключены из пакета.
- **P3 — границы JWT/ролей.** Полномочия хранятся в БД и проверяются на запросе, но отдельный тест отзыва уже выданного access JWT по logout не выполнялся; logout не объявляется мгновенной серверной ревокацией всех JWT. Browser race/cleanup regressions IR-501–IR-503 приняты в Sprint 05 и здесь не перезапускались.

## Пропущено и изменения

**NOT RUN:** полный npm run check, npm ci, build, полный pgTAP/test:db, все Backend integration tests, browser E2E, нагрузочный/brute-force 429 тест, реальный бот/ngrok, полный аудит Git history и зависимостей. Причина — выборочный scope владельца, отсутствие изменений соответствующих компонентов и запрет лишних прогонов. Прежние 167 SQL assertions на двух БД, проверки Realtime/rollback/идемпотентности, UI/Auth races и npm audit из Sprint 05 — только исторические свидетельства, не текущие результаты.

Изменены только docs/project-context.md (приёмка Sprint 05, фактическая реализация и точка продолжения), этот документ и [Self Review Sprint 06](../reviews/sprint-06-review.md). P0/P1 code fixes не потребовались. Main сохранён, commit/push не выполнялись. ZIP включает все актуальные исходники, исключает секреты/зависимости/кеши/дампы/архивы и проверяется на состав, распаковку и побайтовое соответствие. Sprint 07 не начат.
