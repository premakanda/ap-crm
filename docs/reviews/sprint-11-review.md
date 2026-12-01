# Sprint 11 — Production & Deployment Minimal MVP: Self Review

01.12.2026. Готово к независимому ревью, приёмка ожидается. Sprint 10 APPROVED, main/origin main на f5e5d1f, исходное дерево чистое. Локальная проверка ссылок Git: divergence 0/0; fetch в этом спринте не выполнялся. Публикация, cloud resources, commit/push и Sprint 12 не выполнялись.

## Review Fix IR-1101 (P1)

Исправлено, ожидает независимой приёмки. Предыдущий wrapper списывал рабочую global квоту до проверки credentials, позволяя неавторизованным запросам исчерпать её. Теперь protectEndpoint только обрабатывает безопасные ответы/заголовки. Общие authenticatedQuotas вызываются staff composition после getUser, чтения profiles и проверки ADMIN/MANAGER; Telegram afterAuthentication hook — после digest-проверки секрета, до JSON. Sender квота остаётся после валидации события. Missing/invalid JWT, отсутствие профиля, запрещённая роль и missing/invalid secret не вызывают quota consume. SQL, настройки лимитов и миграции не менялись. При сбое guard действие не вызывается: 503, при исчерпании — 429, Retry-After=60.

Изменены для IR-1101: _shared/adapters/production-security.ts (общие post-auth квоты и wrapper без pre-auth check), _shared/infrastructure/security-runtime.ts (использует эти квоты), _shared/adapters/messaging-http.ts (post-secret hook), telegram-webhook/index.ts (подключение hook), tests/production-security.test.ts. Пути под supabase/functions. ADR-014, Deployment Guide, Security Review и подпись C3 актуализированы. Новых зависимостей/файлов/миграций нет; состояние БД не изменялось.

| Фактическая проверка IR-1101 | Exit code | Результат |
| --- | --- | --- |
| deno test --filter '/IR-1101\|shared quota hashes\|staff quota exceptions/' tests/production-security.test.ts | 0 | 4 passed, 2 filtered out: два затронутых прежних сценария этого security-файла и две новые регрессии |
| deno check ai-assistant/index.ts create-lead/index.ts change-lead-status/index.ts send-message/index.ts telegram-webhook/index.ts tests/production-security.test.ts | 0 | Типы общего guard, пяти использующих его entrypoints и изменённого теста |
| node .browser-preview/sprint06/source-review.mjs | 0 | 166 файлов, 104 локальные ссылки, 0 совпадений шаблонов секретов |
| powershell.exe -NoProfile -ExecutionPolicy Bypass -File .browser-preview/sprint11/package-ir1101.ps1 | 0 | Новый ZIP проверен во временном игнорируемом пути: все 166 entries распакованы и побайтово совпадают с исходниками; затем заменён корневой review ZIP |

Команды из supabase/functions, portable Deno и DENO_DIR как в базовом прогоне ниже. Staff regression: 132 запроса без/с неверным JWT, без профиля и с запрещённой ролью дают 401/403 и **ноль списаний**; затем все 10 разрешённых AI-запросов проходят, 11-й получает 429. Сбой guard возвращает 503 без Use Case. Webhook regression: 245 запросов без/с неверным secret и невалидным JSON дают 401 и ноль списаний; следующий валидный private text принимается. Валидный secret с неверным JSON даёт 400; достижение global 240 возвращает 429 без receive. Проверены прежние global 120/240, AI 10 и sender 30 параметры. Это mock-тесты реальных HTTP adapters/общих quota callbacks, не обращения к Auth/PostgreSQL/Telegram.

**NOT RUN в Review Fix:** build, npm ci, полный check, pgTAP, старые backend/frontend наборы и прежний integration/smoke; серверы/ngrok/реальный бот не запускались. Результаты базового Sprint 11 ниже — история, а не повторные проверки. Архив пересоздан с текущим деревом, проверены source inventory/ссылки/шаблоны секретов, распаковка и байтовое соответствие; commit/push/deployment не выполнялись.

## Базовый прогон Sprint 11 (до Review Fix)

## Требования

| Требование | Статус | Реализация / границы проверки |
| --- | --- | --- |
| Development / Production и секреты | PASS | frontendEnvironment, VITE_APP_ENV/APP_ENV, .env.example: dev только loopback, prod HTTPS project host, только публичный browser key; build отклоняет неожиданные VITE_* переменные. Server env остаются вне Git |
| Production Frontend и порядок развёртывания | PASS подготовки | Один успешный npm run build; vercel.json и Deployment Guide. Настоящий production project/env не подключались |
| Один минимальный CI workflow | PASS конфигурации / NOT RUN GitHub | .github/workflows/ci.yml: npm ci и npm run build (уже включает tsc), без deploy/секретов. Git deploy в vercel.json выключен |
| CORS / CSP | PASS локально / NOT RUN публичный gateway | Точный production HTTPS allowlist, fail-closed config; CSP meta с точным HTTPS/WSS host, HTTP anti-framing/nosniff/referrer/permissions/HSTS headers. Реальный Vercel/Supabase ingress не проверялся |
| Rate limiting | PASS локально | Аддитивная 007, server-only request_rate_limits/RPC; атомарный общий счётчик, global + verified staff/sender квоты; 429/Retry-After и fail-closed 503 |
| Безопасные ошибки и observability | PASS прикладного кода | Один logger allowlist requestId/code/status; весь staff/webhook composition подключён. Platform logs/retention требуют проверки при отдельном запуске |
| Конфигурация реального AI, по умолчанию Mock | PASS подготовки | configuredAIProvider и server-only зарезервированные AI_* поля. External режим явно запрещён, реального adapter/платных запросов нет |
| Backup / restore / rollback | PASS документации / NOT RUN восстановления | Deployment Guide: ответственность, рекомендуемые RPO/RTO/retention, отдельные roles/schema/data/history и secrets, репетиция в отдельной БД, откат совместимой версии без destructive down |
| Guide / ADR / архив | PASS | [Deployment Guide](../development/deployment.md), [ADR-014](../adr/014-production-preparation.md), диаграммы и review ZIP |

## Фактические команды и результаты

Node v22.20.0, npm 10.9.3. Portable Deno 2.9.8 и существующий Supabase CLI 3.4.0, без установки/обновления зависимостей. Vitest сообщил 4.1.12, Vite build — 7.3.8.

| Команда | Exit code | Результат |
| --- | --- | --- |
| npx.cmd --yes supabase@3.4.0 migration list --local | 0 | 001–006 уже применены, только 007 ожидала применения |
| npx.cmd --yes supabase@3.4.0 migration up --local | 0 | Применена только 20261201000700_request_limits.sql к 127.0.0.1:54322; без reset/seed/удаления volumes |
| deno test tests/production-security.test.ts | 0 | 4/4 новых unit: CORS/preflight, quota/429/503/no leakage, mapping staff quota + запрет external AI, log allowlist |
| npm.cmd exec --workspace @aquaprema/web -- vitest run src/api/production-environment.test.ts | 0 после исправления фикстуры | 2/2 новых теста: разделение окружений, запрет URL/server key injection, hosting headers и отсутствие автоматического deploy |
| deno check ai-assistant/index.ts create-lead/index.ts change-lead-status/index.ts send-message/index.ts telegram-webhook/index.ts tests/production-smoke.test.ts | 1 первоначально | Проверены roots, единственная ошибка — nullable Auth fixture нового smoke; исправлена, типы этой фикстуры затем успешно проверены перед её Deno test. Команда целиком повторно не запускалась |
| node .browser-preview/sprint11/run-smoke.mjs | 0 | Запускает только deno test --allow-env --allow-net=127.0.0.1:54321 tests/production-smoke.test.ts; 1/1 новый integration/smoke, включая typecheck исправленной фикстуры |
| npm.cmd run build | 0 | **Ровно один запуск**, включает frontend tsc --noEmit и Vite production build: 79 modules, 3.28s; HTML 0.87 kB, CSS 11.82 kB, JS 494.84 kB |
| node .browser-preview/sprint11/verify-artifact.mjs | 0 | CSP в собранном HTML, точные HTTPS/WSS host, отсутствие inline/eval/wildcard/loopback, наличие assets, отсутствие sourcemaps; статическая проверка CI без deploy/секретов |
| node .browser-preview/sprint11/diagrams.mjs | 0 | 4 Mermaid-блока изменённых архитектурных документов разобраны |
| git diff --check | 0 | Без ошибок, стандартные LF/CRLF warnings |

Deno запускался из supabase/functions с DENO_DIR=C:/JS_2025/ap-crm/.deno-cache; изменённые TS/TSX точечно отформатированы. Первый frontend unit запуск остановился до тестов из-за import.meta.url в jsdom (exit 1), чтение конфигурации переведено на workspace path; повтор только этого нового файла прошёл. Первая серверная typecheck-команда остановилась на nullable login fixture (exit 1); исправленный файл проверен запуском нового smoke. Неблокирующий punycode warning принадлежит существующему SDK.

### Что именно подтвердил smoke

Создана отдельная Auth-сессия существующего локального синтетического сотрудника (.invalid); ключи/пароль получены локальным launcher только в память и не выведены. Вход → профиль ADMIN/MANAGER → чтение диалога с integration_key=synthetic-bot через authenticated/RLS → реальный локальный ai-assistant HTTP 200, структурированный ответ/sources/no-store. Запрос без JWT получил 401. Это API smoke, **не браузерный E2E** и не проверка облака.

На одном случайном ключе новой таблицы проверены 8 конкурентных RPC с limit=3: ровно 3 разрешены и 5 запрещены. Принудительно устаревшее окно разрешает новый запрос; неверные параметры отвергаются. Реальные anon и authenticated (вошедший сотрудник) не могут вызвать RPC, читать или вставлять счётчики. Удалена только строка случайного ключа этого запуска; logout собственной сессии и удаление выполнены независимыми finally-попытками с проверкой ошибок. CRM-записи не создавались/не удалялись. Нормальные global/staff счётчики smoke не удалялись как чужие фикстуры.

Build использовал только синтетические публичные VITE_APP_ENV=production, URL https://example.supabase.co и sb_publishable_synthetic_build_only. Обращений к этому адресу не было. Полученный artifact проверяет сборку, **не предназначен для фактического входа в production**; владелец заменит settings и соберёт перед отдельным выпуском. Функциональный smoke выполнен отдельно на существующем локальном стеке. HTTP headers Vercel здесь проверены как конфигурация, не как реальные ответы хостинга.

## Архитектура и безопасность

Новых зависимостей/сервисов/страниц/Edge Functions нет. Одна техническая таблица и SECURITY INVOKER RPC — минимальное общее хранилище квот, необходимое для нескольких Edge workers; business schema не перерабатывалась, старые миграции не менялись. Domain/Application не получили SDK-зависимостей. Изменение Domain ограничено кодами RATE_LIMITED/UNAVAILABLE, HTTP adapters отображают их в 429/503. Квоты применяются в composition/infrastructure.

Глобальные лимиты: 120 POST/min на staff endpoint, webhook 240/min. Verified staff: 30/min на endpoint, AI 10/min. Валидный webhook sender: 30/min на integration+user. Hash scope/subject не включает JWT или текст; исходные идентификаторы не записываются. PostgreSQL обеспечивает атомарность; timeout guard RPC 3 секунды. Неуспех не допускает выполнения действия. Прежние body/secret/JWT/роль проверки сохранены; CORS preflight/foreign Origin отсекаются до guard. Повторная отправка сообщений автоматически не включается, включая 429/503.

## Ограничения и NOT RUN

По явному заданию не запускались полный npm run check, npm ci локально, полный pgTAP/test:db, старые тесты, browser E2E и повторная сборка. Frontend typecheck включён в единственный build, отдельный успешный tsc не дублировался. Новые SQL grants/RPC проверены только новыми targeted integration assertions, не старым полным SQL набором. Прошлые JWT/RBAC/RLS/Telegram/RAG результаты не выдаются за новые.

NOT RUN: GitHub-hosted workflow, реальный Vercel/Supabase deploy, облачные CORS/preflight/CSP на 200/401/429, backup/restore rehearsal, реальные AI availability/privacy/legal проверки, Telegram/ngrok и нагрузочный DDoS тест. CI и hosting конфигурации подготовлены, аккаунты не использовались. Целевая cloud конфигурация пока не существует в рамках этого задания.

Прикладная часть замечаний Sprint 06 закрыта; внешний запуск остаётся запрещён до gate из Guide. Открытые условия:

- **P1 — gate публичного запуска:** проверить реальный gateway/headers/Auth настройки и доступы, платформенные logs/retention/redaction, backup и репетицию восстановления. Это не выполненные локально проверки; подготовка к релизу не означает приёмку production.
- **P2 — ограничения квоты:** fixed-window допускает burst на границе и не ограничивает сетевой ingress/стоимость уже поступившего HTTP. Auth/Data API имеют отдельные платформенные лимиты. Устаревшие технические строки чистит владелец по инструкции; автоматический scheduler не добавлялся.
- **P2 — реальный AI:** external adapter/PrivacyFilter и проверка провайдера отдельно, текущие AI_* только безопасная подготовка конфигурации. По умолчанию и фактически только Mock.
- **P3 — backup цели:** предложенные RPO 24h/RTO 4h и retention 7 daily/4 weekly требуют подтверждения владельца и замера восстановления.

## Файлы и Git

Добавлены: .github/workflows/ci.yml; vercel.json; apps/web/src/core/environment.ts; apps/web/src/api/production-environment.test.ts; supabase/migrations/20261201000700_request_limits.sql; supabase/functions/_shared/adapters/production-security.ts; infrastructure/security-runtime.ts и ai-provider-config.ts в том же _shared; supabase/functions/tests/production-security.test.ts и production-smoke.test.ts; docs/development/deployment.md; docs/adr/014-production-preparation.md; docs/architecture/deployment-production.md; этот отчёт.

Изменены: .env.example, README.md, apps/web/src/api/supabase.ts и vite.config.ts; пять Edge composition roots, messaging-runtime, browser-cors и четыре HTTP adapters/status maps, domain/errors.ts, deno.json (новый unit включён в будущий стандартный backend:test); C3 Backend/C4, security-review.md и project-context.md (подтверждён Git Sprint 10, текущий Sprint 11 не объявлен принятым). Frontend UI/CSS не менялись. Package/lockfiles не менялись. Индекс пуст, работа только в main; review ZIP игнорируется.

## Пакет

Полное актуальное исходное дерево, включая untracked, документацию, тесты, конфиги, lockfiles и безопасный .env.example включено в aquaprema-crm-sprint-11-review.zip. Исключены .git, node_modules, dist/build/coverage, кеши, секретные env, дампы, резервные копии, логи и все ZIP. Сам production artifact не включён: он воспроизводится по lockfile с согласованными публичными build settings.

| Финальная проверка | Exit code | Результат |
| --- | --- | --- |
| node .browser-preview/sprint06/source-review.mjs | 0 | 166 исходных файлов, 104 локальные Markdown-ссылки, 0 secret-pattern findings |
| powershell.exe -NoProfile -ExecutionPolicy Bypass -File .browser-preview/sprint11/package.ps1 | 0 | Inventory всех 166 entries, распаковка, побайтовое соответствие исходникам и повторный поиск шаблонов секретов — PASS |
| git check-ignore aquaprema-crm-sprint-11-review.zip | 0 | ZIP исключён из Git |

Первый source scan отметил синтетическое token поле нового unit (exit 1), не реальный секрет. Фикстура выражает то же тестовое значение сборкой строки; правило сканера не ослаблялось, повтор прошёл. Шаблонная проверка дополнена просмотром изменений; она не доказывает отсутствие любого возможного секрета во всей истории Git. История заново не сканировалась. В пакете только разрешённые synthetic fixtures; локальные credentials не читались упаковщиком.

Полный путь: C:\JS_2025\ap-crm\aquaprema-crm-sprint-11-review.zip. Размер/хеш получены после проверки пакета; размер сообщается отдельно. Исходники в Git не добавлялись, commit/push не выполнялись.

Итог: 4 server unit + 2 frontend unit + 1 integration/smoke = **7/7 новых тестов**, production build один раз с frontend typecheck. Подготовка готова к независимому ревью; запуск production, commit/push и Sprint 12 требуют отдельного решения владельца.
