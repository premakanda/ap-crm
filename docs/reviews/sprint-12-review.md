# Sprint 12 — Website Integration Minimal MVP: Self Review

01.12.2026. Ожидает независимой приёмки. По явному разрешению владельца **сначала сохранён и отправлен Sprint 11/IR-1101**, commit bfd938f; git status был чист, main/origin main 0/0. Только после этого начат Sprint 12. Текущие изменения Sprint 12 не коммитились/не отправлялись. Существующий сайт, deployment и Sprint 13 не затронуты.

## Уточнение: необязательный комментарий и Mock-классификация

Актуальный контракт: обязательные name/phone, необязательный comment. service удалён из входного whitelist. Отсутствующий/пустой/пробельный комментарий принимается; null/число/массив/объект отклоняются. Без комментария сохраняется нейтральное description, service_category=UNKNOWN. По непустому комментарию используются прежние assistantPrompt/validateSuggestion/MockAIProvider; name и phone в prompt не включаются. Api composition жёстко использует Mock, не общий configuredAIProvider: внешних запросов/SDK нет. Нераспознанный текст, ошибка, невалидный JSON и зависание (лимит 250 ms) дают UNKNOWN; регистрация не зависит от успешности AI. Прочие поля AI не влияют на заявку.

Аддитивная миграция 009 заменяет только существующую submit_website_lead, исключая вычисленную категорию из fingerprint. 008 не переписывалась. Повтор после UNKNOWN/сбоя и восстановления классификации даёт 202 без дублей и без изменения первоначально сохранённой категории, а не 409. Новых сервисов/таблиц/Edge Functions не создавалось.

| Проверка только изменённого сценария | Exit code | Результат |
| --- | --- | --- |
| deno test --filter 'website optional comment:' tests/website.test.ts | 0 | 1 passed, 3 filtered out: отсутствующий/пустой комментарий, Mock HEATING, UNKNOWN при отсутствии информации/ошибке/invalid JSON/timeout, отсутствие отдельных контактных полей в prompt |
| deno check api/index.ts tests/website-integration.test.ts | 0 | Типы затронутого backend и тестов |
| npx.cmd --yes supabase@3.4.0 migration up --local | 0 | Применена только 009, без reset/seed и новых таблиц |
| node .browser-preview/sprint12/run-comment.mjs | 0 | deno test --allow-env --allow-net=127.0.0.1:54321 --filter 'website optional comment integration:' tests/website-integration.test.ts: 1 passed, 1 filtered out |

Integration создаёт три синтетические пары customer/lead: без комментария (UNKNOWN), при ошибке Mock (UNKNOWN), после восстановления по новому ключу (HEATING). Повтор без комментария/с пустой строкой и повтор после восстановления с прежним ключом не добавляют строки. Предвыделенные UUID и namespace проверены на отсутствие конфликтов; cleanup удаляет только фикстуры текущего процесса с проверкой ошибок. Новая сессия Auth не создавалась. Ни общий Website rate-limit тест, ни старые Unit/UI/Integration наборы, build/ci/check/pgTAP/E2E не повторялись. Фактически проверено **2/2 новых точечных сценария**, базовые результаты ниже исторические.

Изменены website-input.ts, Crm, api composition, две тестовые фикстуры/новые фильтруемые сценарии; добавлена только миграция 009. ADR-015, Website Guide/пример формы, README и C3 актуализированы. Публичный API по-прежнему выключен, сайт не изменён. Обновлённый ZIP проверен на состав/секреты и распаковку/байтовое соответствие: 179 файлов, 114 локальных ссылок, 0 secret-pattern findings. Commit/push/deployment не выполнялись.

## Базовый Self Review предыдущего контракта (исторические результаты)

### Требования

| Требование | Статус | Подтверждение |
| --- | --- | --- |
| POST /api/v1/leads через Edge | PASS реализации | Новый functions/api/index.ts и website-http.ts. Логический route и Supabase mount /functions/v1/api/v1/leads; чистый внешний URL требует rewrite владельца, сайт/хостинг не менялись |
| name/phone/comment/optional service | PASS | website-input.ts: строгие типы, whitelist, длины и enum, нормализация телефона; 8192-byte body cap |
| Существующий Backend / WEBSITE / NEW | PASS | Расширен Crm.submitWebsiteLead, общие customerRecord/leadRecord с прежними сценариями. Новый atomic port, без фиктивной staff роли; WEBSITE/NEW/NORMAL задаёт сервер |
| Идемпотентность / транзакция | PASS | Миграция 008, существующий webhook_events ledger/UNIQUE/fingerprint, advisory transaction lock. Повторы и параллельные запросы без дублей, конфликт тела — 409, ошибка lead INSERT откатывает клиента/событие |
| Rate limiting / CORS / размер | PASS | Точный обязательный Origin, OPTIONS whitelist, JSON<=8192 bytes, UUID Idempotency-Key. Отдельная Website quota 30/min в прежнем PostgreSQL guard, 429/Retry-After, fail closed 503 |
| Не объединять по имени / не читать CRM публично | PASS | Новый ключ создаёт отдельного клиента, даже совпадающие имя/телефон не склеиваются. Успех только accepted/requestId, без внутренних IDs/ПД. GET — 405, соседние пути — 404, SQL RPC только service_role |
| Видимость в прежнем Leads | PASS | Реальный authenticated клиент читает две созданные WEBSITE заявки с RLS; новый component-тест отображает WEBSITE/NEW запись в прежнем UI. UI/CSS/страницы не менялись; после записи нужен refresh snapshot |
| Инструкция / ADR / безопасность ПД | PASS | [Website Guide](../development/website-api.md), [ADR-015](../adr/015-website-integration.md), README/C4 обновлены. Нет server key в форме; выключено до согласования безопасности/ПД |

## Фактические проверки

Node v22.20.0/npm 10.9.3, portable Deno 2.9.8, существующий Supabase CLI 3.4.0. Vitest сообщил 4.1.12. Новых зависимостей/обновления lockfile нет. Deno из supabase/functions, DENO_DIR — корневая .deno-cache.

| Команда | Exit code | Результат |
| --- | --- | --- |
| deno test tests/website.test.ts | 0 после исправления фикстуры | 3/3 новых unit: безопасное создание/нет чтения, validation/CORS/method/body/key/unknown fields, quota/503/disabled/preflight |
| deno check api/index.ts create-lead/index.ts change-lead-status/index.ts tests/website-integration.test.ts | 0 | Новый API и затронутый общий Crm/domain/ports с существующими composition roots; старые тесты не выполнялись |
| npx.cmd --yes supabase@3.4.0 migration up --local | 0 | Применена только 20261201000800_website_leads.sql на локальном 127.0.0.1:54322 без reset/seed/удаления volumes |
| node .browser-preview/sprint12/run-integration.mjs | 0 | Только deno test --allow-env --allow-net=127.0.0.1:54321 tests/website-integration.test.ts: 1/1 новый integration с настоящим PostgreSQL RPC |
| npm.cmd exec --workspace @aquaprema/web -- vitest run src/ui/website-leads.test.tsx | 0 после уточнения селектора | 1/1 новый component-сценарий существующего Leads |
| npm.cmd run typecheck | 0 | Frontend tsc --noEmit, повторён после исправления селектора нового теста; build не запускался |

Первый unit запуск остановился на типе негативной UUID-фикстуры до выполнения (exit 1): параметр key уточнён как string. Первый UI-тест находил два элемента «Новая» (option фильтра и badge); селектор ограничен строкой заявки, повтор только этого нового теста прошёл. Это ошибки тестовой подготовки, не скрытые прогоны старых наборов. Неблокирующий punycode warning — существующий SDK.

### Что проверено в integration

HTTP adapter вызывается через настоящие Request/Response, Use Case использует Supabase SDK и реальный локальный SQL RPC. Это не mock хранения, **не live Edge gateway** и не browser E2E. Проверены:

- 202 и повтор с тем же ключом; три параллельных повтора; одна строка customer/lead, без дублей.
- 409 для изменённого тела с прежним ключом; новый ключ при том же имени/телефоне создаёт второго клиента/заявку, оба WEBSITE/NEW и service_category=HEATING.
- Принудительный конфликт lead PK после customer INSERT: RPC ошибка 23505, новый клиент и event отсутствуют (rollback). Неверный SQL phone отклонён.
- EXECUTE запрещён настоящим anon и authenticated; вошедший синтетический сотрудник читает новые Website заявки в рамках действующего RLS.
- Реальная Website quota 30/min исчерпана повторными запросами без создания дополнительных строк, ответ 429/Retry-After=60.

Синтетический namespace, ключи и UUID выделены текущим процессом; отсутствие конфликтующих customer/lead/event фикстур проверено до записи. Cleanup в независимых finally-попытках удаляет только свои предвыделенные UUID, события собственного integration+keys и свой hash quota; ошибки удаления/logout проверяются. Вход — отдельная сессия существующего синтетического сотрудника .invalid, credentials из локального окружения только в памяти. Основная БД не сбрасывалась, посторонние записи/тестовые БД/volumes не удалялись. Telegram/AI не вызывались. Общая staff/Telegram квота не используется.

## Архитектура и безопасность

Нет новых таблиц: миграция 008 добавляет только SECURITY INVOKER функцию с пустым search_path, EXECUTE service_role; существующие grants/RLS не расширены. WEBSITE события используют прежний server-only ledger, уникальность и payload_fingerprint. SQL жёстко назначает source/status/priority и коммитит три записи одной транзакцией. Domain/Application не импортируют SDK/внешние API; WebsiteLeadStore — выходной порт. Customer/Lead формируются общими правилами существующего Crm, прежний staff createLead сохраняет role check и source=CRM. Общая логика выделена без внедрения UoW/очередей/новых сервисов.

WEBSITE_API_ENABLED=false по умолчанию, включение требует точных WEBSITE_ALLOWED_ORIGINS и WEBSITE_INTEGRATION_KEY. Production — только HTTPS origins, Development — явный loopback. Api verify_jwt=false является осознанным публичным write-only контрактом, не доступом к service_role RPC из браузера. Staff JWT настройки не менялись. Role/source/status/price из входа запрещены. Ответ и логи не содержат customer/lead IDs, имени, телефона, комментария или SDK diagnostics. Сбой guard/хранилища не считается подтверждением отсутствия записи: retry только вручную с прежним key/body.

## NOT RUN и открытые условия

По заданию **NOT RUN**: полный npm run check, npm ci, build, старые backend/frontend тесты, полный pgTAP, E2E. Проверены только новые SQL операция/rollback/validation/grants в одном существующем локальном стеке. Прежние политики не менялись и старый SQL набор не повторялся. GitHub CI этого Sprint 12 не запускался.

**NOT RUN**: включённая функция через реальный Edge/gateway, rewrite чистого URL, настоящий website form, HTTPS/production CORS и нагрузочный ingress. API не публиковался и не включался в существующем runtime; тест включает adapter только внутри процесса. Миграция применена локально, но глобальные WEBSITE env не менялись. Практический запуск формы — отдельное задание после согласования безопасности/ПД.

- **P1 launch gate:** до реальных данных утвердить домен, оператора/цель/основание/текст и учёт согласия, retention/удаление/backup/логи и фактический HTTPS gateway. Контракт четырёх полей не доказывает согласие.
- **P2:** CORS не аутентифицирует небраузерный клиент; публичная квота может исчерпываться посторонними, но отделена от рабочей CRM. Оценить ingress abuse перед запуском без самовольного добавления CAPTCHA.
- **P2:** чистый /api/v1/leads на домене требует отдельно согласованного rewrite. Supabase transport prefix описан явно, текущий сайт не менялся.
- **P2:** неизменное тело + сохранённый Idempotency-Key нужны для retry; новый key после перезагрузки — новый запрос. Ledger не очищается автоматически; retention согласовать с гарантией идемпотентности.
- **P3:** отдельная realtime подписка на Leads не добавлялась, используется существующее обновление snapshot.

## Изменённые файлы и пакет

Добавлены: supabase/functions/api/index.ts; _shared/application/website-input.ts; _shared/adapters/website-http.ts; _shared/infrastructure/supabase-website.ts и website-config.ts; tests/website.test.ts и website-integration.test.ts (все под supabase/functions); supabase/migrations/20261201000800_website_leads.sql; apps/web/src/ui/website-leads.test.tsx; docs/adr/015-website-integration.md; docs/development/website-api.md; этот отчёт.

Изменены: .env.example; supabase/config.jsonc; supabase/functions/deno.json (новые файлы включены в будущие стандартные проверки/unit task); _shared/application/crm.ts, ports.ts и domain/models.ts; README, C3 Backend/C4, Deployment Guide; project-context.md — подтверждён принятый Sprint 11/bfd938f, Sprint 12 не объявлен принятым. Package/lockfiles и сайт не менялись. Работа main, индекс пуст; изменения Sprint 12 не фиксировались.

ZIP aquaprema-crm-sprint-12-review.zip включает полное текущее исходное дерево и untracked файлы, документацию/диаграммы/ADR/тесты/конфиги/lockfiles/безопасный .env.example. Исключены .git, зависимости, dist/build/coverage, кеши, секретные env, дампы, backups, логи и все ZIP. Перед передачей проверяются source scan/локальные ссылки, состав, распаковка и побайтовое соответствие.

| Проверка пакета | Exit code | Результат |
| --- | --- | --- |
| node .browser-preview/sprint06/source-review.mjs | 0 | 178 исходных файлов, 114 локальных Markdown-ссылок, 0 совпадений шаблонов секретов |
| node .browser-preview/sprint12/diagrams.mjs | 0 | 3 изменённых Mermaid-блока разобраны |
| git diff --check | 0 | Без ошибок, только LF/CRLF предупреждения |
| powershell.exe -NoProfile -ExecutionPolicy Bypass -File .browser-preview/sprint12/package.ps1 | 0 | Все 178 entries сверены с inventory, распакованы и побайтово совпадают с исходниками; секреты/запрещённые файлы не обнаружены |

Полный путь: C:\JS_2025\ap-crm\aquaprema-crm-sprint-12-review.zip. Размер и SHA256 получены после проверки; размер сообщается отдельно. Secret-pattern scan дополнен просмотром изменений, но не объявляется полным аудитом истории Git. Архив игнорируется существующим правилом .gitignore и не добавлялся в индекс.

Итог: **5/5 новых тестов** (3 server unit + 1 integration + 1 UI) и frontend/server typecheck пройдены. Готово к независимому ревью, публичный запуск запрещён до отдельной приёмки. Не выполнять commit/push результата Sprint 12 и не начинать Sprint 13.
