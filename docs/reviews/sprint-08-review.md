# Sprint 08 — Knowledge Base & Embeddings: Self Review

01.12.2026. Готово к независимому ревью, приёмка ожидается. Sprint 07 APPROVED и сохранён в main/origin main: `7fd18f8`. Перед началом fetch подтвердил divergence 0/0 и чистое дерево. Работа только в main, без commit/push и Sprint 09.

## Реализовано

| Требование | Статус | Подтверждение |
| --- | --- | --- |
| pgvector, только две таблицы, server-only RLS | PASS | Новая 20261201000500_knowledge_base.sql; knowledge_documents и knowledge_chunks, ENABLE/FORCE RLS, без browser grants/policies, функции в crm_private только service_role |
| Четыре синтетических Markdown и YAML цен | PASS | knowledge/synthetic: heating, water-supply, sewerage, plumbing; sources.json фиксирует явно разрешённый owner scope, CLI проверяет allowlist. prices.example.yaml помечен synthetic/not_a_commercial_offer и не векторизуется |
| Простой chunking | PASS | application/knowledge.ts: непустые абзацы, BOM/CRLF normalization, максимум 1000 Unicode code points, длинный абзац режется без overlap |
| EmbeddingProvider / MockEmbeddingProvider | PASS | model mock-fnv1a-32-v1, dimensions=32, конечный ненулевой нормализованный vector; Application и SQL отклоняют несовместимые model/dimensions |
| Один локальный import/update script | PASS | scripts/knowledge.ts; 4 approved sources, источник UNIQUE, SHA-256, unchanged сохраняет IDs/timestamps; advisory lock и транзакционная замена документа/chunks |
| Серверный Top-3 по cosine с источником | PASS | SearchKnowledge → PostgresKnowledgeStore → crm_private.search_knowledge_chunks, оператор <=>, source/title/ordinal/content/distance, точный scan без ANN индексов |
| ADR-011 / README | PASS | Архитектура, локальные команды/permissions, границы Mock; ERD/Container обновлены |

Application не зависит от Docker/SDK. Infrastructure использует локальный psql/Docker adapter, без зависимостей и сетевых секретов; аргументы передаются без shell, SQL literals экранируются, standard_conforming_strings фиксирован. CLI проверяет локальный Docker context/effective DOCKER_HOST и фиксированный CRM container. Store исполняет операции под service_role. Структура соответствует [ADR-011](../adr/011-knowledge-base-mock-embeddings.md).

## Новые фактические проверки

Из supabase/functions с DENO_DIR=C:/JS_2025/ap-crm/.deno-cache:

```sh
../../.tools/deno/deno.exe check ../../scripts/knowledge.ts _shared/application/knowledge.ts _shared/infrastructure/mock-embedding-provider.ts _shared/infrastructure/postgres-knowledge.ts _shared/infrastructure/local-postgres.ts tests/knowledge-unit.test.ts tests/knowledge-integration.test.ts
../../.tools/deno/deno.exe test tests/knowledge-unit.test.ts
../../.tools/deno/deno.exe test --allow-run=docker --allow-env=DOCKER_HOST,DOCKER_CONTEXT --allow-read=C:/JS_2025/ap-crm/knowledge/synthetic,C:/JS_2025/ap-crm/supabase/migrations/20261201000500_knowledge_base.sql tests/knowledge-integration.test.ts
```

Все **exit 0**, с первого прогона. Typecheck только нового TS. Unit **3/3**: chunking/Unicode/пустые фрагменты, детерминированность/модель/размерность/норма/finite embeddings, отказ несовместимому provider до записи. Unit tests без net/env/run permissions.

Integration **1/1, 7 шагов**, **одна новая локальная тестовая БД**:

1. Применена только новая миграция на template0; публичных таблиц ровно две; импорт тем же entrypoint importApprovedKnowledge, что использует CLI: 4 документа, 12 chunks.
2. Повторный импорт — changed=false, IDs/timestamps/число chunks прежние, дублей нет.
3. Top-3 возвращает ожидаемый точный синтетический фрагмент первым, его источник/title/ID и cosine distance около 0. Это технический тест, не оценка семантического качества.
4. Обновление документа сохраняет document ID и заменяет все chunks; текст с апострофами проходит корректно.
5. Намеренная ошибка во втором chunk откатывает hash/title и весь набор фрагментов. Другая модель и неверная размерность отклоняются, прежнее состояние сохранено.
6. Настоящая роль anon: чтение/INSERT/UPDATE/DELETE обеих таблиц и execute функций запрещены. Даже временный grant DML/usage не позволяет обойти RLS.
7. Те же отрицательные сценарии под настоящей ролью authenticated; проверены отсутствие superuser/bypassrls/service membership. Тестовые grants откатились.

БД с уникальным ap_crm_s08_<hex> создана этим процессом; перед удалением сопоставлены имя и OID. Удалена только она, без FORCE. Основная БД, старые тестовые БД и volumes не менялись. В существующем локальном образе pgvector 0.8.2 доступен, extension на тестовой БД успешно создан. Никакие прежние миграции/seed/CRM таблицы в тестовую БД не загружались.

Дополнительные read-only/упаковочные проверки: оставшихся ap_crm_s08_* БД — 0, knowledge-таблиц в основной БД — 0, старых ap_crm_s02_* БД — 14. Парсер принял 5 диаграмм в изменённых ERD/C4. Source scan: 141 файл, 77 локальных Markdown-ссылок, 0 secret-pattern findings; git diff --check exit 0. Эти проверки не являются прогоном прежних тестовых наборов.

## Пропущено и границы

**NOT RUN по заданию:** полный npm check, npm ci, build, полный pgTAP/test:db, старые backend/frontend tests, browser E2E, RAG и внешние embeddings APIs. Прежние тестовые результаты не выдаются за новые. Новая миграция **не применена к основной локальной БД**, CLI import на основной БД не выполнялся: все записи и проверки — в одной изолированной БД. Команды применения/import/search приведены в README для явного запуска владельцем после приёмки. Нового endpoint/UI нет.

Импорт атомарен по документу, не по корпусу: при сбое после первого документа ранее завершённые документы остаются, повтор безопасен. Embeddings вычисляются и при unchanged import, что допустимо для локального Mock. При смене chunking/model понадобится явная переиндексация. Mock — hashed bag-of-words с коллизиями, не настоящий смысловой embedding; Top-3 всегда возвращает до трёх ближайших chunks без порога релевантности. YAML содержит только учебные условные суммы, не цены компании и не источник векторного ответа.

## Изменённые файлы и безопасность

Только новый runtime code: application/knowledge.ts, infrastructure/mock-embedding-provider.ts, postgres-knowledge.ts, local-postgres.ts; scripts/knowledge.ts; tests/knowledge-unit.test.ts и knowledge-integration.test.ts. Новая migration 005 и 6 synthetic source files. Документация — README, ADR-011, ERD, C4 Container, project-context и этот отчёт. Принятые миграции, CRM TS/Frontend, зависимости и lockfiles не менялись. Контекст фиксирует сохранённый Sprint 07 и текущий scope, не приёмку Sprint 08.

Нет реальных клиентов, переписки, внешних источников, API keys или новых секретов. Knowledge script не читает CRM/Telegram. Ошибки driver не печатают SQL/значения; результаты CLI search содержат только разрешённые синтетические знания. Код и ZIP проверяются на secret patterns; локальные env/credentials, .git, зависимости/build/caches, dumps/backups и review ZIP исключены. Новых P0/P1 в выполненных проверках не обнаружено; будущие production драйвер/квоты/источники за рамками MVP.

Git: main, HEAD 7fd18f8, индекс пуст; только заявленные uncommitted исходники/документация. Пакет: `C:\JS_2025\ap-crm\aquaprema-crm-sprint-08-review.zip`, все актуальные исходники и untracked-файлы включены. Inventory, распаковка каждого entry, побайтовое сравнение и secret scan проверены при упаковке. Размер сообщается отдельно. Готово к независимой приёмке, без commit/push и перехода к Sprint 09.
