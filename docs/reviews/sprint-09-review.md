# Sprint 09 — RAG Minimal MVP: Self Review

01.12.2026. Готово к независимой приёмке, Sprint 09 не объявляется принятым. Sprint 08 APPROVED, main/origin main на `39314b5`, перед работой дерево чистое. Без commit/push и Sprint 10.

## Выполнено

| Требование | Статус | Реализация |
| --- | --- | --- |
| Применить Sprint 08 и импортировать synthetic knowledge | PASS | До запуска таблицы отсутствовали. Локальный migration up применил только 005 без reset; scripts/knowledge.ts import: documents=4, changed=4 |
| SearchKnowledge внутри Edge через server-only RPC | PASS | Новая миграция 006: public.search_knowledge, SECURITY INVOKER, execute только service_role; SupabaseKnowledgeSearch использует серверный SDK. CLI adapter сохранён |
| Embedding → Top-3 → прежний Prompt → Mock | PASS | Расширен прежний SuggestReply, model mock-fnv1a-32-v1/32 совпадает с импортом. Тот же Template содержит messages/knowledge как JSON-данные, Mock цитирует найденный фрагмент |
| Ответ с фактическими sources | PASS | Источники назначает Application из результатов поиска; provider JSON по-прежнему строго четыре поля и не может назначить sources. Добавлены documentId/sourceKey/title/chunkIndex |
| Нет подходящих знаний | PASS | Фиксированный порог distance<=0.55 без перестановки Top-3. Пустой результат — уточнение UNKNOWN/NORMAL, sources=[], provider не вызывается. Ошибка RPC остаётся ошибкой, не маскируется под отсутствие сведений |
| Вывод в прежнем UI, ручная отправка | PASS | Текстовый список источников/сообщение об отсутствии. Никаких автоматических изменений CRM/send, отдельный перенос и ручное подтверждение сохранены |
| ADR/пакет | PASS | [ADR-012](../adr/012-minimal-mock-rag.md), README, контекст и C4 обновлены; ZIP проверен |

## Новые фактические проверки

| Команда | Exit | Результат |
| --- | --- | --- |
| npx.cmd --yes supabase@3.4.0 migration up | 0 | Применена 005 к local 127.0.0.1:54322; при втором вызове после создания RPC — только 006. Старые миграции не переписывались |
| deno run --config supabase/functions/deno.json --allow-read=knowledge/synthetic --allow-run=docker --allow-env=DOCKER_HOST,DOCKER_CONTEXT scripts/knowledge.ts import | 0 | Только четыре утверждённых synthetic Markdown, YAML не индексирован |
| npm.cmd run typecheck | 0 | Frontend и обновлённый DTO/fixtures |
| deno check ai-assistant/index.ts tests/rag-integration.test.ts tests/ai-unit.test.ts | 0 | Из supabase/functions, DENO_DIR на корневой .deno-cache. Прежний ai-unit контракт адаптирован к third search dependency, но старые тесты не запускались |
| deno test --allow-env --allow-net=127.0.0.1:54321 tests/rag-integration.test.ts | 0 | 3/3 новых сценария, локальные credentials только в памяти через TEST_* |
| npm.cmd exec --workspace @aquaprema/web -- vitest run src/ui/rag-sources.test.tsx | 0 | 2/2 новых component-сценария, источники/нет источников, отсутствие автоматической отправки после переноса |
| Документация / source scan | 0 | 4 изменённых Mermaid-диаграммы разобраны; UI detector без замечаний; 147 файлов, 84 локальные ссылки, 0 secret-pattern findings; metadata: 4 документа/12 chunks, одна модель mock-fnv1a-32-v1 |

Integration использует настоящую локальную БД и Supabase RPC, не подменяет pgvector/поиск. Reader разговора подаёт точный существующий synthetic heating fragment как тестовый INBOUND; SearchKnowledge создаёт embedding, RPC получает Top-3, Prompt передаёт фактический content, Mock формирует ответ с цитатой. Проверено точное соответствие sources найденным результатам и наличие фрагмента в Prompt/ответе. Это интеграция Use Case с реальным RPC, не browser E2E и не отдельный positive HTTP-тест Edge.

Второй сценарий с запросом «квантовый нейтринный осциллятор» не проходит порог: sources=[], фиксированное уточнение, генерация не вызывается. Третий — существующий AI endpoint без JWT возвращает 401, public.search_knowledge отклоняет anon и authenticated локального тестового сотрудника; server client в первом тесте успешно читает. Временная Auth-сессия закрыта с проверкой ошибки. Нет новых CRM-фикстур, таблиц или удаления данных; тесты читают импортированные synthetic знания. Пароли, JWT, ключи и raw prompt не выводились.

Первый новый тестовый запуск остановился на nullable TypeScript-фикстуре до выполнения тестов. Проверка наличия document/chunk исправлена; повторные typecheck и новые тесты прошли. Неблокирующий punycode warning принадлежит существующему SDK. Старые тесты не повторялись.

## Изменения и границы

Новые файлы: migration 006, infrastructure/supabase-knowledge-search.ts, tests/rag-integration.test.ts, frontend ui/rag-sources.test.tsx, ADR-012 и этот отчёт. Изменены существующие Application AI/Knowledge, MockAIProvider и ai-assistant composition; прежний ai-unit файл адаптирован только для будущей совместимости типов. Frontend: DTO, fixture, прежний CRM.tsx. Документация: README, project-context, C3 Backend/Frontend и C4. Принятые миграции 001–005, зависимости, lockfiles, список Edge Functions и CRM write-сценарии не менялись.

Главная локальная БД теперь содержит знания 005 и RPC 006 по прямому заданию владельца. Reset/volumes/старые тестовые БД не затрагивались. Контекст обновлён с учётом сохранения Sprint 08 и текущего scope Sprint 09, а не его приёмки.

**NOT RUN:** полный npm check, npm ci, build, полный pgTAP, старые backend/frontend tests, browser E2E, реальные AI/Embeddings API, ngrok/бот и production deployment. Основание — ограничения спринта и отсутствие изменений соответствующих компонентов. Прежние результаты не выдаются за новые.

Mock-векторы имеют коллизии, порог 0.55 не подтверждает семантическую релевантность; ложные совпадения/пропуски возможны. Mock демонстрирует цитирование первого источника, UI показывает весь отобранный контекст; это не автоматическая проверка достоверности каждого утверждения. Prices YAML исключён из embeddings; цены/условия не назначаются. Перед внешним AI остаются требования PrivacyFilter/ContextBuilder и защиты от prompt injection; текущий контекст и источники считаются данными. Архитектура не получила reranking, cache, очереди, LangChain, новые таблицы/страницы/Edge Functions или зависимости.

## Пакет

main, HEAD 39314b5, индекс пуст. Только текущие исходники/документация, без commit/push и Sprint 10. Путь: `C:\JS_2025\ap-crm\aquaprema-crm-sprint-09-review.zip`. Включены актуальные tracked/untracked исходники, тесты, ADR, конфигурации и безопасный .env.example. Исключены .git, node_modules/build/caches, локальные env/keys, dumps/backups и review ZIP. Проверяются inventory, secret patterns, чтение каждого ZIP entry и байты относительно исходников; размер сообщается при передаче.
