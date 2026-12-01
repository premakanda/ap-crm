# Sprint 07 — AI Integration Minimal MVP: Self Review

01.12.2026. Готово к независимому ревью, приёмка ожидается. Sprint 06 APPROVED владельцем. Работа только в main, HEAD `3037914`; принятая документация Sprint 06 была незакоммичена до начала и сохранена. Commit/push и Sprint 08 не выполнялись.

## Результат и архитектура

Один Use Case SuggestReply, один Prompt Template и порт AIProvider находятся в Application. Infrastructure содержит только MockAIProvider и read-only SupabaseAIReader. Новый защищённый POST ai-assistant возвращает summary/category/priority/suggestedReply; сервер проверяет JSON, ровно четыре поля, типы, enum и длины. Composition root использует существующие Auth getUser, profiles, CORS и verify_jwt=true. Application не импортирует SDK. Решение: [ADR-010](../adr/010-ai-assistant-mock.md).

В текущем диалоге добавлена кнопка «AI-помощник», inline-предложение, loading/error и явный перенос в черновик. Генерация не меняет введённый текст; замена существующего текста названа явно. Сотрудник редактирует и отдельно отправляет через прежний send-message. Активная отправка/PENDING блокируют перенос. При закрытом/неготовом канале сохраняется существующий запрет ответа.

Нет новых таблиц, миграций, истории AI, очередей, страниц или зависимостей. Нет внешних AI/RAG/Embeddings/Agents. Только синтетические диалоги и локальный Mock; prompt/output не логируются. Чтение последних 10 сообщений и обрезка контекста не считаются обезличиванием. Mock — фиксированный черновик и простая классификация, не реальная языковая модель. Качество настоящей AI-модели здесь не оценивается.

| Требование | Статус | Подтверждение |
| --- | --- | --- |
| AIProvider / MockAIProvider | PASS | application/ai-assistant.ts, infrastructure/mock-ai-provider.ts; deterministic unit test без net/env permissions |
| Один Use Case / Template | PASS | SuggestReply и assistantPrompt; только порты чтения и генерации |
| Структурированный валидированный JSON | PASS | validateSuggestion: reject malformed/extra/missing/types/enum/oversize, безопасная ошибка |
| Защищённая Edge Function | PASS | ai-assistant/index.ts, ai-assistant-http.ts, config.jsonc; missing/bad JWT 401, missing role 403 до Use Case; настоящий local JWT 200 |
| Ручной UI workflow | PASS | CRM.tsx, Controller/API port; 2 UI tests: предложение не меняет draft и не пишет/не отправляет, перенос/редактирование/явная отправка, ошибка и блокировка при send |
| Только Mock / отсутствие самостоятельных действий | PASS | Нет внешнего transport в Provider, у Use Case нет write/send ports; UI проверяет отсутствие send/createLead/changeLead до явного действия |
| Документация / пакет | PASS | ADR-010, README, Backend/Frontend C3 и Container обновлены; контекст отражает приёмку Sprint 06; ZIP проверен |

Пути Backend в таблице относительно supabase/functions/_shared.

## Выполненные проверки — новые результаты

| Команда | Exit | Результат |
| --- | --- | --- |
| npm.cmd run typecheck | 0 | Frontend, тесты и расширенный CrmApi |
| deno check ai-assistant/index.ts tests/ai-unit.test.ts | 0 | Только новая функция и тесты, из supabase/functions, DENO_DIR — корневой .deno-cache |
| deno test tests/ai-unit.test.ts | 0 | 4/4: Mock/Template, строгая валидация JSON, ошибки reader/provider, Auth/inputs adapter; без сетевых и env permissions |
| npm.cmd exec --workspace @aquaprema/web -- vitest run src/ui/ai-assistant.test.tsx | 0 | 2/2 component tests, не browser E2E |
| Локальный HTTP smoke ai-assistant | 0 | Без JWT=401; существующий тестовый ADMIN JWT=200, ровно четыре JSON поля; только существующий синтетический seed-диалог, без CRM writes |
| Source/links/диаграммы | 0 | 125 файлов, 71 локальная ссылка, 0 secret-pattern findings; 4 изменённых Mermaid-диаграммы разобраны parser |

Ручной UI detector выполнился с exit 1: только две прежние style warnings side-tab на неизменённых error/selection borders (см. Sprint 05), новых замечаний в AI-панели нет. Переработка существующего оформления не выполнялась. Browser visual/E2E не запускались по ограничению спринта; новый UI проверен component tests.

HTTP helper использовал только localhost URL, публичный ключ из apps/web/.env.local и игнорируемую локальную тестовую учётную запись. Пароль/JWT не печатались. Созданная Auth-сессия закрыта; CRM-данные не изменялись. Действующий локальный Runtime автоматически подхватил функцию, deployment и настоящий Telegram/ngrok не запускались.

**NOT RUN:** полный npm check, npm ci, pgTAP, build, browser E2E, полный backend suite и проверки реальных AI. Основание — прямое ограничение Sprint 07 и отсутствие изменений SQL/провайдеров/инфраструктуры. Результаты Sprint 05/06 здесь не выдаются за новые.

## Изменённые файлы и ограничения

Backend: application/ai-assistant.ts, infrastructure/mock-ai-provider.ts, infrastructure/supabase-ai-reader.ts, adapters/ai-assistant-http.ts, ai-assistant/index.ts, tests/ai-unit.test.ts; config.jsonc и deno.json включают новый endpoint и будущие команды проверок. Принятые миграции и lockfiles не менялись.

Frontend: core/model.ts, core/controller.ts, core/fixture.ts, api/supabase.ts, ui/CRM.tsx, App.module.css и ui/ai-assistant.test.tsx. Предыдущие IR-501–IR-503 guards сохранены. Документация: README, project-context, C3 Backend/Frontend, C4 Container, ADR-010 и этот отчёт. Принятые docs/security/security-review.md и docs/reviews/sprint-06-review.md включены без изменения содержимого.

Дальнейшее подключение внешнего AI требует отдельного согласования и полноценного PrivacyFilter/ContextBuilder. Ограничения rate limiting, платформенных логов и production CSP из Sprint 06 сохраняются. Новых P0/P1 по выполненным проверкам не обнаружено; независимое ревью ожидается.

Архив: `C:\JS_2025\ap-crm\aquaprema-crm-sprint-07-review.zip`. Включены актуальные исходники, untracked файлы, конфигурации, тесты, документация и безопасный .env.example. Исключены .git, зависимости/build, caches, локальные env/credentials, backups/dumps и review ZIP. Проверены inventory, secret patterns, чтение каждого entry и побайтовое совпадение с исходником. Размер сообщается при передаче. Без commit/push и перехода к Sprint 08.
