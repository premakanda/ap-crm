# Sprint 12.1 — CRM Live Integration

01.12.2026. main, без commit/push/deployment. Изменения только для локальной интеграции; прежние незакоммиченные Sprint 12 сохранены.

| Требование | Статус | Фактический результат |
| --- | --- | --- |
| Docker / Supabase / миграции | PASS | Engine 28.0.1 уже работал, локальный named-pipe Docker context. Применена только 010 (Realtime leads), без reset/seed/удаления данных/volumes |
| Edge Functions / CRM 5173 | PASS | CRM 127.0.0.1:5173 HTTP 200 AquaPrema CRM; свой процесс functions serve перезапущен с .env.crm-live.local, сеть ap-crm-local. Сайт localhost:5174 HTTP 200, не менялся |
| CORS сайта | PASS локально | WEBSITE_ALLOWED_ORIGINS=http://localhost:5174. Реальный preflight разрешает content-type/idempotency-key; POST другого Origin — 403. Local Kong возвращает ACAO=*; Edge проверяет Origin до записи. Публичный запуск не проверен/не разрешён |
| Обязательные поля / Mock | PASS | name/phone/comment обязательны по новому заданию; missing/blank comment через gateway — 400. Реальный POST — 202, сохранены WEBSITE/NEW/HEATING; external AI не используется |
| Realtime WEBSITE | PASS | Настоящие frontend supabaseApi+CrmController подключены к authenticated Realtime; POST через Edge появился в snapshot без refresh/polling загрузки данных |
| Вход сотрудника | PASS | Проверен owner@aquaprema.invalid / ADMIN, пароль остаётся в игнорируемом .env.crm.local. Отдельная smoke-сессия завершена, аккаунт не блокировался/не удалялся |
| URL / пример / сервисы | PASS | [Live Guide](../development/website-live.md), сервисы оставлены работать, синтетические записи live smoke сохранены для владельца |

Исправления: website-input.ts требует comment; миграция 010 добавляет leads в существующую публикацию; frontend watch добавляет leads и ждёт system postgres_changes=ok, сбрасывает готовность при разрыве. Realtime SUBSCRIBED раньше показывал online до готовности CDC, из-за чего первая запись могла теряться. Обычный restart Realtime сам по себе это не исправил, исправление readiness подтверждено живым потоком. Старые test fixtures необязательного комментария приведены к новому требованию без запуска прежнего полного набора.

## Команды и результаты

- docker info / docker ps / loopback port inspection — exit 0, другие проекты не останавливались.
- npx.cmd --yes supabase@3.4.0 migration up --local — exit 0, только 010.
- node .browser-preview/sprint12-1/live-smoke.mjs — итог PASS (метаданные в игнорируемом live-checks.json); используется реальный Edge, PostgreSQL, Auth и frontend controller. Первый запуск: запись 202, но Realtime пропустил событие. После restart был временный timeout подключения. После ожидания system readiness — PASS. Созданные данные только synthetic, production/Telegram не вызывались.
- npm.cmd exec --workspace @aquaprema/web -- vitest run src/api/leads-realtime.test.ts — exit 0, 1/1 новый targeted сценарий: readiness, leads, reconnect, unsubscribe.
- deno test --filter 'website required comment:' tests/website.test.ts — exit 0, 1 passed/3 filtered out; обязательный комментарий, Mock/UNKNOWN/error/timeout, контакты не входят в prompt.
- deno check api/index.ts tests/website-integration.test.ts — exit 0; из supabase/functions, DENO_DIR корневая .deno-cache.
- npm.cmd run typecheck — exit 0.

Временный esbuild bundle только объединял тестовый harness с реальным frontend API/controller для Node smoke; production build приложения не запускался. Браузерный E2E не выполнялся (браузерный runner не установлен); end-to-end сетевой поток и настоящий frontend controller проверены отдельно от визуального отображения. Владелец выполняет ручной тест в обычном браузере.

**NOT RUN:** полный check, npm ci, build, pgTAP, старые наборы тестов, облако, ngrok и реальный Telegram. Не создавались новые сотрудники/серверные ключи/таблицы/Edge Functions. Локальные env/пароли/логи не включаются в архивы и Git. Runtime остаётся доступным только через loopback: gateway 127.0.0.1:54321, Edge container без опубликованных портов. Публичный сайт/его процесс на других портах не изменялись. Sprint 13 не начинался.

Source scan — exit 0: 183 исходных файла, 118 локальных Markdown-ссылок, 0 secret-pattern findings. git diff --check — exit 0, индекс пуст. По стандарту AGENTS подготовлен aquaprema-crm-sprint-12-1-review.zip: полный текущий source inventory, все entries распакованы и побайтово сверены; .git, зависимости, кеши, build/dist, env/пароли/логи/дампы и review ZIP исключены. Сервисы после проверки архива не останавливались.
