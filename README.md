# AquaPrema CRM

Внутренняя CRM компании АкваПрема и практический проект по AI Engineering и архитектуре ПО. Sprint 05 добавляет рабочий интерфейс: вход сотрудников, диалоги и Realtime, клиенты, заявки и обзор.

## Локальный запуск

Нужны Git, Node.js 22.13+ в ветке 22.x или Node.js 24+ и npm 10+. Для запуска Supabase дополнительно понадобится работающий Docker Engine с Linux-контейнерами. Backend Sprint 03 проверен с Deno 2.9.8, локальная установка и команды описаны в инструкции Backend.

Из корня репозитория:

```sh
npm ci
npm run dev
```

Откройте [AquaPrema CRM](http://127.0.0.1:5173). Остановить Vite можно сочетанием Ctrl+C. Без настроек отображается инструкция подключения. Для рабочей CRM нужны локальный Supabase, пользователь Auth с профилем сотрудника и две публичные переменные в `apps/web/.env.local`. Подробный порядок: [Frontend](docs/development/frontend.md).

В Windows PowerShell, если запуск `npm.ps1` запрещён, используйте `npm.cmd` и `npx.cmd` вместо `npm` и `npx`.

## Проверки

| Команда | Что проверяет |
| --- | --- |
| `npm run typecheck` | Типы приложения, теста и конфигурации Vite |
| `npm run lint` | Правила ESLint, включая React Hooks |
| `npm test` | Auth, маршруты, диалоги, отправка, заявки, Realtime, reconnect и защита локальной конфигурации |
| `npm run test:infra` | Защиту infra-команд на имитации Docker без изменения контейнеров |
| `npm run test:db` | Миграции, seed, pgTAP и воспроизводимость на двух новых изолированных локальных БД |
| `npm run backend:check` | Типы серверного кода Deno |
| `npm run backend:lint`, `npm run backend:fmt` | Lint и проверку форматирования Backend |
| `npm run backend:test` | Unit-тесты бизнес-правил и HTTP-адаптера |
| `npm run backend:test:integration` | PostgreSQL, create-lead, change-lead-status, telegram-webhook и send-message с синтетическим транспортом |
| `npm run check` | TypeScript, ESLint, frontend и инфраструктурные тесты, mock-тесты Telegram Live |
| `npm run build` | TypeScript и сборку Vite в `apps/web/dist/` |

## Локальный Supabase

Тестовые БД по умолчанию сохраняются. Команда `npm run test:db -- --cleanup` явно разрешает удалить только БД, созданные текущим процессом. Ранее существовавшие БД и volumes сохраняются. Подробности приведены в [инструкции базы данных](docs/development/database.md).

Запустите Docker Desktop или другой совместимый Docker Engine. Убедитесь, что `docker info` возвращает сведения о сервере. Затем выполните из корня репозитория:

```sh
npm run infra:start
```

CLI скачает образы при первом запуске. Конфигурация уже находится в `supabase/config.jsonc`. Повторный `init` и аккаунт в Supabase не требуются. Стандартные адреса проекта указаны ниже. [Документация Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started)

В локальной конфигурации используется PostgreSQL 17. URL для Auth совпадает с адресом Vite. Самостоятельная регистрация, анонимный вход и загрузка начальных данных отключены до появления согласованных сценариев доступа и тестовых данных.

| Сервис | Локальный адрес |
| --- | --- |
| API | `http://127.0.0.1:54321` |
| PostgreSQL | `127.0.0.1:54322` |
| Studio | `http://127.0.0.1:54323` |

Для остановки выполните `npm run infra:stop`. Состояние можно посмотреть через `npm run infra:status`. Вывод статуса содержит локальные ключи и пароли, поэтому храните его только в своём терминале. Если CLI не может подключиться к Docker, проверьте состояние Docker Desktop и контекст через `docker context ls`.

Команда старта использует CLI 3.4.0 и сеть `ap-crm-local` с публикацией портов на `127.0.0.1`. Для контейнеров, запущенных ранее с другими привязками, выполните остановку и повторный старт с сохранением томов.

`.env.example` перечисляет имена публичных frontend и серверных Telegram переменных. Vite ищет свои переменные в каталоге `apps/web`. В переменные с префиксом `VITE_` помещайте только публичные значения. Серверные токены храните в окружении серверных функций.

## Knowledge Base — Sprint 08

Локальная база знаний использует только 4 синтетических Markdown-источника из `knowledge/synthetic/sources.json`. Отдельный `prices.example.yaml` — учебный структурированный пример, не прайс компании и не источник для векторизации. Решение: [ADR-011](docs/adr/011-knowledge-base-mock-embeddings.md).

После проверки/приёмки новой миграции примените её к локальной БД без сброса: `npx --yes supabase@3.4.0 migration up`. Затем из корня (при работающем Docker/Supabase):

```sh
.tools/deno/deno.exe run --config supabase/functions/deno.json --allow-read=knowledge/synthetic --allow-run=docker --allow-env=DOCKER_HOST,DOCKER_CONTEXT scripts/knowledge.ts import
.tools/deno/deno.exe run --config supabase/functions/deno.json --allow-run=docker --allow-env=DOCKER_HOST,DOCKER_CONTEXT scripts/knowledge.ts search "отопление радиаторы"
```

Повторный import не создаёт дубли; изменение разрешённого файла и новый import атомарно заменяют фрагменты этого документа. CLI обращается только к контейнеру `supabase_db_ap-crm` в локальном Docker context и не использует пароли/API-ключи. По умолчанию БД postgres; флаг `--database=ap_crm_s08_<hex>` предназначен для собственной тестовой БД. В PowerShell используйте npx.cmd, если npx.ps1 запрещён. Пароли клиента/реальные источники не добавлять.

Только новые проверки Sprint 08, из корня:

```sh
.tools/deno/deno.exe check --config supabase/functions/deno.json scripts/knowledge.ts supabase/functions/tests/knowledge-unit.test.ts supabase/functions/tests/knowledge-integration.test.ts
.tools/deno/deno.exe test --config supabase/functions/deno.json supabase/functions/tests/knowledge-unit.test.ts
.tools/deno/deno.exe test --config supabase/functions/deno.json --allow-run=docker --allow-env=DOCKER_HOST,DOCKER_CONTEXT --allow-read=knowledge/synthetic,supabase/migrations/20261201000500_knowledge_base.sql supabase/functions/tests/knowledge-integration.test.ts
```

Integration test создаёт одну временную БД, применяет только новую миграцию, проверяет импорт, обновление/rollback, Top-3 и запрет anon/authenticated, затем удаляет только свою БД после сверки name/OID. Основная БД, старые тестовые БД и volumes сохраняются. Полные check/build/pgTAP/E2E для этого спринта не требуются. Mock-векторы проверяют архитектуру, а не качество смыслового поиска. API/UI и RAG не добавлены.

## Документация

Текущий локальный этап Sprint 12.1: [Live Guide сайта/CRM](docs/development/website-live.md). Для него name, phone и comment обязательны, service определяется сервером; CRM — http://127.0.0.1:5173/#/leads, сайт — http://localhost:5174. Новые Leads подключены к Realtime. Это актуальное уточнение предыдущей формулировки необязательного комментария ниже.

Контракт Website уточнён: только name/phone и необязательный comment, без service. Категория определяется существующим локальным Mock по комментарию; пустой ввод/сбой/таймаут дают UNKNOWN и не препятствуют регистрации. Миграция 009 исключает категорию из отпечатка идемпотентности; применяется без reset. Внешних AI-вызовов нет.

Sprint 12: write-only `POST /api/v1/leads` через Edge Function api; по умолчанию выключен. [Подключение формы и URL Supabase](docs/development/website-api.md), [ADR-015](docs/adr/015-website-integration.md), [Self Review](docs/reviews/sprint-12-review.md). Ключ идемпотентности обязателен, source=WEBSITE/status=NEW назначает сервер; клиент и заявка сохраняются атомарно через миграцию 008. Сайт не изменён, API не опубликован. Ни серверный, ни публичный Supabase ключ форме не нужен. Новые записи видны в прежнем Leads после обновления данных.

Sprint 11 готовит production без публикации: [Deployment Guide](docs/development/deployment.md), [ADR-014](docs/adr/014-production-preparation.md), [Self Review](docs/reviews/sprint-11-review.md). Build теперь требует явные production VITE_* настройки; локальный `npm run dev` сохраняет Development. Добавлены точный CORS, CSP/HTTP headers, общие PostgreSQL квоты и безопасные логи. Перед обновлением локальных Edge примените только новую миграцию: `npx supabase@3.4.0 migration up --local`, без reset. По умолчанию AI остаётся Mock, внешний режим запрещён. CI проверяет typecheck/build с фиктивным публичным адресом и ничего не разворачивает.

Sprint 10 добавляет одного Mock Agent внутри прежнего AI-помощника: `searchKnowledge` и `suggestLead`, максимум два проверенных вызова за запрос. Для демонстрации черновика используйте синтетическое входящее сообщение со словом «заявка», затем «AI-помощник» → «Открыть черновик заявки». Проверьте поля в прежней форме и сохраните вручную. Агент не записывает CRM, не назначает цены и не отправляет сообщения. [ADR-013](docs/adr/013-bounded-mock-agent.md), [Self Review Sprint 10](docs/reviews/sprint-10-review.md).

Только новые сценарии Sprint 10: `npm exec --workspace @aquaprema/web -- vitest run src/ui/ai-agent.test.tsx`; из `supabase/functions` — `../../.tools/deno/deno.exe test tests/ai-agent.test.ts`. Typecheck: `npm run typecheck` и из той же серверной папки `../../.tools/deno/deno.exe check ai-assistant/index.ts tests/ai-agent.test.ts tests/rag-integration.test.ts`. DENO_DIR — корневая `.deno-cache`. Старый RAG fallback теперь допускает планирование инструментов, но при отсутствии знаний по-прежнему не генерирует ответ.

Sprint 09 расширяет тот же AI-помощник минимальным RAG: Mock-вектор запроса → server-only Supabase RPC → Top-3 → существующий Prompt/MockAIProvider. UI показывает фактические источники; при отсутствии подходящих фрагментов — уточнение без генерации фактов. Перенос/отправка по-прежнему ручные. Применены локальные миграции 005/006 и импортированы только 4 synthetic документа; повторный импорт безопасен. [ADR-012](docs/adr/012-minimal-mock-rag.md).

Новая функция public.search_knowledge доступна только service_role, browser вызывает лишь прежний защищённый ai-assistant. Без нового endpoint/UI, внешних AI и дополнительных зависимостей. Порог cosine distance 0.55 — демонстрационный для Mock, не оценка качества. Точечные команды и результаты — [Sprint 09 Self Review](docs/reviews/sprint-09-review.md).

Sprint 07 добавляет тестовый AI-помощник в диалоге: генерация через защищённый `ai-assistant`, только локальный MockProvider. «Вставить в ответ» переносит черновик для редактирования; отправка остаётся отдельным ручным действием. Использовать синтетические сообщения. Внешних AI API и ключей нет. Решение: [ADR-010](docs/adr/010-ai-assistant-mock.md).

Точечная проверка: `npm run typecheck`; из `supabase/functions` — `../../.tools/deno/deno.exe check ai-assistant/index.ts tests/ai-unit.test.ts` и `../../.tools/deno/deno.exe test tests/ai-unit.test.ts`; из корня — `npm exec --workspace @aquaprema/web -- vitest run src/ui/ai-assistant.test.tsx`. DENO_DIR должен указывать на корневой `.deno-cache`, как в стандартном backend runner. Локальный `functions serve` запускает новую функцию вместе с остальными, без новых env-настроек. Полный прогон в Sprint 07 не требуется.

- [Контекст проекта и передача работы](docs/project-context.md)

- [Требования и открытые вопросы](docs/requirements.md)
- [Дорожная карта](docs/roadmap.md)
- [Диаграммы C4](docs/architecture/c4.md)
- [Локальная инфраструктура для разработчика](docs/development/local-infrastructure.md)
- [Локальное развёртывание и C4 Deployment](docs/architecture/deployment-local.md)
- [База данных и SQL-тесты](docs/development/database.md)
- [Backend и локальная Edge Function](docs/development/backend.md)
- [Frontend: запуск, вход, Realtime и команды](docs/development/frontend.md)
- [C4 Component Frontend](docs/architecture/c3-frontend.md)
- [ADR-009. Frontend, Auth и Realtime](docs/adr/009-frontend-auth-and-realtime.md)
- [Self Review Sprint 05](docs/reviews/sprint-05-review.md)
- [Telegram: тесты, состояния отправки и безопасное подключение бота](docs/development/telegram.md)
- [Telegram Live: proxy, ngrok и практическая проверка](docs/development/telegram-live.md)
- [ADR-008. Telegram и атомарные workflows](docs/adr/008-telegram-integration.md)
- [C4 Component Backend](docs/architecture/c3-backend.md)
- [ERD и доступ к данным](docs/architecture/erd.md)
- [ADR-001. Monorepo и границы модулей](docs/adr/001-monorepo-and-module-boundaries.md)
- [ADR-002. Модель CRM и идентичность внешних событий](docs/adr/002-domain-and-integration-identity.md)
- [ADR-003. Серверная граница интеграции сайта](docs/adr/003-website-api-boundary.md)
- [ADR-004. AI, конфиденциальность и подтверждение действий](docs/adr/004-ai-privacy-and-human-approval.md)
- [ADR-005. Repository Strategy](docs/adr/005-repository-strategy.md)
- [ADR-006. Модель данных и доступ](docs/adr/006-data-model-identity-and-access.md)
- [ADR-007. Архитектура Backend](docs/adr/007-backend-architecture.md)
- [Правила разработки](AGENTS.md)
- [Web Chat API Contract: сессии, сообщения, подтверждение заявки и уведомления](docs/development/web-chat-api.md)
- [ADR-016. Консультант сайта и служебный Telegram-бот](docs/adr/016-web-consultations-and-notifications.md)
- [Self Review Sprint 12.2](docs/reviews/sprint-12-2-review.md)
