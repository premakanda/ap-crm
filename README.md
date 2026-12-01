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

## Документация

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
