# AquaPrema CRM — Project Context / Handoff

**Актуальность:** 01.12.2026. Sprint 05 — APPROVED владельцем, IR-501–IR-503 приняты. Sprint 06 — APPROVED владельцем. Sprint 07 APPROVED и сохранён в main/origin main (7fd18f8). Sprint 08 APPROVED и сохранён в main/origin main (39314b5). Sprint 09 принят и сохранён в main/origin main (95bba0e). Sprint 10 принят владельцем с поручением commit/push; используются только Mock и synthetic данные.
**Назначение:** перенос контекста в новый чат ChatGPT или новую сессию Codex; краткая навигация по проекту. Рекомендуемое место в репозитории: `docs/project-context.md`.

> Это снимок состояния и согласованных решений, а не замена исходному коду, требованиям, ADR и отчётам. Перед реализацией сверяйся с актуальным репозиторием. Не считай запланированное реализованным. Не начинай следующий спринт без отдельного согласования владельца.

## 1. Цель и подход к обучению

AquaPrema CRM — внутренняя CRM сантехнической компании АкваПрема (Минск и Минская область, Беларусь), одновременно практический курс по AI Engineering и архитектуре ПО. Создаём полезное приложение, а не абстрактный учебный пример. Изучаем технологии последовательно и небольшими порциями, на собственной системе.

Владелец работает один, самостоятельно принимает решения и выполняет Git commit/push. ChatGPT выступает наставником, архитектором и независимым ревьюером; Codex в VS Code реализует согласованные задания, запускает локальные проверки, готовит отчёты и архивы. Объяснять по-русски, простым инженерным языком, с примерами TypeScript, диаграммами и обоснованием решений. Перед заданием на каждый новый спринт сначала разобрать теорию и согласовать объём и критерии приёмки. Не усложнять проект ради демонстрации паттернов (KISS, YAGNI).

## 2. Репозитории и границы системы

- Название продукта: AquaPrema CRM (также AquaPrema AI CRM в ранних обсуждениях).
- Фактическое короткое имя Git-репозитория CRM: `ap-crm`; раннее планируемое имя `aquaprema-crm` не требует переименования. Локальная папка по отчёту: `C:\JS_2025\ap-crm`.
- CRM — самостоятельный monorepo с npm workspaces; одна ветка `main`, без дополнительных веток, PR и merge в обычном процессе разработки.
- Существующий публичный сайт АкваПрема (React, TypeScript, Vite) остаётся отдельным репозиторием и не изменяется до отдельного задания Sprint 12. Репозитории не объединяем; в будущем интегрируем через версионированный REST API. Общие пакеты и глобальный monorepo — только при обоснованной потребности.
- Первый канал: Telegram Bot API; Instagram — позднее. Не предполагается доступ к произвольной личной переписке Telegram.
- Целевые системы: клиент → Telegram → CRM Backend → PostgreSQL; сотрудник → закрытая React SPA; Auth и Realtime; будущий внешний AI-провайдер и интеграция сайта. Сайт не получает прямого доступа к закрытым таблицам CRM.

## 3. Состояние на момент передачи

| Этап | Подтверждённое состояние |
| --- | --- |
| Sprint 00 / 01 | Foundation и Local Infrastructure сохранены в main: 8dcc115 / 6c2a9aa |
| Sprint 02 / 03 | Database и Backend, исправления IR-201/202 и IR-301/302 сохранены; commits adda594 / 16a6daf |
| Sprint 04 / 04.1 | Telegram и согласованный live E2E реализованы, IR-401/402 и IR-411–413 исправлены; commit 3274f7c |
| Sprint 05 | APPROVED владельцем 01.12.2026. UI/Auth/Realtime — 66b5a1e; Final Fixes IR-501–IR-503 — 3037914e36d59150805b03c71397e3424fcc629d |
| Проверка Git перед Sprint 06 | main и origin/main совпадают на 3037914; git fetch origin main exit 0, divergence 0/0, исходное дерево чистое |
| Sprint 06 | APPROVED владельцем: выборочный Security Review, 6 unit + 1 integration + 37 RLS assertions; P0/P1 не обнаружены. Документация сохранена вместе со Sprint 07 в 7fd18f8 |
| Sprint 07 | Принят владельцем 01.12.2026: локальный Mock AI-помощник, 4 backend + 2 UI tests, frontend/Deno typecheck и HTTP 401/200 smoke |
| Git Sprint 06–07 | Сохранены в 7fd18f8; перед Sprint 08 fetch подтвердил main/origin 0/0, чистое дерево |
| Sprint 08 | Принят владельцем: pgvector, две server-only таблицы, 4 synthetic Markdown, YAML пример, атомарный импорт и Top-3 Mock-поиск; 3 unit + 1 integration (7 шагов) и typecheck прошли |
| Git Sprint 08 | Сохранён/отправлен в 39314b5, перед Sprint 09 рабочее дерево чистое, main/origin 0/0 |
| Sprint 09 | Принят владельцем: server-only RPC, pgvector Top-3 → Prompt → Mock → фактические sources; fallback без знаний; 3 серверных + 2 UI сценария и typecheck прошли |
| Git Sprint 09 | Сохранён/отправлен в 95bba0e |
| Sprint 10 | Принят владельцем с разрешением commit/push: один Mock Agent, searchKnowledge/suggestLead, максимум два валидированных вызова; 3 новых серверных и 1 UI-тест, оба typecheck прошли |
| Git Sprint 10 | Сохранён/отправлен в f5e5d1f; Sprint 10 явно APPROVED владельцем перед Sprint 11 |
| Sprint 11 | Принят владельцем, IR-1101 подтверждён: production preparation, CI, CSP/CORS, PostgreSQL quotas и safe logs. Базовые 7 новых тестов/build и 4 точечных IR-1101 теста/typecheck прошли |
| Текущий этап | Владелец разрешил commit/push Sprint 11 и затем реализацию Sprint 12 Website Integration, без публикации и фиксации Sprint 12 |
| Будущие этапы | Реальные AI API, Instagram, production и сайт не подключены. Sprint 11 — только по отдельному заданию |

Результаты ранее выполненных проверок: Sprint 05 — frontend 18, infra 7, Telegram Live mocks 14, Backend unit 18, integration 4; SQL 167 assertions на каждой из двух изолированных БД. Final Fixes — 16 точечных регрессий и frontend typecheck, плюс 6 выбранных существующих сценариев. Это исторические результаты, а не новый прогон Sprint 06. Подробности — [Sprint 05](reviews/sprint-05-review.md).

В Sprint 06 по заданию владельца использовались существующие тесты, проверялись только критические границы доступа. Запрещены полный npm check, npm ci, build, полный pgTAP и browser E2E без необходимости. Эти ограничения имеют приоритет над стандартным полным прогоном AGENTS. Новые зависимости, рефакторинг, ngrok, настоящий бот, commit/push и следующий спринт не разрешались этим заданием. Текущее разрешение владельца на commit/push Sprint 06–07 получено после приёмки.

Live-тест Sprint 04.1 ранее подтвердил Telegram → PostgreSQL → ответ в собственном тестовом чате. Webhook и туннель после него отключены; в текущем спринте не запускать их. Локальный CRM-стек ранее оставлен работающим по запросу владельца. Его наличие не означает внешнюю публикацию.

## 4. Технологии, инфраструктура и схема

Monorepo npm workspaces: apps/web. React/React DOM 19.3.1, TypeScript 5.9.3, Vite 7.3.8, CSS Modules, Vitest 4.1.12, ESLint 10.15.0; Frontend Supabase SDK 2.120.0. Backend Deno 2.9.8 (.tools/deno), SDK 2.49.8 закреплён отдельно. PostgreSQL 17.12, Supabase CLI 3.4.0, Docker context desktop-linux. Версии взяты из принятого кода/отчёта Sprint 05, автоматически не обновлять.

Все опубликованные CRM-порты — 127.0.0.1: API 54321, БД 54322, Studio 54323, Mailpit 54324. Сеть ap-crm-local, Edge Runtime без опубликованного порта. Не трогать контейнеры других проектов и volumes. Не использовать db reset без разрешения.

Локальный запуск: npm run infra:start, затем npx --yes supabase@3.4.0 functions serve --env-file .env.backend.local --network-id ap-crm-local и npm run dev. Фиктивные Telegram настройки — в [Frontend](development/frontend.md). network-id обязателен: иначе gateway может вернуть DNS/HTTP 500. URL CRM — http://127.0.0.1:5173/; localhost:5173 может открывать отдельный существующий сайт через IPv6. Публичный сайт не изменять.

apps/web/.env.local содержит только локальный URL и публичный anon/publishable ключ. .env.crm.local хранит созданную по запросу владельца постоянную локальную тестовую ADMIN-учётную запись. Значения не копировать в Git/отчёты. .env.telegram.live.local и .env.ngrok.local — отдельные игнорируемые настройки, не загружать без задания. .tools, .deno-cache, .npm-cache и .browser-preview также исключены из Git и review ZIP.

Семь таблиц: customers, customer_channels, conversations, messages, leads, profiles, webhook_events. UUID, timestamptz, numeric, PK/FK/CHECK/UNIQUE, безопасные удаления и updated_at. profiles связаны с auth.users. Миграции:

- 20261130000100_crm_schema.sql — базовая модель и RLS.
- 20261130000200_conversation_closed_at.sql — CLOSED требует closed_at, открытие очищает дату.
- 20261130000300_telegram_workflows.sql — атомарный приём и резервирование ответа, RPC только service_role.
- 20261130000400_crm_realtime.sql — публикация conversations/messages без расширения grants.

Не переписывать принятые миграции. Идентичность интеграций: channel + integration_key + external user/chat/event ID; message external ID уникален внутри conversation. Полная модель — [ERD](architecture/erd.md).

ADMIN/MANAGER читают бизнес-данные. ADMIN читает все profiles, MANAGER — собственный; browser writes и смена ролей запрещены. Anonymous и user без profiles не читают бизнес-данные. Webhook events доступны только серверу. RLS включён и FORCE на всех семи таблицах. Роль из metadata/body не считается полномочием.

Синтетический seed: 2 profiles, 4 customers, 4 conversations, 12 messages, 5 leads. Основная локальная БД дополнительно содержит согласованные тестовые записи live-этапа и локального владельца; не считать её точной копией seed и не удалять чужие фикстуры. npm run test:db -- --cleanup создаёт изолированные БД и удаляет только текущие name/OID. 14 прежних тестовых БД сохранены. Инструкция — [Database](development/database.md).

## 5. Архитектура и реализованные сценарии

Backend в supabase/functions/_shared: domain, application, infrastructure, adapters. Domain/Application не зависят от React, Supabase SDK и Telegram API. Repository/Adapter/DI применены по необходимости, без пустых слоёв. Соблюдать KISS, YAGNI, SOLID, GRASP и направление зависимостей к бизнес-правилам.

Пять Edge Functions: ai-assistant, create-lead, change-lead-status и send-message требуют user JWT, auth.getUser и ADMIN/MANAGER из profiles; telegram-webhook имеет verify_jwt=false только для себя и проверяет webhook secret до чтения ограниченного JSON. Server service_role не попадает в browser. Неизвестные поля, неверные типы/UUID/статусы отклоняются; ошибки и прикладные логи безопасны.

Telegram: транзакционная RPC receive_telegram_text создаёт customer/channel/conversation/message и webhook_event, открывает закрытый диалог, обеспечивает rollback и дедупликацию. Reply использует reserve → одна попытка Telegram → finish. UNKNOWN остаётся PENDING; автоматический resend запрещён. Настоящий бот и туннель требуют отдельного согласования.

Frontend: Login, Dashboard, Dialogs, Customers, Leads. После входа — Dialogs. CrmController и CrmApi отделяют UI от SDK; Realtime — сигнал перечитать snapshots и объединить по ID. Команды идут только через защищённый Backend. Hash routes, Mobile First, Loading/Empty/Error, ручная работа с PENDING. Пароль можно показать/скрыть кнопкой-глазиком.

IR-501: версии операций/lifecycle защищают session/onAuth/retry/logout от устаревших результатов. IR-502: AccessError отличает потерю доступа от сети; при Auth/RBAC-ошибке очищаются user/profile/data и подписки, сетевой сбой обновления сохраняет данные с предупреждением. IR-503: статус из БД важнее запоздалого HTTP, активный send блокирует ручную разблокировку и повторный submit.

Sprint 07 добавил read-only SuggestReply и один Prompt Template, AIProvider/MockAIProvider, строгую серверную JSON-валидацию и кнопку в диалоге. Черновик переносится/заменяется явно, редактируется сотрудником и отправляется только прежней ручной командой. AI не пишет в CRM и не отправляет сообщения. Только синтетический контекст и локальный Mock; внешнего AI SDK/API, таблиц/очередей/истории нет. Решение — [ADR-010](adr/010-ai-assistant-mock.md), результаты — [Sprint 07](reviews/sprint-07-review.md).

Sprint 08 добавил миграцию 20261201000500_knowledge_base.sql, knowledge_documents/knowledge_chunks с server-only ENABLE/FORCE RLS, EmbeddingProvider/MockEmbeddingProvider (mock-fnv1a-32-v1, 32 измерения) и scripts/knowledge.ts. Import/upsert по source_key/hash атомарен на документ; chunking — непустые абзацы до 1000 Unicode-символов. Поиск возвращает Top-3 cosine с источниками, без API/UI и без подключения к AI-помощнику. Только 4 разрешённых синтетических Markdown; YAML цены — отдельный учебный пример, не действующий прайс и не источник embeddings. Решение — [ADR-011](adr/011-knowledge-base-mock-embeddings.md), результаты — [Sprint 08](reviews/sprint-08-review.md). В Sprint 08 миграция проверялась на одной временной БД, удалённой по name/OID. По отдельному заданию Sprint 09 миграция 005 применена к основной локальной БД без сброса; импортированы 4 synthetic документа/12 chunks. Миграция 006 добавляет только service_role RPC-обёртку для существующего поиска, без новых таблиц.

Sprint 09 расширил существующий SuggestReply: последний INBOUND → MockEmbeddingProvider той же модели → SearchKnowledge через SupabaseKnowledgeSearch/public.search_knowledge → отбор distance<=0.55 без reranking → тот же Prompt/MockAIProvider. Provider JSON остаётся строго из 4 полей; sources назначает Application из фактических результатов поиска. При отсутствии подходящих фрагментов provider не вызывается: безопасное уточнение и sources=[]. RPC доступен только service_role, а browser использует прежний ai-assistant с JWT/профилем сотрудника. UI показывает источники, сохраняет ручной перенос, редактирование и отправку. Новых таблиц/страниц/Edge Functions/зависимостей нет. Ограничения: Mock/hash collisions и порог не доказывают семантическое качество, реальный AI/Agents не подключены. [ADR-012](adr/012-minimal-mock-rag.md), [Sprint 09](reviews/sprint-09-review.md).

Основные документы: [README](../README.md), [requirements](requirements.md), [roadmap](roadmap.md), [C4](architecture/c4.md), [Backend C3](architecture/c3-backend.md), [Frontend C3](architecture/c3-frontend.md), [Backend](development/backend.md), [Frontend](development/frontend.md), [Telegram](development/telegram.md), [Live](development/telegram-live.md). ADR-001–009 находятся в docs/adr; последние решения — [ADR-008](adr/008-telegram-integration.md), [ADR-009](adr/009-frontend-auth-and-realtime.md). Отчёты Sprint 00–05 — docs/reviews. Не выдавать Self Review за независимую проверку.

## 6. Согласованные бизнес-требования MVP

Первый рабочий сценарий (Sprint 02–05): клиент пишет текст в Telegram → webhook → найти/создать клиента и диалог → сохранить сообщение без дублей → показать в CRM через Realtime → ADMIN вручную отвечает → при необходимости вручную создаёт заявку и управляет статусом. Сначала без AI. Клиенты не имеют доступа к административному интерфейсу.

Роли: ADMIN — полный административный доступ; MANAGER — клиенты, сообщения, заявки, будущий AI-помощник, без управления сотрудниками, системными настройками и удаления персональных данных. На старте эксплуатации один ADMIN, в синтетическом seed также есть MANAGER для проверки RLS. AI — ограниченный серверный компонент, не роль Auth. Фактические права чтения БД описаны выше, браузерные записи запрещены. Порядок создания первого рабочего ADMIN ещё предстоит согласовать.

### Сущности и поля

| Сущность | Обязательные поля / назначение |
|---|---|
| Customer | id, created_at, updated_at; имя и телефон необязательны |
| CustomerChannel | id, customer_id, channel, external_user_id; уникальность в пределах интеграции |
| Conversation | id, customer_id, channel, status, created_at; external_chat_id для Telegram |
| Message | id, conversation_id, direction, author_type, content, created_at; external_message_id для входящих Telegram, delivery_status для исходящих |
| Lead | id, customer_id, source, description, status, priority, created_at, updated_at |
| Profile | сотрудник CRM |
| WebhookEvent | идемпотентность внешних событий |

Дополнительные поля Lead: service_category, object_type, locality, address, estimated_price, agreed_price, scheduled_at, completed_at, assigned_to. Заполняются по мере получения информации. Схема текущих сущностей уже реализована, полные поля и ограничения смотрите в ERD и миграциях. KnowledgeDocument, KnowledgeChunk, AIRun, AIDraft и AuditLog остаются будущими сущностями.

Статусы независимы:

- Lead: `NEW`, `QUALIFICATION`, `NEGOTIATION`, `SCHEDULED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`.
- Conversation: `OPEN`, `WAITING_CUSTOMER`, `CLOSED`.
- Priority: `NORMAL` (по умолчанию), `HIGH`, `URGENT`.
- Исходящее сообщение: `PENDING`, `SENT`, `FAILED`.
- Будущий AIDraft: `DRAFT`, `APPROVED`, `REJECTED`.
- Категория услуги: `HEATING`, `WATER_SUPPLY`, `SEWERAGE`, `PLUMBING_FIXTURES`, `OTHER`, `UNKNOWN`.

Согласованы и реализованы переходы Lead NEW → QUALIFICATION → NEGOTIATION → SCHEDULED → IN_PROGRESS → COMPLETED, отмена из незавершённых статусов и возвраты NEGOTIATION → QUALIFICATION, SCHEDULED → NEGOTIATION. SCHEDULED требует scheduled_at, COMPLETED требует completed_at. CHECK дат реализован в SQL, автомат переходов — в domain/rules.ts и application/crm.ts. Из COMPLETED/CANCELLED переходы запрещены. Не объединять клиентов только по имени. Транзакционный приём webhook реализован; неоднозначная отправка остаётся PENDING без автоматического повтора.

### Интеграция сайта (Sprint 12)

Будущий версионированный REST API принимает минимальные данные заявки: имя, телефон, комментарий, категорию услуги, при необходимости страницу без лишних параметров и сведения о соблюдении требований к обработке персональных данных. Backend устанавливает источник, время и ID. Защита: валидация, спам-защита, rate limiting, идемпотентность. Контракт, правовое основание и способ аутентификации согласовать позже; не давать публичному клиенту секретные ключи или доступ к закрытым таблицам.

## 7. AI, база знаний и безопасность

- AI предлагает категорию, приоритет, summary, технические параметры, черновик ответа и создание заявки. Человек подтверждает действия (Human in the Loop). AI не отправляет сообщения, не утверждает окончательную стоимость/сроки, не назначает выезды, не меняет статусы, не удаляет данные и не изменяет базу знаний самостоятельно.
- Knowledge Base: утверждённые сведения о компании, услуги, прайс-листы, FAQ, технические документы, статьи АкваПрема, условия гарантии, инструкции помощнику. Markdown/YAML, позднее PDF. Для точных цен — структурированные данные; для смыслового поиска — chunks, embeddings, pgvector, RAG. Переписка клиентов не попадает в общую базу знаний автоматически.
- `PrivacyFilter` и `ContextBuilder` до внешнего AI-запроса. Разрешён минимальный безопасно обезличенный технический контекст и утверждённые фрагменты знаний. Запрещены имена, телефоны, точные адреса, email, Telegram User ID, платёжные данные, документы клиентов, полная необработанная переписка и секреты. Если безопасно обезличить невозможно, внешний запрос блокируется. Не считать удаление нескольких полей гарантией анонимности.
- Разработка только локально на синтетических данных, без платных ресурсов, production, публикации или реальных клиентов без отдельного согласования. Секреты вне Git, логов и браузерного кода. `VITE_` переменные публичны для браузера. Использовать `.env.example` без секретов.
- Перед production обязательна проверка законодательства Республики Беларусь о персональных данных, оснований/сроков обработки, трансграничной передачи, размещения инфраструктуры, доступности и условий AI/облачных провайдеров. OpenAI ранее обсуждался с ограничением доступности для Беларуси; перепроверить актуальный официальный список перед выбором. Не обходить ограничения провайдеров. Не считать юридическую проверку выполненной.

Предварительная политика хранения (не установленный законом срок): переписка — 12 месяцев после закрытия диалога или завершения работ; отменённые заявки — 12 месяцев; технические логи, метаданные AI-запросов, неиспользованные AI-черновики и backups — 30 дней; audit logs — 12 месяцев. Карточки клиентов — пока необходимы для цели обработки. Архивирование не равно удалению. Предусмотреть удаление, обезличивание, legal hold, согласованную обработку связанных записей и резервных копий. Договорные, гарантийные и бухгалтерские документы регулируются отдельно. Юридически проверить перед production.

## 8. Согласованная дорожная карта

| № | Спринт | Результат / учебный фокус |
|---|---|---|
| 00 | Project Foundation | Monorepo, стартовый UI, C4, ADR, базовые проверки. Ревью пройдено |
| 01 | Local Infrastructure | Инфраструктура реализована, исправления IR-101–IR-104, результат в main |
| 02 | Database & Data Modeling | APPROVED. Семь таблиц, две миграции, seed, RLS, 129 SQL-проверок по отчёту |
| 03 | Backend & Clean Architecture | Реализован, review fixes выполнены, владелец разрешил фиксацию. Deno, четыре слоя, use cases, repositories, защищённая Edge Function, C3 и ADR-007 |
| 04 | Telegram Integration | Реализовано и сохранено, включая отдельный live-этап 04.1 |
| 05 | CRM Frontend & Realtime | APPROVED владельцем, IR-501–IR-503 сохранены в main |
| 06 | Security & Testing | Углублённая проверка доступа, безопасности, отказов и тестов |
| 07 | AI Integration | MockAIProvider, PrivacyFilter, ContextBuilder, контролируемые черновики |
| 08 | Knowledge Base & Embeddings | Утверждённые знания, структурированные цены, pgvector, поиск |
| 09 | RAG | Поиск + генерация, источники, оценки качества |
| 10 | AI Agents | Оркестрация, tool calling, аудит, подтверждение человеком |
| 11 | Production & Deployment | CI/CD, мониторинг, backups, проверка провайдеров и права; запуск по отдельному разрешению |
| 12 | Website Integration | Версионированный REST API существующего сайта |
| 13 | Instagram Integration | Новый адаптер канала и проверка общей архитектуры |

Не объединять и не менять порядок без согласования. Безопасность и тестирование внедрять с самого начала, не откладывать до Sprint 06. Детальный scope каждого спринта согласуется отдельно.

## 9. Постоянный процесс разработки и ревью

1. Sprint Planning: теория, цель, согласованные задачи и критерии приёмки.
2. Implementation: Codex реализует только этот scope.
3. Self Review: Codex сопоставляет все требования, запускает проверки, записывает фактические команды, exit codes и результаты; статусы PASS / FAIL / PARTIAL / NOT RUN.
4. Independent Review: передать ChatGPT ZIP с исходниками и отчётом. Сопоставить требования с кодом; по возможности независимо запустить проверки; явно обозначить ограничения. Замечания P0 Critical, P1 Major, P2 Minor, P3 Suggestion.
5. Fixes: отдельное задание Codex, обновлённый отчёт и ZIP, повторное ревью.
6. Acceptance: обязательные замечания устранены, обязательные проверки пройдены, документация актуальна, владелец принимает результат. Не заявлять о приёмке владельцем без подтверждения.
7. Commit and Push: выполняет только владелец, в main, после приёмки.
8. Next Sprint: только по отдельному заданию владельца.

Отчёт Codex: `docs/reviews/sprint-NN-review.md`. ZIP: `aquaprema-crm-sprint-NN-review.zip` непосредственно в корне проекта, рядом с README. Включать исходники, untracked-файлы, документацию, тесты, конфиги, lockfile, безопасный env.example, скрытые проектные файлы. Исключать `.git`, node_modules, dist/build, coverage, кеши, секреты, реальные данные, дампы, backups и все архивы ревью. Проверять содержимое и целостность. Архивы исключены из Git правилом `aquaprema-crm-sprint-*-review.zip`. Не использовать один лишь отчёт как замену ревью исходников.

Definition of Done: требования реализованы, обязательные проверки пройдены, документация актуальна, независимое ревью проведено, обязательные замечания устранены, владелец принял спринт. Фиксация принятого результата в Git — отдельный завершающий шаг перед следующим спринтом.

## 10. Точка продолжения

Sprint 11 принят владельцем с разрешением commit/push перед Sprint 12. Подготовлены production env, один CI workflow без deploy, точный CSP/CORS, миграция 007 с общим server-only счётчиком PostgreSQL и безопасные логи. IR-1101 подтверждён: рабочие квоты только после JWT/профиля/роли или webhook secret. Базовый прогон — 7 новых тестов и одна production-сборка; исправление — 4 точечных security-теста и Deno typecheck. Повторных build/полных наборов не было. Deployment Guide, ADR-014 и Self Review находятся в репозитории. Production не опубликован; реальные gateway/логи/backup restore и внешний AI остаются отдельными launch gates. Итоговый commit/push Sprint 11 сверить по Git.

Следующая разрешённая задача — Sprint 12 Website Integration Minimal MVP: публичная запись через версионированный API, без чтения CRM, изменения сайта, deployment и commit/push результата Sprint 12. Sprint 13 не начинать. Исторические результаты Sprint 10 ниже сохранены.

Sprint 09 сохранён в main/origin main (95bba0e). Sprint 10 принят владельцем с явным поручением commit/push после Self Review. Один AIAgent использует прежний AIProvider и прежний ai-assistant endpoint. Разрешены только searchKnowledge и suggestLead: строгая проверка всего плана до выполнения, максимум два вызова, каждый инструмент один раз, без повторного планирования. Черновик содержит только description/priority, открывается в прежней LeadForm; клиент берётся из диалога. Только сотрудник сохраняет заявку и отправляет сообщение. Новых таблиц, функций, зависимостей и внешних API нет.

Точечные проверки Sprint 10: 3/3 новых серверных сценария и 1/1 UI-сценарий, frontend и Deno typecheck прошли. Старый RAG fallback-тест адаптирован к планированию и проверен только по типам. Полный check/ci/build/pgTAP, старые тесты и E2E не запускались по ограничению владельца. ZIP проверен распаковкой и побайтовым сравнением. [ADR-013](adr/013-bounded-mock-agent.md), [Self Review Sprint 10](reviews/sprint-10-review.md). Mock выбирает черновик по слову «заявка», возвращает учебный текст; реальная автономность и качество LLM не заявляются. БД не менялась: миграции 005/006, 4 synthetic документа/12 chunks mock-fnv1a-32-v1. Следующий этап — Sprint 11 Production & Deployment, только по отдельному заданию; текущий commit/push не разрешает deployment, ngrok или реального бота.

## 11. Передача в новый чат

Передать этот контекст, актуальный исходный код/ZIP и соответствующие review-отчёты. Стартовая формулировка:

> Продолжаем AquaPrema CRM в main. Sprint 05 APPROVED, IR-501–IR-503 сохранены и отправлены в commit 3037914. Изучи AGENTS, project-context, требования, ADR и текущий Git. Sprint 06 и Sprint 07 приняты владельцем; Minimal MVP использует только Mock. Изучи Self Review и фактический итоговый commit/push в Git. Sprint 08 принят владельцем; итоговый commit/push проверить по Git. Sprint 09 принят владельцем, содержит только Mock RAG с фактическими sources и безопасным fallback. Итоговый commit/push сверить по Git. Sprint 10 принят владельцем: ограниченный Mock Agent, черновик заявки сохраняется только вручную. Итоговый commit/push Sprint 10 сверить по Git. Не начинать Sprint 11 без отдельного задания.

## 12. Поддержание контекста

После приёмки обновлять подтверждённые результаты, commit, ограничения и точку продолжения по заданию владельца. Не хранить credentials и реальные данные. Основания этой редакции: явное APPROVED Sprint 05 от 01.12.2026, Git main/origin 3037914, принятые исходники, ADR-001–010, отчёты Sprint 04–07, APPROVED Sprint 06 и сообщение владельца «Всё в порядке, коммитим, пушим» после Sprint 07. Итоговый commit Sprint 06–07 — 7fd18f8, fetch перед Sprint 08 подтвердил сохранение в main. Sprint 08 принят сообщением владельца «Хорошо, коммитим, пушим». ADR-011 и Self Review Sprint 08 отражают проверенную реализацию; hash фиксации Sprint 08 — 39314b5. Sprint 09 принят текущим сообщением владельца с разрешением обновить контекст и выполнить commit/push. Основания: ADR-012, Self Review Sprint 09 и фактические результаты новых проверок. Hash фиксации Sprint 09 проверять по Git. Self Review не заменяет фактически выполненное независимое тестирование.
